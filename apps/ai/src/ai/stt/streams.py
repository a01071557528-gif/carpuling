"""화상 통화 소리 → 글자 → 백엔드

목소리 하나(포트 하나)마다 SttStream 하나:
  mediasoup ──RTP(Opus)──> FFmpeg ──16kHz PCM──> WhisperLiveKit(VAD + Whisper)
                                                   └─ 끝난 발화 ──> TranscriptClient ──> 백엔드
"""

import asyncio
import logging
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from whisperlivekit import AudioProcessor

from ai.schemas import OpenSttStreamRequest
from ai.stt.rtp import PortPool, build_sdp
from ai.stt.segments import FinishedSegmentTracker
from ai.stt.transcript_client import Transcript, TranscriptClient

logger = logging.getLogger(__name__)

PCM_CHUNK_BYTES = 3200  # 0.1초 = 16000Hz × 2바이트 × 0.1
FLUSH_TIMEOUT_S = 8  # 하차 10초 뒤 요약이 시작되므로 그 전에 마지막 문장까지 보내기


@dataclass(frozen=True)
class OpenedStream:
    stream_id: str
    ip: str
    port: int


def session_ms(session_started_at: datetime, audio_started_at: datetime, seconds: float) -> int:
    """스트림 안의 시각(초)을 운행 시작 기준 ms 로 바꾼다. 시계 차이로 음수가 되면 0."""
    offset_ms = (audio_started_at - session_started_at).total_seconds() * 1000
    return max(0, round(offset_ms + seconds * 1000))


async def stop_process(proc: asyncio.subprocess.Process, grace_s: float = 1.0) -> None:
    """종료 신호를 보내고, grace_s 안에 안 꺼지면 강제 종료한다.
    FFmpeg 는 UDP 패킷을 기다리는 동안 SIGTERM 을 무시하기 때문에 필요하다."""
    if proc.returncode is not None:
        return
    proc.terminate()
    try:
        await asyncio.wait_for(proc.wait(), grace_s)
    except TimeoutError:
        proc.kill()
        await proc.wait()


class StreamManager:
    def __init__(self, factory, ports: PortPool, listen_ip: str) -> None:
        self._factory = factory  # (stream_id, req, port) -> 스트림 객체 (start · stop)
        self._ports = ports
        self._listen_ip = listen_ip
        self._streams: dict[str, tuple[int, object]] = {}
        self._closing: set[asyncio.Task] = set()

    async def open(self, req: OpenSttStreamRequest) -> OpenedStream:
        port = self._ports.allocate()
        stream_id = f"{req.session_id}-{req.speaker_id}-{port}"
        stream = self._factory(stream_id, req, port)
        try:
            await stream.start()
        except Exception:
            self._ports.release(port)
            raise
        self._streams[stream_id] = (port, stream)
        logger.info("STT 스트림 열림: 세션 %s 회원 %s → %s:%s", req.session_id, req.speaker_id, self._listen_ip, port)
        return OpenedStream(stream_id, self._listen_ip, port)

    async def close(self, stream_id: str) -> bool:
        """바로 응답하고(백엔드는 5초만 기다림), 마지막 문장 처리 · 전송은 뒤에서 마무리한다."""
        entry = self._streams.pop(stream_id, None)
        if entry is None:
            return False
        task = asyncio.create_task(self._finish(stream_id, *entry))
        self._closing.add(task)
        task.add_done_callback(self._closing.discard)
        return True

    async def close_all(self) -> None:
        """서버 종료 때: 열린 스트림을 모두 닫고, 뒤에서 마무리 중인 것까지 기다린다."""
        for stream_id in list(self._streams):
            await self.close(stream_id)
        await asyncio.gather(*self._closing, return_exceptions=True)

    async def _finish(self, stream_id: str, port: int, stream) -> None:
        try:
            await stream.stop()
        except Exception:
            logger.exception("STT 스트림 %s 정리 중 오류", stream_id)
        finally:
            self._ports.release(port)  # 마무리가 끝나야 같은 포트를 다시 쓸 수 있음
        logger.info("STT 스트림 닫힘: %s", stream_id)


class SttStream:
    """목소리 하나: FFmpeg 로 RTP 를 받아 STT 하고, 끝난 발화를 백엔드로 보낸다."""

    def __init__(self, stream_id, req: OpenSttStreamRequest, port: int, *, engine, transcripts: TranscriptClient, listen_ip: str):
        self.stream_id = stream_id
        self.req = req
        self.port = port
        self._engine = engine
        self._transcripts = transcripts
        self._listen_ip = listen_ip
        self._tracker = FinishedSegmentTracker()
        self._audio_started_at: datetime | None = None
        self._sdp_path: Path | None = None
        self._ffmpeg: asyncio.subprocess.Process | None = None
        self._processor: AudioProcessor | None = None
        self._tasks: list[asyncio.Task] = []
        self._lines = []  # WhisperLiveKit 이 마지막으로 준 결과

    async def start(self) -> None:
        rtp = self.req.rtp
        sdp = build_sdp(self._listen_ip, self.port, rtp.payload_type, rtp.clock_rate, rtp.channels)
        with tempfile.NamedTemporaryFile("w", suffix=".sdp", prefix=f"stt-{self.stream_id}-", delete=False) as f:
            f.write(sdp)
            self._sdp_path = Path(f.name)

        self._ffmpeg = await asyncio.create_subprocess_exec(
            "ffmpeg", "-nostdin", "-loglevel", "error",
            "-protocol_whitelist", "file,udp,rtp",
            "-fflags", "nobuffer",
            "-i", str(self._sdp_path),
            "-af", "aresample=async=1",  # 패킷이 빈 구간(음소거 등)을 무음으로 채워 시간이 밀리지 않게
            "-f", "s16le", "-ac", "1", "-ar", "16000", "-",
            stdout=asyncio.subprocess.PIPE,
        )
        self._processor = AudioProcessor(transcription_engine=self._engine)
        results = await self._processor.create_tasks()
        self._tasks = [
            asyncio.create_task(self._pump_audio()),
            asyncio.create_task(self._send_results(results)),
        ]

    async def stop(self) -> None:
        if self._ffmpeg:
            await stop_process(self._ffmpeg)  # FFmpeg 가 끝나면 _pump_audio 가 마무리 신호를 보냄
        try:
            await asyncio.wait_for(asyncio.gather(*self._tasks, return_exceptions=True), FLUSH_TIMEOUT_S)
        except TimeoutError:
            logger.warning("STT 스트림 %s 마무리 시간 초과 — 받은 데까지만 보냄", self.stream_id)
            for task in self._tasks:
                task.cancel()
            self._enqueue(self._tracker.flush(self._lines))
        if self._processor:
            await self._processor.cleanup()
        if self._sdp_path:
            self._sdp_path.unlink(missing_ok=True)

    async def _pump_audio(self) -> None:
        assert self._ffmpeg and self._ffmpeg.stdout and self._processor
        while chunk := await self._ffmpeg.stdout.read(PCM_CHUNK_BYTES):
            if self._audio_started_at is None:
                self._audio_started_at = datetime.now(timezone.utc)
            await self._processor.process_audio(chunk)
        await self._processor.process_audio(b"")  # 빈 바이트 = 남은 소리까지 처리하고 끝내기

    async def _send_results(self, results) -> None:
        async for front in results:
            self._lines = front.lines
            self._enqueue(self._tracker.update(self._lines))
        self._enqueue(self._tracker.flush(self._lines))

    def _enqueue(self, utterances) -> None:
        started = self._audio_started_at or datetime.now(timezone.utc)
        for u in utterances:
            self._transcripts.enqueue(Transcript(
                session_id=self.req.session_id,
                speaker_id=self.req.speaker_id,
                text=u.text,
                start_ms=session_ms(self.req.session_started_at, started, u.start),
                end_ms=session_ms(self.req.session_started_at, started, u.end),
            ))

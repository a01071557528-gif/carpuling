"""화상 통화 소리 → 녹음 파일 → (하차 후) 대화록 → 백엔드

목소리 하나(포트 하나)마다 SttStream 하나:
  통화 중:   mediasoup ──RTP(Opus)──> FFmpeg ──16kHz PCM──> 파일
  닫힌 뒤:   파일 ──> Transcriber(Whisper) ──> TranscriptClient ──> 백엔드, 파일 삭제
  세션의 모든 목소리 인식이 끝나면 ──> 백엔드에 "인식 완료" 알림 (백엔드가 분석 시작)
"""

import asyncio
import logging
import tempfile
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from ai.schemas import OpenSttStreamRequest
from ai.stt.rtp import PortPool, build_sdp
from ai.stt.transcriber import Recording

logger = logging.getLogger(__name__)

PCM_CHUNK_BYTES = 3200  # 0.1초 = 16000Hz × 2바이트 × 0.1


@dataclass(frozen=True)
class OpenedStream:
    stream_id: str
    ip: str
    port: int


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


async def _noop(*_) -> None:
    return None


class StreamManager:
    def __init__(self, factory, ports: PortPool, listen_ip: str, *, transcribe=_noop, on_session_done=_noop) -> None:
        self._factory = factory  # (stream_id, req, port) -> 스트림 객체 (start · stop → Recording | None)
        self._ports = ports
        self._listen_ip = listen_ip
        self._transcribe = transcribe  # async (Recording) -> None
        self._on_session_done = on_session_done  # async (session_id) -> None
        self._streams: dict[str, tuple[int, int, object]] = {}  # stream_id → (session_id, port, stream)
        self._active = Counter()  # 세션별로 아직 인식이 안 끝난 스트림 수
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
        self._streams[stream_id] = (req.session_id, port, stream)
        self._active[req.session_id] += 1
        logger.info("녹음 시작: 세션 %s 회원 %s → %s:%s", req.session_id, req.speaker_id, self._listen_ip, port)
        return OpenedStream(stream_id, self._listen_ip, port)

    async def close(self, stream_id: str) -> bool:
        """바로 응답하고(백엔드는 5초만 기다림), 녹음 마무리 · 인식 · 전송은 뒤에서 한다."""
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

    async def _finish(self, stream_id: str, session_id: int, port: int, stream) -> None:
        recording = None
        try:
            recording = await stream.stop()
        except Exception:
            logger.exception("녹음 %s 정리 중 오류", stream_id)
        finally:
            self._ports.release(port)  # 녹음이 끝나면 포트는 바로 반납 (인식은 파일로)
        logger.info("녹음 끝: %s", stream_id)
        try:
            if recording:
                await self._transcribe(recording)
        finally:
            self._active[session_id] -= 1
            if self._active[session_id] <= 0:
                del self._active[session_id]
                # 운행 중에 모두 잠깐 나가도 알림이 갈 수 있다 → 백엔드는 운행이 끝난 세션만 분석
                await self._on_session_done(session_id)


class SttStream:
    """목소리 하나: FFmpeg 로 RTP 를 받아 16kHz PCM 파일로 저장한다."""

    def __init__(self, stream_id, req: OpenSttStreamRequest, port: int, *, listen_ip: str, audio_dir: Path):
        self.stream_id = stream_id
        self.req = req
        self.port = port
        self._listen_ip = listen_ip
        self._audio_path = audio_dir / f"{stream_id}.pcm"
        self._audio_started_at: datetime | None = None
        self._sdp_path: Path | None = None
        self._ffmpeg: asyncio.subprocess.Process | None = None
        self._pump: asyncio.Task | None = None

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
        self._pump = asyncio.create_task(self._save_audio())

    async def stop(self) -> Recording | None:
        """녹음을 끝내고 파일 정보를 돌려준다. 소리가 한 번도 안 들어왔으면 None."""
        if self._ffmpeg:
            await stop_process(self._ffmpeg)
        if self._pump:
            await self._pump
        if self._sdp_path:
            self._sdp_path.unlink(missing_ok=True)
        if self._audio_started_at is None:
            self._audio_path.unlink(missing_ok=True)
            return None
        return Recording(
            session_id=self.req.session_id,
            speaker_id=self.req.speaker_id,
            path=self._audio_path,
            session_started_at=self.req.session_started_at,
            audio_started_at=self._audio_started_at,
        )

    async def _save_audio(self) -> None:
        assert self._ffmpeg and self._ffmpeg.stdout
        with self._audio_path.open("wb") as f:
            while chunk := await self._ffmpeg.stdout.read(PCM_CHUNK_BYTES):
                if self._audio_started_at is None:
                    self._audio_started_at = datetime.now(timezone.utc)
                f.write(chunk)

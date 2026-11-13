import asyncio
from datetime import datetime, timezone
from pathlib import Path

import pytest

from ai.schemas import OpenSttStreamRequest
from ai.stt.rtp import PortPool, PortsExhausted
from ai.stt.streams import StreamManager
from ai.stt.transcriber import Recording

REQ = OpenSttStreamRequest.model_validate({
    "sessionId": 12,
    "speakerId": 3,
    "role": "MENTEE",
    "sessionStartedAt": "2026-11-03T05:00:00.000Z",
    "rtp": {"codec": "opus", "clockRate": 48000, "channels": 2, "payloadType": 100, "ssrc": 1234},
})


class FakeStream:
    def __init__(self, fail=False):
        self.fail = fail
        self.started = self.stopped = False

    async def start(self):
        if self.fail:
            raise RuntimeError("ffmpeg 없음")
        self.started = True

    async def stop(self):
        self.stopped = True
        return None


def make_manager(fail=False, count=2):
    made = []

    def factory(stream_id, req, port):
        made.append(FakeStream(fail))
        return made[-1]

    return StreamManager(factory, PortPool(base=5004, count=count), listen_ip="127.0.0.1"), made


async def test_open_starts_stream_on_a_port():
    manager, made = make_manager()
    opened = await manager.open(REQ)
    assert (opened.ip, opened.port) == ("127.0.0.1", 5004)
    assert made[0].started


async def test_close_stops_stream_and_frees_port():
    manager, made = make_manager(count=1)
    opened = await manager.open(REQ)
    assert await manager.close(opened.stream_id) is True
    await manager.close_all()
    assert made[0].stopped
    assert (await manager.open(REQ)).port == 5004


async def test_close_unknown_returns_false():
    manager, _ = make_manager()
    assert await manager.close("nope") is False


async def test_failed_start_frees_port():
    manager, _ = make_manager(fail=True, count=1)
    with pytest.raises(RuntimeError):
        await manager.open(REQ)
    manager._factory = lambda *a: FakeStream()
    assert (await manager.open(REQ)).port == 5004


async def test_close_all_stops_everything():
    manager, made = make_manager()
    await manager.open(REQ)
    await manager.open(REQ)
    await manager.close_all()
    assert all(s.stopped for s in made)


class SlowStream(FakeStream):
    def __init__(self):
        super().__init__()
        self.release = asyncio.Event()

    async def stop(self):
        await self.release.wait()  # 녹음 마무리에 시간이 걸리는 상황
        self.stopped = True


async def test_close_answers_without_waiting_for_flush():
    slow = SlowStream()
    manager = StreamManager(lambda *a: slow, PortPool(base=5004, count=1), listen_ip="127.0.0.1")
    opened = await manager.open(REQ)
    assert await asyncio.wait_for(manager.close(opened.stream_id), timeout=0.5) is True
    assert not slow.stopped
    slow.release.set()
    await manager.close_all()  # 뒤에서 마무리 중인 것까지 기다림
    assert slow.stopped


async def test_port_is_freed_only_after_flush():
    slow = SlowStream()
    manager = StreamManager(lambda *a: slow, PortPool(base=5004, count=1), listen_ip="127.0.0.1")
    opened = await manager.open(REQ)
    await manager.close(opened.stream_id)
    with pytest.raises(PortsExhausted):
        await manager.open(REQ)
    slow.release.set()
    await manager.close_all()
    manager._factory = lambda *a: FakeStream()
    assert (await manager.open(REQ)).port == 5004


async def test_stop_process_kills_when_terminate_is_ignored():
    import sys
    from ai.stt.streams import stop_process

    # FFmpeg 처럼 SIGTERM 을 무시하고 계속 기다리는 프로세스
    proc = await asyncio.create_subprocess_exec(
        sys.executable, "-c",
        "import signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); print('ready', flush=True); time.sleep(60)",
        stdout=asyncio.subprocess.PIPE,
    )
    await proc.stdout.readline()
    await asyncio.wait_for(stop_process(proc, grace_s=0.3), timeout=3)
    assert proc.returncode is not None


# ── 하차 후 인식 · 세션 완료 알림 ──

def recording(session_id=12, speaker_id=3):
    t = datetime(2026, 11, 3, 5, 0, tzinfo=timezone.utc)
    return Recording(session_id, speaker_id, Path(f"/tmp/{speaker_id}.pcm"), t, t)


class RecordedStream(FakeStream):
    def __init__(self, rec):
        super().__init__()
        self.rec = rec

    async def stop(self):
        self.stopped = True
        return self.rec


def req(session_id, speaker_id):
    return REQ.model_copy(update={"session_id": session_id, "speaker_id": speaker_id})


def recording_manager(events, count=4, gate=None):
    async def transcribe(rec):
        if gate:
            await gate.wait()
        events.append(("transcribed", rec.session_id, rec.speaker_id))

    async def done(session_id):
        events.append(("done", session_id))

    def factory(stream_id, r, port):
        return RecordedStream(recording(r.session_id, r.speaker_id))

    return StreamManager(factory, PortPool(base=5004, count=count), listen_ip="127.0.0.1",
                         transcribe=transcribe, on_session_done=done)


async def test_session_done_only_after_every_voice_is_transcribed():
    events = []
    manager = recording_manager(events)
    mentor = await manager.open(req(12, 9))
    mentee = await manager.open(req(12, 3))
    await manager.close(mentee.stream_id)
    await asyncio.sleep(0)
    assert ("done", 12) not in events  # 멘토 녹음이 아직 열려 있음
    await manager.close(mentor.stream_id)
    await manager.close_all()
    assert events[-1] == ("done", 12)
    assert {e for e in events if e[0] == "transcribed"} == {("transcribed", 12, 9), ("transcribed", 12, 3)}


async def test_sessions_are_tracked_separately():
    events = []
    manager = recording_manager(events)
    a = await manager.open(req(1, 3))
    await manager.open(req(2, 4))
    await manager.close(a.stream_id)
    await asyncio.sleep(0.01)
    assert ("done", 1) in events and ("done", 2) not in events


async def test_port_is_freed_before_transcription_finishes():
    events, gate = [], asyncio.Event()
    manager = recording_manager(events, count=1, gate=gate)
    opened = await manager.open(req(12, 3))
    await manager.close(opened.stream_id)
    await asyncio.sleep(0.01)
    assert (await manager.open(req(13, 3))).port == 5004  # 인식은 아직 진행 중
    gate.set()
    await manager.close_all()


async def test_session_done_even_without_audio():
    events = []
    manager = StreamManager(lambda *a: FakeStream(), PortPool(base=5004, count=1), listen_ip="127.0.0.1",
                            on_session_done=lambda sid: _record(events, sid))
    opened = await manager.open(REQ)
    await manager.close(opened.stream_id)
    await manager.close_all()
    assert events == [12]


async def _record(events, session_id):
    events.append(session_id)

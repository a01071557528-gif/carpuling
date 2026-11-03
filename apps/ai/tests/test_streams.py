import asyncio
from datetime import datetime, timezone

import pytest

from ai.schemas import OpenSttStreamRequest
from ai.stt.rtp import PortPool, PortsExhausted
from ai.stt.streams import StreamManager, session_ms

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


def test_session_ms_adds_stream_offset():
    session_start = datetime(2026, 11, 3, 5, 0, 0, tzinfo=timezone.utc)
    audio_start = datetime(2026, 11, 3, 5, 0, 30, tzinfo=timezone.utc)  # 운행 30초 뒤 마이크 켬
    assert session_ms(session_start, audio_start, 1.25) == 31_250


def test_session_ms_never_negative():
    session_start = datetime(2026, 11, 3, 5, 0, 1, tzinfo=timezone.utc)
    audio_start = datetime(2026, 11, 3, 5, 0, 0, tzinfo=timezone.utc)  # 컴퓨터 시계 차이
    assert session_ms(session_start, audio_start, 0.5) == 0


class SlowStream(FakeStream):
    def __init__(self):
        super().__init__()
        self.release = asyncio.Event()

    async def stop(self):
        await self.release.wait()  # 마지막 문장 처리에 시간이 걸리는 상황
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

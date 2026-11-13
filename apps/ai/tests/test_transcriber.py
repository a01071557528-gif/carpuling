from datetime import datetime, timezone
from types import SimpleNamespace as NS

import numpy as np

from ai.stt.transcriber import Recording, Transcriber, load_pcm, recognize, session_ms

T0 = datetime(2026, 11, 3, 5, 0, 0, tzinfo=timezone.utc)
T30 = datetime(2026, 11, 3, 5, 0, 30, tzinfo=timezone.utc)


def word(text, start, end, p=0.9):
    return NS(word=text, start=start, end=end, probability=p)


class FakeModel:
    def __init__(self, segments):
        self.segments = segments
        self.calls = []

    def transcribe(self, audio, **kwargs):
        self.calls.append(kwargs)
        return iter(self.segments), None


class Sink:
    def __init__(self):
        self.items = []

    def enqueue(self, item):
        self.items.append(item)


def test_session_ms_adds_stream_offset():
    assert session_ms(T0, T30, 1.25) == 31_250  # 운행 30초 뒤 마이크 켬


def test_session_ms_never_negative():
    assert session_ms(T30, T0, 0.5) == 0  # 컴퓨터 시계 차이


def test_load_pcm_scales_to_float(tmp_path):
    path = tmp_path / "a.pcm"
    np.array([0, 16384, -32768], dtype=np.int16).tofile(path)
    assert load_pcm(path).tolist() == [0.0, 0.5, -1.0]


def test_recognize_drops_low_probability_hallucination_words():
    model = FakeModel([
        NS(words=[word(" 포트폴리오", 1.0, 1.6), word(" 봐주세요", 1.6, 2.2)]),
        NS(words=[word(" 감사합니다", 5.0, 5.5, p=0.2)]),  # 무음에서 지어낸 문장
        NS(words=[word(" 감사합니다", 8.0, 8.5, p=0.95)]),  # 실제로 말한 것
    ])
    out = recognize(model, np.zeros(10, dtype=np.float32), "ko")
    assert [(u.text, u.start, u.end) for u in out] == [("포트폴리오 봐주세요", 1.0, 2.2), ("감사합니다", 8.0, 8.5)]
    assert model.calls[0]["vad_filter"] and model.calls[0]["language"] == "ko"


async def test_run_sends_lines_in_session_time_and_deletes_file(tmp_path):
    path = tmp_path / "12-3-5004.pcm"
    np.zeros(16000, dtype=np.int16).tofile(path)
    sink = Sink()
    model = FakeModel([NS(words=[word(" 안녕하세요", 1.0, 2.0)])])
    await Transcriber(model, sink, "ko").run(Recording(12, 3, path, T0, T30))
    line = sink.items[0]
    assert (line.session_id, line.speaker_id, line.text) == (12, 3, "안녕하세요")
    assert (line.start_ms, line.end_ms) == (31_000, 32_000)
    assert not path.exists()


async def test_run_deletes_file_even_when_recognition_fails(tmp_path):
    path = tmp_path / "x.pcm"
    np.zeros(1600, dtype=np.int16).tofile(path)

    class Broken:
        def transcribe(self, *a, **k):
            raise RuntimeError("CUDA out of memory")

    sink = Sink()
    await Transcriber(Broken(), sink, "ko").run(Recording(12, 3, path, T0, T0))
    assert sink.items == [] and not path.exists()

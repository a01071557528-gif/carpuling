from whisperlivekit.timed_objects import ASRToken, Segment, SilentSegment

from ai.stt.segments import MAX_CHUNK_S, FinishedSegmentTracker, Utterance


def line(*words):
    """words: (start, end, text) — WhisperLiveKit 처럼 확정 단어로 한 줄을 만든다."""
    return Segment.from_tokens([ASRToken(start=s, end=e, text=t) for s, e, t in words])


def silence(start, end):
    return SilentSegment(start=start, end=end)


def test_unfinished_sentence_waits():
    tracker = FinishedSegmentTracker()
    assert tracker.update([line((0.0, 0.5, " 너"), (0.5, 1.0, " 집에"))]) == []


def test_line_followed_by_silence_is_finished():
    tracker = FinishedSegmentTracker()
    done = tracker.update([line((0.0, 0.5, " 너"), (0.5, 1.0, " 집에")), silence(1.0, 2.0)])
    assert done == [Utterance("너 집에", 0.0, 1.0)]


def test_sentence_end_inside_live_line_is_sent_right_away():
    tracker = FinishedSegmentTracker()
    lines = [line((0.0, 1.0, " 여보세요?"), (1.2, 1.6, " 너"), (1.6, 2.0, " 집에"))]
    assert tracker.update(lines) == [Utterance("여보세요?", 0.0, 1.0)]


def test_each_sentence_is_its_own_utterance():
    tracker = FinishedSegmentTracker()
    lines = [line((0.0, 1.0, " 여보세요?"), (1.2, 2.0, " 고양이 봐."), (2.1, 2.5, " 어"))]
    assert tracker.update(lines) == [Utterance("여보세요?", 0.0, 1.0), Utterance("고양이 봐.", 1.2, 2.0)]


def test_same_words_are_sent_only_once():
    tracker = FinishedSegmentTracker()
    first = [line((0.0, 1.0, " 여보세요?"), (1.2, 1.6, " 너"))]
    tracker.update(first)
    grown = [line((0.0, 1.0, " 여보세요?"), (1.2, 1.6, " 너"), (1.6, 2.0, " 뭐하냐?"))]
    assert tracker.update(grown) == [Utterance("너 뭐하냐?", 1.2, 2.0)]


def test_long_talk_without_punctuation_is_cut():
    tracker = FinishedSegmentTracker()
    words = [(i * 1.0, i * 1.0 + 0.9, f" 말{i}") for i in range(int(MAX_CHUNK_S) + 2)]
    done = tracker.update([line(*words)])
    assert len(done) == 1
    assert done[0].start == 0.0
    assert done[0].end - done[0].start >= MAX_CHUNK_S


def test_flush_sends_the_rest():
    tracker = FinishedSegmentTracker()
    lines = [line((0.0, 1.0, " 여보세요?"), (1.2, 1.6, " 너"), (1.6, 2.0, " 집에"))]
    tracker.update(lines)
    assert tracker.flush(lines) == [Utterance("너 집에", 1.2, 2.0)]


def test_blank_words_are_skipped():
    tracker = FinishedSegmentTracker()
    assert tracker.update([line((0.0, 0.5, "  ")), silence(0.5, 1.0)]) == []

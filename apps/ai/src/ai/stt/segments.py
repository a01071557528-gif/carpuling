"""WhisperLiveKit 결과에서 "끝난 발화"만 골라내기

WhisperLiveKit은 결과를 낼 때마다 지금까지 확정된 단어 전체(lines)를 다시 보낸다.
긴 무음이 있어야 줄을 나누므로, 쉬지 않고 이어 말하면 한 줄이 계속 길어진다.
그래서 확정 단어를 아래 경계에서 잘라 한 번씩만 꺼낸다.
  - 문장부호(. ? !)로 끝나는 단어
  - 무음(VAD) 또는 다음 줄이 이어지는 곳
  - 문장부호 없이 MAX_CHUNK_S 초 넘게 이어지면 거기까지
"""

from dataclasses import dataclass

SENTENCE_ENDS = (".", "?", "!")
MAX_CHUNK_S = 8.0


@dataclass(frozen=True)
class Utterance:
    text: str
    start: float  # 스트림 시작 기준 초
    end: float


class FinishedSegmentTracker:
    def __init__(self) -> None:
        self._cursor = -1.0  # 여기(초)까지 끝난 단어는 이미 보냄

    def update(self, lines) -> list[Utterance]:
        return self._take(lines, final=False)

    def flush(self, lines) -> list[Utterance]:
        """스트림이 끝났을 때: 남은 단어를 모두 보낸다."""
        return self._take(lines, final=True)

    def _take(self, lines, final: bool) -> list[Utterance]:
        tokens, boundaries = self._pending_tokens(lines)
        if final and tokens:
            boundaries.add(len(tokens) - 1)

        done, group = [], []
        for i, token in enumerate(tokens):
            group.append(token)
            if i in boundaries:
                self._emit(group, done)
                group = []
        if group and group[-1].end - group[0].start >= MAX_CHUNK_S:
            self._emit(group, done)
        return done

    def _pending_tokens(self, lines):
        tokens, boundaries = [], set()
        for i, line in enumerate(lines):
            if line.is_silence():
                if tokens:
                    boundaries.add(len(tokens) - 1)
                continue
            for token in line.tokens or []:
                if token.end <= self._cursor:
                    continue
                tokens.append(token)
                if token.text.strip().endswith(SENTENCE_ENDS):
                    boundaries.add(len(tokens) - 1)
            if i < len(lines) - 1 and tokens:
                boundaries.add(len(tokens) - 1)
        return tokens, boundaries

    def _emit(self, group, done: list[Utterance]) -> None:
        self._cursor = group[-1].end
        text = "".join(t.text for t in group).strip()
        if text:
            done.append(Utterance(text, group[0].start, group[-1].end))

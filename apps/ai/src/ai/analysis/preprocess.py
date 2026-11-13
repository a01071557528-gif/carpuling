"""대화록 전처리 (규칙 기반, LLM 안 씀 — LLM 으로 다듬으면 내용이 바뀜)

- 군말("어", "음") 제거, 2글자 이하 발화 제외
- 같은 화자의 연속 발화는 턴 하나로 합침
- 멘티 질문 찾기 (④ 질문 구체성은 질문마다 판정)
"""

import re
from dataclasses import dataclass

from ai.schemas import TranscriptLine

FILLERS = re.compile(r"(?<!\S)(어+|음+|으음|아+|그+|저기|뭐랄까)[,.]?(?=\s|$)")
MIN_CHARS = 3  # 2글자 이하("네", "아") 는 버림
QUESTION_ENDINGS = re.compile(r"(\?|까요|나요|가요|을까|를까|는지요|은지요)\s*$")


@dataclass(frozen=True)
class Turn:
    speaker_id: int
    role: str  # MENTOR | MENTEE
    text: str


def clean(text: str) -> str:
    text = FILLERS.sub("", text)
    return re.sub(r"\s+", " ", text).strip()


def to_turns(lines: list[TranscriptLine]) -> list[Turn]:
    """시간순으로 정렬하고, 군말을 지우고, 같은 사람의 연속 발화를 합친다."""
    turns: list[Turn] = []
    for line in sorted(lines, key=lambda x: x.start_ms):
        text = clean(line.text)
        if len(text) < MIN_CHARS:
            continue
        if turns and turns[-1].speaker_id == line.speaker_id:
            turns[-1] = Turn(line.speaker_id, line.role, f"{turns[-1].text} {text}")
        else:
            turns.append(Turn(line.speaker_id, line.role, text))
    return turns


def mentee_turns(turns: list[Turn], mentee_id: int) -> list[Turn]:
    return [t for t in turns if t.speaker_id == mentee_id]


def split_sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.?!])\s+", text) if s.strip()]


def find_questions(turns: list[Turn], mentee_id: int) -> list[str]:
    """멘티 발화 중 질문 문장. 물음표가 없어도 의문형 어미로 끝나면 질문으로 본다."""
    questions = []
    for turn in mentee_turns(turns, mentee_id):
        for sentence in split_sentences(turn.text):
            if QUESTION_ENDINGS.search(sentence):
                questions.append(sentence)
    return questions


def render(turns: list[Turn], mentee_id: int, *, with_mentor: bool) -> str:
    """판정기에 넣을 대화 텍스트. 멘토 줄은 with_mentor 일 때만 넣는다."""
    out = []
    for t in turns:
        if t.speaker_id == mentee_id:
            out.append(f"MENTEE: {t.text}")
        elif with_mentor:
            out.append(f"MENTOR: {t.text}")
    return "\n".join(out)

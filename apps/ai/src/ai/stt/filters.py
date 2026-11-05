"""STT 환각(hallucination) 필터

Whisper는 말이 막 시작된 짧은 구간이나 무음에서 "감사합니다" 같은 문장을 지어내는 경우가 있다.
실측(2026-10-02): 환각 단어의 확률은 0.15~0.32, 실제 단어는 대부분 0.8 이상.
확률만으로 거르면 실제 단어(예: "너" 0.27)도 지워지므로,
"알려진 환각 문구" + "낮은 확률" 두 조건을 모두 만족할 때만 버린다.
"""

HALLUCINATION_PHRASES = (
    "감사합니다",
    "고맙습니다",
    "시청해주셔서",
    "구독",
    "좋아요",
    "수고하셨습니다",
)
LOW_PROBABILITY = 0.5


def is_hallucination(text: str, probability: float | None) -> bool:
    if probability is None or probability >= LOW_PROBABILITY:
        return False
    return any(phrase in text for phrase in HALLUCINATION_PHRASES)

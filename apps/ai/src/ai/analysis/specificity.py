"""발화 구체도 채점: 항목마다 따로 판정 요청 → 체크 확률 → 단계 → 점수 (설계 06 2·3절)

판정(예/아니오)만 판정기가 하고, 단계 · N/A · 점수는 전부 이 파일의 코드가 계산한다.
"""

import asyncio
from dataclasses import dataclass, field

from ai.analysis.judge import Judge, Verdict
from ai.analysis.preprocess import Turn, find_questions, mentee_turns, render
from ai.analysis.rubric import COMMON_RULES, ITEMS, RUBRIC_VERSION, Item

YES = 0.5  # 확률이 이 이상이면 체크 참
UNCERTAIN_BAND = 0.15  # |확률 − 0.5| 가 이보다 작으면 "애매한 판정"으로 센다
MIN_MENTEE_TURNS = 3  # 멘티 턴이 이보다 적으면 채점 불가 (판정 요청 안 함)
MAX_PARALLEL = 8


@dataclass
class ItemResult:
    key: str
    weight: float
    level: float | None  # 0~4, None = N/A
    checks: dict[str, float] = field(default_factory=dict)  # 체크 키 → 확률 (④는 질문별 평균)


@dataclass
class SpecificityResult:
    score: float  # 0~100
    scorable: bool
    items: list[ItemResult]
    uncertain: int  # 애매한 판정 개수
    rubric_version: str = RUBRIC_VERSION
    judge_model: str = ""  # 실제로 답한 모델. 한 세션에서 여러 모델이 답하면 '+' 로 이음


def level_of(probs: dict[str, float]) -> int:
    return sum(p >= YES for p in probs.values())


def count_uncertain(probs: dict[str, float]) -> int:
    return sum(abs(p - YES) < UNCERTAIN_BAND for p in probs.values())


def total_score(items: list[ItemResult]) -> float:
    """구체도 = Σ(단계/4 × 배점) ÷ (N/A 아닌 항목 배점 합) × 100"""
    scored = [i for i in items if i.level is not None]
    denom = sum(i.weight for i in scored)
    if denom == 0:
        return 0.0
    return round(sum(i.level / 4 * i.weight for i in scored) / denom * 100, 1)


async def score_specificity(turns: list[Turn], mentee_id: int, judge: Judge) -> SpecificityResult:
    if len(mentee_turns(turns, mentee_id)) < MIN_MENTEE_TURNS:
        return SpecificityResult(0.0, False, [], 0, judge_model=judge.model)

    gate = asyncio.Semaphore(MAX_PARALLEL)
    mentee_text = render(turns, mentee_id, with_mentor=False)

    answered: set[str] = set()

    async def ask(state: str, item: Item) -> dict[str, float]:
        async with gate:
            verdict: Verdict = await judge.judge(state, {c.key: c.instruction for c in item.checks}, COMMON_RULES)
        answered.add(verdict.model)
        return verdict.probs

    async def run_item(item: Item) -> tuple[ItemResult, int]:
        if item.per_question:
            questions = find_questions(turns, mentee_id)
            if not questions:
                return ItemResult(item.key, item.weight, None), 0  # 질문 0개 → N/A
            states = [f"{mentee_text}\n\nQUESTION TO JUDGE: {q}" for q in questions]
            per_q = await asyncio.gather(*(ask(s, item) for s in states))
            level = sum(level_of(p) for p in per_q) / len(per_q)
            avg = {c.key: sum(p[c.key] for p in per_q) / len(per_q) for c in item.checks}
            return ItemResult(item.key, item.weight, level, avg), sum(count_uncertain(p) for p in per_q)
        state = render(turns, mentee_id, with_mentor=item.needs_mentor_context)
        probs = await ask(state, item)
        return ItemResult(item.key, item.weight, level_of(probs), probs), count_uncertain(probs)

    results = await asyncio.gather(*(run_item(item) for item in ITEMS))
    items = [r for r, _ in results]
    return SpecificityResult(
        score=total_score(items),
        scorable=True,
        items=items,
        uncertain=sum(u for _, u in results),
        judge_model="+".join(sorted(answered)) or judge.model,
    )

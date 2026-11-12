"""발화 구체도 루브릭: 항목 5개 × 체크 4개 (설계 06 v2 → v2.1)

v2.1 변경: 체크 판정기를 Jev(예/아니오 + 확률)로 바꾸고, 체크 문장은 영어로 쓴다.
멘티 발화는 한국어 원문 그대로 넣는다 (번역하면 구체도 자체가 바뀔 수 있음).
체크 문장 · 배점을 바꾸면 RUBRIC_VERSION 을 올린다 → 버전이 다른 세션끼리는 성장 비교를 하지 않는다.
"""

from dataclasses import dataclass

RUBRIC_VERSION = "2.1"

# 모든 판정 요청에 붙는 공통 규칙 (설계 2절 공통 규칙)
COMMON_RULES = (
    "The state is a Korean 1:1 career-mentoring conversation transcribed by speech-to-text, so it may contain "
    "small transcription errors. Judge only what the MENTEE says. MENTOR lines are context only: if the mentor "
    "says something and the mentee merely agrees (e.g. '네', '맞아요'), it does not count for the mentee. "
    "Polite or hedging endings such as '~것 같아요' or '~하는 편이에요' do not make a statement less specific. "
    "Masked tokens such as [이름], [회사], [연락처] count as the specific name they replaced."
)


@dataclass(frozen=True)
class Check:
    key: str  # 예: "1a"
    label: str  # 사람이 읽는 한국어 설명 (로그 · 리포트용)
    instruction: str  # Jev 에 보내는 영어 판정 문장 (참이면 yes)


@dataclass(frozen=True)
class Item:
    key: str  # 예: "situation"
    label: str
    weight: float
    checks: tuple[Check, ...]
    per_question: bool = False  # True 면 질문마다 판정해서 평균 (④)
    needs_mentor_context: bool = False  # True 면 멘토 발화도 함께 넣음 (⑤)


ITEMS: tuple[Item, ...] = (
    Item("situation", "① 현재 상황", 25, (
        Check("1a", "자신의 현재 위치(학년·전공·경력·직무)를 말한다",
              "The mentee states their own current position, such as school year, major, career stage, or job."),
        Check("1b", "직접 겪은 경험·프로젝트·사건을 하나 이상 특정한다",
              "The mentee names at least one specific experience, project, or event they personally went through."),
        Check("1c", "숫자·기간·규모를 포함한다",
              "The mentee's description of their situation includes a number, duration, or scale."),
        Check("1d", "도구·기술·회사·기관 이름을 포함한다",
              "The mentee's description of their situation names a tool, technology, company, or organization."),
    )),
    Item("goal", "② 목표", 20, (
        Check("2a", "원하는 결과·직무를 특정한다",
              "The mentee states a specific outcome or job role they want."),
        Check("2b", "대상 분야·회사·조건을 특정한다",
              "The mentee names a target field, company, or condition for their goal."),
        Check("2c", "기한·시점을 말한다",
              "The mentee states a deadline or point in time for their goal."),
        Check("2d", "달성 여부를 확인할 기준을 말한다",
              "The mentee states a measurable criterion for knowing whether the goal is achieved."),
    )),
    Item("attempt", "③ 시도와 막힌 점", 20, (
        Check("3a", "이미 해 본 행동을 말한다",
              "The mentee describes an action they have already tried."),
        Check("3b", "그 행동의 결과를 말한다",
              "The mentee describes the result of an action they tried."),
        Check("3c", "막힌 지점을 특정한다",
              "The mentee pinpoints a specific point where they got stuck."),
        Check("3d", "막힌 이유에 대한 자신의 추측·근거를 말한다",
              "The mentee offers their own guess or evidence about why they got stuck."),
    )),
    Item("question", "④ 질문 구체성", 25, (
        Check("4a", "무엇에 대한 질문인지 대상이 특정된다",
              "The question clearly identifies what it is about."),
        Check("4b", "질문에 자신의 맥락이 들어 있다",
              "The question includes the mentee's own context or circumstances."),
        Check("4c", "선택지·조건·비교 대상을 제시한다",
              "The question offers options, conditions, or something to compare against."),
        Check("4d", "멘토가 되묻지 않고 바로 답할 수 있는 형태다",
              "The mentor could answer the question directly without asking a clarifying question first."),
    ), per_question=True),
    Item("follow_up", "⑤ 후속 반응", 10, (
        Check("5a", "멘토의 제안·설명을 자기 말로 다시 언급한다",
              "The mentee restates the mentor's suggestion or explanation in their own words."),
        Check("5b", "구체적인 다음 행동을 말한다",
              "The mentee states a concrete next action they will take."),
        Check("5c", "그 행동의 시점·기한을 말한다",
              "The mentee states when or by what deadline they will take that action."),
        Check("5d", "적용을 위한 확인 질문을 한다",
              "The mentee asks a follow-up question to check how to apply the mentor's advice."),
    ), needs_mentor_context=True),
)

TOTAL_WEIGHT = sum(item.weight for item in ITEMS)

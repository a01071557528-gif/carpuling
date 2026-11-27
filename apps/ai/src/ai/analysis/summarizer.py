"""요약 · 핵심 포인트 · 체크리스트 생성 (로컬 LLM — 대화록이 밖으로 나가지 않음)

MidmSummarizer : KT Mi:dm 2.0 Mini (MIT 라이선스, bf16 약 4.6GB GPU). 같은 입력엔 같은 출력이 나오게 greedy 생성.
FakeSummarizer : 테스트용.
"""

import asyncio
import json
import logging
import re
from dataclasses import dataclass
from typing import Protocol

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """너는 1:1 취업 멘토링 대화를 정리하는 도우미다.
대화록은 음성 인식 결과라서 오타가 있을 수 있다. 대화에 나온 내용만 쓰고, 없는 사실을 지어내지 마라.
반드시 아래 JSON 형식 하나만 출력하라. 다른 말은 쓰지 마라.
{"summary": "멘티 기준 대화 요약 2~3문장", "keyPoints": ["멘토가 준 핵심 조언", ...3~5개], "shortTermChecklist": ["1주일 안에 끝낼 수 있는 구체적 행동", ...2~4개], "longTermChecklist": ["1주일 뒤에도 꾸준히 이어 갈 장기 행동", ...1~3개]}
shortTermChecklist 는 멘티가 1주일 안에 반드시 해낼 수 있는 작고 구체적인 행동이다. (예: "관심 기업 3곳 채용공고 정리하기")
longTermChecklist 는 1주일 안에 끝나지 않고 몇 주에 걸쳐 이어 갈 행동이다. (예: "매주 알고리즘 문제 5개씩 풀기")
두 목록에 같은 내용을 겹쳐 쓰지 마라. 모든 항목은 "~하기" 로 끝나는 실행 가능한 한 문장으로 쓴다."""

MAX_NEW_TOKENS = 700
MAX_INPUT_CHARS = 24_000  # 아주 긴 세션은 앞뒤를 남기고 가운데를 줄인다 (모델 문맥 32K 토큰 안쪽)


class SummaryError(Exception):
    pass


@dataclass(frozen=True)
class Summary:
    summary: str
    key_points: list[str]
    short_term: list[str]  # 1주일 안 · 필수
    long_term: list[str]  # 1주일 이후 · 선택 (가산점)


class Summarizer(Protocol):
    model: str

    async def summarize(self, conversation: str, destination: str) -> Summary: ...


def build_user_prompt(conversation: str, destination: str) -> str:
    if len(conversation) > MAX_INPUT_CHARS:
        half = MAX_INPUT_CHARS // 2
        conversation = f"{conversation[:half]}\n...(중략)...\n{conversation[-half:]}"
    return f"멘티의 목적지(이번 멘토링의 목표): {destination}\n\n[대화록]\n{conversation}"


def _clip(items, n_min=3, n_max=5) -> list[str]:
    items = [str(x).strip() for x in items if str(x).strip()]
    if len(items) < n_min:
        raise SummaryError(f"항목이 {len(items)}개뿐 (최소 {n_min})")
    return items[:n_max]


def parse_summary(raw: str) -> Summary:
    """모델 출력에서 JSON 을 꺼내 검사한다. ```json 코드블록이나 앞뒤 잡담이 있어도 처리."""
    match = re.search(r"\{.*\}", raw, re.DOTALL)
    if not match:
        raise SummaryError("JSON 이 없음")
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError as err:
        raise SummaryError(f"JSON 형식 오류: {err}") from err
    summary = str(data.get("summary", "")).strip()
    if not summary:
        raise SummaryError("summary 가 비어 있음")
    # 예전 형식("checklist" 하나)으로 답하면 전부 단기로 본다
    short_raw = data.get("shortTermChecklist", data.get("checklist", []))
    return Summary(
        summary,
        _clip(data.get("keyPoints", [])),
        _clip(short_raw, n_min=2, n_max=4),
        _clip(data.get("longTermChecklist", []), n_min=0, n_max=3),
    )


class MidmSummarizer:
    def __init__(self, model_id: str, device: str = "cuda") -> None:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self.model = model_id
        self._torch = torch
        self._tokenizer = AutoTokenizer.from_pretrained(model_id)
        self._llm = AutoModelForCausalLM.from_pretrained(model_id, dtype=torch.bfloat16, device_map=device)
        self._llm.eval()
        self._lock = asyncio.Lock()  # GPU 하나라 한 번에 하나씩

    def _generate(self, user_prompt: str) -> str:
        messages = [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": user_prompt}]
        inputs = self._tokenizer.apply_chat_template(
            messages, add_generation_prompt=True, return_tensors="pt", return_dict=True,
        ).to(self._llm.device)
        with self._torch.inference_mode():
            out = self._llm.generate(
                **inputs, max_new_tokens=MAX_NEW_TOKENS, do_sample=False,
                temperature=None, top_p=None, top_k=None,
            )
        return self._tokenizer.decode(out[0, inputs["input_ids"].shape[1]:], skip_special_tokens=True)

    async def summarize(self, conversation: str, destination: str) -> Summary:
        prompt = build_user_prompt(conversation, destination)
        last_error: Exception | None = None
        for attempt in range(2):  # 형식이 깨지면 한 번 더 (greedy 라 같은 결과면 바로 실패)
            async with self._lock:
                raw = await asyncio.to_thread(self._generate, prompt if attempt == 0 else prompt + "\n\nJSON 만 출력하라.")
            try:
                return parse_summary(raw)
            except SummaryError as err:
                logger.warning("요약 출력 형식 오류 (%s): %s", err, raw[:300])
                last_error = err
        raise SummaryError(f"요약 생성 실패: {last_error}")


class FakeSummarizer:
    model = "fake-summarizer"

    async def summarize(self, conversation: str, destination: str) -> Summary:
        return Summary(
            f"[가짜 요약] 목적지 '{destination}' 기준 대화 요약",
            ["핵심 포인트 1", "핵심 포인트 2", "핵심 포인트 3"],
            ["단기 항목 1 하기", "단기 항목 2 하기", "단기 항목 3 하기"],
            ["장기 항목 1 하기", "장기 항목 2 하기"],
        )

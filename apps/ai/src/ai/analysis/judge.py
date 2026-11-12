"""체크 판정기: 대화 텍스트 + 체크 문장들 → 체크마다 "예일 확률" (0~1)

JevJudge  : TypeSafe Jev (POST /v1/systemone, noul 질문). 공식 문서 https://docs.typesafe.ai/api
FakeJudge : 테스트 · API 키 없을 때. 정해 둔 확률을 돌려준다.
"""

import asyncio
import logging
from typing import Protocol

import httpx

logger = logging.getLogger(__name__)

JEV_URL = "https://api.typesafe.ai/v1/systemone"
RETRY_STATUS = {429, 529}  # 요청 한도 초과 · 과부하 → 잠시 뒤 다시


class JudgeError(Exception):
    pass


class Judge(Protocol):
    model: str

    async def judge(self, state: str, checks: dict[str, str], rules: str) -> dict[str, float]:
        """checks = {체크 키: 영어 판정 문장} → {체크 키: 예일 확률}"""
        ...


class JevJudge:
    def __init__(self, http: httpx.AsyncClient, api_key: str, model: str, retry_delays=(1, 2, 4)) -> None:
        self._http = http
        self._headers = {"Authorization": f"Bearer {api_key}"}
        self.model = model  # 버전 고정 (예: jev-1.14.0). 실제로 답한 버전은 응답의 model 로 확인
        self._retry_delays = retry_delays

    async def judge(self, state: str, checks: dict[str, str], rules: str) -> dict[str, float]:
        body = {
            "model": self.model,
            "state": state,
            "questions": {
                key: {"type": "noul", "instructions": f"{rules}\n\nYes if: {sentence}"}
                for key, sentence in checks.items()
            },
        }
        for attempt in range(len(self._retry_delays) + 1):
            try:
                res = await self._http.post(JEV_URL, json=body, headers=self._headers)
            except httpx.HTTPError as err:
                if attempt == len(self._retry_delays):
                    raise JudgeError(f"Jev 연결 실패: {err}") from err
            else:
                if res.is_success:
                    data = res.json()
                    if data.get("model") != self.model:
                        logger.warning("Jev 가 요청과 다른 모델로 답함: %s", data.get("model"))
                    return {key: float(data["answers"][key]["noul"]) for key in checks}
                if res.status_code not in RETRY_STATUS or attempt == len(self._retry_delays):
                    raise JudgeError(f"Jev 오류 {res.status_code}: {res.text[:300]}")
            await asyncio.sleep(self._retry_delays[attempt])
        raise JudgeError("unreachable")


class FakeJudge:
    """모든 체크에 같은 확률(default)을 주되, overrides 로 체크별 값을 정할 수 있다."""

    model = "fake-judge"

    def __init__(self, default: float = 0.0, overrides: dict[str, float] | None = None) -> None:
        self.default = default
        self.overrides = overrides or {}
        self.calls: list[tuple[str, dict[str, str]]] = []

    async def judge(self, state: str, checks: dict[str, str], rules: str) -> dict[str, float]:
        self.calls.append((state, checks))
        return {key: self.overrides.get(key, self.default) for key in checks}

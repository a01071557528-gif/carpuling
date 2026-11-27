"""백엔드와 주고받는 JSON 모양 (apps/api/src/infra/ai-client/ai-client.types.ts 와 같아야 함)

파이썬 코드에서는 snake_case(speaker_id), JSON 에서는 camelCase(speakerId)로 자동 변환된다.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ───────── STT 스트림 (화상 통화 소리 → AI) ─────────

class RtpParams(CamelModel):
    codec: Literal["opus"]
    clock_rate: int
    channels: int
    payload_type: int
    ssrc: int


class OpenSttStreamRequest(CamelModel):
    session_id: int
    speaker_id: int
    role: Literal["MENTOR", "MENTEE"]
    session_started_at: datetime  # 대화록 startMs · endMs 의 기준 시각
    rtp: RtpParams


class OpenSttStreamResponse(CamelModel):
    stream_id: str
    ip: str
    port: int


# ───────── 사후 분석 ─────────

class TranscriptLine(CamelModel):
    speaker_id: int
    role: Literal["MENTOR", "MENTEE"]
    text: str
    start_ms: int
    end_ms: int


class AnalyzeParticipantRequest(CamelModel):
    session_id: int
    participant_id: int
    mentee_id: int
    destination: str
    readiness_level: int
    transcript: list[TranscriptLine]


class SpecificityItemOut(CamelModel):
    key: str  # situation | goal | attempt | question | follow_up
    level: float | None  # 0~4 (질문은 질문별 평균이라 소수), None = N/A
    weight: float


class AnalyzeParticipantResponse(CamelModel):
    summary: str
    key_points: list[str] = Field(min_length=3, max_length=5)
    # 체크리스트를 기간으로 나눔 (팀 결정 2026-11-27)
    #   단기: 1주일 안에 끝낼 필수 항목 → 이행률 기본 점수
    #   장기: 1주일 뒤에도 이어 갈 선택 항목 → 해낸 만큼 가산점 (안 해도 감점 없음)
    short_term_checklist: list[str] = Field(min_length=2, max_length=4)
    long_term_checklist: list[str] = Field(default_factory=list, max_length=3)
    specificity_score: float | None = Field(default=None, ge=0, le=100)  # None = 채점 불가 (멘티 3턴 미만)
    # 두 세션의 버전이 다르면 백엔드가 성장 비교를 하지 않는다 (채점 불가여도 채워 보냄)
    rubric_version: str
    judge_model: str
    specificity_items: list[SpecificityItemOut] = []  # 점수의 이유 (영수증 · 운행리포트 표시). 채점 불가면 []
    uncertain_count: int = 0  # 확률이 0.35~0.65 인 애매한 판정 수

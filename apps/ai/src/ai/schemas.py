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


class AnalyzeParticipantResponse(CamelModel):
    summary: str
    key_points: list[str] = Field(min_length=3, max_length=5)
    checklist: list[str] = Field(min_length=3, max_length=5)
    specificity_score: float = Field(ge=0, le=100)

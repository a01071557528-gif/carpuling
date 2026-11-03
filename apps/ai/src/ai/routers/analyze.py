"""POST /v1/analyze/participant — 하차 10초 뒤 백엔드가 멘티 한 명마다 부른다.

지금은 가짜 응답(모양만 맞춤). 2단계에서 PrivacyGuard · 요약 · 체크리스트 · 구체도로 바꾼다.
"""

from fastapi import APIRouter, Depends

from ai.auth import verify_internal_key
from ai.schemas import AnalyzeParticipantRequest, AnalyzeParticipantResponse

router = APIRouter(prefix="/v1/analyze", tags=["analyze"], dependencies=[Depends(verify_internal_key)])


@router.post("/participant", response_model=AnalyzeParticipantResponse)
async def analyze_participant(body: AnalyzeParticipantRequest):
    mentee_lines = [line for line in body.transcript if line.speaker_id == body.mentee_id]
    return AnalyzeParticipantResponse(
        summary=f'[AI 가짜 응답] 목적지 "{body.destination}" 기준 요약 (발화 {len(body.transcript)}건, 멘티 {len(mentee_lines)}건)',
        key_points=["핵심 포인트 1", "핵심 포인트 2", "핵심 포인트 3"],
        checklist=["실행 항목 1", "실행 항목 2", "실행 항목 3"],
        specificity_score=50.0,
    )

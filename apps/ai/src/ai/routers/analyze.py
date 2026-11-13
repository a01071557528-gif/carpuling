"""POST /v1/analyze/participant — 인식 완료 알림을 받은 백엔드가 멘티 한 명마다 부른다.

요약 · 핵심 포인트 · 체크리스트(로컬 Mi:dm) + 발화 구체도(Jev 체크 판정)를 돌려준다.
실패하면 503 → 백엔드(BullMQ)가 잠시 뒤 다시 부른다.
"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request

from ai.analysis.graph import Analyzer
from ai.analysis.judge import JudgeError
from ai.analysis.summarizer import SummaryError
from ai.auth import verify_internal_key
from ai.schemas import AnalyzeParticipantRequest, AnalyzeParticipantResponse

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/v1/analyze", tags=["analyze"], dependencies=[Depends(verify_internal_key)])


def get_analyzer(request: Request) -> Analyzer:
    return request.app.state.analyzer


@router.post("/participant", response_model=AnalyzeParticipantResponse)
async def analyze_participant(body: AnalyzeParticipantRequest, analyzer: Analyzer = Depends(get_analyzer)):
    try:
        return await analyzer.analyze(body)
    except (JudgeError, SummaryError) as err:
        logger.error("분석 실패: 세션 %s 멘티 %s: %s", body.session_id, body.mentee_id, err)
        raise HTTPException(status_code=503, detail="분석에 실패했습니다. 잠시 뒤 다시 시도해 주세요.") from err

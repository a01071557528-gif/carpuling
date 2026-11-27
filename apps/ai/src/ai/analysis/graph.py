"""분석 흐름 (LangGraph)

  전처리 + PrivacyGuard ─┬─> 요약 · 핵심 포인트 · 체크리스트 (로컬 Mi:dm)
                          └─> 발화 구체도 (Jev 체크 판정 → 코드로 점수)
  두 갈래는 동시에 돈다.
"""

import logging
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from ai.analysis.judge import Judge
from ai.analysis.preprocess import Turn, to_turns
from ai.analysis.privacy import mask
from ai.analysis.specificity import SpecificityResult, score_specificity
from ai.analysis.summarizer import Summarizer, Summary
from ai.schemas import AnalyzeParticipantRequest, AnalyzeParticipantResponse, SpecificityItemOut, TranscriptLine

logger = logging.getLogger(__name__)


class AnalysisState(TypedDict, total=False):
    request: AnalyzeParticipantRequest
    turns: list[Turn]
    summary: Summary
    specificity: SpecificityResult


def conversation_text(turns: list[Turn], mentee_id: int) -> str:
    return "\n".join(f"{'멘티' if t.speaker_id == mentee_id else '멘토'}: {t.text}" for t in turns)


def build_graph(summarizer: Summarizer, judge: Judge):
    def prepare(state: AnalysisState) -> AnalysisState:
        req = state["request"]
        masked = [TranscriptLine.model_validate({**line.model_dump(), "text": mask(line.text)}) for line in req.transcript]
        return {"turns": to_turns(masked)}

    async def summarize(state: AnalysisState) -> AnalysisState:
        req = state["request"]
        return {"summary": await summarizer.summarize(conversation_text(state["turns"], req.mentee_id), req.destination)}

    async def specificity(state: AnalysisState) -> AnalysisState:
        return {"specificity": await score_specificity(state["turns"], state["request"].mentee_id, judge)}

    graph = StateGraph(AnalysisState)
    graph.add_node("prepare", prepare)
    graph.add_node("summarize", summarize)
    graph.add_node("specificity", specificity)
    graph.add_edge(START, "prepare")
    graph.add_edge("prepare", "summarize")
    graph.add_edge("prepare", "specificity")
    graph.add_edge("summarize", END)
    graph.add_edge("specificity", END)
    return graph.compile()


class Analyzer:
    def __init__(self, summarizer: Summarizer, judge: Judge) -> None:
        self._graph = build_graph(summarizer, judge)

    async def analyze(self, req: AnalyzeParticipantRequest) -> AnalyzeParticipantResponse:
        out = await self._graph.ainvoke({"request": req})
        summary: Summary = out["summary"]
        spec: SpecificityResult = out["specificity"]
        logger.info(
            "분석 완료: 세션 %s 멘티 %s 구체도 %.1f (채점 가능 %s, 애매 %d, 루브릭 %s, 판정기 %s) 항목 %s",
            req.session_id, req.mentee_id, spec.score, spec.scorable, spec.uncertain, spec.rubric_version,
            spec.judge_model, {i.key: i.level for i in spec.items},
        )
        return AnalyzeParticipantResponse(
            summary=summary.summary,
            key_points=summary.key_points,
            short_term_checklist=summary.short_term,
            long_term_checklist=summary.long_term,
            # 채점 불가를 0점으로 보내면 백엔드가 진짜 0점과 구분하지 못해 성장 계산이 틀어진다
            specificity_score=spec.score if spec.scorable else None,
            rubric_version=spec.rubric_version,
            judge_model=spec.judge_model,
            specificity_items=[SpecificityItemOut(key=i.key, level=i.level, weight=i.weight) for i in spec.items],
            uncertain_count=spec.uncertain,
        )

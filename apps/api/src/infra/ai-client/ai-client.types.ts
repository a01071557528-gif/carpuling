/**
 * 백엔드 → AI 서비스(FastAPI) 요청/응답 스펙.
 * AI 담당과 이 파일 내용(= docs/api-contract.md)을 먼저 합의하세요.
 */
export interface TranscriptLine {
  speakerId: number;
  role: 'MENTOR' | 'MENTEE';
  text: string;
  startMs: number;
  endMs: number;
}

export interface AnalyzeParticipantRequest {
  sessionId: number;
  participantId: number;
  /** 이 멘티의 발화만 구체도 채점 대상 */
  menteeId: number;
  /** 목적지 = 요약 · 체크리스트 생성 기준 */
  destination: string;
  readinessLevel: number;
  /** 복호화된 전체 대화록 (AI 쪽 PrivacyGuard 가 마스킹) */
  transcript: TranscriptLine[];
}

export interface AnalyzeParticipantResponse {
  summary: string;
  /** 3 ~ 5개 */
  keyPoints: string[];
  /** 3 ~ 5개 */
  checklist: string[];
  /** 멘티 발화 구체도 0 ~ 100 */
  specificityScore: number;
}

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
  /** 1주일 안에 할 단기(필수) 항목 2 ~ 4개 */
  shortTermChecklist?: string[];
  /** 1주일 이후에도 이어 갈 장기(선택) 항목 0 ~ 3개 — 해내면 가산점 */
  longTermChecklist?: string[];
  /** 예전 형식 (단기 · 장기 구분 없음). 이걸로 오면 전부 단기로 처리 */
  checklist?: string[];
  /** 멘티 발화 구체도 0 ~ 100 (null = 채점 불가: 멘티 발화가 너무 적음) */
  specificityScore: number | null;
  /** 구체도 채점 기준 버전 — 다르면 성장 비교를 하지 않음 */
  rubricVersion?: string;
  /** 실제로 채점한 모델 */
  judgeModel?: string;
  /** 항목별 레벨 (점수의 이유) */
  specificityItems?: { key: string; level: number | null; weight: number }[];
  /** 확률이 애매(0.35~0.65)했던 판정 수 */
  uncertainCount?: number;
}

// ───────── STT 분기 (화상 통화 오디오 → AI) ─────────
// 포트 하나 = 목소리 하나. AI 는 이 포트로 오는 소리를 speakerId 의 발화로 처리합니다.

/** POST {AI_BASE_URL}/v1/stt/streams — "이 사람 목소리를 받을 문(UDP 포트)을 열어 줘" */
export interface OpenSttStreamRequest {
  sessionId: number;
  /** 이 포트로 오는 소리의 주인 (users.user_id) */
  speakerId: number;
  role: 'MENTOR' | 'MENTEE';
  /** 대화록 startMs · endMs 기준 = 운행 시작 시각 (ISO 문자열) */
  sessionStartedAt: string;
  /** AI 가 SDP 를 만들어 RTP 를 받는 데 필요한 값 */
  rtp: {
    codec: 'opus';
    clockRate: number;
    channels: number;
    payloadType: number;
    ssrc: number;
  };
}

/** 201 — AI 가 열어 둔 포트. 백엔드는 여기로 RTP(opus) 를 보냅니다. */
export interface OpenSttStreamResponse {
  streamId: string;
  ip: string;
  port: number;
}
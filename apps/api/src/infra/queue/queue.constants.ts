/** BullMQ 큐 · 작업 이름 (설계서 1-2 "Job Workers: BullMQ (요약·알림·정산)") */
export const Queues = {
  /** AI 사후 분석: 요약 · 체크리스트 · 구체도 */
  AI: 'ai',
  /** 예약 알림: 설문 리마인드(24h), 실행 체크리스트 알림(7일간 하루 1번) */
  NOTIFICATION: 'notification',
} as const;

export const Jobs = {
  SUMMARIZE_SESSION: 'summarize-session',
  SURVEY_REMIND: 'survey-remind',
  CHECKLIST_REMIND: 'checklist-remind',
  CHECKLIST_FINALIZE: 'checklist-finalize',
} as const;

/**
 * 작업 ID 규칙 — 같은 ID 의 작업은 BullMQ 가 한 번만 등록하므로 중복 발송이 막힙니다. (설계서 1-9)
 * BullMQ 는 커스텀 ID 에 ':' 를 허용하지 않으므로 '-' 를 사용합니다.
 */
export const jobId = {
  summarize: (sessionId: number) => `summarize-${sessionId}`,
  surveyRemind: (participantId: number) => `survey-remind-${participantId}`,
  /** 실행 체크리스트 하루 1번 알림 (day = 0 ~ 6) */
  checklistDaily: (receiptId: number, day: number) => `checklist-daily-${receiptId}-${day}`,
  /** 설문 제출로 영수증이 열린 순간 보내는 알림 */
  checklistUnlocked: (receiptId: number) => `checklist-unlocked-${receiptId}`,
  checklistFinalize: (receiptId: number) => `checklist-finalize-${receiptId}`,
};

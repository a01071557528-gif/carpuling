/**
 * 모듈 간 도메인 이벤트 (@nestjs/event-emitter)
 *
 * 모듈끼리 서로의 Service 를 직접 부르면 순환 의존이 생기기 쉬워서,
 * "무슨 일이 일어났다"만 발행하고 관심 있는 모듈이 각자 구독합니다.
 *
 *   session.ended ──┬─> MeterService.settle()          (요금 확정)
 *                   ├─> ReceiptService (요약 작업 예약 — 인식 완료가 안 올 때 대비)  (FR-09, 10)
 *                   ├─> ReminderScheduler (설문 리마인드)
 *                   ├─> EngagementService.flush()
 *                   └─> RoomGateway (세션방 정리)
 *   transcripts.completed ──> ReceiptService (요약 작업 바로 시작)  ← AI 가 하차 후 녹음 인식을 끝냈을 때
 *   receipt.created ──> ReminderScheduler (실행 체크리스트: 7일간 하루 1번 알림)   (FR-13)
 *   specificity.scored > QualityService.applyGrowth()   (성장 판단)
 *   survey.submitted ─┬> ReceiptService.unlock()        (FR-11)
 *                     └> QualityService.calcSession()   (FR-12)
 *   checklist.submitted > QualityService.applyChecklist() (FR-14) ← 항목을 누를 때마다 발행 (즉시 반영)
 */

/*이벤트 이름 목록 */
export const DomainEvent = {
  //코드에서 부르는 이름 : 실제로 방송되는 글자
  //다른 파일에서 @OnEvent(DomainEvent.SessionStarted) 형태로 쓰인다.
  SessionStarted: 'session.started',
  SessionEnded: 'session.ended',
  TranscriptsCompleted: 'transcripts.completed',
  ReceiptCreated: 'receipt.created',
  SpecificityScored: 'specificity.scored',
  SurveySubmitted: 'survey.submitted',
  ChecklistSubmitted: 'checklist.submitted',
  ChecklistExpired: 'checklist.expired',
} as const;


/*이벤트마다 실어 보내는 데이터 모양*/
//운행
export interface SessionStartedEvent {
  sessionId: number;
  startedAt: Date;
}

//하차
export interface SessionEndedEvent {  
  sessionId: number;
  mentorId: number;
  participantIds: number[];
  endedAt: Date;
}

//하차 후 녹음 인식 완료 (AI → POST /internal/transcripts/complete)
export interface TranscriptsCompletedEvent {
  sessionId: number;
}

//영수증 생성
export interface ReceiptCreatedEvent {
  receiptId: number;
  participantId: number;
  menteeId: number;
  /** 체크리스트가 열린 시각 (= 영수증 발급). 여기서부터 7일 */
  checkDueAt: Date;
}

//구체도 체점
export interface SpecificityScoredEvent {
  participantId: number;
}

//설문 제출
export interface SurveySubmittedEvent {
  participantId: number;
  sessionId: number;
}

//체크리스트 항목 체크 (누를 때마다)
export interface ChecklistSubmittedEvent {
  receiptId: number;
  sessionId: number;
}

/** 체크리스트 7일 기한 만료 (한 번도 체크 안 했으면 평균으로 최종 확정) */
export interface ChecklistExpiredEvent {
  receiptId: number;
}

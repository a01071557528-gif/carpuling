/**
 * 모듈 간 도메인 이벤트 (@nestjs/event-emitter)
 *
 * 모듈끼리 서로의 Service 를 직접 부르면 순환 의존이 생기기 쉬워서,
 * "무슨 일이 일어났다"만 발행하고 관심 있는 모듈이 각자 구독합니다.
 *
 *   session.ended ──┬─> MeterService.settle()          (요금 확정)
 *                   ├─> ReceiptService (요약 작업 등록)  (FR-09, 10)
 *                   ├─> ReminderScheduler (설문 리마인드)
 *                   ├─> EngagementService.flush()
 *                   └─> RoomGateway (세션방 정리)
 *   receipt.created ──> ReminderScheduler (D+14 알림)   (FR-13)
 *   specificity.scored > QualityService.applyGrowth()   (성장 판단)
 *   survey.submitted ─┬> ReceiptService.unlock()        (FR-11)
 *                     └> QualityService.calcSession()   (FR-12)
 *   checklist.submitted > QualityService.applyChecklist() (FR-14)
 */
export const DomainEvent = {
  SessionStarted: 'session.started',
  SessionEnded: 'session.ended',
  ReceiptCreated: 'receipt.created',
  SpecificityScored: 'specificity.scored',
  SurveySubmitted: 'survey.submitted',
  ChecklistSubmitted: 'checklist.submitted',
} as const;

export interface SessionStartedEvent {
  sessionId: number;
  startedAt: Date;
}

export interface SessionEndedEvent {
  sessionId: number;
  mentorId: number;
  participantIds: number[];
  endedAt: Date;
}

export interface ReceiptCreatedEvent {
  receiptId: number;
  participantId: number;
  menteeId: number;
  checkDueAt: Date;
}

export interface SpecificityScoredEvent {
  participantId: number;
}

export interface SurveySubmittedEvent {
  participantId: number;
  sessionId: number;
}

export interface ChecklistSubmittedEvent {
  receiptId: number;
  sessionId: number;
}

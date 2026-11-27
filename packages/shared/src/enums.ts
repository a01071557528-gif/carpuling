/** 백엔드 · 프론트가 함께 쓰는 상태값 (DB 설계서 3-2 ~ 3-7 기준) */

export const UserRole = { MENTOR: 'MENTOR', MENTEE: 'MENTEE' } as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

/** 1:1 = 개인 택시, 1:N = 합승 택시 */
export const SessionType = { ONE_ON_ONE: 'ONE_ON_ONE', GROUP: 'GROUP' } as const;
export type SessionType = (typeof SessionType)[keyof typeof SessionType];

/** 배차 대기 → 운행 중 → 하차 */
export const SessionStatus = { WAITING: 'WAITING', LIVE: 'LIVE', ENDED: 'ENDED' } as const;
export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];

/** 설문 전 LOCKED → 설문 제출 시 ISSUED → 체크리스트 항목을 모두 해내면 CLOSED */
export const ReceiptStatus = { LOCKED: 'LOCKED', ISSUED: 'ISSUED', CLOSED: 'CLOSED' } as const;
export type ReceiptStatus = (typeof ReceiptStatus)[keyof typeof ReceiptStatus];

/** 이행률이 반영되기 전 PROVISIONAL → 모든 영수증 이행 체크 후 FINAL */
export const QualityReportStatus = { PROVISIONAL: 'PROVISIONAL', FINAL: 'FINAL' } as const;
export type QualityReportStatus = (typeof QualityReportStatus)[keyof typeof QualityReportStatus];

/** 체크리스트 기간 — 단기(1주일 안 · 필수) / 장기(1주일 이후 · 선택, 해내면 가산점) */
export const ChecklistTerm = { SHORT: 'SHORT', LONG: 'LONG' } as const;
export type ChecklistTerm = (typeof ChecklistTerm)[keyof typeof ChecklistTerm];

export const NotificationType = {
  /** 예전 방식(D+14 이행 체크) — 이미 쌓인 알림 표시용으로만 남겨 둠 */
  CHECKLIST_D14: 'CHECKLIST_D14',
  /** 영수증 발급 후 7일 동안 하루 1번: 실행 체크리스트 알림 */
  CHECKLIST_DAILY: 'CHECKLIST_DAILY',
  SURVEY_REMIND: 'SURVEY_REMIND',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const NotificationStatus = { PENDING: 'PENDING', SENT: 'SENT', FAILED: 'FAILED' } as const;
export type NotificationStatus = (typeof NotificationStatus)[keyof typeof NotificationStatus];

/** 준비도 5단계 (S-03 슬라이더) */
export const READINESS_LABELS: Record<number, string> = {
  1: '이제 시작',
  2: '기초 다지는 중',
  3: '준비 중',
  4: '거의 준비됨',
  5: '경쟁력 갖춤',
};

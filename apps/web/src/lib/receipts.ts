import type { ChecklistTerm, ReceiptStatus } from "@carpuling/shared";
import { api } from "./api";

/** 영수증 생성 전(AI 요약 중)에는 백엔드가 PENDING 을 돌려줌 — shared ReceiptStatus 에는 없는 값 */
export type ReceiptViewStatus = ReceiptStatus | "PENDING";

export interface ChecklistItemView {
  itemId: number;
  seq: number;
  content: string;
  /** SHORT = 1주일 안 · 필수, LONG = 1주일 이후 · 선택(해내면 가산점). 예전 영수증에는 없을 수 있음 → SHORT */
  term?: ChecklistTerm;
  isDone: boolean;
  doneAt: string | null;
}

/** GET /participants/:id/receipt · GET /receipts/mine 응답 한 건 */
export interface ReceiptView {
  participantId: number;
  sessionId: number;
  title: string;
  mentorName: string | null;
  startedAt: string | null;
  endedAt: string | null;
  /** 내가 탄 시간(분) — 중간 탑승이면 탄 시점부터 */
  durationMin: number | null;
  /** 내 미터기 시작 = max(운행 시작, 내 탑승) */
  rideStartedAt?: string | null;
  /** 운행 중에 탔는지 (1:N 합승 중간 탑승) */
  midRide?: boolean;
  destination: string;
  /** 탈 때 결제한 기본요금 (가짜 결제). 예전 탑승은 null */
  paidBaseFee?: number | null;
  paidAt?: string | null;
  /** 하차 후 정산한 연장 요금 = totalFee − paidBaseFee */
  extraFee?: number | null;
  /** DB numeric 이라 문자열로 올 수 있음 */
  totalFee: number | string | null;
  status: ReceiptViewStatus;
  // ── 아래는 영수증이 만들어진 뒤(PENDING 이 아닐 때)만 ──
  receiptId?: number;
  /** 체크리스트가 열린 시각 (= 영수증 발급) */
  checkDueAt?: string;
  /** 체크 마감 시각 (열린 뒤 7일) */
  checkCloseAt?: string;
  /** 마지막으로 체크한 시각 (null = 아직 한 번도 안 함) */
  checkedAt?: string | null;
  issuedAt?: string | null;
  /** LOCKED 면 null */
  summary?: string | null;
  keyPoints?: string[] | null;
  itemCount?: number;
  items?: ChecklistItemView[] | null;
}

export interface SurveyInput {
  qSatisfaction: number;
  qGoal: number;
  qClarity: number;
  qRecommend: number;
  comment?: string;
}

export interface TranscriptLine {
  speakerId: number;
  role: "MENTOR" | "MENTEE";
  text: string;
  startMs: number;
  endMs: number;
}

/** S-06 · S-07 · S-08 탑승 기준 영수증 */
export function getReceipt(token: string, participantId: number) {
  return api<ReceiptView>(`/participants/${participantId}/receipt`, { token });
}

/** S-06 하차 설문 제출 → 영수증 잠금 해제 (이미 냈으면 409) */
export function submitSurvey(token: string, participantId: number, input: SurveyInput) {
  return api<unknown>(`/participants/${participantId}/survey`, {
    method: "POST",
    token,
    body: JSON.stringify(input),
  });
}

export interface CheckItemResult {
  receiptId: number;
  status: ReceiptStatus;
  short: { done: number; total: number };
  long: { done: number; total: number };
  items: ChecklistItemView[];
}

/** S-08 체크리스트 항목 하나 체크 / 해제 — 누르는 즉시 저장 · 멘토 품질지수에 바로 반영 (마감 뒤면 400) */
export function checkItem(token: string, receiptId: number, itemId: number, isDone: boolean) {
  return api<CheckItemResult>(`/receipts/${receiptId}/items/${itemId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ isDone }),
  });
}

/** 항목의 기간 (예전 영수증은 term 이 없어서 단기로 봄) */
export const termOf = (i: ChecklistItemView): ChecklistTerm => i.term ?? "SHORT";

/** S-08 여러 항목 한 번에 체크 (마감 뒤면 400) */
export function submitChecklist(token: string, receiptId: number, items: { itemId: number; isDone: boolean }[]) {
  return api<CheckItemResult>(`/receipts/${receiptId}/checklist`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ items }),
  });
}

/** S-07 ⑤ 전체 대화록 */
export function getTranscript(token: string, sessionId: number) {
  return api<TranscriptLine[]>(`/sessions/${sessionId}/transcript`, { token });
}

// ── 화면 표시용 헬퍼 ──

const DAY_MS = 24 * 60 * 60 * 1000;

/** 14 → "2주", 3 → "3일" */
export function periodLabel(days: number) {
  if (days >= 7 && days % 7 === 0) return `${days / 7}주`;
  return `${days}일`;
}

export function daysBetween(from: string | Date, to: string | Date) {
  return Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / DAY_MS));
}

/** "2026.10.14" */
export function dotDate(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

/** "10/28" */
export function shortDate(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
export const circled = (i: number) => CIRCLED[i] ?? `${i + 1}.`;

export const won = (n: number) => n.toLocaleString("ko-KR");

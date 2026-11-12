import { api } from "./api";
import type { Session } from "./sessions";

/** GET /sessions/mine (멘티) 한 줄 = 탑승 기록 + 세션 */
export interface MyRide {
  id: number;
  sessionId: number;
  destination: string;
  readinessLevel: number;
  joinedAt: string;
  totalFee: number | string | null;
  session: Session;
}

/** 멘토: 내가 만든 세션방 목록 (최신순) */
export function getMySessions(token: string) {
  return api<Session[]>("/sessions/mine", { token });
}

/** 멘티: 내가 탄 운행 목록 (최신순). 멘토 계정이면 ?as=rider 로 손님 탑승 기록을 요청 */
export async function getMyRides(token: string, asRider = false) {
  const rows = await api<unknown[]>(`/sessions/mine${asRider ? "?as=rider" : ""}`, { token });
  // 백엔드가 as=rider 를 모르면 멘토 세션 목록이 오므로 탑승 기록(session 필드)만 남김
  return rows.filter((r): r is MyRide => typeof r === "object" && r !== null && "session" in r);
}

/** "2026.11.12 15:03" */
export function dateTime(iso: string | null | undefined) {
  if (!iso) return "-";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 시작 ~ 종료 분 */
export function minutesBetween(from: string | null, to: string | null) {
  if (!from || !to) return null;
  return Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));
}

export const displayCode = (code: string) => (code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code);

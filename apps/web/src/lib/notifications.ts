import type { NotificationType } from "@carpuling/shared";
import { api } from "./api";

/** GET /notifications 한 건 — 발송된 알림만 최신순 */
export interface NotificationView {
  id: number;
  type: NotificationType;
  refId: number | null;
  title: string;
  body: string;
  /** 누르면 갈 화면 (예: 실행 체크리스트 → /participants/{탑승 ID}/checklist). 없으면 null */
  link: string | null;
  scheduledAt: string;
  sentAt: string | null;
}

export function getNotifications(token: string) {
  return api<NotificationView[]>("/notifications", { token });
}

// ── 안 읽은 알림 표시 — 마지막으로 알림함을 연 시각을 브라우저에 기억 ──

const SEEN_KEY = "carpuling.notifications.seenAt";

export function loadSeenAt(): number {
  try {
    return Number(localStorage.getItem(SEEN_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

export function saveSeenAt(at: number) {
  try {
    localStorage.setItem(SEEN_KEY, String(at));
  } catch {
    // 저장이 막힌 브라우저(시크릿 모드 등)면 그냥 넘어감
  }
}

/** "방금 전" · "3시간 전" · "2일 전" */
export function timeAgo(iso: string | null | undefined) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  return `${Math.floor(hour / 24)}일 전`;
}

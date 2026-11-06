import type { ChatMessagePayload } from "@carpuling/shared";
import { api } from "./api";

/**
 * 1:N 채팅 기록 (GET /sessions/:id/chat) — 재접속 · 중간 탑승 시 이전 대화
 * 백엔드는 엔티티를 그대로 돌려줘서 이름(senderName)이 없고 id 가 문자열(bigint)일 수 있음 → 여기서 맞춤
 */
interface ChatRow {
  id: number | string;
  sessionId: number | string;
  senderId: number | string;
  sender?: { name?: string } | null;
  content: string;
  isQuestion: boolean;
  sentAt: string;
}

export async function getChatHistory(token: string, sessionId: number): Promise<ChatMessagePayload[]> {
  const rows = await api<ChatRow[]>(`/sessions/${sessionId}/chat`, { token });
  return rows.map((r) => ({
    messageId: Number(r.id),
    sessionId: Number(r.sessionId),
    senderId: Number(r.senderId),
    senderName: r.sender?.name ?? `회원 ${r.senderId}`,
    content: r.content,
    isQuestion: r.isQuestion,
    sentAt: r.sentAt,
  }));
}

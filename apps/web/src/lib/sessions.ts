import type { SessionStatus, SessionType } from "@carpuling/shared";
import { api } from "./api";

export interface Session {
  id: number;
  mentorId: number;
  type: SessionType;
  title: string;
  inviteCode: string;
  status: SessionStatus;
  baseMinutes: number;
  baseFee: number;
  extraFeePer10min: number;
  maxParticipants: number;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

export interface SessionParticipant {
  participantId: number;
  menteeId: number;
  name: string;
  destination: string;
  readinessLevel: number;
}

export interface CreateSessionInput {
  type: SessionType;
  title: string;
  baseFee: number;
  baseMinutes?: number;
  extraFeePer10min?: number;
  /** GROUP 일 때만 (2 ~ 50) */
  maxParticipants?: number;
}

/** S-02 배차 요청 — 응답의 inviteLink 는 "/ride/{code}" 형태의 상대 경로 */
export function createSession(token: string, input: CreateSessionInput) {
  return api<Session & { inviteLink: string }>("/sessions", {
    method: "POST",
    token,
    body: JSON.stringify(input),
  });
}

/** 대기실: 탑승한 멘티 목록 포함 */
export function getSession(token: string, id: number) {
  return api<Session & { participants: SessionParticipant[] }>(`/sessions/${id}`, { token });
}

/** WAITING → LIVE (미터기 시작) */
export function startSession(token: string, id: number) {
  return api<Session>(`/sessions/${id}/start`, { method: "PATCH", token });
}

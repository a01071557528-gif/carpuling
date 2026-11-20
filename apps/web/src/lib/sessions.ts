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
  /** true 공개(목록 노출) · false 비공개(호출 코드로만) */
  isPublic: boolean;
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
  /** 탑승 시각 — 운행 중에 탔으면 내 미터기는 이때부터 */
  joinedAt: string;
}

export interface CreateSessionInput {
  type: SessionType;
  title: string;
  baseFee: number;
  baseMinutes?: number;
  extraFeePer10min?: number;
  /** GROUP 일 때만 (2 ~ 50) */
  maxParticipants?: number;
  /** 공개(목록 노출) · 비공개(호출 코드로만). 안 보내면 비공개 */
  isPublic?: boolean;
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

/** S-04 하차: LIVE → ENDED (1:1 은 멘토 · 멘티 모두, 1:N 은 멘토만) */
export function endSession(token: string, id: number) {
  return api<Session>(`/sessions/${id}/end`, { method: "PATCH", token });
}

/** S-03 호출 코드로 택시 정보 조회 */
export interface InviteSession extends Session {
  mentor: {
    userId: number;
    name: string;
    company: string | null;
    jobTitle: string | null;
    careerYears: number | null;
    /** DB numeric 이라 문자열로 올 수 있음 */
    cumulativeQi: number | string;
  };
  currentParticipants: number;
}

export function getSessionByCode(token: string, code: string) {
  return api<InviteSession>(`/sessions/invite/${encodeURIComponent(code)}`, { token });
}

export interface JoinSessionInput {
  /** 목적지(멘토링 목표) 10자 이상 */
  destination: string;
  /** 준비도 1 ~ 5 (READINESS_LABELS) */
  readinessLevel: number;
}

/** GET /sessions/public — 지금 탈 수 있는 공개 택시 (멘토 품질지수 높은 순) */
export interface PublicSession extends InviteSession {
  /** 운행 중이면 지금까지 지난 초, 대기 중이면 null */
  elapsedSec: number | null;
}

export function listPublicSessions(token: string) {
  return api<PublicSession[]>("/sessions/public", { token });
}

export interface JoinResult {
  /** participantId */
  id: number;
  sessionId: number;
  /** 가짜 결제 — 실제 결제 없음 */
  payment: { baseFee: number; paidAt: string; status: "PAID" };
  /** 운행 중에 탔는지 (1:N 합승 중간 탑승) */
  midRide: boolean;
  /** 내 미터기 시작 시각. 대기 중 탑승이면 null (운행 시작 시각부터) */
  meterStartedAt: string | null;
}

/** S-03 탑승 — 응답 id 가 participantId (설문 · 영수증에 사용) */
export function joinSession(token: string, sessionId: number, input: JoinSessionInput) {
  return api<JoinResult>(`/sessions/${sessionId}/participants`, {
    method: "POST",
    token,
    body: JSON.stringify(input),
  });
}

const participantKey = (sessionId: number) => `carpuling.participant.${sessionId}`;

export function saveParticipantId(sessionId: number, participantId: number) {
  try {
    localStorage.setItem(participantKey(sessionId), String(participantId));
  } catch {}
}

export function loadParticipantId(sessionId: number): number | null {
  try {
    const raw = localStorage.getItem(participantKey(sessionId));
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

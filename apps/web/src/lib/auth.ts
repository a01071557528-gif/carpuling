import type { UserRole } from "@carpuling/shared";
import { api } from "./api";

export interface AuthUser {
  userId: number;
  email: string;
  name: string;
  role: UserRole;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

const KEY = "carpuling.auth";

export function login(email: string, password: string) {
  return api<LoginResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function saveAuth(auth: LoginResponse) {
  try {
    localStorage.setItem(KEY, JSON.stringify(auth));
  } catch {
    // 시크릿 모드 등 저장소를 쓸 수 없는 환경 — 이번 탭에서만 로그인 유지
  }
}

export function loadAuth(): LoginResponse | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LoginResponse) : null;
  } catch {
    return null;
  }
}

export function clearAuth() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/** 로그인 후 역할별 홈 (멘토 → 배차 관리, 멘티 → 내 영수증) */
export const homeOf = (role: UserRole) => (role === "MENTOR" ? "/mentor" : "/mentee");

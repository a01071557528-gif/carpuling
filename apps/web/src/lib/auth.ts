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

export interface MentorProfileInput {
  company?: string;
  jobTitle?: string;
  careerYears?: number;
}

export interface SignupInput {
  email: string;
  password: string;
  name: string;
  role: UserRole;
  /** role 이 MENTOR 일 때만 보냄 */
  mentorProfile?: MentorProfileInput;
}

/** POST /auth/signup — 가입과 동시에 로그인 응답(토큰)을 돌려줌 */
export function signup(input: SignupInput) {
  return api<LoginResponse>("/auth/signup", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** POST /auth/kakao 응답 — 가입된 카카오 사용자면 바로 토큰, 처음이면 가입용 토큰 */
export type KakaoLoginResult =
  | ({ status: "LOGGED_IN" } & LoginResponse)
  | {
      status: "NEEDS_SIGNUP";
      /** 10분 안에 /auth/kakao/signup 으로 보내야 함 */
      signupToken: string;
      profile: { nickname: string | null; email: string | null };
    };

export function kakaoLogin(code: string) {
  return api<KakaoLoginResult>("/auth/kakao", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export interface KakaoSignupInput {
  signupToken: string;
  name: string;
  role: UserRole;
  mentorProfile?: MentorProfileInput;
}

export function kakaoSignup(input: KakaoSignupInput) {
  return api<LoginResponse>("/auth/kakao/signup", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** 로그인 · 가입 후 돌아갈 경로 (?next=/ride/K7F29Q). 외부 주소로 튕기지 않도록 내부 경로만 허용 */
export function safeNextPath(next: string | null | undefined) {
  return next?.startsWith("/") && !next.startsWith("//") ? next : null;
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

/** 로그인 후 이동할 홈 (멘토 · 멘티 공용, 역할에 따라 화면 내용만 달라짐) */
export const HOME_PATH = "/home";

import type { UserRole } from "@carpuling/shared";
import { safeNextPath } from "./auth";

/**
 * 카카오 로그인 (REST API 방식)
 *   ① 버튼 → kauth.kakao.com 인가 페이지로 이동 (startKakaoLogin)
 *   ② 카카오가 /auth/kakao/callback?code=…&state=… 로 돌려보냄
 *   ③ 콜백 화면이 code 를 백엔드 POST /auth/kakao 로 전달 → 백엔드가 카카오 토큰 · 사용자 정보 처리
 * REST API 키는 인가 주소에 그대로 보이는 값이라 프론트에 둬도 됩니다. (Client Secret 은 백엔드에만)
 */

const REST_API_KEY = process.env.NEXT_PUBLIC_KAKAO_REST_API_KEY ?? "";
const STATE_KEY = "carpuling.kakao";

/** 백엔드 .env 의 KAKAO_REDIRECT_URI 와 카카오 콘솔에 등록한 값과 글자까지 같아야 함 */
export function kakaoRedirectUri() {
  return process.env.NEXT_PUBLIC_KAKAO_REDIRECT_URI ?? `${window.location.origin}/auth/kakao/callback`;
}

export const isKakaoConfigured = () => REST_API_KEY !== "";

interface PendingKakao {
  state: string;
  /** 로그인 화면에서 고른 역할 — 처음 가입할 때 기본 선택값 */
  role: UserRole;
  next: string | null;
}

export function startKakaoLogin(opts: { role: UserRole; next: string | null }) {
  // state: 다른 사이트가 만든 code 로 로그인되는 것을 막는 1회용 값 (CSRF 방지)
  const state = crypto.randomUUID();
  const pending: PendingKakao = { state, role: opts.role, next: opts.next };
  try {
    sessionStorage.setItem(STATE_KEY, JSON.stringify(pending));
  } catch {
    // 저장소를 못 쓰면 state 검사를 할 수 없음 → 콜백에서 오류로 안내됨
  }
  const params = new URLSearchParams({
    response_type: "code",
    client_id: REST_API_KEY,
    redirect_uri: kakaoRedirectUri(),
    state,
  });
  window.location.href = `https://kauth.kakao.com/oauth/authorize?${params}`;
}

/** 콜백에서 한 번만 꺼내 쓰고 지움. state 가 다르면 null */
export function takePendingKakao(state: string | null): Omit<PendingKakao, "state"> | null {
  try {
    const raw = sessionStorage.getItem(STATE_KEY);
    sessionStorage.removeItem(STATE_KEY);
    if (!raw || !state) return null;
    const p = JSON.parse(raw) as PendingKakao;
    if (p.state !== state) return null;
    return { role: p.role, next: safeNextPath(p.next) };
  } catch {
    return null;
  }
}

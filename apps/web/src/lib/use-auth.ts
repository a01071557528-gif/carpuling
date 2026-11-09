"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { ApiError } from "./api";
import { clearAuth, loadAuth, type LoginResponse } from "./auth";

// loadAuth() 는 매번 새 객체를 만들어서, 토큰이 같으면 같은 객체를 돌려주도록 캐시
let cached: { token: string | null; value: LoginResponse | null } | null = null;
function readAuth() {
  const a = loadAuth();
  const token = a?.accessToken ?? null;
  if (!cached || cached.token !== token) cached = { token, value: a };
  return cached.value;
}
const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

/**
 * 로그인이 필요한 화면용. 토큰이 없거나 API 가 401 을 주면 로그인 화면으로 (?next= 로 복귀)
 * TODO: /auth/refresh 재시도는 lib/api.ts 에서 공통 처리 예정
 */
export function useRequireAuth() {
  const router = useRouter();
  const pathname = usePathname();
  // 서버 렌더링 중엔 undefined(모름), 브라우저에선 로그인 정보 또는 null
  const stored = useSyncExternalStore<LoginResponse | null | undefined>(subscribe, readAuth, () => undefined);
  const auth = stored ?? null;

  const toLogin = useCallback(() => {
    router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [router, pathname]);

  useEffect(() => {
    if (stored === null) toLogin();
  }, [stored, toLogin]);

  /** catch 에서 호출: 401 이면 로그인으로 보내고 true */
  const handleAuthError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        clearAuth();
        toLogin();
        return true;
      }
      return false;
    },
    [toLogin],
  );

  return { auth, handleAuthError };
}

export const errorText = (err: unknown, fallback = "잠시 후 다시 시도해 주세요.") =>
  err instanceof Error && err.message ? err.message : fallback;

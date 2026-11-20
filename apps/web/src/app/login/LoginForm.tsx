"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { UserRole } from "@carpuling/shared";
import { HOME_PATH, login, safeNextPath, saveAuth } from "@/lib/auth";
import { isKakaoConfigured, startKakaoLogin } from "@/lib/kakao";

const ROLE_OPTIONS = [
  { value: UserRole.MENTOR, emoji: "🚕", label: "멘토", sub: "택시기사" },
  { value: UserRole.MENTEE, emoji: "🙋", label: "멘티", sub: "손님" },
] as const;

const inputClass =
  "h-12 w-full rounded-xl border border-line bg-white px-4 text-[15px] outline-none transition placeholder:text-ink-muted/70 focus:border-ink";

/** 로그인 후 돌아갈 경로 (?next=/ride/K7F29Q). 외부 주소로 튕기지 않도록 내부 경로만 허용 */
function nextPath() {
  return safeNextPath(new URLSearchParams(window.location.search).get("next"));
}

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>(UserRole.MENTEE);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // 회원가입으로 넘어가도 ?next= 를 유지 (호출 코드 링크 → 가입 → 바로 탑승 화면)
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => setNext(nextPath()), []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email || !password) return setError("이메일과 비밀번호를 입력해 주세요.");
    setError(null);
    setSubmitting(true);
    try {
      const auth = await login(email, password);
      // 역할은 계정에 저장돼 있음 — 고른 역할과 다르면 잘못 들어온 것으로 보고 안내
      if (auth.user.role !== role) {
        const actual = auth.user.role === UserRole.MENTOR ? "멘토" : "멘티";
        setError(`${actual} 계정입니다. 이용 역할을 '${actual}'로 선택해 주세요.`);
        return;
      }
      saveAuth(auth);
      router.replace(nextPath() ?? HOME_PATH);
    } catch (err) {
      setError(err instanceof Error ? err.message : "로그인에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-8" noValidate>
      {/* ① 이메일 · 비밀번호 */}
      <label htmlFor="email" className="block text-[13px] font-bold text-ink-muted">
        이메일
      </label>
      <input
        id="email"
        type="email"
        autoComplete="email"
        required
        placeholder="mentee@sejong.ac.kr"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={`${inputClass} mt-2`}
      />

      <label htmlFor="password" className="mt-5 block text-[13px] font-bold text-ink-muted">
        비밀번호
      </label>
      <input
        id="password"
        type="password"
        autoComplete="current-password"
        required
        placeholder="8자 이상"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={`${inputClass} mt-2`}
      />

      {/* ② 이용 역할 */}
      <fieldset className="mt-7">
        <legend className="text-[13px] font-bold text-ink-muted">이용 역할</legend>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {ROLE_OPTIONS.map((o) => {
            const selected = role === o.value;
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={selected}
                onClick={() => setRole(o.value)}
                className={`flex h-[88px] flex-col items-center justify-center rounded-xl border-2 transition ${
                  selected ? "border-ink bg-taxi-soft" : "border-line bg-white hover:border-ink/40"
                }`}
              >
                <span className="text-base font-bold">
                  {o.emoji} {o.label}
                </span>
                <span className="mt-0.5 text-sm text-ink-muted">{o.sub}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-600">
          {error}
        </p>
      )}

      {/* ③ 로그인 */}
      <button
        type="submit"
        disabled={submitting}
        className="mt-5 h-[52px] w-full rounded-xl bg-ink text-[15px] font-bold text-taxi transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "로그인 중…" : "로그인"}
      </button>

      {/* ④ 카카오 로그인 · 회원가입 */}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() =>
            isKakaoConfigured()
              ? startKakaoLogin({ role, next })
              : setError("카카오 로그인이 설정되지 않았습니다. (NEXT_PUBLIC_KAKAO_REST_API_KEY)")
          }
          className="h-12 rounded-xl bg-[#FEE500] text-[15px] font-bold text-black/85 transition hover:brightness-95"
        >
          카카오 로그인
        </button>
        <Link
          href={`/signup?role=${role}${next ? `&next=${encodeURIComponent(next)}` : ""}`}
          className="flex h-12 items-center justify-center rounded-xl bg-surface text-[15px] font-bold transition hover:bg-[#e4e4e4]"
        >
          회원가입
        </Link>
      </div>
    </form>
  );
}

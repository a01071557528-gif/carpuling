"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { UserRole } from "@carpuling/shared";
import { HOME_PATH, kakaoLogin, kakaoSignup, saveAuth, type KakaoSignupInput } from "@/lib/auth";
import { takePendingKakao } from "@/lib/kakao";

const ROLE_OPTIONS = [
  { value: UserRole.MENTOR, emoji: "🚕", label: "멘토", sub: "택시기사" },
  { value: UserRole.MENTEE, emoji: "🙋", label: "멘티", sub: "손님" },
] as const;

const inputClass =
  "h-12 w-full rounded-xl border border-line bg-white px-4 text-[15px] outline-none transition placeholder:text-ink-muted/70 focus:border-ink";
const labelClass = "block text-[13px] font-bold text-ink-muted";

type Phase =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "signup"; signupToken: string; email: string | null };

/** 카카오가 돌려준 ?error= 를 사용자에게 보여 줄 문장으로 */
function kakaoErrorMessage(error: string) {
  if (error === "access_denied") return "카카오 로그인을 취소했어요.";
  return "카카오 로그인 중 문제가 생겼어요. 다시 시도해 주세요.";
}

export default function KakaoCallback() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [next, setNext] = useState<string | null>(null);

  // 가입 폼
  const [role, setRole] = useState<UserRole>(UserRole.MENTEE);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [careerYears, setCareerYears] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 인가 코드는 한 번만 쓸 수 있음 → 개발 모드(StrictMode)에서 effect 가 두 번 돌아도 한 번만 보냄
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const error = params.get("error");
    const pending = takePendingKakao(params.get("state"));
    // 새로고침해도 같은 code 를 다시 보내지 않도록 주소창에서 지움
    window.history.replaceState(null, "", window.location.pathname);

    if (error) return setPhase({ kind: "error", message: kakaoErrorMessage(error) });
    if (!code || !pending) {
      return setPhase({ kind: "error", message: "로그인 요청이 만료됐어요. 로그인 화면에서 다시 시도해 주세요." });
    }
    setNext(pending.next);
    setRole(pending.role);

    kakaoLogin(code)
      .then((res) => {
        if (res.status === "LOGGED_IN") {
          const { status: _status, ...auth } = res;
          saveAuth(auth);
          router.replace(pending.next ?? HOME_PATH);
          return;
        }
        setName(res.profile.nickname?.slice(0, 30) ?? "");
        setPhase({ kind: "signup", signupToken: res.signupToken, email: res.profile.email });
      })
      .catch((err) =>
        setPhase({ kind: "error", message: err instanceof Error ? err.message : "카카오 로그인에 실패했어요." }),
      );
  }, [router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (phase.kind !== "signup") return;
    if (!name.trim()) return setFormError("이름을 입력해 주세요.");
    if (careerYears) {
      const n = Number(careerYears);
      if (!Number.isInteger(n) || n < 0 || n > 60) return setFormError("경력은 0~60년 사이 숫자로 입력해 주세요.");
    }
    setFormError(null);
    setSubmitting(true);

    const input: KakaoSignupInput = { signupToken: phase.signupToken, name: name.trim(), role };
    if (role === UserRole.MENTOR) {
      input.mentorProfile = {};
      if (company.trim()) input.mentorProfile.company = company.trim();
      if (jobTitle.trim()) input.mentorProfile.jobTitle = jobTitle.trim();
      if (careerYears) input.mentorProfile.careerYears = Number(careerYears);
    }

    try {
      const auth = await kakaoSignup(input);
      saveAuth(auth);
      router.replace(next ?? HOME_PATH);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "가입에 실패했어요.");
    } finally {
      setSubmitting(false);
    }
  }

  if (phase.kind === "loading") {
    return (
      <div className="mt-24 flex flex-col items-center text-center">
        <span className="h-10 w-10 animate-spin rounded-full border-4 border-[#FEE500] border-t-transparent" aria-hidden />
        <p className="mt-5 text-[15px] font-bold">카카오 로그인 중이에요…</p>
      </div>
    );
  }

  if (phase.kind === "error") {
    return (
      <div className="mt-16 text-center">
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">
          {phase.message}
        </p>
        <Link
          href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}
          className="mt-5 inline-flex h-12 items-center justify-center rounded-xl bg-ink px-8 text-[15px] font-bold text-taxi"
        >
          로그인 화면으로
        </Link>
      </div>
    );
  }

  // 처음 온 카카오 사용자 — 역할 · 이름 입력
  return (
    <>
      <h2 className="text-[1.7rem] font-extrabold tracking-tight">거의 다 왔어요!</h2>
      <p className="mt-2 text-[15px] text-ink-muted">
        카카오 계정 확인이 끝났어요. 카풀링에서 쓸 정보만 알려 주세요.
        {phase.email && (
          <>
            <br />
            <span className="text-ink">{phase.email}</span> 로 가입돼요.
          </>
        )}
      </p>

      <form onSubmit={onSubmit} className="mt-8" noValidate>
        <fieldset>
          <legend className={labelClass}>이용 역할</legend>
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
          <p className="mt-2 text-[13px] text-ink-muted">역할은 가입 후 바꿀 수 없어요.</p>
        </fieldset>

        <label htmlFor="name" className={`${labelClass} mt-7`}>
          이름
        </label>
        <input
          id="name"
          autoComplete="name"
          maxLength={30}
          placeholder="홍길동"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={`${inputClass} mt-2`}
        />

        {role === UserRole.MENTOR && (
          <div className="mt-7 rounded-xl bg-taxi-soft px-5 py-5">
            <p className="text-[15px] font-bold">🚕 기사님 정보</p>
            <p className="mt-1 text-[13px] text-ink-muted">손님이 택시 정보에서 보게 돼요. 나중에 입력해도 괜찮아요.</p>

            <label htmlFor="company" className={`${labelClass} mt-4`}>
              회사
            </label>
            <input
              id="company"
              autoComplete="organization"
              maxLength={50}
              placeholder="카풀링"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              className={`${inputClass} mt-2`}
            />

            <div className="mt-4 grid grid-cols-[1fr_120px] gap-3">
              <div>
                <label htmlFor="jobTitle" className={labelClass}>
                  직무
                </label>
                <input
                  id="jobTitle"
                  autoComplete="organization-title"
                  maxLength={50}
                  placeholder="백엔드 개발자"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className={`${inputClass} mt-2`}
                />
              </div>
              <div>
                <label htmlFor="careerYears" className={labelClass}>
                  경력(년)
                </label>
                <input
                  id="careerYears"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={60}
                  placeholder="3"
                  value={careerYears}
                  onChange={(e) => setCareerYears(e.target.value)}
                  className={`${inputClass} mt-2`}
                />
              </div>
            </div>
          </div>
        )}

        {formError && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-600">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="mt-5 h-[52px] w-full rounded-xl bg-ink text-[15px] font-bold text-taxi transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "가입 중…" : role === UserRole.MENTOR ? "멘토로 시작하기" : "멘티로 시작하기"}
        </button>
      </form>
    </>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { UserRole } from "@carpuling/shared";
import { HOME_PATH, safeNextPath, saveAuth, signup, type SignupInput } from "@/lib/auth";

const ROLE_OPTIONS = [
  { value: UserRole.MENTOR, emoji: "🚕", label: "멘토", sub: "택시기사" },
  { value: UserRole.MENTEE, emoji: "🙋", label: "멘티", sub: "손님" },
] as const;

const inputClass =
  "h-12 w-full rounded-xl border border-line bg-white px-4 text-[15px] outline-none transition placeholder:text-ink-muted/70 focus:border-ink";
const labelClass = "block text-[13px] font-bold text-ink-muted";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 백엔드 SignupDto 와 같은 규칙 — 서버에 보내기 전에 먼저 안내 */
function validate(f: {
  name: string;
  email: string;
  password: string;
  passwordConfirm: string;
  role: UserRole;
  company: string;
  jobTitle: string;
  careerYears: string;
}): string | null {
  if (!f.name.trim()) return "이름을 입력해 주세요.";
  if (f.name.trim().length > 30) return "이름은 30자 이하로 입력해 주세요.";
  if (!EMAIL_RE.test(f.email)) return "올바른 이메일 주소를 입력해 주세요.";
  if (f.password.length < 8) return "비밀번호는 8자 이상이어야 합니다.";
  if (f.password !== f.passwordConfirm) return "비밀번호가 서로 다릅니다.";
  if (f.role === UserRole.MENTOR) {
    if (f.company.trim().length > 50) return "회사명은 50자 이하로 입력해 주세요.";
    if (f.jobTitle.trim().length > 50) return "직무는 50자 이하로 입력해 주세요.";
    if (f.careerYears) {
      const n = Number(f.careerYears);
      if (!Number.isInteger(n) || n < 0 || n > 60) return "경력은 0~60년 사이 숫자로 입력해 주세요.";
    }
  }
  return null;
}

export default function SignupForm() {
  const router = useRouter();
  const [role, setRole] = useState<UserRole>(UserRole.MENTEE);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [careerYears, setCareerYears] = useState("");
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 로그인 화면에서 고른 역할(?role=) · 돌아갈 경로(?next=) 이어받기
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const r = params.get("role");
    if (r === UserRole.MENTOR || r === UserRole.MENTEE) setRole(r);
    setNext(safeNextPath(params.get("next")));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const invalid = validate({ name, email, password, passwordConfirm, role, company, jobTitle, careerYears });
    if (invalid) return setError(invalid);
    setError(null);
    setSubmitting(true);

    const input: SignupInput = { email: email.trim(), password, name: name.trim(), role };
    if (role === UserRole.MENTOR) {
      // 빈 값은 보내지 않음 (백엔드 Length(1, 50) 검증에 걸리지 않도록)
      input.mentorProfile = {};
      if (company.trim()) input.mentorProfile.company = company.trim();
      if (jobTitle.trim()) input.mentorProfile.jobTitle = jobTitle.trim();
      if (careerYears) input.mentorProfile.careerYears = Number(careerYears);
    }

    try {
      const auth = await signup(input);
      saveAuth(auth); // 가입 응답에 토큰이 있으므로 바로 로그인 상태
      router.replace(next ?? HOME_PATH);
    } catch (err) {
      setError(err instanceof Error ? err.message : "회원가입에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  const loginHref = `/login${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <form onSubmit={onSubmit} className="mt-8" noValidate>
      {/* ① 이용 역할 */}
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
      </fieldset>

      {/* ② 기본 정보 */}
      <label htmlFor="name" className={`${labelClass} mt-7`}>
        이름
      </label>
      <input
        id="name"
        autoComplete="name"
        required
        maxLength={30}
        placeholder="홍길동"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${inputClass} mt-2`}
      />

      <label htmlFor="email" className={`${labelClass} mt-5`}>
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

      <label htmlFor="password" className={`${labelClass} mt-5`}>
        비밀번호
      </label>
      <input
        id="password"
        type="password"
        autoComplete="new-password"
        required
        placeholder="8자 이상"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={`${inputClass} mt-2`}
      />

      <label htmlFor="passwordConfirm" className={`${labelClass} mt-5`}>
        비밀번호 확인
      </label>
      <input
        id="passwordConfirm"
        type="password"
        autoComplete="new-password"
        required
        placeholder="비밀번호를 한 번 더 입력"
        value={passwordConfirm}
        onChange={(e) => setPasswordConfirm(e.target.value)}
        className={`${inputClass} mt-2`}
      />
      {passwordConfirm && password !== passwordConfirm && (
        <p className="mt-1.5 text-[13px] text-red-600">비밀번호가 서로 다릅니다.</p>
      )}

      {/* ③ 멘토 프로필 (멘토만, 모두 선택) */}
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

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-600">
          {error}
        </p>
      )}

      {/* ④ 가입 */}
      <button
        type="submit"
        disabled={submitting}
        className="mt-5 h-[52px] w-full rounded-xl bg-ink text-[15px] font-bold text-taxi transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "가입 중…" : role === UserRole.MENTOR ? "멘토로 가입하기" : "멘티로 가입하기"}
      </button>

      <p className="mt-5 text-center text-sm text-ink-muted">
        이미 계정이 있나요?{" "}
        <Link href={loginHref} className="font-bold text-ink underline underline-offset-4">
          로그인
        </Link>
      </p>
    </form>
  );
}

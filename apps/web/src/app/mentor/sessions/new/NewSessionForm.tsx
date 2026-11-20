"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { SessionStatus, SessionType, UserRole } from "@carpuling/shared";
import { loadAuth } from "@/lib/auth";
import { createSession, getSession, type Session } from "@/lib/sessions";

const TYPE_OPTIONS = [
  { value: SessionType.ONE_ON_ONE, label: "1:1 멘토링", sub: "개인 택시 · 화상 + AI 영수증" },
  { value: SessionType.GROUP, label: "1:N 라이브", sub: "합승 택시 · 화상 + 채팅" },
] as const;

/** 공개 여부 — 배차 요청 때 멘토가 반드시 고름 */
const VISIBILITY_OPTIONS = [
  { value: true, label: "🌐 공개", sub: "멘티 홈 '지금 탈 수 있는 택시'에 노출돼요" },
  { value: false, label: "🔒 비공개", sub: "호출 코드를 받은 사람만 탈 수 있어요" },
] as const;

const STATUS_LABEL: Record<SessionStatus, string> = {
  WAITING: "배차 대기",
  LIVE: "운행 중",
  ENDED: "하차 완료",
};

/** 대기 중 탑승 인원 갱신 주기 (소켓 연동 전 임시 폴링) */
const POLL_MS = 5000;

const inputClass =
  "h-12 w-full rounded-xl border border-line bg-white px-4 text-[15px] outline-none transition placeholder:text-ink-muted/70 focus:border-ink disabled:bg-[#fafafa] disabled:text-ink-muted";

const labelClass = "block text-[13px] font-bold text-ink-muted";

/** 토큰은 요청 시점에 읽음 (state 로 들고 있지 않음) */
const accessToken = () => loadAuth()?.accessToken ?? null;

/** "30000" → "30,000" (입력 중 숫자 외 문자 제거) */
const formatNumber = (raw: string) => {
  const digits = raw.replace(/\D/g, "");
  return digits ? Number(digits).toLocaleString("ko-KR") : "";
};
const parseNumber = (formatted: string) => Number(formatted.replace(/\D/g, ""));

/** 호출 코드 "K7F29Q" → "K7F-29Q" (표시용, 링크에는 원래 코드 사용) */
const displayCode = (code: string) => (code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code);

export default function NewSessionForm() {
  const router = useRouter();

  const [type, setType] = useState<SessionType>(SessionType.ONE_ON_ONE);
  const [title, setTitle] = useState("");
  const [baseMinutes, setBaseMinutes] = useState("40");
  const [baseFee, setBaseFee] = useState("30,000");
  const [extraFee, setExtraFee] = useState("5,000");
  const [maxParticipants, setMaxParticipants] = useState("10");
  // 공개 여부: 기본값 없이 멘토가 직접 고르게 함
  const [isPublic, setIsPublic] = useState<boolean | null>(null);
  // TODO: 백엔드에 예정 일시 필드가 생기면 함께 전송 (현재 API 미지원 — 화면 표시용)
  const [scheduledAt, setScheduledAt] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [session, setSession] = useState<(Session & { inviteLink: string }) | null>(null);
  const [joinedCount, setJoinedCount] = useState(0);

  // 멘토만 접근 가능
  useEffect(() => {
    const auth = loadAuth();
    if (!auth || auth.user.role !== UserRole.MENTOR) router.replace("/login");
  }, [router]);

  // 발급 후 대기 중이면 탑승 인원 갱신
  useEffect(() => {
    if (!session || session.status !== SessionStatus.WAITING) return;
    const timer = setInterval(async () => {
      const token = accessToken();
      if (!token) return;
      try {
        const detail = await getSession(token, session.id);
        setJoinedCount(detail.participants.length);
      } catch {
        // 일시적 실패는 다음 주기에 재시도
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [session]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const token = accessToken();
    if (!token) return router.replace("/login");
    const minutes = parseNumber(baseMinutes);
    const max = parseNumber(maxParticipants);
    if (!title.trim()) return setError("세션 제목을 입력해 주세요.");
    if (isPublic === null) return setError("공개 여부를 선택해 주세요.");
    if (minutes < 10 || minutes > 240) return setError("기본 시간은 10 ~ 240분 사이로 입력해 주세요.");
    if (!baseFee) return setError("기본 요금을 입력해 주세요.");
    if (type === SessionType.GROUP && (max < 2 || max > 50)) return setError("최대 인원은 2 ~ 50명 사이로 입력해 주세요.");

    setError(null);
    setSubmitting(true);
    try {
      const created = await createSession(token, {
        type,
        title: title.trim(),
        baseMinutes: minutes,
        baseFee: parseNumber(baseFee),
        extraFeePer10min: parseNumber(extraFee),
        isPublic,
        ...(type === SessionType.GROUP ? { maxParticipants: max } : {}),
      });
      setSession(created);
      setJoinedCount(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "호출 코드를 만들지 못했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  const issued = session !== null;

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1fr_minmax(0,0.8fr)] lg:gap-10">
      {/* 왼쪽: 운행 정보 입력 */}
      <form onSubmit={onSubmit} noValidate className="min-w-0">
        <h1 className="flex flex-wrap items-baseline gap-x-3 text-[1.9rem] font-extrabold tracking-tight">
          새 운행 만들기
          <span className="text-lg font-medium text-ink-muted">배차 요청</span>
        </h1>

        {/* ① 세션 유형 */}
        <fieldset className="mt-7" disabled={issued}>
          <legend className={labelClass}>세션 유형</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {TYPE_OPTIONS.map((o) => {
              const selected = type === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setType(o.value)}
                  className={`flex h-[104px] flex-col justify-center rounded-xl border-2 px-6 text-left transition disabled:cursor-not-allowed ${
                    selected ? "border-ink bg-taxi-soft" : "border-line bg-white hover:border-ink/40"
                  }`}
                >
                  <span className="text-lg font-bold">{o.label}</span>
                  <span className="mt-1 text-[15px] text-ink-muted">{o.sub}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* ①-1 공개 여부 */}
        <fieldset className="mt-6" disabled={issued}>
          <legend className={labelClass}>공개 여부</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {VISIBILITY_OPTIONS.map((o) => {
              const selected = isPublic === o.value;
              return (
                <button
                  key={o.label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setIsPublic(o.value)}
                  className={`flex h-[84px] flex-col justify-center rounded-xl border-2 px-6 text-left transition disabled:cursor-not-allowed ${
                    selected ? "border-ink bg-taxi-soft" : "border-line bg-white hover:border-ink/40"
                  }`}
                >
                  <span className="text-base font-bold">{o.label}</span>
                  <span className="mt-1 text-[14px] text-ink-muted">{o.sub}</span>
                </button>
              );
            })}
          </div>
          {isPublic && type === SessionType.GROUP && (
            <p className="mt-2 text-[13px] text-ink-muted">공개 합승 택시는 운행 중에도 자리가 남아 있으면 멘티가 중간에 탈 수 있어요.</p>
          )}
        </fieldset>

        <Field id="title" label="세션 제목" className="mt-6">
          <input
            id="title"
            maxLength={100}
            placeholder="백엔드 신입 포트폴리오 점검"
            value={title}
            disabled={issued}
            onChange={(e) => setTitle(e.target.value)}
            className={inputClass}
          />
        </Field>

        {/* ② 요금표 */}
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <Field id="baseMinutes" label="기본 시간">
            <SuffixInput id="baseMinutes" suffix="분" value={baseMinutes} disabled={issued} onChange={setBaseMinutes} />
          </Field>
          <Field id="baseFee" label="기본 요금">
            <SuffixInput id="baseFee" suffix="원" value={baseFee} disabled={issued} onChange={setBaseFee} />
          </Field>
          <Field id="extraFee" label="추가 요금 / 10분">
            <SuffixInput id="extraFee" suffix="원" value={extraFee} disabled={issued} onChange={setExtraFee} />
          </Field>
        </div>

        {type === SessionType.GROUP && (
          <Field id="maxParticipants" label="최대 탑승 인원" className="mt-6">
            <SuffixInput
              id="maxParticipants"
              suffix="명"
              value={maxParticipants}
              disabled={issued}
              onChange={setMaxParticipants}
            />
          </Field>
        )}

        <Field id="scheduledAt" label="예정 일시" className="mt-6">
          <input
            id="scheduledAt"
            type="datetime-local"
            value={scheduledAt}
            disabled={issued}
            onChange={(e) => setScheduledAt(e.target.value)}
            className={inputClass}
          />
        </Field>

        {error && (
          <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-600">
            {error}
          </p>
        )}

        {/* ③ 호출 코드 생성 */}
        <button
          type="submit"
          disabled={submitting || issued}
          className="mt-6 h-[56px] w-full rounded-xl bg-ink text-base font-bold text-taxi transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
        >
          {issued ? "호출 코드 발급 완료" : submitting ? "생성 중…" : "호출 코드 생성하기"}
        </button>
      </form>

      {/* 오른쪽: 발급된 호출 코드 */}
      {session ? (
        <IssuedPanel session={session} joinedCount={joinedCount} />
      ) : (
        <aside className="flex min-h-[320px] flex-col items-center justify-center rounded-3xl bg-ink px-8 text-center text-white/60 lg:min-h-[600px]">
          <span className="block h-12 w-[72px] rounded-xl border-4 border-white/30 bg-taxi/30" aria-hidden />
          <p className="mt-6 text-[15px] leading-relaxed">
            운행 정보를 입력하고
            <br />
            <strong className="text-taxi">호출 코드</strong>를 생성해 주세요
          </p>
        </aside>
      )}
    </div>
  );
}

function IssuedPanel({
  session,
  joinedCount,
}: {
  session: Session & { inviteLink: string };
  joinedCount: number;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);

  const link = `${window.location.origin}${session.inviteLink}`;

  function flash(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(null), 2000);
  }

  async function copyText(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash(done);
    } catch {
      flash("복사하지 못했어요. 직접 선택해서 복사해 주세요");
    }
  }
  const copyLink = () => copyText(link, "링크를 복사했어요");
  const copyCode = () => copyText(session.inviteCode, "호출 코드를 복사했어요");

  // TODO: 카카오 JS SDK 키 발급 후 Kakao.Share 로 교체. 지금은 OS 공유 시트(모바일 카카오톡 포함) → 미지원 시 복사
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: `[카풀링] ${session.title}`, text: "택시가 도착했어요! 아래 링크로 탑승해 주세요.", url: link });
      } catch {
        // 사용자가 공유를 취소한 경우
      }
      return;
    }
    await copyLink();
  }

  /** 멘토가 먼저 세션방에 들어가 멘티를 기다림. 운행 시작은 세션방 안에서 */
  function enterRoom() {
    router.push(`/sessions/${session.id}`);
  }

  return (
    <aside className="rounded-3xl bg-ink px-6 py-8 text-white sm:px-10 sm:py-10">
      <p className="text-[15px] font-bold text-taxi">호출 코드 발급 완료</p>

      {/* ④ 호출 코드 · 링크 공유 */}
      <p className="mt-4 font-mono text-5xl font-extrabold tracking-[0.18em] sm:text-6xl" aria-label="호출 코드">
        {displayCode(session.inviteCode)}
      </p>
      <p className="mt-6 truncate rounded-xl bg-white/10 px-5 py-3.5 font-mono text-[15px] tracking-widest text-white/85 select-all">
        {session.inviteCode}
      </p>
      <div className="mt-4 grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={copyCode}
          className="h-[52px] rounded-xl bg-taxi text-base font-bold text-ink transition hover:brightness-95"
        >
          코드 복사
        </button>
        <button
          type="button"
          onClick={copyLink}
          className="h-[52px] rounded-xl bg-surface text-base font-bold text-ink transition hover:bg-white"
        >
          링크 복사
        </button>
        <button
          type="button"
          onClick={share}
          className="h-[52px] rounded-xl bg-surface text-base font-bold text-ink transition hover:bg-white"
        >
          카톡 공유
        </button>
      </div>
      <p aria-live="polite" className="mt-2 h-5 text-sm text-taxi">
        {notice}
      </p>

      <ul className="mt-4 space-y-2 text-[15px] text-white/80">
        <li>• 유효기간: 발급 후 24시간</li>
        <li>
          • 탑승 인원: {joinedCount} / {session.maxParticipants}명
        </li>
        <li>
          • 상태: <strong className="text-taxi">{STATUS_LABEL[session.status]}</strong>
        </li>
        <li>
          • 공개 여부:{" "}
          {session.isPublic ? (
            <strong className="text-taxi">공개 · 멘티 홈 목록에 노출 중</strong>
          ) : (
            <span>비공개 · 호출 코드로만 탑승</span>
          )}
        </li>
      </ul>

      {/* ⑤ 세션방 먼저 입장 → 멘티를 기다렸다가 방 안에서 운행 시작 */}
      <button
        type="button"
        onClick={enterRoom}
        className="mt-8 h-[56px] w-full rounded-xl bg-taxi text-base font-bold text-ink transition hover:brightness-95"
      >
        세션방 먼저 입장하기
      </button>
      <p className="mt-2 text-center text-sm text-white/50">세션방에서 멘티를 기다렸다가 운행을 시작해요</p>
    </aside>
  );
}

function Field({ id, label, className = "", children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="mt-2">{children}</div>
    </div>
  );
}

/** 숫자 입력 + 단위(분 · 원 · 명) 표시, 천 단위 콤마 자동 */
function SuffixInput({
  id,
  suffix,
  value,
  disabled,
  onChange,
}: {
  id: string;
  suffix: string;
  value: string;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative">
      <input
        id={id}
        inputMode="numeric"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(formatNumber(e.target.value))}
        className={`${inputClass} pr-10`}
      />
      <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-[15px] text-ink-muted">
        {suffix}
      </span>
    </div>
  );
}

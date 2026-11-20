"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { READINESS_LABELS, SessionStatus, SessionType } from "@carpuling/shared";
import { ApiError } from "@/lib/api";
import { loadAuth } from "@/lib/auth";
import { getSessionByCode, joinSession, saveParticipantId, type InviteSession } from "@/lib/sessions";

const MIN_DESTINATION = 10;
const READINESS_LEVELS = [1, 2, 3, 4, 5];

const labelClass = "block text-[13px] font-bold text-ink-muted";

/** 토큰은 요청 시점에 읽음 (state 로 들고 있지 않음) */
const accessToken = () => loadAuth()?.accessToken ?? null;

/** 화면 표시용 "K7F-29Q" 로 들어와도 원래 코드 "K7F29Q" 로 조회 */
const normalizeCode = (code: string) => decodeURIComponent(code).replace(/-/g, "");

export default function RideForm({ code }: { code: string }) {
  const router = useRouter();
  const [session, setSession] = useState<InviteSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [destination, setDestination] = useState("");
  const [readiness, setReadiness] = useState(3);
  // TODO: 자료 업로드 API 가 생기면 함께 전송 (현재 미지원 — 파일명만 표시)
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 로그인 확인 → 택시 정보 조회 (로그인 안 됐으면 로그인 후 이 링크로 복귀). 멘토도 손님으로 탑승 가능
  useEffect(() => {
    const auth = loadAuth();
    if (!auth) return router.replace(`/login?next=${encodeURIComponent(`/ride/${code}`)}`);

    let cancelled = false;
    getSessionByCode(auth.accessToken, normalizeCode(code))
      .then((s) => !cancelled && setSession(s))
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "택시 정보를 불러오지 못했습니다."));
    return () => {
      cancelled = true;
    };
  }, [code, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const token = accessToken();
    if (!session) return;
    if (!token) return router.replace(`/login?next=${encodeURIComponent(`/ride/${code}`)}`);
    if (destination.trim().length < MIN_DESTINATION)
      return setError(`목적지는 ${MIN_DESTINATION}자 이상 구체적으로 적어 주세요.`);

    setError(null);
    setSubmitting(true);
    try {
      const participant = await joinSession(token, session.id, {
        destination: destination.trim(),
        readinessLevel: readiness,
      });
      saveParticipantId(session.id, participant.id);
      router.push(`/sessions/${session.id}`);
    } catch (err) {
      // 이미 탑승한 세션이면 그대로 입장
      if (err instanceof ApiError && err.status === 409 && err.message.includes("이미 탑승")) {
        return router.push(`/sessions/${session.id}`);
      }
      setError(err instanceof Error ? err.message : "탑승하지 못했습니다.");
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-3xl bg-ink px-8 py-12 text-center text-white">
        <span className="mx-auto block h-12 w-[72px] rounded-xl border-4 border-white/30 bg-taxi/30" aria-hidden />
        <p className="mt-6 text-lg font-bold">택시를 찾을 수 없어요</p>
        <p className="mt-2 text-[15px] text-white/70">{loadError}</p>
      </div>
    );
  }

  const full = session !== null && session.currentParticipants >= session.maxParticipants;
  const live = session?.status === SessionStatus.LIVE;
  // 운행 중 탑승(중간 탑승)은 1:N 합승만 가능
  const liveOneOnOne = live && session?.type === SessionType.ONE_ON_ONE;
  const length = destination.trim().length;

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,0.75fr)_1fr] lg:gap-10">
      {/* ① 탑승할 택시 */}
      {session ? <TaxiCard session={session} /> : <TaxiCardSkeleton />}

      <form onSubmit={onSubmit} noValidate className="min-w-0">
        <h1 className="flex flex-wrap items-baseline gap-x-3 text-[1.9rem] font-extrabold tracking-tight">
          목적지를 입력해 주세요
          <span className="text-lg font-medium text-ink-muted">네비게이션</span>
        </h1>
        <p className="mt-2 text-[15px] text-ink-muted">
          이번 멘토링에서 얻고 싶은 것을 구체적으로 적을수록 AI가 더 정확한 영수증을 발급해요
        </p>

        {/* ② 목적지 */}
        <div className="mt-6 flex items-end justify-between">
          <label htmlFor="destination" className={labelClass}>
            목적지 (멘토링 목표)
          </label>
          <span className={`text-xs ${length < MIN_DESTINATION ? "text-ink-muted" : "text-ink"}`}>
            {length} / 최소 {MIN_DESTINATION}자
          </span>
        </div>
        <textarea
          id="destination"
          rows={4}
          placeholder="Node.js 백엔드 포트폴리오에서 부족한 점을 찾고, 11월 공채 전에 보완할 우선순위를 정하고 싶어요."
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          className="mt-2 w-full resize-none rounded-xl border border-line bg-white px-4 py-3.5 text-[15px] leading-relaxed outline-none transition placeholder:text-ink-muted/70 focus:border-ink"
        />

        {/* ③ 현재 위치 (준비도) */}
        <fieldset className="mt-6">
          <legend className={labelClass}>현재 위치 (준비도)</legend>
          <ReadinessStepper value={readiness} onChange={setReadiness} />
        </fieldset>

        {/* 미리 확인할 자료 */}
        <label htmlFor="material" className={`${labelClass} mt-7`}>
          미리 확인할 자료 (선택)
        </label>
        <input
          ref={fileInput}
          id="material"
          type="file"
          accept=".pdf,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg"
          className="sr-only"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="mt-2 flex h-12 w-full items-center gap-2 rounded-xl border border-line bg-white px-4 text-left text-[15px] transition hover:border-ink/40"
        >
          <span aria-hidden>📎</span>
          <span className={`truncate ${file ? "" : "text-ink-muted/70"}`}>{file ? file.name : "포트폴리오 · 이력서 등 파일 첨부"}</span>
        </button>

        {/* 결제 · 중간 탑승 안내 */}
        {session && !full && !liveOneOnOne && (
          <div className="mt-6 rounded-xl bg-taxi-soft px-4 py-3.5 text-[14px] leading-relaxed">
            <p>
              💳 탑승할 때 기본요금 <strong>{session.baseFee.toLocaleString("ko-KR")}원</strong>이 결제돼요.
              {session.extraFeePer10min > 0 && " 기본 시간을 넘기면 연장 요금은 하차 후 정산돼요."}
              <span className="text-ink-muted"> (시연용 가짜 결제)</span>
            </p>
            {live && (
              <p className="mt-1.5 font-bold">🚐 운행 중인 합승 택시예요. 지금 타면 미터기는 탄 시점부터 계산돼요.</p>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-600">
            {error}
          </p>
        )}

        {/* ④ 탑승하기 */}
        <button
          type="submit"
          disabled={!session || submitting || full || liveOneOnOne}
          className="mt-6 h-[56px] w-full rounded-xl bg-ink text-base font-bold text-taxi transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
        >
          {full
            ? "정원이 가득 찼어요"
            : liveOneOnOne
              ? "이미 운행 중인 1:1 택시예요"
              : submitting
                ? "결제 · 탑승 중…"
                : live
                  ? "결제하고 합승하기 · 세션 입장"
                  : "결제하고 탑승하기 · 세션 입장"}
        </button>
      </form>
    </div>
  );
}

function TaxiCard({ session }: { session: InviteSession }) {
  const { mentor } = session;
  const profile = [mentor.company, mentor.jobTitle, mentor.careerYears != null ? `${mentor.careerYears}년차` : null]
    .filter(Boolean)
    .join(" · ");
  const qi = Number(mentor.cumulativeQi);
  const typeLabel = session.type === SessionType.ONE_ON_ONE ? "1:1 개인 택시" : `1:N 합승 택시 (${session.currentParticipants}/${session.maxParticipants}명)`;

  return (
    <aside className="rounded-3xl bg-ink px-7 py-8 text-white sm:px-8">
      <p className="text-[13px] font-bold text-taxi">탑승할 택시</p>

      <div className="mt-5 flex items-center gap-4">
        <span className="block h-16 w-16 shrink-0 rounded-full bg-[#5a5a5a]" aria-hidden />
        <div className="min-w-0">
          <p className="truncate text-xl font-bold">{mentor.name} 멘토</p>
          {profile && <p className="mt-0.5 truncate text-sm text-white/60">{profile}</p>}
        </div>
      </div>

      <ul className="mt-6 space-y-2.5 text-[15px] text-white/85">
        <li>📌 {session.title}</li>
        <li>
          🕖 {typeLabel}
          {session.status === SessionStatus.LIVE && <span className="ml-1.5 text-taxi">· 운행 중</span>}
        </li>
        <li>
          💳 기본 {session.baseMinutes}분 {session.baseFee.toLocaleString("ko-KR")}원
          {session.extraFeePer10min > 0 && (
            <span className="text-white/60"> · 10분당 +{session.extraFeePer10min.toLocaleString("ko-KR")}원</span>
          )}
        </li>
        <li>
          ⭐ 운행리포트 품질지수{" "}
          {qi > 0 ? <strong className="text-taxi">{qi.toFixed(1)}</strong> : <span className="text-white/60">신규 멘토</span>}
        </li>
      </ul>
    </aside>
  );
}

function TaxiCardSkeleton() {
  return (
    <aside className="h-[290px] animate-pulse rounded-3xl bg-ink px-8 py-8" aria-label="택시 정보 불러오는 중">
      <div className="h-3 w-20 rounded bg-white/15" />
      <div className="mt-6 flex items-center gap-4">
        <div className="h-16 w-16 rounded-full bg-white/15" />
        <div className="h-5 w-32 rounded bg-white/15" />
      </div>
      <div className="mt-8 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-4 w-3/4 rounded bg-white/10" />
        ))}
      </div>
    </aside>
  );
}

/** 준비도 1 ~ 5 단계 선택 (선택한 단계까지 선이 채워짐) */
function ReadinessStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const pct = ((value - 1) / (READINESS_LEVELS.length - 1)) * 100;
  return (
    <div className="mt-3 px-2">
      <div className="relative h-6">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[#e8e8e8]" />
        <div className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-ink transition-all" style={{ width: `${pct}%` }} />
        {READINESS_LEVELS.map((level, i) => {
          const selected = level === value;
          const passed = level < value;
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${level} ${READINESS_LABELS[level]}`}
              onClick={() => onChange(level)}
              style={{ left: `${(i / (READINESS_LEVELS.length - 1)) * 100}%` }}
              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition ${
                selected
                  ? "h-6 w-6 border-[3px] border-taxi bg-ink"
                  : passed
                    ? "h-[18px] w-[18px] bg-ink"
                    : "h-[18px] w-[18px] bg-[#dcdcdc] hover:bg-[#c8c8c8]"
              }`}
            />
          );
        })}
      </div>
      <div className="-mx-2 mt-2 grid grid-cols-5 text-[12px] sm:text-[13px]">
        {READINESS_LEVELS.map((level, i) => (
          <button
            key={level}
            type="button"
            onClick={() => onChange(level)}
            className={`${i === 0 ? "text-left" : i === READINESS_LEVELS.length - 1 ? "text-right" : "text-center"} ${
              level === value ? "font-bold text-ink" : "text-ink-muted"
            }`}
          >
            {level} {READINESS_LABELS[level]}
          </button>
        ))}
      </div>
    </div>
  );
}

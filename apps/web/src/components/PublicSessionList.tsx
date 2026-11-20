"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { SessionStatus, SessionType } from "@carpuling/shared";
import { ApiError } from "@/lib/api";
import { loadAuth } from "@/lib/auth";
import { listPublicSessions, type PublicSession } from "@/lib/sessions";

/** 목록 새로고침 간격 — 자리 · 운행 상태가 바뀌니 주기적으로 다시 받음 */
const REFRESH_MS = 15_000;

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "login" }
  | { kind: "ready"; sessions: PublicSession[]; fetchedAt: number };

/**
 * S-00 멘티 홈 — "지금 탈 수 있는 택시" (GET /sessions/public)
 * 공개 세션만, 멘토 품질지수 높은 순. 운행 중인 1:N 합승은 중간 탑승 가능.
 * [탑승하기] → /ride/{inviteCode} (기존 S-03 탑승 화면에서 목적지 · 준비도 입력)
 */
export default function PublicSessionList() {
  const [state, setState] = useState<State>({ kind: "loading" });
  // 운행 경과 시간을 1분마다 다시 그리기 위한 현재 시각
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const token = loadAuth()?.accessToken;
    if (!token) return setState({ kind: "login" });

    let cancelled = false;
    const load = () =>
      listPublicSessions(token)
        .then((sessions) => !cancelled && setState({ kind: "ready", sessions, fetchedAt: Date.now() }))
        .catch((err) => {
          if (cancelled) return;
          if (err instanceof ApiError && err.status === 401) return setState({ kind: "login" });
          setState({ kind: "error", message: err instanceof Error ? err.message : "목록을 불러오지 못했어요." });
        });

    load();
    const refresh = setInterval(load, REFRESH_MS);
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      cancelled = true;
      clearInterval(refresh);
      clearInterval(clock);
    };
  }, []);

  return (
    <section aria-labelledby="public-heading" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h2 id="public-heading" className="text-[22px] font-black tracking-tight">
            지금 탈 수 있는 택시
          </h2>
          {state.kind === "ready" && <span className="text-sm text-[#5A5A5A]">{state.sessions.length}대</span>}
        </div>
        <span className="text-[13px] text-[#5A5A5A]">AI 품질 점수가 높은 멘토부터 보여 드려요</span>
      </div>

      {state.kind === "loading" && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4" aria-label="불러오는 중">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[232px] animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
          ))}
        </div>
      )}

      {state.kind === "login" && (
        <EmptyBox>
          로그인하면 지금 운행 중인 택시를 볼 수 있어요.{" "}
          <Link href="/login?next=%2Fhome" className="font-bold text-ink underline underline-offset-4">
            로그인
          </Link>
        </EmptyBox>
      )}

      {state.kind === "error" && <EmptyBox>{state.message}</EmptyBox>}

      {state.kind === "ready" &&
        (state.sessions.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            {state.sessions.map((s) => (
              <PublicSessionCard
                key={s.id}
                session={s}
                // 받은 시점의 경과 시간 + 그 뒤로 흐른 시간
                elapsedSec={s.elapsedSec == null ? null : s.elapsedSec + Math.floor((now - state.fetchedAt) / 1000)}
              />
            ))}
          </div>
        ) : (
          <EmptyBox>
            지금은 공개된 택시가 없어요. 멘토에게 받은 세션 코드가 있다면 위에서 바로 탑승할 수 있어요.
          </EmptyBox>
        ))}
    </section>
  );
}

function PublicSessionCard({ session: s, elapsedSec }: { session: PublicSession; elapsedSec: number | null }) {
  const live = s.status === SessionStatus.LIVE;
  const group = s.type === SessionType.GROUP;
  const qi = Number(s.mentor.cumulativeQi);
  const profile = [s.mentor.company, s.mentor.jobTitle].filter(Boolean).join(" · ");
  const seatsLeft = s.maxParticipants - s.currentParticipants;

  return (
    <article className="flex flex-col gap-3.5 rounded-2xl border border-[#E7E5E0] bg-white p-5">
      {/* 상태 · 유형 */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-bold ${
            live ? "bg-ink text-taxi" : "bg-taxi text-ink"
          }`}
        >
          {live ? `운행 중 · ${Math.max(1, Math.floor((elapsedSec ?? 0) / 60))}분째` : "출발 대기"}
        </span>
        <span className="text-[13px] font-medium text-[#5A5A5A]">
          {group ? `🚐 합승 ${s.currentParticipants}/${s.maxParticipants}명` : "🚕 1:1 개인 택시"}
        </span>
      </div>

      <h3 className="line-clamp-2 break-keep text-[17px] font-bold leading-snug">{s.title}</h3>

      {/* 멘토 */}
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-[#F1ECDD] text-base font-bold">
          {s.mentor.name[0]}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-bold">{s.mentor.name} 멘토</span>
          <span className="truncate text-[13px] text-[#5A5A5A]">
            {profile || "현직자 멘토"}
            {s.mentor.careerYears != null && ` · ${s.mentor.careerYears}년차`}
          </span>
        </div>
      </div>

      {/* 품질 점수 · 요금 */}
      <div className="mt-auto flex items-end justify-between border-t border-[#EFEDE8] pt-3.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] text-[#5A5A5A]">AI 품질 점수</span>
          {qi > 0 ? (
            <span className="text-lg font-black">{qi.toFixed(1)}</span>
          ) : (
            <span className="text-sm font-bold text-[#5A5A5A]">신규 멘토</span>
          )}
        </div>
        <div className="text-right">
          <span className="block text-[11px] text-[#5A5A5A]">기본 {s.baseMinutes}분</span>
          <span className="text-[15px] font-bold">{s.baseFee.toLocaleString("ko-KR")}원</span>
        </div>
      </div>

      <Link
        href={`/ride/${encodeURIComponent(s.inviteCode)}`}
        className={`flex h-11 items-center justify-center rounded-[10px] text-sm font-bold transition ${
          live ? "bg-ink text-taxi hover:bg-black" : "border border-ink hover:bg-ink hover:text-white"
        }`}
      >
        {live ? `지금 합승하기 · ${seatsLeft}자리 남음` : "탑승하기"}
      </Link>
    </article>
  );
}

function EmptyBox({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl border border-[#E7E5E0] bg-white px-6 py-14 text-center text-[15px] leading-relaxed text-[#5A5A5A]">
      {children}
    </p>
  );
}

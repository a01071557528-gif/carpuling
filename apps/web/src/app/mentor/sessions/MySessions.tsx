"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SessionStatus, SessionType, UserRole } from "@carpuling/shared";
import { ActionLink, Badge, EmptyBox, HistoryCard, HistoryTitle, SectionHead } from "@/components/HistoryParts";
import { PageError, PageLoading } from "@/components/PageState";
import { dateTime, displayCode, getMySessions, minutesBetween } from "@/lib/history";
import { won } from "@/lib/receipts";
import type { Session } from "@/lib/sessions";
import { errorText, useRequireAuth } from "@/lib/use-auth";

const typeLabel = (t: SessionType) => (t === SessionType.GROUP ? "1:N 합승" : "1:1 개인");

export default function MySessions() {
  const { auth, handleAuthError } = useRequireAuth();
  const [rows, setRows] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth || auth.user.role !== UserRole.MENTOR) return;
    let stop = false;
    getMySessions(auth.accessToken)
      .then((r) => !stop && setRows(r))
      .catch((err) => {
        if (stop || handleAuthError(err)) return;
        setError(errorText(err, "세션방 목록을 불러오지 못했어요."));
      });
    return () => {
      stop = true;
    };
  }, [auth, handleAuthError]);

  if (auth && auth.user.role !== UserRole.MENTOR) return <PageError message="내 세션방은 멘토 계정만 볼 수 있어요." />;
  if (error) return <PageError message={error} />;
  if (!rows) return <PageLoading />;

  const open = rows.filter((s) => s.status !== SessionStatus.ENDED);
  const ended = rows.filter((s) => s.status === SessionStatus.ENDED);

  return (
    <div className="break-keep">
      <HistoryTitle
        title="내 세션방"
        sub={`지금까지 ${rows.length}개의 세션방을 만들었어요`}
        action={
          <Link
            href="/mentor/sessions/new"
            className="inline-flex h-12 items-center rounded-xl bg-ink px-5 font-bold text-taxi transition hover:bg-black"
          >
            + 새 세션방 만들기
          </Link>
        }
      />

      <SectionHead title="대기 · 운행 중" count={open.length} />
      {open.length === 0 ? (
        <EmptyBox text="지금 열려 있는 세션방이 없어요." />
      ) : (
        <ul className="space-y-3">
          {open.map((s) => (
            <HistoryCard
              key={s.id}
              badge={
                s.status === SessionStatus.LIVE ? <Badge tone="live">● 운행 중</Badge> : <Badge tone="wait">배차 대기</Badge>
              }
              title={s.title}
              meta={
                <>
                  {typeLabel(s.type)} · 호출 코드 <span className="font-mono font-bold text-ink">{displayCode(s.inviteCode)}</span> ·{" "}
                  {dateTime(s.createdAt)} 생성
                </>
              }
              action={
                <ActionLink href={`/sessions/${s.id}`} primary>
                  {s.status === SessionStatus.LIVE ? "세션방 다시 입장" : "세션방 입장"}
                </ActionLink>
              }
            />
          ))}
        </ul>
      )}

      <SectionHead title="지난 운행" count={ended.length} />
      {ended.length === 0 ? (
        <EmptyBox text="아직 끝난 운행이 없어요." />
      ) : (
        <ul className="space-y-3">
          {ended.map((s) => {
            const min = minutesBetween(s.startedAt, s.endedAt);
            return (
              <HistoryCard
                key={s.id}
                badge={<Badge tone="done">하차 완료</Badge>}
                title={s.title}
                meta={
                  <>
                    {typeLabel(s.type)} · {dateTime(s.startedAt ?? s.createdAt)}
                    {min != null && ` · ${min}분 운행`} · 기본 {won(Number(s.baseFee))}원
                  </>
                }
                action={<ActionLink href="/mentor/report">운행리포트</ActionLink>}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

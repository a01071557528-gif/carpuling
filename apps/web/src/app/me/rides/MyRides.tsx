"use client";

import { useEffect, useState } from "react";
import { SessionStatus, SessionType, UserRole } from "@carpuling/shared";
import { ActionLink, Badge, EmptyBox, HistoryCard, HistoryTitle, SectionHead } from "@/components/HistoryParts";
import { PageError, PageLoading } from "@/components/PageState";
import { dateTime, getMyRides, minutesBetween, type MyRide } from "@/lib/history";
import { won } from "@/lib/receipts";
import { errorText, useRequireAuth } from "@/lib/use-auth";

const typeLabel = (t: SessionType) => (t === SessionType.GROUP ? "1:N 합승" : "1:1 개인");

export default function MyRides() {
  const { auth, handleAuthError } = useRequireAuth();
  const [rows, setRows] = useState<MyRide[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) return;
    let stop = false;
    getMyRides(auth.accessToken, auth.user.role === UserRole.MENTOR)
      .then((r) => !stop && setRows(r))
      .catch((err) => {
        if (stop || handleAuthError(err)) return;
        setError(errorText(err, "운행 기록을 불러오지 못했어요."));
      });
    return () => {
      stop = true;
    };
  }, [auth, handleAuthError]);

  if (error) return <PageError message={error} />;
  if (!rows) return <PageLoading />;

  const open = rows.filter((r) => r.session.status !== SessionStatus.ENDED);
  const ended = rows.filter((r) => r.session.status === SessionStatus.ENDED);

  return (
    <div className="break-keep">
      <HistoryTitle title="내 운행" sub={`지금까지 ${rows.length}번 탑승했어요`} />

      {open.length > 0 && (
        <>
          <SectionHead title="탑승 중" count={open.length} />
          <ul className="space-y-3">
            {open.map((r) => (
              <HistoryCard
                key={r.id}
                badge={
                  r.session.status === SessionStatus.LIVE ? (
                    <Badge tone="live">● 운행 중</Badge>
                  ) : (
                    <Badge tone="wait">출발 대기</Badge>
                  )
                }
                title={r.session.title}
                meta={`${typeLabel(r.session.type)} · ${dateTime(r.joinedAt)} 탑승`}
                detail={<span className="text-ink-muted">목적지 · {r.destination}</span>}
                action={
                  <ActionLink href={`/sessions/${r.sessionId}`} primary>
                    세션방 입장
                  </ActionLink>
                }
              />
            ))}
          </ul>
        </>
      )}

      <SectionHead title="지난 운행" count={ended.length} />
      {ended.length === 0 ? (
        <EmptyBox text="아직 끝난 운행이 없어요. 홈에서 호출 코드로 탑승해 보세요." href="/home" linkLabel="홈으로" />
      ) : (
        <ul className="space-y-3">
          {ended.map((r) => {
            const min = minutesBetween(r.session.startedAt, r.session.endedAt);
            const fee = r.totalFee != null ? Number(r.totalFee) : Number(r.session.baseFee);
            return (
              <HistoryCard
                key={r.id}
                badge={<Badge tone="done">하차 완료</Badge>}
                title={r.session.title}
                meta={
                  <>
                    {typeLabel(r.session.type)} · {dateTime(r.session.startedAt ?? r.joinedAt)}
                    {min != null && ` · ${min}분`} · {won(fee)}원
                  </>
                }
                detail={<span className="text-ink-muted">목적지 · {r.destination}</span>}
                action={<ActionLink href={`/participants/${r.id}/receipt`}>영수증 보기</ActionLink>}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

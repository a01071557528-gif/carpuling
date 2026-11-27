"use client";

import { useEffect, useState } from "react";
import { ReceiptStatus } from "@carpuling/shared";
import { ActionLink, Badge, EmptyBox, HistoryCard, HistoryTitle, SectionHead } from "@/components/HistoryParts";
import { PageError, PageLoading } from "@/components/PageState";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/history";
import type { ReceiptView } from "@/lib/receipts";
import { errorText, useRequireAuth } from "@/lib/use-auth";

const DAY_MS = 24 * 60 * 60 * 1000;
const daysLeft = (iso: string) => Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / DAY_MS));
const doneCount = (r: ReceiptView) => (r.items ?? []).filter((i) => i.isDone).length;
const mentorOf = (r: ReceiptView) => (r.mentorName ? `${r.mentorName} 멘토` : "멘토");

/** 영수증(mode="receipts") · 이행 체크(mode="checklist") 목록 — 둘 다 GET /receipts/mine */
export default function ReceiptList({ mode }: { mode: "receipts" | "checklist" }) {
  const { auth, handleAuthError } = useRequireAuth();
  const [rows, setRows] = useState<ReceiptView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) return;
    let stop = false;
    api<ReceiptView[]>("/receipts/mine", { token: auth.accessToken })
      .then((r) => !stop && setRows(r))
      .catch((err) => {
        if (stop || handleAuthError(err)) return;
        setError(errorText(err, "영수증을 불러오지 못했어요."));
      });
    return () => {
      stop = true;
    };
  }, [auth, handleAuthError]);

  if (error) return <PageError message={error} />;
  if (!rows) return <PageLoading />;
  return mode === "receipts" ? <Receipts rows={rows} /> : <Checklists rows={rows} />;
}

function Receipts({ rows }: { rows: ReceiptView[] }) {
  return (
    <div className="break-keep">
      <HistoryTitle title="영수증" sub="운행이 끝나면 AI가 대화를 요약해 영수증을 발급해요" />
      <SectionHead title="전체" count={rows.length} />
      {rows.length === 0 ? (
        <EmptyBox text="아직 받은 영수증이 없어요." href="/home" linkLabel="홈으로" />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const meta = `${mentorOf(r)} · ${dateTime(r.endedAt)}${r.durationMin != null ? ` · ${r.durationMin}분` : ""}`;
            if (r.status === "PENDING" || r.status === ReceiptStatus.LOCKED) {
              return (
                <HistoryCard
                  key={r.participantId}
                  badge={<Badge tone="wait">{r.status === "PENDING" ? "요약 생성 중" : "설문 후 열람"}</Badge>}
                  title={r.title}
                  meta={meta}
                  detail={<span className="text-ink-muted">하차 설문을 제출하면 영수증이 열려요</span>}
                  action={
                    <ActionLink href={`/participants/${r.participantId}/survey`} primary>
                      설문하러 가기
                    </ActionLink>
                  }
                />
              );
            }
            const closed = r.status === ReceiptStatus.CLOSED;
            return (
              <HistoryCard
                key={r.participantId}
                badge={<Badge tone="done">{closed ? "이행 체크 완료" : "발급 완료"}</Badge>}
                title={r.title}
                meta={meta}
                detail={
                  <>
                    {r.summary && <p className="line-clamp-2">{r.summary}</p>}
                    <p className="mt-1 text-ink-muted">
                      실천 항목 {r.itemCount ?? 0}개{closed && ` · ${doneCount(r)}개 실천`}
                    </p>
                  </>
                }
                action={<ActionLink href={`/participants/${r.participantId}/checklist`}>체크리스트 보기</ActionLink>}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Checklists({ rows }: { rows: ReceiptView[] }) {
  const now = Date.now();
  const issued = rows.filter((r) => r.receiptId && (r.status === ReceiptStatus.ISSUED || r.status === ReceiptStatus.CLOSED));
  const isOpen = (r: ReceiptView) =>
    r.status === ReceiptStatus.ISSUED &&
    new Date(r.checkDueAt!).getTime() <= now &&
    now < new Date(r.checkCloseAt!).getTime();
  const upcoming = issued.filter((r) => r.status === ReceiptStatus.ISSUED && now < new Date(r.checkDueAt!).getTime());
  const open = issued.filter(isOpen);
  const finished = issued.filter((r) => !isOpen(r) && !upcoming.includes(r));
  const waitingSurvey = rows.filter((r) => r.status === ReceiptStatus.LOCKED || r.status === "PENDING").length;

  return (
    <div className="break-keep">
      <HistoryTitle title="실행 체크리스트" sub="영수증이 발급되면 바로 열려요. 7일 동안 해낸 항목을 체크해 주세요 (단기는 필수, 장기는 선택)" />

      <SectionHead title="지금 체크할 수 있어요" count={open.length} />
      {open.length === 0 ? (
        <EmptyBox text="지금 체크할 영수증이 없어요." />
      ) : (
        <ul className="space-y-3">
          {open.map((r) => (
            <HistoryCard
              key={r.participantId}
              badge={<Badge tone="warn">D-{daysLeft(r.checkCloseAt!)} 마감</Badge>}
              title={r.title}
              meta={`${mentorOf(r)} · ${dateTime(r.endedAt)} 운행 · ${dateTime(r.checkCloseAt)}까지`}
              detail={
                <span className="text-ink-muted">
                  실천 항목 {r.itemCount ?? 0}개 중 {doneCount(r)}개 완료
                </span>
              }
              action={
                <ActionLink href={`/participants/${r.participantId}/checklist`} primary>
                  체크리스트 열기
                </ActionLink>
              }
            />
          ))}
        </ul>
      )}

      <SectionHead title="곧 열려요" count={upcoming.length} />
      {upcoming.length === 0 ? (
        <EmptyBox text={waitingSurvey > 0 ? `설문을 아직 안 낸 운행이 ${waitingSurvey}개 있어요. 설문을 내야 체크 일정이 잡혀요.` : "예정된 이행 체크가 없어요."} href={waitingSurvey > 0 ? "/me/receipts" : undefined} linkLabel="영수증으로" />
      ) : (
        <ul className="space-y-3">
          {upcoming.map((r) => (
            <HistoryCard
              key={r.participantId}
              badge={<Badge tone="wait">D-{daysLeft(r.checkDueAt!)}</Badge>}
              title={r.title}
              meta={`${mentorOf(r)} · ${dateTime(r.checkDueAt)}에 열려요`}
              detail={<span className="text-ink-muted">그동안 실천 항목 {r.itemCount ?? 0}개를 실행해 보세요</span>}
              action={<ActionLink href={`/participants/${r.participantId}/receipt`}>영수증 보기</ActionLink>}
            />
          ))}
        </ul>
      )}

      <SectionHead title="완료 · 마감" count={finished.length} />
      {finished.length === 0 ? (
        <EmptyBox text="아직 완료된 이행 체크가 없어요." />
      ) : (
        <ul className="space-y-3">
          {finished.map((r) => {
            const closed = r.status === ReceiptStatus.CLOSED;
            return (
              <HistoryCard
                key={r.participantId}
                badge={<Badge tone="done">{closed ? "모두 완료" : `기한 지남 · ${doneCount(r)} / ${r.itemCount ?? 0}`}</Badge>}
                title={r.title}
                meta={`${mentorOf(r)} · ${dateTime(r.endedAt)} 운행`}
                action={<ActionLink href={`/participants/${r.participantId}/receipt`}>영수증 보기</ActionLink>}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

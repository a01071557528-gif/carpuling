"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ReceiptStatus } from "@carpuling/shared";
import { PageError, PageLoading } from "@/components/PageState";
import {
  circled,
  daysBetween,
  getReceipt,
  periodLabel,
  shortDate,
  submitChecklist,
  type ReceiptView,
} from "@/lib/receipts";
import { errorText, useRequireAuth } from "@/lib/use-auth";

type Phase = "before" | "open" | "closed" | "done";

export default function ChecklistCheck({ participantId }: { participantId: number }) {
  const router = useRouter();
  const { auth, handleAuthError } = useRequireAuth();
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  const [checks, setChecks] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const validId = Number.isInteger(participantId) && participantId > 0;

  useEffect(() => {
    if (!auth || !validId) return;
    let stop = false;
    getReceipt(auth.accessToken, participantId)
      .then((r) => {
        if (stop) return;
        // 설문 전 · 영수증 생성 중이면 체크할 수 없음
        if (r.status === ReceiptStatus.LOCKED) return router.replace(`/participants/${participantId}/survey`);
        if (r.status === "PENDING") return router.replace(`/participants/${participantId}/receipt`);
        setReceipt(r);
        setChecks(Object.fromEntries((r.items ?? []).map((i) => [i.itemId, i.isDone])));
      })
      .catch((err) => {
        if (stop || handleAuthError(err)) return;
        setError(errorText(err, "영수증을 불러오지 못했어요."));
      });
    return () => {
      stop = true;
    };
  }, [auth, validId, participantId, router, handleAuthError]);

  if (!validId) return <PageError message="잘못된 탑승 번호예요." />;
  if (error) return <PageError message={error} />;
  if (!receipt) return <PageLoading />;

  const items = receipt.items ?? [];
  const doneCount = items.filter((i) => checks[i.itemId]).length;
  const dueAt = receipt.checkDueAt ? new Date(receipt.checkDueAt).getTime() : 0;
  const closeAt = receipt.checkCloseAt ? new Date(receipt.checkCloseAt).getTime() : Infinity;
  const phase: Phase =
    receipt.status === ReceiptStatus.CLOSED ? "done" : now < dueAt ? "before" : now >= closeAt ? "closed" : "open";
  const editable = phase === "open" && !submitting;

  const days = receipt.endedAt && receipt.checkDueAt ? daysBetween(receipt.endedAt, receipt.checkDueAt) : 14;
  const sinceDays = receipt.endedAt ? daysBetween(receipt.endedAt, new Date(now)) : days;
  const since = sinceDays === 0 ? "오늘" : `${periodLabel(sinceDays)} 전`;
  const mentor = receipt.mentorName ? `${receipt.mentorName} 멘토` : "멘토";

  async function onSubmit() {
    if (!auth || !receipt?.receiptId || !editable) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitChecklist(
        auth.accessToken,
        receipt.receiptId,
        items.map((i) => ({ itemId: i.itemId, isDone: !!checks[i.itemId] })),
      );
      setReceipt({
        ...receipt,
        status: ReceiptStatus.CLOSED,
        items: items.map((i) => ({ ...i, isDone: !!checks[i.itemId] })),
      });
    } catch (err) {
      if (handleAuthError(err)) return;
      setSubmitError(errorText(err, "이행 결과를 제출하지 못했어요."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5 break-keep">
      {/* ① 알림 배너 */}
      <div className="flex items-start gap-3 rounded-2xl border border-taxi bg-taxi-soft px-6 py-4 text-[15px] sm:items-center" role="status">
        <span className="text-xl leading-none" aria-hidden>
          🔔
        </span>
        <p>
          {phase === "before" ? (
            <>
              <strong>이행 체크 예정</strong> · {shortDate(receipt.checkDueAt)}부터 {mentor}와의 운행에서 받은 체크리스트를
              체크할 수 있어요
            </>
          ) : phase === "closed" ? (
            <>
              <strong>이행 체크 마감</strong> · 체크 기한({shortDate(receipt.checkCloseAt)})이 지나 제출할 수 없어요
            </>
          ) : phase === "done" ? (
            <>
              <strong>제출 완료</strong> · 결과가 {mentor}의 운행리포트에 반영됐어요. 고생 많으셨어요!
            </>
          ) : (
            <>
              <strong>영수증 확인 알림</strong> · {since} {mentor}와의 운행에서 받은 체크리스트를 얼마나 실천했는지 알려주세요
            </>
          )}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_460px] lg:gap-7">
        <section className="min-w-0">
          {/* ② 진행도 */}
          <div className="flex items-end justify-between">
            <h1 className="text-[24px] font-extrabold tracking-tight">
              {days > 0 ? `${periodLabel(days)} 동안` : "그동안"} 얼마나 달렸나요?
            </h1>
            <span className="text-[24px] font-extrabold tabular-nums" aria-label={`${items.length}개 중 ${doneCount}개 완료`}>
              {doneCount} / {items.length}
            </span>
          </div>
          <div
            className="mt-3 h-3 overflow-hidden rounded-full bg-surface"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={items.length}
            aria-valuenow={doneCount}
            aria-label="이행 진행도"
          >
            <div
              className="h-full rounded-full bg-ink transition-[width] duration-300"
              style={{ width: `${items.length ? (doneCount / items.length) * 100 : 0}%` }}
            />
          </div>

          {/* ③ 체크리스트 */}
          <ul className="mt-5 rounded-2xl border border-line bg-white px-5 py-1">
            {items.map((item) => {
              const on = !!checks[item.itemId];
              return (
                <li key={item.itemId} className="border-b border-line last:border-b-0">
                  <label className={`flex items-center gap-4 py-4 ${editable ? "cursor-pointer" : "cursor-default"}`}>
                    <input
                      type="checkbox"
                      className="peer sr-only"
                      checked={on}
                      disabled={!editable}
                      onChange={(e) => setChecks((prev) => ({ ...prev, [item.itemId]: e.target.checked }))}
                    />
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-sm font-bold peer-focus-visible:ring-2 peer-focus-visible:ring-taxi peer-focus-visible:ring-offset-2 ${
                        on ? "border-ink bg-ink text-taxi" : "border-[#bdbdbd] bg-white"
                      }`}
                      aria-hidden
                    >
                      {on ? "✓" : ""}
                    </span>
                    <span className="flex-1 text-[16px]">{item.content}</span>
                    <span className={`text-[13px] font-bold ${on ? "text-gold" : "font-medium text-ink-muted"}`}>
                      {on ? "완료" : "미완료"}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          {/* ④ 제출 */}
          {submitError && (
            <p className="mt-3 text-sm font-medium text-red-600" role="alert">
              {submitError}
            </p>
          )}
          {phase === "done" ? (
            <Link
              href={`/participants/${participantId}/receipt`}
              className="mt-3 flex h-14 w-full items-center justify-center rounded-2xl bg-surface text-[17px] font-bold"
            >
              영수증으로 돌아가기
            </Link>
          ) : (
            <button
              type="button"
              onClick={onSubmit}
              disabled={!editable}
              className="mt-3 h-14 w-full rounded-2xl bg-ink text-[17px] font-bold text-taxi transition hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting
                ? "제출하는 중…"
                : phase === "before"
                  ? `${shortDate(receipt.checkDueAt)}부터 제출할 수 있어요`
                  : phase === "closed"
                    ? "제출 기한이 지났어요"
                    : "이행 결과 제출"}
            </button>
          )}
        </section>

        <aside className="min-w-0 space-y-4">
          {/* ⑤ 지난 운행 요약 */}
          <div className="rounded-2xl border border-line bg-paper px-6 py-6">
            <h2 className="text-[18px] font-extrabold">🧾 지난 운행 요약 다시 보기</h2>
            <p className="mt-3 text-[14px] text-ink-muted">목적지 · {receipt.destination}</p>
            <ol className="mt-1 space-y-1 text-[14px] text-ink-muted">
              {(receipt.keyPoints ?? []).slice(0, 3).map((p, i) => (
                <li key={i}>
                  {circled(i)} {p}
                </li>
              ))}
            </ol>
          </div>
          {/* ⑥ 결과 사용처 */}
          <div className="rounded-2xl bg-ink px-6 py-5 text-[15px] leading-7 text-white/90">
            <p className="font-bold text-taxi">결과는 이렇게 쓰여요</p>
            <p className="mt-1">제출한 이행 결과는 멘토의 운행리포트(품질지수)에 반영돼요. 멘토에게 개인 정보는 공개되지 않아요.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

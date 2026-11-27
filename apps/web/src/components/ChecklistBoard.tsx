"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ReceiptStatus } from "@carpuling/shared";
import { PageError, PageLoading } from "@/components/PageState";
import {
  checkItem,
  dotDate,
  getReceipt,
  termOf,
  type ChecklistItemView,
  type ReceiptView,
} from "@/lib/receipts";
import { errorText, useRequireAuth } from "@/lib/use-auth";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * S-08 실행 체크리스트 (🔔 알림을 누르면 열리는 화면)
 *  - 왼쪽: 단기(1주일 안 · 필수) / 오른쪽: 장기(1주일 이후 · 선택, 해내면 가산점)
 *  - 항목을 누르는 즉시 저장되고 멘토 운행리포트(품질지수)에 바로 반영
 *  - 영수증 발급 후 7일 동안 체크 가능, 그 뒤엔 보기만 가능
 */
export default function ChecklistBoard({ participantId }: { participantId: number }) {
  const { auth, handleAuthError } = useRequireAuth();
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) return;
    let stop = false;
    getReceipt(auth.accessToken, participantId)
      .then((r) => !stop && setReceipt(r))
      .catch((err) => {
        if (stop || handleAuthError(err)) return;
        setError(errorText(err, "체크리스트를 불러오지 못했어요."));
      });
    return () => {
      stop = true;
    };
  }, [auth, handleAuthError, participantId]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  if (error) return <PageError message={error} />;
  if (!receipt || !auth) return <PageLoading />;

  if (receipt.status === "PENDING") {
    return <Notice title="체크리스트를 만들고 있어요" text="AI가 멘토링 내용을 정리하는 중이에요. 잠시 뒤 다시 확인해 주세요." />;
  }
  if (receipt.status === ReceiptStatus.LOCKED) {
    return (
      <Notice
        title="하차 설문을 먼저 제출해 주세요"
        text="설문을 내면 영수증과 실행 체크리스트가 바로 열려요."
        href={`/participants/${participantId}/survey`}
        linkLabel="설문하러 가기"
      />
    );
  }

  const items = [...(receipt.items ?? [])].sort((a, b) => a.seq - b.seq);
  const shortItems = items.filter((i) => termOf(i) === "SHORT");
  const longItems = items.filter((i) => termOf(i) === "LONG");
  const closeAt = receipt.checkCloseAt ? new Date(receipt.checkCloseAt).getTime() : 0;
  const editable = Date.now() < closeAt;
  const daysLeft = Math.max(0, Math.ceil((closeAt - Date.now()) / DAY_MS));
  const shortDone = shortItems.filter((i) => i.isDone).length;
  const longDone = longItems.filter((i) => i.isDone).length;
  const allShortDone = shortItems.length > 0 && shortDone === shortItems.length;

  const toggle = async (item: ChecklistItemView) => {
    if (!editable || saving != null || !receipt.receiptId) return;
    const next = !item.isDone;
    const before = receipt;
    // 먼저 화면에 반영(낙관적 업데이트) → 실패하면 되돌림
    setReceipt({
      ...receipt,
      items: (receipt.items ?? []).map((i) => (i.itemId === item.itemId ? { ...i, isDone: next } : i)),
    });
    setSaving(item.itemId);
    try {
      const res = await checkItem(auth.accessToken, receipt.receiptId, item.itemId, next);
      setReceipt((r) => (r ? { ...r, status: res.status, items: res.items, checkedAt: new Date().toISOString() } : r));
      setToast(next ? "체크했어요 · 멘토 운행리포트에 바로 반영돼요" : "체크를 해제했어요");
    } catch (err) {
      if (handleAuthError(err)) return;
      setReceipt(before);
      setToast(errorText(err, "저장하지 못했어요. 다시 눌러 주세요."));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="break-keep">
      {/* 머리말 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-black tracking-tight">✅ 실행 체크리스트</h1>
          <p className="mt-1 text-[15px] text-ink-muted">
            {receipt.title} · {receipt.mentorName ? `${receipt.mentorName} 멘토` : "멘토"} · {dotDate(receipt.endedAt)} 운행
          </p>
        </div>
        <div className="flex items-center gap-3">
          {editable ? (
            <span className="rounded-full bg-ink px-4 py-1.5 text-[14px] font-bold text-taxi">
              체크 마감까지 D-{daysLeft} · {dotDate(receipt.checkCloseAt)}
            </span>
          ) : (
            <span className="rounded-full bg-surface px-4 py-1.5 text-[14px] font-bold text-ink-muted">체크 기간이 끝났어요</span>
          )}
          <Link href={`/participants/${participantId}/receipt`} className="text-[14px] font-bold underline underline-offset-4">
            영수증 보기
          </Link>
        </div>
      </div>

      <p className="mt-4 rounded-xl bg-taxi-soft px-4 py-3 text-[14px] leading-relaxed">
        항목을 누르면 바로 저장되고 멘토의 운행리포트에 반영돼요. <b>단기 항목은 1주일 안에 꼭</b> 해 주세요. 장기 항목은
        선택이지만, 해내면 멘토에게 <b>단기 항목의 2배</b> 점수가 더해져요.
      </p>

      {/* 왼쪽 단기 · 오른쪽 장기 */}
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Column
          title="단기 체크리스트"
          tag="필수"
          tagClass="bg-ink text-taxi"
          sub="1주일 안에 실행해야 할 항목"
          done={shortDone}
          total={shortItems.length}
          items={shortItems}
          editable={editable}
          saving={saving}
          onToggle={toggle}
          empty="단기 항목이 없어요."
        />
        <Column
          title="장기 체크리스트"
          tag="선택 · 가산점 ×2"
          tagClass="bg-taxi text-ink"
          sub="1주일 뒤에도 꾸준히 이어 갈 항목 — 안 해도 감점은 없어요"
          done={longDone}
          total={longItems.length}
          items={longItems}
          editable={editable}
          saving={saving}
          onToggle={toggle}
          empty="이번 멘토링에는 장기 항목이 없어요."
        />
      </div>

      {/* 진행 상황 */}
      <div className="mt-6 rounded-2xl bg-ink px-6 py-5 text-white">
        {receipt.status === ReceiptStatus.CLOSED ? (
          <p className="text-[16px] font-bold text-taxi">🏁 모든 항목을 해냈어요! 멘토 운행리포트에 반영됐어요.</p>
        ) : allShortDone ? (
          <p className="text-[16px] font-bold text-taxi">
            🎉 필수 단기 항목을 모두 해냈어요! 장기 항목도 하면 멘토에게 가산점이 더해져요.
          </p>
        ) : (
          <p className="text-[16px] font-bold text-taxi">
            단기 {shortDone} / {shortItems.length} 완료 — {editable ? "남은 항목도 1주일 안에 해 보세요" : "체크 기간이 끝났어요"}
          </p>
        )}
        <p className="mt-1 text-[14px] text-white/70">
          {editable ? "7일 동안 하루 1번 알림으로 알려 드려요. 모든 항목을 끝내면 알림이 멈춰요." : "기간이 끝나 더 이상 바꿀 수 없어요."}
        </p>
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-[14px] font-bold text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function Column({
  title,
  tag,
  tagClass,
  sub,
  done,
  total,
  items,
  editable,
  saving,
  onToggle,
  empty,
}: {
  title: string;
  tag: string;
  tagClass: string;
  sub: string;
  done: number;
  total: number;
  items: ChecklistItemView[];
  editable: boolean;
  saving: number | null;
  onToggle: (item: ChecklistItemView) => void;
  empty: string;
}) {
  return (
    <section className="flex flex-col rounded-2xl border border-line bg-white px-6 py-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[18px] font-extrabold">
          {title}
          <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${tagClass}`}>{tag}</span>
        </h2>
        <span className="text-[15px] font-bold tabular-nums">
          {done} / {total}
        </span>
      </div>
      <p className="mt-1 text-[13px] text-ink-muted">{sub}</p>

      {items.length === 0 ? (
        <p className="mt-6 text-[14px] text-ink-muted">{empty}</p>
      ) : (
        <ul className="mt-3">
          {items.map((item) => (
            <li key={item.itemId} className="border-b border-line last:border-b-0">
              <button
                type="button"
                role="checkbox"
                aria-checked={item.isDone}
                disabled={!editable || saving === item.itemId}
                onClick={() => onToggle(item)}
                className="flex w-full items-center gap-4 py-4 text-left transition enabled:hover:bg-surface/60 disabled:cursor-default"
              >
                <span
                  aria-hidden
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 text-[15px] font-black ${
                    item.isDone ? "border-ink bg-ink text-taxi" : "border-line bg-white text-transparent"
                  }`}
                >
                  ✓
                </span>
                <span className={`text-[16px] leading-relaxed ${item.isDone ? "text-ink-muted line-through" : ""}`}>
                  {item.content}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Notice({ title, text, href, linkLabel }: { title: string; text: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mx-auto flex min-h-[320px] max-w-md flex-col items-center justify-center text-center">
      <p className="text-lg font-bold">{title}</p>
      <p className="mt-2 text-[15px] text-ink-muted">{text}</p>
      {href && (
        <Link href={href} className="mt-6 inline-flex h-11 items-center rounded-xl bg-ink px-6 font-bold text-taxi">
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

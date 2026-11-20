"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ReceiptStatus } from "@carpuling/shared";
import { PageError, PageLoading } from "@/components/PageState";
import {
  circled,
  daysBetween,
  dotDate,
  getReceipt,
  getTranscript,
  periodLabel,
  shortDate,
  won,
  type ReceiptView as Receipt,
  type TranscriptLine,
} from "@/lib/receipts";
import { getSession } from "@/lib/sessions";
import { errorText, useRequireAuth } from "@/lib/use-auth";

const POLL_MS = 4000;

export default function ReceiptView({ participantId }: { participantId: number }) {
  const router = useRouter();
  const { auth, handleAuthError } = useRequireAuth();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [baseFee, setBaseFee] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  const validId = Number.isInteger(participantId) && participantId > 0;

  // PENDING(요약 생성 중)이면 폴링, LOCKED(설문 전)면 설문으로
  useEffect(() => {
    if (!auth || !validId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const r = await getReceipt(auth.accessToken, participantId);
        if (stop) return;
        if (r.status === ReceiptStatus.LOCKED) {
          router.replace(`/participants/${participantId}/survey`);
          return;
        }
        setReceipt(r);
        if (r.status === "PENDING") timer = setTimeout(load, POLL_MS);
      } catch (err) {
        if (stop || handleAuthError(err)) return;
        setError(errorText(err, "영수증을 불러오지 못했어요."));
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [auth, validId, participantId, router, handleAuthError]);

  // 예전 탑승(결제 기록 없음) 영수증의 기본요금 표시용 — 새 영수증은 paidBaseFee 를 씀
  const sessionId = receipt?.sessionId;
  useEffect(() => {
    if (!auth || !sessionId) return;
    getSession(auth.accessToken, sessionId)
      .then((s) => setBaseFee(Number(s.baseFee)))
      .catch(() => {});
  }, [auth, sessionId]);

  if (!validId) return <PageError message="잘못된 탑승 번호예요." />;
  if (error) return <PageError message={error} />;
  if (!receipt) return <PageLoading />;
  if (receipt.status === "PENDING") return <PageLoading text="AI가 운행 영수증을 만들고 있어요… 잠시만 기다려 주세요" />;

  return (
    <>
      <div className="grid gap-8 break-keep lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:gap-7">
        <section className="min-w-0">
          <ReceiptCard receipt={receipt} baseFee={baseFee} />
          <div className="mt-3 grid grid-cols-2 gap-3 print:hidden">
            <button
              type="button"
              onClick={() => setShowTranscript(true)}
              className="h-14 rounded-xl bg-surface text-[16px] font-bold transition hover:bg-[#e4e4e4]"
            >
              전체 대화록 보기
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-14 rounded-xl bg-surface text-[16px] font-bold transition hover:bg-[#e4e4e4]"
            >
              PDF 저장
            </button>
          </div>
        </section>

        <section className="min-w-0">
          <h2 className="text-[22px] font-extrabold">✅ 실행 체크리스트</h2>
          <p className="mt-1 text-[14px] text-ink-muted">멘토링 내용을 바탕으로 AI가 만든 실행 항목이에요</p>
          <ul className="mt-4 rounded-2xl border border-line bg-white px-5 py-1">
            {(receipt.items ?? []).map((item) => (
              <li key={item.itemId} className="flex items-center gap-4 border-b border-line py-4 last:border-b-0">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${
                    item.isDone ? "border-ink bg-ink text-sm font-bold text-taxi" : "border-[#bdbdbd]"
                  }`}
                  aria-hidden
                >
                  {item.isDone ? "✓" : ""}
                </span>
                <span className="text-[16px]">
                  {item.content}
                  <span className="sr-only">{item.isDone ? " (완료)" : ""}</span>
                </span>
              </li>
            ))}
            {(receipt.items ?? []).length === 0 && <li className="py-5 text-ink-muted">체크리스트 항목이 없어요.</li>}
          </ul>
          <CheckNotice receipt={receipt} />
        </section>
      </div>

      {showTranscript && auth && (
        <TranscriptDialog
          token={auth.accessToken}
          sessionId={receipt.sessionId}
          myUserId={auth.user.userId}
          mentorName={receipt.mentorName}
          onClose={() => setShowTranscript(false)}
        />
      )}
    </>
  );
}

/** ① 영수증 본문 */
function ReceiptCard({ receipt, baseFee }: { receipt: Receipt; baseFee: number | null }) {
  const total = receipt.totalFee != null ? Number(receipt.totalFee) : null;
  // 탈 때 결제한 기본요금 (없으면 예전 탑승 → 세션 요금표의 기본요금으로 표시)
  const paid = receipt.paidBaseFee != null ? Number(receipt.paidBaseFee) : baseFee;
  const extra =
    receipt.extraFee != null ? Number(receipt.extraFee) : total != null && paid != null ? Math.max(0, total - paid) : null;
  const meta = [
    dotDate(receipt.endedAt ?? receipt.startedAt),
    receipt.mentorName ? `${receipt.mentorName} 멘토` : null,
    receipt.durationMin != null ? `${receipt.midRide ? "중간 탑승 · " : ""}${receipt.durationMin}분` : null,
  ].filter(Boolean);
  const points = receipt.keyPoints ?? [];

  return (
    <article className="rounded-2xl border-2 border-ink bg-white px-6 py-7 sm:px-8">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-dashed border-line pb-5">
        <h1 className="text-[24px] font-extrabold">🧾 운행 영수증</h1>
        <p className="text-[14px] text-ink-muted">{meta.join(" · ")}</p>
      </header>

      <dl className="py-5">
        <dt className="text-[14px] font-bold text-ink-muted">목적지</dt>
        <dd className="mt-2 text-[16px]">{receipt.destination}</dd>
        <dt className="mt-6 text-[14px] font-bold text-ink-muted">AI 운행 요약</dt>
        <dd className="mt-2">
          {points.length > 0 ? (
            <ol className="space-y-2 text-[16px]">
              {points.map((p, i) => (
                <li key={i}>
                  {circled(i)} {p}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[16px] leading-relaxed">{receipt.summary}</p>
          )}
        </dd>
      </dl>

      {/* 결제 내역: 탈 때 기본요금 결제 + 하차 후 연장 요금 정산 (시연용 가짜 결제) */}
      <footer className="border-t-2 border-dashed border-line pt-5 text-[15px]">
        <p className="text-[14px] font-bold text-ink-muted">결제 내역</p>
        <dl className="mt-3 space-y-2">
          <FareRow
            label="기본요금"
            note={receipt.paidAt ? `탑승 시 결제 완료 · ${shortDate(receipt.paidAt)}` : "탑승 시 결제"}
            amount={paid}
          />
          <FareRow
            label="연장 요금"
            note={extra != null && extra > 0 ? "기본 시간 초과 · 하차 후 정산 완료" : "기본 시간 안에 하차"}
            amount={extra}
          />
        </dl>
        {receipt.midRide && receipt.rideStartedAt && (
          <p className="mt-2 text-[13px] text-ink-muted">
            🚐 운행 중에 합승해서 미터기는 탄 시점({timeOf(receipt.rideStartedAt)})부터 계산됐어요.
          </p>
        )}
        <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
          <span className="font-bold">합계</span>
          <strong className="text-[20px]">{total != null ? `${won(total)}원` : "정산 중"}</strong>
        </div>
        <p className="mt-1 text-right text-[12px] text-ink-muted">시연용 가짜 결제 · 실제로 청구되지 않아요</p>
      </footer>
    </article>
  );
}

function FareRow({ label, note, amount }: { label: string; note: string; amount: number | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt>
        {label}
        <span className="ml-2 text-[13px] text-ink-muted">{note}</span>
      </dt>
      <dd className="shrink-0 tabular-nums">{amount != null ? `${won(amount)}원` : "-"}</dd>
    </div>
  );
}

/** "14:05" */
const timeOf = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** ④ 이행 체크 안내 — 열리기 전 · 열림 · 제출 완료 · 마감 */
function CheckNotice({ receipt }: { receipt: Receipt }) {
  const [now] = useState(() => Date.now());
  const dueAt = receipt.checkDueAt ? new Date(receipt.checkDueAt).getTime() : null;
  const closeAt = receipt.checkCloseAt ? new Date(receipt.checkCloseAt).getTime() : null;
  const days = receipt.endedAt && receipt.checkDueAt ? daysBetween(receipt.endedAt, receipt.checkDueAt) : 14;
  const checkPath = `/participants/${receipt.participantId}/checklist`;

  const box = "mt-4 block rounded-2xl bg-ink px-6 py-5 text-[15px] leading-7 text-white/90";
  const title = "font-bold text-taxi";

  if (receipt.status === ReceiptStatus.CLOSED) {
    const items = receipt.items ?? [];
    const done = items.filter((i) => i.isDone).length;
    return (
      <Link href={checkPath} className={`${box} transition hover:brightness-125`}>
        <p className={title}>🏁 이행 체크 완료 · {done} / {items.length}</p>
        <p>제출한 결과는 멘토의 운행리포트에 반영됐어요. 결과 보기 →</p>
      </Link>
    );
  }
  if (dueAt != null && now >= dueAt && (closeAt == null || now < closeAt)) {
    return (
      <Link href={checkPath} className={`${box} transition hover:brightness-125`}>
        <p className={title}>📅 이행 체크가 열렸어요</p>
        <p>체크리스트를 얼마나 실천했는지 알려주세요 →</p>
        {closeAt != null && <p className="text-white/60">{shortDate(receipt.checkCloseAt)}까지 제출할 수 있어요</p>}
      </Link>
    );
  }
  if (closeAt != null && now >= closeAt) {
    return (
      <div className={box}>
        <p className={title}>📅 이행 체크 기한이 지났어요</p>
        <p>체크 기한({shortDate(receipt.checkCloseAt)})이 지나 이번 운행은 제출할 수 없어요.</p>
      </div>
    );
  }
  return (
    <div className={box}>
      <p className={title}>📅 {periodLabel(days)} 후 이행 체크</p>
      <p>{shortDate(receipt.checkDueAt)}에 체크리스트 확인 알림을 보내드려요</p>
      <p>체크 결과는 멘토의 운행리포트에 반영돼요</p>
    </div>
  );
}

/** ⑤ 전체 대화록 */
function TranscriptDialog({
  token,
  sessionId,
  myUserId,
  mentorName,
  onClose,
}: {
  token: string;
  sessionId: number;
  myUserId: number;
  mentorName: string | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [lines, setLines] = useState<TranscriptLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
    getTranscript(token, sessionId)
      .then(setLines)
      .catch((err) => setError(errorText(err, "대화록을 불러오지 못했어요.")));
  }, [token, sessionId]);

  const speaker = (l: TranscriptLine) =>
    l.speakerId === myUserId ? "나" : l.role === "MENTOR" ? (mentorName ? `${mentorName} 멘토` : "멘토") : "멘티";
  const mmss = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="transcript-title"
      className="m-auto w-[min(720px,calc(100vw-32px))] rounded-2xl p-0 backdrop:bg-black/50"
    >
      <div className="flex max-h-[80vh] flex-col">
        <header className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 id="transcript-title" className="text-lg font-extrabold">
            전체 대화록
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="닫기" className="text-2xl leading-none text-ink-muted hover:text-ink">
            ×
          </button>
        </header>
        <div className="overflow-y-auto px-6 py-5">
          {error && <p className="text-red-600">{error}</p>}
          {!error && !lines && <p className="text-ink-muted">불러오는 중이에요…</p>}
          {lines?.length === 0 && <p className="text-ink-muted">저장된 대화록이 없어요.</p>}
          {lines && lines.length > 0 && (
            <ol className="space-y-3">
              {lines.map((l, i) => (
                <li key={i} className="text-[15px] leading-relaxed">
                  <span className="mr-2 text-xs tabular-nums text-ink-muted">{mmss(l.startMs)}</span>
                  <span className={`mr-2 font-bold ${l.role === "MENTOR" ? "text-gold" : ""}`}>{speaker(l)}</span>
                  {l.text}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </dialog>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ReceiptStatus } from "@carpuling/shared";
import { PageError, PageLoading } from "@/components/PageState";
import { ApiError } from "@/lib/api";
import { getReceipt, submitSurvey, type ReceiptView, type SurveyInput } from "@/lib/receipts";
import { errorText, useRequireAuth } from "@/lib/use-auth";

type QuestionKey = Exclude<keyof SurveyInput, "comment">;

const QUESTIONS: { key: QuestionKey; text: string }[] = [
  { key: "qSatisfaction", text: "오늘 멘토링은 전반적으로 만족스러웠나요?" },
  { key: "qGoal", text: "입력한 목적지(목표)에 얼마나 가까워졌나요?" },
  { key: "qClarity", text: "멘토의 설명은 이해하기 쉬웠나요?" },
  { key: "qRecommend", text: "이 멘토를 다른 사람에게 추천하시겠어요?" },
];

const POLL_MS = 4000;
const COMMENT_MAX = 500;

export default function SurveyForm({ participantId }: { participantId: number }) {
  const router = useRouter();
  const { auth, handleAuthError } = useRequireAuth();
  const receiptPath = `/participants/${participantId}/receipt`;

  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scores, setScores] = useState<Record<QuestionKey, number>>({
    qSatisfaction: 0,
    qGoal: 0,
    qClarity: 0,
    qRecommend: 0,
  });
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const validId = Number.isInteger(participantId) && participantId > 0;

  // 영수증 상태 확인: 이미 설문을 냈으면(ISSUED · CLOSED) 영수증으로, 요약 생성 중(PENDING)이면 폴링
  useEffect(() => {
    if (!auth || !validId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const r = await getReceipt(auth.accessToken, participantId);
        if (stop) return;
        if (r.status === ReceiptStatus.ISSUED || r.status === ReceiptStatus.CLOSED) {
          router.replace(receiptPath);
          return;
        }
        setReceipt(r);
        if (r.status === "PENDING") timer = setTimeout(load, POLL_MS);
      } catch (err) {
        if (stop || handleAuthError(err)) return;
        setLoadError(errorText(err, "탑승 기록을 불러오지 못했어요."));
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [auth, validId, participantId, router, receiptPath, handleAuthError]);

  const allAnswered = QUESTIONS.every((q) => scores[q.key] > 0);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!auth || !allAnswered || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const trimmed = comment.trim();
      await submitSurvey(auth.accessToken, participantId, { ...scores, ...(trimmed ? { comment: trimmed } : {}) });
      router.push(receiptPath);
    } catch (err) {
      if (handleAuthError(err)) return;
      // 이미 낸 설문이면 영수증으로 보내 줌
      if (err instanceof ApiError && err.status === 409) {
        router.replace(receiptPath);
        return;
      }
      setSubmitError(errorText(err, "설문을 제출하지 못했어요."));
      setSubmitting(false);
    }
  }

  if (!validId) return <PageError message="잘못된 탑승 번호예요." />;
  if (loadError) return <PageError message={loadError} />;
  if (!receipt) return <PageLoading />;

  return (
    <div className="grid gap-8 break-keep lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-10">
      <form onSubmit={onSubmit} className="min-w-0">
        <h1 className="text-[28px] font-extrabold tracking-tight">목적지에 도착했어요 🚕</h1>
        <p className="mt-2 text-[15px] text-ink-muted">설문에 응답하면 AI가 작성한 영수증(요약본·체크리스트)이 발급돼요</p>

        <ol className="mt-7 space-y-3">
          {QUESTIONS.map((q, i) => (
            <li
              key={q.key}
              className="flex flex-col gap-3 rounded-2xl border border-line bg-white px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
            >
              <span id={`${q.key}-label`} className="text-[16px]">
                Q{i + 1}. {q.text}
              </span>
              <StarRating
                labelledBy={`${q.key}-label`}
                value={scores[q.key]}
                onChange={(v) => setScores((prev) => ({ ...prev, [q.key]: v }))}
              />
            </li>
          ))}
        </ol>

        <label htmlFor="comment" className="mt-6 block text-[14px] font-bold text-ink-muted">
          멘토에게 한마디 (선택)
        </label>
        <textarea
          id="comment"
          value={comment}
          onChange={(e) => setComment(e.target.value.slice(0, COMMENT_MAX))}
          rows={3}
          placeholder="좋았던 점이나 아쉬웠던 점을 남겨 주세요. 멘토에게는 익명으로 전달돼요."
          className="mt-2 w-full resize-none rounded-2xl border border-line px-5 py-4 text-[16px] outline-none transition placeholder:text-ink-muted/70 focus:border-ink"
        />

        {submitError && (
          <p className="mt-2 text-sm font-medium text-red-600" role="alert">
            {submitError}
          </p>
        )}

        <button
          type="submit"
          disabled={!allAnswered || submitting}
          className="mt-4 h-14 w-full rounded-2xl bg-ink text-[17px] font-bold text-taxi transition hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitting ? "제출하는 중…" : "제출하고 영수증 받기"}
        </button>
        {!allAnswered && <p className="mt-2 text-center text-sm text-ink-muted">별점 4개를 모두 선택해 주세요</p>}
      </form>

      <LockedReceiptPreview receipt={receipt} />
    </div>
  );
}

/** 별점 1~5 — 라디오 그룹 (←/→ 키로도 조절) */
function StarRating({ value, onChange, labelledBy }: { value: number; onChange: (v: number) => void; labelledBy: string }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      className="flex shrink-0 gap-1"
      onMouseLeave={() => setHover(0)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onChange(Math.min(5, value + 1));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(Math.max(1, value - 1));
        }
      }}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n}점`}
          tabIndex={value === n || (value === 0 && n === 1) ? 0 : -1}
          onClick={() => onChange(n)}
          onMouseEnter={() => setHover(n)}
          className={`text-[32px] leading-none transition-transform hover:scale-110 ${n <= shown ? "text-taxi" : "text-[#e1e1e1]"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}

/** ④ 잠긴 영수증 미리보기 — 설문 전에는 내용 대신 항목 수만 */
function LockedReceiptPreview({ receipt }: { receipt: ReceiptView }) {
  const pending = receipt.status === "PENDING";
  return (
    <aside className="relative flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-line bg-paper p-7 lg:min-h-0">
      <div className="pointer-events-none select-none blur-[3px]" aria-hidden>
        <p className="text-lg font-bold">🧾 운행 영수증</p>
        <div className="mt-7 space-y-[14px]">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="h-3 rounded-full bg-[#e4e0d6]" style={{ width: i % 3 === 2 ? "78%" : "100%" }} />
          ))}
        </div>
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
        <span className="text-[56px] leading-none" aria-hidden>
          🔒
        </span>
        <p className="mt-4 text-lg font-extrabold">설문 제출 후 열람 가능</p>
        <p className="mt-2 text-sm text-ink-muted" role="status">
          {pending ? "AI가 요약을 만들고 있어요…" : `AI 요약 생성 완료 · 체크리스트 ${receipt.itemCount ?? 0}개`}
        </p>
      </div>
    </aside>
  );
}

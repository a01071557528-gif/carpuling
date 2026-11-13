import Link from "next/link";
import type { ReactNode } from "react";

/** 목록 화면 공통 제목 */
export function HistoryTitle({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[1.9rem] font-extrabold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-[15px] text-ink-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

/** 상태 뱃지 (tone: 진행 · 대기 · 완료 · 경고) */
export function Badge({ tone, children }: { tone: "live" | "wait" | "done" | "warn"; children: ReactNode }) {
  const cls = {
    live: "bg-red-50 text-red-600",
    wait: "bg-taxi-soft text-[#5c4600]",
    done: "bg-surface text-ink",
    warn: "bg-orange-50 text-orange-700",
  }[tone];
  return <span className={`inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[13px] font-bold ${cls}`}>{children}</span>;
}

/** 섹션 머리 + 개수 */
export function SectionHead({ title, count }: { title: string; count: number }) {
  return (
    <h2 className="mt-10 mb-3 flex items-baseline gap-2 text-lg font-extrabold">
      {title}
      <span className="text-[15px] font-medium text-ink-muted">{count}</span>
    </h2>
  );
}

export function EmptyBox({ text, href, linkLabel }: { text: string; href?: string; linkLabel?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white px-6 py-10 text-center text-[15px] text-ink-muted">
      {text}
      {href && linkLabel && (
        <div>
          <Link href={href} className="mt-4 inline-flex h-11 items-center rounded-xl bg-ink px-5 font-bold text-taxi">
            {linkLabel}
          </Link>
        </div>
      )}
    </div>
  );
}

/** 목록 한 줄 카드 */
export function HistoryCard({
  badge,
  title,
  meta,
  detail,
  action,
}: {
  badge: ReactNode;
  title: string;
  meta: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-line bg-white px-5 py-5 sm:flex-row sm:items-center sm:px-6">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {badge}
          <p className="min-w-0 truncate text-[17px] font-bold">{title}</p>
        </div>
        <p className="mt-1.5 text-[14px] text-ink-muted">{meta}</p>
        {detail && <div className="mt-2 text-[14px] text-ink">{detail}</div>}
      </div>
      {action && <div className="flex shrink-0 gap-2">{action}</div>}
    </li>
  );
}

export function ActionLink({ href, primary, children }: { href: string; primary?: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={`inline-flex h-11 items-center justify-center rounded-xl px-5 text-[15px] font-bold transition ${
        primary ? "bg-taxi text-ink hover:brightness-95" : "border border-line bg-white text-ink hover:border-ink"
      }`}
    >
      {children}
    </Link>
  );
}

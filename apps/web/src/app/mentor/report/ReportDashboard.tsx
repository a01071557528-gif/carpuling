"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { UserRole } from "@carpuling/shared";
import { PageError, PageLoading } from "@/components/PageState";
import { dotDate } from "@/lib/receipts";
import {
  getQualityDashboard,
  QI_RECENCY_DECAY,
  QI_RECENT_LIMIT,
  QI_WEIGHT_PCT,
  type QualityDashboard,
  type QualityTrendRow,
} from "@/lib/quality";
import { errorText, useRequireAuth } from "@/lib/use-auth";

const BARS = [
  {
    key: "engagementScore",
    label: "멘티 몰입도",
    color: "bg-gold",
    weight: QI_WEIGHT_PCT.engagement,
    desc: "운행 중 멘티 카메라 화면을 AI(MediaPipe)가 분석해, 멘티가 얼마나 집중했는지 측정한 점수의 평균이에요. (0~100점)",
  },
  {
    key: "surveyScore",
    label: "멘티 설문",
    color: "bg-ink",
    weight: QI_WEIGHT_PCT.survey,
    desc: "하차 직후 멘티가 답한 만족도 설문 4문항(각 1~5점)의 평균을 0~100점으로 바꾼 점수예요.",
  },
  {
    key: "checklistScore",
    label: "영수증 이행률",
    color: "bg-taxi",
    weight: QI_WEIGHT_PCT.checklist,
    desc: "멘티가 실행 체크리스트를 얼마나 해냈는지예요. 단기(필수) 항목이 기본 점수이고, 장기(선택) 항목을 해내면 단기 1개의 2배 점수가 더해져요(최대 100점). 멘티가 체크할 때마다 바로 반영되고, 7일 동안 한 번도 체크하지 않으면 멘토님의 이전 평균 이행률로 채워 계산해요.",
  },
  {
    key: "growthScore",
    label: "발화 구체도 성장",
    color: "bg-[#8a8574]",
    weight: QI_WEIGHT_PCT.growth,
    desc: "멘티가 다음 멘토링에서 고민을 더 구체적으로 말하게 됐는지 AI가 비교한 점수예요. AI 채점의 측정 오차(MDC 8점)보다 작은 변화는 '변화 없음(50점)'으로 보고, 그 이상 오르면 1점당 2점씩 올라가요. 다음 멘토링 전에는 빼고 계산해요.",
  },
] as const;

const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/** null 은 빼고 평균 (값이 하나도 없으면 null) */
function avgOf(rows: QualityTrendRow[], key: (typeof BARS)[number]["key"]) {
  const vals = rows.map((r) => r[key]).filter((v) => v != null).map(Number);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

export default function ReportDashboard() {
  const { auth, handleAuthError } = useRequireAuth();
  const [data, setData] = useState<QualityDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth || auth.user.role !== UserRole.MENTOR) return;
    let stop = false;
    getQualityDashboard(auth.accessToken)
      .then((d) => !stop && setData(d))
      .catch((err) => {
        if (stop || handleAuthError(err)) return;
        setError(errorText(err, "운행리포트를 불러오지 못했어요."));
      });
    return () => {
      stop = true;
    };
  }, [auth, handleAuthError]);

  // 누적 QI 와 같은 기준(최근 N회)으로 점수 구성을 계산
  const recent = useMemo(() => (data ? data.trend.slice(-QI_RECENT_LIMIT) : []), [data]);

  if (auth && auth.user.role !== UserRole.MENTOR) return <PageError message="운행리포트는 멘토 계정만 볼 수 있어요." />;
  if (error) return <PageError message={error} />;
  if (!data) return <PageLoading />;

  const total = data.trend.length;
  const qi = Number(data.cumulativeQi) || 0;
  const imputedCount = recent.filter((r) => r.checklistImputed).length;

  return (
    <div className="grid gap-4 break-keep lg:grid-cols-12">
      {/* ① 누적 품질지수 */}
      <section className="rounded-2xl bg-ink px-7 py-8 text-white lg:col-span-5">
        <h2 className="text-[15px] font-bold text-taxi">누적 품질지수 (QI)</h2>
        <p className="mt-2 flex items-baseline gap-3">
          <span className="text-[72px] leading-none font-extrabold tracking-tight tabular-nums">{fmt1(qi)}</span>
          {data.change != null && data.change !== 0 && (
            <span className={`text-xl font-bold ${data.change > 0 ? "text-[#8fd694]" : "text-[#ff8a80]"}`}>
              <span aria-hidden>{data.change > 0 ? "▲" : "▼"}</span>
              <span className="sr-only">{data.change > 0 ? "상승" : "하락"}</span> {fmt1(Math.abs(data.change))}
            </span>
          )}
        </p>
        <p className="mt-4 text-[14px] text-white/70">
          {total > 0 ? `최근 ${recent.length}회 운행 기준 · 총 ${total}회 운행` : "아직 품질지수가 계산된 운행이 없어요"}
        </p>

        {/* 산정 공식 (백엔드 quality.formula.ts 와 같은 값) */}
        <div className="mt-6 rounded-xl bg-white/10 px-4 py-3 text-[13px] leading-relaxed">
          <p className="font-bold text-taxi">산정 공식</p>
          <p className="mt-1 text-white">
            운행 점수 = 설문 × {QI_WEIGHT_PCT.survey}% + 몰입도 × {QI_WEIGHT_PCT.engagement}% + 이행률 ×{" "}
            {QI_WEIGHT_PCT.checklist}% + 구체도 성장 × {QI_WEIGHT_PCT.growth}%
          </p>
          <p className="mt-1 text-white">이행률 = (단기 완료 + 장기 완료 × 2) ÷ 단기 항목 수 × 100 (최대 100)</p>
          <p className="mt-1 text-white">
            누적 QI = 최근 {QI_RECENT_LIMIT}회 운행 점수의 가중 평균 (한 회 이전일수록 ×{QI_RECENCY_DECAY})
          </p>
          <p className="mt-1 text-white/60">아직 측정되지 않은 항목은 빼고, 나머지 비중을 100%로 맞춰 계산해요</p>
        </div>
      </section>

      {/* ② 점수 구성 */}
      <section className="rounded-2xl border border-line bg-white px-7 py-6 lg:col-span-7">
        <h2 className="text-[17px] font-extrabold">점수 구성 (최근 {recent.length}회 운행)</h2>
        <dl className="mt-4 space-y-3">
          {BARS.map((b) => {
            const v = avgOf(recent, b.key);
            return (
              <div key={b.key} className="grid grid-cols-[130px_1fr_40px] items-center gap-4 sm:grid-cols-[180px_1fr_44px]">
                <dt className="flex items-center gap-1.5 text-[15px]">
                  {b.label}
                  <InfoTip label={b.label}>
                    <span className="font-bold text-taxi">
                      {b.label} · 비중 {b.weight}%
                    </span>
                    <br />
                    {b.desc}
                  </InfoTip>
                </dt>
                <dd className="h-3.5 overflow-hidden rounded-full bg-[#efebe3]">
                  <div className={`h-full rounded-full ${b.color}`} style={{ width: `${Math.min(100, Math.max(0, v ?? 0))}%` }} />
                </dd>
                <dd className="text-right text-[17px] font-bold tabular-nums">{v != null ? Math.round(v) : "—"}</dd>
              </div>
            );
          })}
        </dl>
        <p className="mt-4 text-[13px] text-ink-muted">
          이행률은 멘티가 체크할 때마다(7일 동안), 구체도 성장은 멘티의 다음 멘토링 후 반영돼요
          {imputedCount > 0 && ` · 아직 체크 전인 ${imputedCount}회는 평균값으로 계산했어요`}
        </p>
      </section>

      {/* ③ 추이 */}
      <section className="rounded-2xl border border-line bg-white px-6 py-6 lg:col-span-7">
        <h2 className="text-[17px] font-extrabold">운행별 품질지수 추이</h2>
        <TrendChart rows={recent} />
      </section>

      {/* ④ AI 피드백 */}
      <section className="rounded-2xl border border-line bg-white px-6 py-6 lg:col-span-5">
        <h2 className="text-[17px] font-extrabold">💡 AI 운행 피드백</h2>
        {/* TODO: 백엔드 FeedbackAnalyzer 저장 · 응답 필드 합의 후 연동 (quality.service dashboard TODO) */}
        <p className="mt-3 text-[14px] text-ink-muted">운행이 쌓이면 AI가 운행 패턴을 분석해 피드백을 정리해 드려요.</p>

        {data.comments.length > 0 && (
          <>
            <h3 className="mt-6 text-[15px] font-bold">💬 멘티 한마디</h3>
            <ul className="mt-2 space-y-2 text-[14px] leading-relaxed">
              {data.comments.slice(0, 5).map((c, i) => (
                <li key={i} className="flex gap-2">
                  <span aria-hidden>•</span>
                  <span>
                    {c.comment} <span className="text-xs text-ink-muted">{dotDate(c.submittedAt)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

/** 용어 옆 작은 (!) 아이콘 — 마우스를 올리거나 누르면 설명이 뜸 (키보드 포커스 · Esc 지원) */
function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={`${label} 설명 보기`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className="inline-flex h-[18px] w-[18px] cursor-help items-center justify-center rounded-full border border-ink-muted text-[11px] leading-none font-bold text-ink-muted hover:border-ink hover:text-ink focus-visible:border-ink focus-visible:text-ink focus-visible:outline-none"
      >
        !
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className="absolute top-full left-0 z-20 mt-2 w-72 rounded-lg bg-ink px-3.5 py-2.5 text-[12.5px] leading-relaxed font-normal text-white shadow-lg"
        >
          {children}
        </span>
      )}
    </span>
  );
}

/** 운행별 총점 꺾은선 — 노란 점 · 검은 선 */
function TrendChart({ rows }: { rows: QualityTrendRow[] }) {
  const [active, setActive] = useState<number | null>(null);
  if (rows.length === 0) {
    return <p className="flex h-[200px] items-center justify-center text-[14px] text-ink-muted">운행을 마치면 여기에 추이가 그려져요</p>;
  }

  const W = 640;
  const H = 220;
  const PAD_X = 16;
  const TOP = 28;
  const BOTTOM = 196;
  const values = rows.map((r) => Number(r.totalScore));
  const lo = Math.max(0, Math.min(...values) - 8);
  const hi = Math.min(100, Math.max(...values) + 8);
  const span = hi - lo || 1;
  const x = (i: number) => (rows.length === 1 ? W / 2 : PAD_X + (i * (W - PAD_X * 2)) / (rows.length - 1));
  const y = (v: number) => BOTTOM - ((v - lo) / span) * (BOTTOM - TOP);
  const points = values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const a = active != null ? rows[active] : null;

  return (
    <div className="relative mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`운행 ${rows.length}회의 품질지수 추이`}>
        <line x1={0} x2={W} y1={H - 4} y2={H - 4} stroke="var(--color-line)" strokeWidth={1.5} />
        <polyline points={points} fill="none" stroke="var(--color-ink)" strokeWidth={3} strokeLinejoin="round" />
        {values.map((v, i) => (
          <g key={i}>
            <circle
              cx={x(i)}
              cy={y(v)}
              r={active === i ? 9 : 7}
              fill="var(--color-taxi)"
              stroke="var(--color-ink)"
              strokeWidth={2.5}
            />
            {/* 넓은 투명 영역으로 호버 · 포커스 */}
            <circle
              cx={x(i)}
              cy={y(v)}
              r={18}
              fill="transparent"
              tabIndex={0}
              aria-label={`${rows[i].title} · ${dotDate(rows[i].endedAt)} · ${fmt1(v)}점`}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className="cursor-pointer outline-none"
            />
          </g>
        ))}
      </svg>
      {a && active != null && (
        <div
          className={`pointer-events-none absolute -translate-y-full rounded-lg ${
            x(active) > W * 0.75 ? "-translate-x-[calc(100%-16px)]" : x(active) < W * 0.25 ? "-translate-x-4" : "-translate-x-1/2"
          } bg-ink px-3 py-1.5 text-xs whitespace-nowrap text-white`}
          style={{ left: `${(x(active) / W) * 100}%`, top: `${(y(values[active]) / H) * 100}%`, marginTop: -14 }}
        >
          <span className="font-bold text-taxi">{fmt1(values[active])}</span> · {dotDate(a.endedAt)}
          {a.status === "PROVISIONAL" && <span className="text-white/60"> · 임시</span>}
          <br />
          <span className="text-white/70">{a.title}</span>
        </div>
      )}
    </div>
  );
}

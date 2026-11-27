/**
 * 품질지수 산정 공식 — 팀 결정 (2026-11-02, B안 · 실행 중심 / 2026-11-27 체크리스트 단기·장기 분리)
 * 설계서 2-10 ② "산정 비율은 추후 확정" → 아래 값으로 확정
 *
 *   품질지수 = 설문 25% + 몰입도 15% + 이행률 40% + 성장 20%
 *
 * ① 체크리스트 (2026-11-27 변경)
 *    영수증이 발급되면 체크리스트가 바로 열리고, 7일 동안 체크할 수 있음 (하루 1번 알림)
 *      - 단기 항목: 1주일 안에 해야 할 "필수" 항목 → 이행률의 기본 점수
 *      - 장기 항목: 1주일 뒤에도 이어 갈 "선택" 항목 → 안 해도 감점 없음, 해내면 가산점
 *    이행률 = (단기 완료 수 + 장기 완료 수 × 2) ÷ 단기 항목 수 × 100   (최대 100점)
 *      예) 단기 3개 · 장기 2개: 단기 1개 = 33.3점, 장기 1개 = 66.7점
 *          단기 2개 + 장기 1개 완료 → (2 + 2) ÷ 3 × 100 = 133 → 100점
 *          단기 2개만 완료            → 2 ÷ 3 × 100        = 66.7점
 *    멘티가 항목을 하나 체크할 때마다 바로 품질지수에 반영됨
 *
 * ② 임시 점수 (PROVISIONAL)
 *    멘티가 아직 하나도 체크하지 않았으면 "채운 이행률"을 씀
 *      1순위: 그 멘토의 이전 멘티들의 실제 이행률 평균
 *      2순위(그 멘토의 첫 운행 등): 카풀링 전체 멘티들의 실제 이행률 평균
 *      3순위(서비스 초기라 아무 기록도 없음): CHECKLIST_FALLBACK_SCORE
 *    성장은 멘티의 다음 멘토링 전까지 없으므로 빼고, 남은 비중을 100% 로 맞춰 계산
 *
 * ③ 최종 점수 (FINAL)
 *    7일이 지나면 확정
 *      - 한 번이라도 체크했으면 → 체크한 결과 그대로 (안 한 단기 항목은 '안 함')
 *      - 7일 동안 하나도 체크 안 했으면 → ②와 같은 "채운 이행률"로 확정
 *        (멘티가 안 한 일로 멘토가 손해도 이득도 보지 않게)
 *    모든 항목(단기 + 장기)을 다 해내면 7일 전이라도 바로 확정
 *
 * ④ 누적 품질지수 — 최근 운행일수록 더 크게 반영
 *    바로 전 운행 100 → 그 전 85 → 그 전 72.25 … (한 번에 15% 씩 감소), 최근 20회까지만
 *
 * 공식이 바뀌면 이 파일만 고치면 됩니다. (화면 설명은 apps/web/src/lib/quality.ts 도 같이)
 */

export const QI_WEIGHTS = {
  survey: 0.25, // 하차 직후 설문 (멘티 만족도)
  engagement: 0.15, // 세션 중 멘티 몰입도
  checklist: 0.4, // 체크리스트 이행률 ← 카풀링의 핵심: "실제 행동으로 이어진 조언"
  growth: 0.2, // 다음 멘토링 발화 구체도 성장
} as const;

// ───────── 체크리스트 기간 · 점수 ─────────

/** 체크리스트를 체크할 수 있는 기간(일). 영수증 발급(하차) 직후 열림 */
export const CHECKLIST_WINDOW_DAYS = 7;

/** 장기(선택) 항목 1개의 가중치 = 단기 항목 1개의 몇 배인지 */
export const LONG_TERM_MULTIPLIER = 2;

/** 이행률 최대 점수 */
export const CHECKLIST_MAX_SCORE = 100;

// ───────── 이행률 채우기 ─────────

/** 채울 평균이 하나도 없을 때(서비스 초기) 쓰는 이행률 */
export const CHECKLIST_FALLBACK_SCORE = 50;

/**
 * 이행률이 없을 때(아직 체크 전 · 7일 동안 체크 안 함) 채워 넣을 점수
 * @param mentorAvg 그 멘토의 이전 멘티들의 실제 이행률 평균 (없으면 null)
 * @param globalAvg 카풀링 전체 멘티들의 실제 이행률 평균 (없으면 null)
 */
export function imputeChecklistScore(mentorAvg: number | null, globalAvg: number | null): number {
  if (mentorAvg !== null && mentorAvg !== undefined) return round2(mentorAvg);
  if (globalAvg !== null && globalAvg !== undefined) return round2(globalAvg);
  return CHECKLIST_FALLBACK_SCORE;
}

// ───────── 누적 ─────────

/** 한 운행 이전으로 갈 때마다 곱하는 값 (1 이면 단순 평균, 작을수록 최근 위주) */
export const RECENCY_DECAY = 0.85;

/** 누적 품질지수에 넣을 최근 운행 수 */
export const RECENT_LIMIT = 20;

// ───────── 계산 ─────────

export interface QiComponents {
  engagement: number | null;
  survey: number | null;
  /** 실제 이행률 또는 imputeChecklistScore() 로 채운 값 */
  checklist: number | null;
  growth: number | null;
}

/** 아직 측정되지 않은(null) 항목은 빼고, 남은 항목의 가중치를 다시 100% 로 맞춰 계산 */
export function totalScore(c: QiComponents): number {
  let sum = 0;
  let weight = 0;
  for (const key of Object.keys(QI_WEIGHTS) as (keyof QiComponents)[]) {
    const v = c[key];
    if (v === null || v === undefined) continue;
    sum += v * QI_WEIGHTS[key];
    weight += QI_WEIGHTS[key];
  }
  return weight === 0 ? 0 : round2(sum / weight);
}

/** 설문 4문항(1~5점) 평균 → 0~100 */
export function surveyToScore(avgOf4: number): number {
  return round2(((avgOf4 - 1) / 4) * 100);
}

export interface ChecklistCounts {
  shortDone: number;
  shortTotal: number;
  longDone: number;
  longTotal: number;
}

/**
 * 체크리스트 이행률 → 0~100. 항목이 하나도 없으면 null
 *   (단기 완료 + 장기 완료 × 2) ÷ 단기 수 × 100, 최대 100
 *   단기 항목이 없으면(예외) 장기 항목 비율로 계산
 */
export function checklistToScore(c: ChecklistCounts): number | null {
  if (c.shortTotal <= 0) {
    if (c.longTotal <= 0) return null;
    return round2((c.longDone / c.longTotal) * 100);
  }
  const raw = ((c.shortDone + c.longDone * LONG_TERM_MULTIPLIER) / c.shortTotal) * 100;
  return round2(Math.min(CHECKLIST_MAX_SCORE, raw));
}

/**
 * 발화 구체도 최소 탐지 변화량 (MDC95)
 * AI 팀 측정(2026-11-21, 루브릭 2.1 · jev-1.14.0): SEM 2.63점 → MDC95 7.3점 → 팀 결정 8점
 * 같은 내용을 다시 채점해도 이 정도는 흔들리므로, 이보다 작은 변화는 "진짜 성장"으로 보지 않음
 * (.env SPECIFICITY_MDC 로 바꿀 수 있음 · 루브릭이나 판정 모델이 바뀌면 AI 팀이 다시 잼)
 */
export const SPECIFICITY_MDC = 8;

/**
 * 발화 구체도 변화량(다음 - 이번) → 성장 점수 0~100
 *   |변화량| < MDC(8점) → 측정 오차 범위 → 50점(변화 없음)
 *   그 이상              → 50 + 변화량 × 2   (예: +12점 → 74점, -10점 → 30점)
 */
export function growthToScore(delta: number, mdc: number = SPECIFICITY_MDC): number {
  if (Math.abs(delta) < mdc) return 50;
  return round2(Math.min(100, Math.max(0, 50 + delta * 2)));
}

/**
 * 멘토 누적 품질지수 — 최근일수록 더 크게 반영
 * @param totalsNewestFirst 운행별 품질지수(임시 · 최종 모두), 최근 운행이 맨 앞
 *
 * 예) [80, 70, 90] → 가중치 [1, 0.85, 0.7225]
 *     (80×1 + 70×0.85 + 90×0.7225) ÷ (1 + 0.85 + 0.7225) = 79.42
 */
export function cumulativeScore(totalsNewestFirst: number[]): number {
  const recent = totalsNewestFirst.slice(0, RECENT_LIMIT);
  let sum = 0;
  let weight = 0;
  recent.forEach((score, i) => {
    const w = RECENCY_DECAY ** i;
    sum += score * w;
    weight += w;
  });
  return weight === 0 ? 0 : round2(sum / weight);
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

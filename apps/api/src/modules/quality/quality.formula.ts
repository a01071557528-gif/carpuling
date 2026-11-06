/**
 * 품질지수 산정 공식 — 팀 결정 (2026-11-02, B안 · 실행 중심)
 * 설계서 2-10 ② "산정 비율은 추후 확정" → 아래 값으로 확정
 *
 *   품질지수 = 설문 25% + 몰입도 15% + 이행률 40% + 성장 20%
 *
 * ① 임시 점수 (PROVISIONAL) — 화면에 보여 줌
 *    이행 체크 전이라 이행률이 아직 없으므로 "채운 이행률"을 씀
 *      1순위: 그 멘토의 이전 멘티들이 실제로 제출한 이행률 평균
 *      2순위(그 멘토의 첫 운행 등): 카풀링 전체 멘티들의 제출 이행률 평균
 *      3순위(서비스 초기라 아무 기록도 없음): CHECKLIST_FALLBACK_SCORE
 *    성장은 멘티의 다음 멘토링 전까지 없으므로 빼고, 남은 비중을 100% 로 맞춰 계산
 *
 * ② 최종 점수 (FINAL)
 *    이행 체크는 D+14 에 열리고 7일 동안(D+21 까지) 제출 가능
 *      - 제출하면 → 실제 이행률로 확정
 *      - D+21 까지 미제출 → ①과 같은 "채운 이행률"로 확정
 *        (멘티가 안 한 일로 멘토가 손해도 이득도 보지 않게)
 *    멘티 쪽 장치: 미제출 영수증이 있으면 다음 탑승 전에 먼저 체크 · D+20 에 마지막 알림
 *
 * ③ 누적 품질지수 — 최근 운행일수록 더 크게 반영
 *    바로 전 운행 100 → 그 전 85 → 그 전 72.25 … (한 번에 15% 씩 감소), 최근 20회까지만
 *
 * 공식이 바뀌면 이 파일만 고치면 됩니다. 나머지 코드는 이 함수 · 값들만 사용합니다.
 */

export const QI_WEIGHTS = {
  survey: 0.25, // 하차 직후 설문 (멘티 만족도)
  engagement: 0.15, // 세션 중 멘티 몰입도
  checklist: 0.4, // D+14 체크리스트 이행률 ← 카풀링의 핵심: "실제 행동으로 이어진 조언"
  growth: 0.2, // 다음 멘토링 발화 구체도 성장
} as const;

// ───────── 이행 체크 기한 · 알림 ─────────

/** 이행 체크가 열리는 날 (영수증 발급 후 며칠). 실제 값은 .env CHECKLIST_DUE_DAYS (시연 시 0) */
export const CHECKLIST_OPEN_DAYS = 14;

/** 열린 뒤 며칠 동안 제출 가능한지. 이 기간이 지나면 미제출로 최종 확정 (D+14 + 7 = D+21) */
export const CHECKLIST_GRACE_DAYS = 7;

/** 유예 마지막 날 알림: 열린 날로부터 며칠 뒤 (D+14 + 6 = D+20) */
export const CHECKLIST_LAST_REMIND_AFTER_OPEN_DAYS = CHECKLIST_GRACE_DAYS - 1;

// ───────── 이행률 채우기 ─────────

/** 채울 평균이 하나도 없을 때(서비스 초기) 쓰는 이행률 */
export const CHECKLIST_FALLBACK_SCORE = 50;

/**
 * 이행률이 없을 때(임시 점수 · 미제출 최종) 채워 넣을 점수
 * @param mentorAvg 그 멘토의 이전 멘티들이 실제 제출한 이행률 평균 (없으면 null)
 * @param globalAvg 카풀링 전체 멘티들의 제출 이행률 평균 (없으면 null)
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

/** 체크리스트 이행률 → 0~100. 항목이 없으면 null */
export function checklistToScore(done: number, total: number): number | null {
  if (total <= 0) return null;
  return round2((done / total) * 100);
}

/**
 * 발화 구체도 변화량(다음 - 이번) → 성장 점수 0~100
 * 50 = 변화 없음, 구체도가 1점 오를 때마다 +2 (팀 확인 필요: 변화 없음을 50 으로 볼지)
 */
export function growthToScore(delta: number): number {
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
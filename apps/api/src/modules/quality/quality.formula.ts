/**
 * 품질지수 산정 공식 — ⚠️ 팀에서 아직 확정하지 않은 임시값입니다. (설계서 2-10 ② "산정 비율은 추후 확정")
 * 공식이 정해지면 이 파일만 고치면 됩니다. 나머지 코드는 이 함수들만 호출합니다.
 */

export const QI_WEIGHTS = {
  engagement: 0.25, // 세션 중 멘티 몰입도
  survey: 0.35, // 하차 직후 설문
  checklist: 0.25, // D+14 체크리스트 이행률
  growth: 0.15, // 다음 멘토링 발화 구체도 성장
} as const;

export interface QiComponents {
  engagement: number | null;
  survey: number | null;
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

/**
 * 발화 구체도 변화량(다음 - 이번) → 성장 점수 0~100
 * 50 = 변화 없음, 구체도가 1점 오를 때마다 +2 (임시)
 */
export function growthToScore(delta: number): number {
  return round2(Math.min(100, Math.max(0, 50 + delta * 2)));
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

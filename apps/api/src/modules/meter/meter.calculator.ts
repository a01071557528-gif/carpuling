/**
 * 미터기 요금 계산 (순수 함수 — 단위 테스트하기 쉽게 분리)
 *
 * 요금 = 기본 요금 + ceil(초과 시간 / 10분) × 10분당 추가 요금
 * 예) 기본 40분 · 30,000원 · 10분당 5,000원, 52분 진행 → 30,000 + 2 × 5,000 = 40,000원
 */
export interface FareTable {
  baseMinutes: number;
  baseFee: number;
  extraFeePer10min: number;
}

export function calculateFee(fare: FareTable, elapsedSec: number): number {
  const overSec = Math.max(0, elapsedSec - fare.baseMinutes * 60);
  return fare.baseFee + Math.ceil(overSec / 600) * fare.extraFeePer10min;
}

/** 추가요금 안내: 허용 시간 종료 3분 전 (설계서 1-7 "기본 시간 −3분") */
export const WARN_BEFORE_SEC = 180;
export const TICK_INTERVAL_MS = 10_000;
export const EXTEND_MINUTES = 10;

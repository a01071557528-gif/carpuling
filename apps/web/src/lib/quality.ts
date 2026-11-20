import type { QualityReportStatus } from "@carpuling/shared";
import { api } from "./api";

/** numeric 컬럼은 문자열로 올 수 있어 number | string */
type Num = number | string;

export interface QualityTrendRow {
  sessionId: Num;
  title: string;
  endedAt: string;
  surveyScore: Num;
  /** 몰입도 데이터가 없으면 null */
  engagementScore: Num | null;
  checklistScore: Num | null;
  /** true 면 이행 체크 전 → 멘토 평균으로 채운 값 */
  checklistImputed: boolean;
  growthScore: Num | null;
  totalScore: Num;
  status: QualityReportStatus;
}

/** GET /quality/me — S-09 운행리포트 */
export interface QualityDashboard {
  cumulativeQi: Num;
  change: number | null;
  breakdown: { engagement: number | null; survey: number | null; checklist: number | null; growth: number | null };
  /** 오래된 운행부터 */
  trend: QualityTrendRow[];
  /** 멘티 한마디 (익명, 최신순) */
  comments: { comment: string; submittedAt: string }[];
}

export function getQualityDashboard(token: string) {
  return api<QualityDashboard>("/quality/me", { token });
}

/** 백엔드 누적 QI 계산 창 (quality.formula.ts RECENT_LIMIT 과 맞춤) */
export const QI_RECENT_LIMIT = 20;

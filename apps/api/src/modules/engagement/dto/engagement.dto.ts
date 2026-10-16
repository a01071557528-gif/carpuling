import { IsDateString, IsInt, IsNumber, Max, Min } from 'class-validator';
import { EngagementTickPayload } from '@carpuling/shared';

/** 브라우저(MediaPipe FaceMesh)가 5초마다 보내는 수치 — 원본 영상 없음 */
export class EngagementTickDto implements EngagementTickPayload {
  @IsInt() @Min(1)
  sessionId!: number;

  @IsInt() @Min(0) @Max(100)
  score!: number;

  @IsNumber() @Min(0) @Max(1)
  gazeRatio!: number;

  @IsInt() @Min(0) @Max(100)
  nodCount!: number;

  @IsInt() @Min(0) @Max(5)
  absentSec!: number;

  @IsDateString()
  measuredAt!: string;
}

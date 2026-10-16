import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min, MinLength } from 'class-validator';
import { SessionType } from '@carpuling/shared';

/** S-02 배차 요청 — POST /sessions */
export class CreateSessionDto {
  @IsIn(Object.values(SessionType))
  type!: SessionType;

  @IsString() @Length(1, 100)
  title!: string;

  /** 미터기 요금표: 기본 시간(분) */
  @IsOptional() @IsInt() @Min(10) @Max(240)
  baseMinutes?: number;

  /** 기본 요금(원) */
  @IsInt() @Min(0)
  baseFee!: number;

  /** 10분당 추가 요금(원) */
  @IsOptional() @IsInt() @Min(0)
  extraFeePer10min?: number;

  /** 1:N 일 때만 사용 (2 ~ 50) */
  @IsOptional() @IsInt() @Min(2) @Max(50)
  maxParticipants?: number;
}

/** S-03 승차 · 목적지 입력 — POST /sessions/:id/participants */
export class JoinSessionDto {
  /** 목적지(목표) 10자 이상 */
  @IsString() @MinLength(10)
  destination!: string;

  /** 준비도 1(이제 시작) ~ 5(경쟁력 갖춤) */
  @IsInt() @Min(1) @Max(5)
  readinessLevel!: number;
}

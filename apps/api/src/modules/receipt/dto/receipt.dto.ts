import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** S-06 하차 설문 — 4문항 5점 척도 */
export class SubmitSurveyDto {
  @IsInt() @Min(1) @Max(5)
  qSatisfaction!: number;

  @IsInt() @Min(1) @Max(5)
  qGoal!: number;

  @IsInt() @Min(1) @Max(5)
  qClarity!: number;

  @IsInt() @Min(1) @Max(5)
  qRecommend!: number;

  /** 멘토에게 한마디 (선택, 500자) */
  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ChecklistCheckDto {
  @IsInt() @Min(1)
  itemId!: number;

  @IsBoolean()
  isDone!: boolean;
}

/** S-08 이행 체크 제출 */
export class SubmitChecklistDto {
  @ValidateNested({ each: true })
  @Type(() => ChecklistCheckDto)
  @ArrayMinSize(1)
  items!: ChecklistCheckDto[];
}

/** 체크리스트 항목 하나 체크 / 해제 (누르는 즉시 저장 · 품질지수 반영) */
export class CheckItemDto {
  @IsBoolean()
  isDone!: boolean;
}

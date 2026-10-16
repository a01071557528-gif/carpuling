import { IsInt, IsString, Length, Min } from 'class-validator';

/** AI STT Worker → 백엔드: 약 3초 단위 발화 청크 */
export class AppendTranscriptDto {
  @IsInt() @Min(1)
  sessionId!: number;

  @IsInt() @Min(1)
  speakerId!: number;

  @IsString() @Length(1, 5000)
  text!: string;

  @IsInt() @Min(0)
  startMs!: number;

  @IsInt() @Min(0)
  endMs!: number;
}

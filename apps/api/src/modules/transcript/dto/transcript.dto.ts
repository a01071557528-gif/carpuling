import { IsInt, IsString, Length, Min } from 'class-validator';

/** AI STT Worker → 백엔드: 하차 후 녹음 파일을 인식한 문장 하나 */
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

/** AI → 백엔드: 이 세션의 녹음 인식이 모두 끝났음 (문장들이 다 도착한 뒤에 옴) */
export class CompleteTranscriptDto {
  @IsInt() @Min(1)
  sessionId!: number;
}

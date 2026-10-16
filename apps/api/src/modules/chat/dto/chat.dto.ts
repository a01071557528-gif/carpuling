import { IsInt, IsString, Length, Min } from 'class-validator';
import { ChatSendPayload } from '@carpuling/shared';

export class ChatSendDto implements ChatSendPayload {
  @IsInt() @Min(1)
  sessionId!: number;

  @IsString() @Length(1, 1000)
  content!: string;
}

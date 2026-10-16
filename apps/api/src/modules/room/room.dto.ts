import { IsIn, IsInt, IsObject, IsOptional, IsString, Min } from 'class-validator';
import { RoomJoinPayload } from '@carpuling/shared';

export class RoomJoinDto implements RoomJoinPayload {
  @IsInt() @Min(1)
  sessionId!: number;
}

export class CreateTransportDto {
  @IsInt() @Min(1)
  sessionId!: number;

  /** send = 내 영상 송신용, recv = 상대 영상 수신용 */
  @IsIn(['send', 'recv'])
  direction!: 'send' | 'recv';
}

export class ConnectTransportDto {
  @IsInt() @Min(1)
  sessionId!: number;

  @IsString()
  transportId!: string;

  @IsObject()
  dtlsParameters!: Record<string, unknown>;
}

export class ProduceDto {
  @IsInt() @Min(1)
  sessionId!: number;

  @IsString()
  transportId!: string;

  @IsIn(['audio', 'video'])
  kind!: 'audio' | 'video';

  @IsObject()
  rtpParameters!: Record<string, unknown>;

  /** 화면공유 구분 등 */
  @IsOptional() @IsObject()
  appData?: Record<string, unknown>;
}

export class ConsumeDto {
  @IsInt() @Min(1)
  sessionId!: number;

  @IsString()
  transportId!: string;

  @IsString()
  producerId!: string;

  @IsObject()
  rtpCapabilities!: Record<string, unknown>;
}

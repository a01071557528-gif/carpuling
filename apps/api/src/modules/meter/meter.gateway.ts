import { UseFilters, UsePipes, ValidationPipe } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { IsBoolean, IsInt, Min } from 'class-validator';
import type { Socket } from 'socket.io';
import { ClientEvents, MeterExtendPayload } from '@carpuling/shared';
import { WsAllExceptionsFilter } from '../../common/filters/ws-exception.filter';
import { requireJoined } from '../../common/realtime/socket-session';
import { MeterService } from './meter.service';

class MeterExtendDto implements MeterExtendPayload {
  @IsInt() @Min(1)
  sessionId!: number;

  @IsBoolean()
  extend!: boolean;
}

@WebSocketGateway()
@UseFilters(new WsAllExceptionsFilter())
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class MeterGateway {
  constructor(private readonly meter: MeterService) {}

  /** S-04 ② 추가요금 안내 → 10분 연장 / 정시 종료 (멘토 전용) */
  @SubscribeMessage(ClientEvents.METER_EXTEND)
  onExtend(@ConnectedSocket() client: Socket, @MessageBody() dto: MeterExtendDto) {
    requireJoined(client, dto.sessionId, 'MENTOR');
    return this.meter.extend(dto.sessionId, dto.extend);
  }
}

import { UseFilters, UsePipes, ValidationPipe } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { ClientEvents } from '@carpuling/shared';
import { WsAllExceptionsFilter } from '../../common/filters/ws-exception.filter';
import { requireJoined } from '../../common/realtime/socket-session';
import { EngagementTickDto } from './dto/engagement.dto';
import { EngagementService } from './engagement.service';

@WebSocketGateway()
@UseFilters(new WsAllExceptionsFilter())
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class EngagementGateway {
  constructor(private readonly engagement: EngagementService) {}

  /** engagement:tick — 멘티만 전송 가능 */
  @SubscribeMessage(ClientEvents.ENGAGEMENT_TICK)
  async onTick(@ConnectedSocket() client: Socket, @MessageBody() dto: EngagementTickDto) {
    const joined = requireJoined(client, dto.sessionId, 'MENTEE');
    await this.engagement.record(joined.participantId!, dto);
  }
}

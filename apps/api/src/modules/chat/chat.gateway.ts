import { UseFilters, UsePipes, ValidationPipe } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { ClientEvents } from '@carpuling/shared';
import { WsAllExceptionsFilter } from '../../common/filters/ws-exception.filter';
import { requireJoined, socketUser } from '../../common/realtime/socket-session';
import { ChatService } from './chat.service';
import { ChatSendDto } from './dto/chat.dto';

/** 1:N 채팅 · 질문 (FR-07) — Redis Adapter 로 다중 서버 브로드캐스트 */
@WebSocketGateway()
@UseFilters(new WsAllExceptionsFilter())
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class ChatGateway {
  constructor(private readonly chat: ChatService) {}

  @SubscribeMessage(ClientEvents.CHAT_SEND)
  onSend(@ConnectedSocket() client: Socket, @MessageBody() dto: ChatSendDto) {
    requireJoined(client, dto.sessionId);
    return this.chat.send(dto.sessionId, socketUser(client), dto.content);
  }
}

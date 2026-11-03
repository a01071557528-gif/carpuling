import { UseFilters, UsePipes, ValidationPipe } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import {
  ClientEvents,
  RoomJoinAck,
  RoomParticipantsPayload,
  ServerEvents,
  SessionEndedPayload,
  SessionStatus,
} from '@carpuling/shared';
import { DomainEvent, SessionEndedEvent, SessionStartedEvent } from '../../common/events';
import { WsAllExceptionsFilter } from '../../common/filters/ws-exception.filter';
import { RealtimeService, rooms } from '../../common/realtime/realtime.service';
import {
  SocketData,
  forgetJoin,
  rememberJoin,
  requireJoined,
  socketUser,
} from '../../common/realtime/socket-session';
import { SessionService } from '../session/session.service';
import { MediasoupService } from './mediasoup.service';
import { ConnectTransportDto, ConsumeDto, CreateTransportDto, ProduceDto, RoomJoinDto } from './room.dto';
 
/** 클라이언트 → 서버: 지금 세션방에서 보내고 있는 영상 목록 요청 (TODO: packages/shared ClientEvents 로 옮기기) */
const MEDIA_GET_PRODUCERS = 'media:getProducers';
 
/**
 * 세션방 관리 + WebRTC 시그널링 (FR-05, 설계서 1-6 ③)
 * 클라이언트 연결: io(API_URL, { auth: { token: accessToken } })
 */
@WebSocketGateway()
@UseFilters(new WsAllExceptionsFilter())
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class RoomGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
 
  constructor(
    private readonly sessions: SessionService,
    private readonly mediasoup: MediasoupService,
    private readonly realtime: RealtimeService,
  ) {}
 
  afterInit(server: Server) {
    this.realtime.setServer(server);
  }
 
  async handleConnection(client: Socket) {
    // 개인 알림용 room (notification:new)
    await client.join(rooms.user(socketUser(client).userId));
  }
 
  async handleDisconnect(client: Socket) {
    const joined = (client.data as SocketData).sessions ?? {};
    const userId = socketUser(client).userId;
    for (const sessionId of Object.keys(joined).map(Number)) {
      await this.mediasoup.closePeer(sessionId, userId); // 끊긴 사람의 영상 정리 → 다른 사람에게 media:producerClosed
      await this.broadcastParticipants(sessionId);
    }
  }
 
  /** room:join — 멘토 또는 탑승한 멘티만 입장 가능. ack 로 역할 · rtpCapabilities 반환 */
  @SubscribeMessage(ClientEvents.ROOM_JOIN)
  async onJoin(@ConnectedSocket() client: Socket, @MessageBody() dto: RoomJoinDto): Promise<RoomJoinAck> {
    const user = socketUser(client);
    const m = await this.sessions.getMembership(dto.sessionId, user.userId);
    if (m.session.status === SessionStatus.ENDED) throw new WsException('이미 종료된 운행입니다.');
 
    await client.join(rooms.session(dto.sessionId));
    if (m.role === 'MENTOR') await client.join(rooms.mentor(dto.sessionId));
    rememberJoin(client, dto.sessionId, { role: m.role, participantId: m.participantId });
 
    const router = await this.mediasoup.getOrCreateRouter(dto.sessionId);
    await this.broadcastParticipants(dto.sessionId);
 
    return { role: m.role, participantId: m.participantId, rtpCapabilities: router?.rtpCapabilities ?? null };
  }
 
  @SubscribeMessage(ClientEvents.ROOM_LEAVE)
  async onLeave(@ConnectedSocket() client: Socket, @MessageBody() dto: RoomJoinDto) {
    await client.leave(rooms.session(dto.sessionId));
    await client.leave(rooms.mentor(dto.sessionId));
    forgetJoin(client, dto.sessionId);
    await this.mediasoup.closePeer(dto.sessionId, socketUser(client).userId);
    await this.broadcastParticipants(dto.sessionId);
    return { ok: true };
  }
 
  // ───────── mediasoup 시그널링 ─────────
 
  @SubscribeMessage(ClientEvents.MEDIA_CREATE_TRANSPORT)
  createTransport(@ConnectedSocket() client: Socket, @MessageBody() dto: CreateTransportDto) {
    requireJoined(client, dto.sessionId);
    return this.mediasoup.createWebRtcTransport(socketUser(client).userId, dto);
  }
 
  @SubscribeMessage(ClientEvents.MEDIA_CONNECT_TRANSPORT)
  async connectTransport(@ConnectedSocket() client: Socket, @MessageBody() dto: ConnectTransportDto) {
    requireJoined(client, dto.sessionId);
    await this.mediasoup.connectTransport(socketUser(client).userId, dto);
    return { ok: true };
  }
 
  @SubscribeMessage(ClientEvents.MEDIA_PRODUCE)
  async produce(@ConnectedSocket() client: Socket, @MessageBody() dto: ProduceDto) {
    const joined = requireJoined(client, dto.sessionId);
    const user = socketUser(client);
    // 역할은 클라이언트가 보낸 값이 아니라 입장할 때 서버가 확인한 값을 씀 (STT 대화록의 role)
    const producer = await this.mediasoup.produce(user.userId, dto, joined.role);
    client.to(rooms.session(dto.sessionId)).emit(ServerEvents.MEDIA_NEW_PRODUCER, {
      producerId: producer.id,
      userId: user.userId,
      kind: dto.kind,
    });
    return producer;
  }
 
  /** 늦게 들어온 사람: recv transport 를 만든 뒤 이걸로 기존 영상 목록을 받아 하나씩 consume */
  @SubscribeMessage(MEDIA_GET_PRODUCERS)
  getProducers(@ConnectedSocket() client: Socket, @MessageBody() dto: RoomJoinDto) {
    requireJoined(client, dto.sessionId);
    return this.mediasoup.listProducers(dto.sessionId, socketUser(client).userId);
  }
 
  @SubscribeMessage(ClientEvents.MEDIA_CONSUME)
  consume(@ConnectedSocket() client: Socket, @MessageBody() dto: ConsumeDto) {
    requireJoined(client, dto.sessionId);
    return this.mediasoup.consume(socketUser(client).userId, dto);
  }
 
  // ───────── 도메인 이벤트 → 소켓 알림 ─────────
 
  @OnEvent(DomainEvent.SessionStarted)
  onSessionStarted(e: SessionStartedEvent) {
    this.server.to(rooms.session(e.sessionId)).emit(ServerEvents.SESSION_STARTED, {
      sessionId: e.sessionId,
      startedAt: e.startedAt.toISOString(),
    });
  }
 
  @OnEvent(DomainEvent.SessionEnded)
  async onSessionEnded(e: SessionEndedEvent) {
    const payload: SessionEndedPayload = { sessionId: e.sessionId, endedAt: e.endedAt.toISOString() };
    // 프론트는 이 이벤트를 받으면 멘티 → S-06 하차 설문, 멘토 → 운행 이력으로 이동
    this.server.to(rooms.session(e.sessionId)).emit(ServerEvents.SESSION_ENDED, payload);
    await this.mediasoup.closeRouter(e.sessionId);
    this.server.in(rooms.session(e.sessionId)).socketsLeave([rooms.session(e.sessionId), rooms.mentor(e.sessionId)]);
  }
 
  /** 현재 세션방에 접속 중인 사용자 목록 (Redis Adapter 사용 시 다른 서버의 소켓도 포함) */
  private async broadcastParticipants(sessionId: number) {
    const sockets = await this.server.in(rooms.session(sessionId)).fetchSockets();
    const seen = new Map<number, RoomParticipantsPayload['members'][number]>();
    for (const s of sockets) {
      const data = s.data as SocketData;
      const joined = data.sessions?.[sessionId];
      if (!joined) continue;
      seen.set(data.user.userId, { userId: data.user.userId, name: data.user.name, role: joined.role });
    }
    const payload: RoomParticipantsPayload = { sessionId, members: [...seen.values()] };
    this.server.to(rooms.session(sessionId)).emit(ServerEvents.ROOM_PARTICIPANTS, payload);
  }
}
import { Injectable, Logger } from '@nestjs/common';
import type { Server } from 'socket.io';

/** 소켓 room 이름 규칙 — 한 곳에서만 정의합니다. */
export const rooms = {
  session: (sessionId: number) => `session:${sessionId}`,
  /** 멘토 전용 room: 몰입도 게이지, 추가요금 안내 */
  mentor: (sessionId: number) => `session:${sessionId}:mentor`,
  user: (userId: number) => `user:${userId}`,
};

/**
 * Gateway 가 아닌 Service(미터기, STT, 몰입도 등)에서 소켓 이벤트를 보낼 때 사용합니다.
 * Redis Adapter 덕분에 서버가 여러 대여도 모든 클라이언트에게 전달됩니다.
 * 서버 인스턴스는 RoomGateway.afterInit() 에서 등록됩니다.
 */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private server?: Server;

  setServer(server: Server) {
    this.server = server;
  }

  toSession(sessionId: number, event: string, payload: unknown) {
    this.emit(rooms.session(sessionId), event, payload);
  }

  toMentor(sessionId: number, event: string, payload: unknown) {
    this.emit(rooms.mentor(sessionId), event, payload);
  }

  toUser(userId: number, event: string, payload: unknown) {
    this.emit(rooms.user(userId), event, payload);
  }

  private emit(room: string, event: string, payload: unknown) {
    if (!this.server) {
      this.logger.warn(`소켓 서버 초기화 전 emit 시도: ${event}`);
      return;
    }
    this.server.to(room).emit(event, payload);
  }
}

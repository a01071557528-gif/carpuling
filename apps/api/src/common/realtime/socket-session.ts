import { WsException } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { AuthUser } from '../decorators/current-user.decorator';

/** room:join 성공 시 소켓에 기억해 두는 세션별 정보 (매 이벤트마다 DB 조회하지 않기 위함) */
export interface JoinedSession {
  role: 'MENTOR' | 'MENTEE';
  participantId: number | null;
}

export interface SocketData {
  user: AuthUser;
  sessions?: Record<number, JoinedSession>;
}

export function socketUser(client: Socket): AuthUser {
  return (client.data as SocketData).user;
}

export function rememberJoin(client: Socket, sessionId: number, info: JoinedSession) {
  const data = client.data as SocketData;
  data.sessions = { ...(data.sessions ?? {}), [sessionId]: info };
}

export function forgetJoin(client: Socket, sessionId: number) {
  const data = client.data as SocketData;
  if (data.sessions) delete data.sessions[sessionId];
}

/** room:join 을 먼저 하지 않은 세션에 대한 이벤트는 거부 */
export function requireJoined(client: Socket, sessionId: number, role?: 'MENTOR' | 'MENTEE'): JoinedSession {
  const joined = (client.data as SocketData).sessions?.[sessionId];
  if (!joined) throw new WsException('먼저 room:join 으로 세션방에 입장해야 합니다.');
  if (role && joined.role !== role) throw new WsException(`${role} 만 보낼 수 있는 이벤트입니다.`);
  return joined;
}

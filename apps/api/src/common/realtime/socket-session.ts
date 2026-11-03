import { WsException } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { AuthUser } from '../decorators/current-user.decorator';

/** room:join 성공 시 소켓에 기억해 두는 세션별 정보 (매 이벤트마다 DB 조회하지 않기 위함) */
//메모의 모양
export interface JoinedSession {
  role: 'MENTOR' | 'MENTEE';
  participantId: number | null;
}

//소켓 하나에 붙는 메모장 전체
export interface SocketData {
  user: AuthUser;
  sessions?: Record<number, JoinedSession>; //Record<number, JoinedSession>은 "세션 번호 → 메모" 모양의 표
}

//메모장에서 사람 정보 꺼내기, 게이트웨이에서 "누가 보냈지?"
export function socketUser(client: Socket): AuthUser {
  return (client.data as SocketData).user;
}

//세션방 입장 메모 추가, room:join 성공 직후
export function rememberJoin(client: Socket, sessionId: number, info: JoinedSession) {
  const data = client.data as SocketData;
  data.sessions = { ...(data.sessions ?? {}), [sessionId]: info };
}

//세션방 메모 지우기, room:leave
export function forgetJoin(client: Socket, sessionId: number) {
  const data = client.data as SocketData;
  if (data.sessions) delete data.sessions[sessionId];
}

/** room:join 을 먼저 하지 않은 세션에 대한 이벤트는 거부 */
//소켓의 경비원(socket의 guard 역할)
export function requireJoined(client: Socket, sessionId: number, role?: 'MENTOR' | 'MENTEE'): JoinedSession {
  const joined = (client.data as SocketData).sessions?.[sessionId];
  if (!joined) throw new WsException('먼저 room:join 으로 세션방에 입장해야 합니다.');
  if (role && joined.role !== role) throw new WsException(`${role} 만 보낼 수 있는 이벤트입니다.`);
  return joined;
}

/*1. 이 세션방 메모가 없으면 → "먼저 입장하세요"
2. 역할을 지정했는데 다르면 → “MENTEE 만 보낼 수 있는 이벤트입니다”
3. 통과하면 메모를 돌려줌. 게이트웨이는 여기서 participantId를 바로 꺼내 써요.
*/
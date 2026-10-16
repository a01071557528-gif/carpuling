/**
 * Socket.io 이벤트 이름과 페이로드 타입 — 프론트(useSocketEvent)와 백엔드(Gateway)가 같은 파일을 사용합니다.
 * 이벤트 이름을 바꿀 때는 반드시 여기서만 바꾸세요.
 *
 * 연결 방법: io(API_URL, { auth: { token: accessToken } })
 */

export const ClientEvents = {
  // 세션방 (RoomGateway)
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  // mediasoup 시그널링 (RoomGateway → MediasoupService)
  MEDIA_CREATE_TRANSPORT: 'media:createTransport',
  MEDIA_CONNECT_TRANSPORT: 'media:connectTransport',
  MEDIA_PRODUCE: 'media:produce',
  MEDIA_CONSUME: 'media:consume',
  // 채팅 (ChatGateway) — 1:N
  CHAT_SEND: 'chat:send',
  // 몰입도 (EngagementGateway) — 멘티 브라우저가 5초마다 전송
  ENGAGEMENT_TICK: 'engagement:tick',
  // 미터기 (MeterGateway) — 멘토가 추가요금 안내 팝업에서 선택
  METER_EXTEND: 'meter:extend',
} as const;

export const ServerEvents = {
  ROOM_PARTICIPANTS: 'room:participants',
  SESSION_STARTED: 'session:started',
  SESSION_ENDED: 'session:ended',
  MEDIA_NEW_PRODUCER: 'media:newProducer',
  STT_SEGMENT: 'stt:segment',
  CHAT_MESSAGE: 'chat:message',
  CHAT_QUESTION: 'chat:question',
  ENGAGEMENT_UPDATE: 'engagement:update', // 멘토 전용
  METER_TICK: 'meter:tick',
  METER_WARN: 'meter:warn', // 멘토 전용
  METER_EXTENDED: 'meter:extended',
  NOTIFICATION: 'notification:new',
  ERROR: 'exception',
} as const;

// ───────── Client → Server payloads ─────────

export interface RoomJoinPayload {
  sessionId: number;
}

export interface ChatSendPayload {
  sessionId: number;
  content: string;
}

/** MediaPipe FaceMesh 결과 — 원본 영상은 보내지 않고 수치만 전송 */
export interface EngagementTickPayload {
  sessionId: number;
  score: number; // 0 ~ 100
  gazeRatio: number; // 0 ~ 1
  nodCount: number;
  absentSec: number; // 0 ~ 5
  measuredAt: string; // ISO 8601
}

export interface MeterExtendPayload {
  sessionId: number;
  /** true = 10분 연장, false = 정시 종료 */
  extend: boolean;
}

// ───────── Server → Client payloads ─────────

export interface RoomJoinAck {
  role: 'MENTOR' | 'MENTEE';
  participantId: number | null;
  /** mediasoup Router의 rtpCapabilities (mediasoup 연동 전에는 null) */
  rtpCapabilities: unknown | null;
}

export interface RoomParticipantsPayload {
  sessionId: number;
  members: { userId: number; name: string; role: 'MENTOR' | 'MENTEE' }[];
}

export interface SttSegmentPayload {
  sessionId: number;
  speakerId: number;
  text: string;
  startMs: number;
  endMs: number;
}

export interface ChatMessagePayload {
  messageId: number;
  sessionId: number;
  senderId: number;
  senderName: string;
  content: string;
  isQuestion: boolean;
  sentAt: string;
}

export interface EngagementUpdatePayload {
  sessionId: number;
  participantId: number;
  score: number;
  /** 세션 전체 멘티의 최근 평균 (1:N 합승 상태 바) */
  average: number;
}

export interface MeterTickPayload {
  sessionId: number;
  elapsedSec: number;
  /** 기본 시간 + 연장 시간 (분) */
  allowedMinutes: number;
  currentFee: number;
}

export interface MeterWarnPayload {
  sessionId: number;
  remainingSec: number;
  extraFeePer10min: number;
}

export interface MeterExtendedPayload {
  sessionId: number;
  allowedMinutes: number;
}

export interface SessionEndedPayload {
  sessionId: number;
  endedAt: string;
}

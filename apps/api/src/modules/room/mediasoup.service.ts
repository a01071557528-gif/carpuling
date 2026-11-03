import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as mediasoup from 'mediasoup';
import type { types } from 'mediasoup';
import { RealtimeService } from '../../common/realtime/realtime.service';
import { ConnectTransportDto, ConsumeDto, CreateTransportDto, ProduceDto } from './room.dto';
 
/**
 * mediasoup SFU 래퍼 — 설계서 1-2 / 1-7 (FR-05)
 *
 * 등장인물
 *   Worker    = 영상 처리 프로그램 (서버가 켜질 때 생성)
 *   Router    = 세션방 하나 (세션마다 1개)
 *   Transport = 사람 1명 ↔ 서버 사이 통로 (보내기용 send · 받기용 recv, 사람마다 2개)
 *   Producer  = "내 카메라/마이크를 보낼게요"
 *   Consumer  = "저 사람 영상을 받을게요"
 *
 * 연결 순서 (프론트 기준)
 *   room:join → media:createTransport(send/recv) → media:connectTransport
 *   → media:produce (내 영상 보내기) / media:getProducers + media:consume (남의 영상 받기)
 *
 * 구현됨: 구현 순서 1~9  ·  8) STT 분기는 stt-bridge.service.ts 가 담당 (이 파일은 마이크가 켜지면 알려 주기만)
 *
 * 주의: Router 는 이 프로세스 메모리에 있으므로 같은 세션의 소켓은 같은 서버로 붙어야 합니다.
 *       (서버 1대로 시연할 때는 신경 쓰지 않아도 됨)
 */
 
/** 서버 → 클라이언트: 내가 받던 영상의 보내는 쪽이 꺼짐 (TODO: packages/shared ServerEvents 로 옮기기) */
export const MEDIA_PRODUCER_CLOSED = 'media:producerClosed';
 
/** createRouter 가 받는 코덱 타입을 그대로 사용 (mediasoup 버전이 달라도 맞음) */
type RouterCodecs = NonNullable<NonNullable<Parameters<types.Worker['createRouter']>[0]>['mediaCodecs']>;
 
/** 세션방에서 쓸 코덱: 음성 opus, 영상 VP8 */
const MEDIA_CODECS: RouterCodecs = [
  { kind: 'audio', mimeType: 'audio/opus', clockRate: 48000, channels: 2 },
  {
    kind: 'video',
    mimeType: 'video/VP8',
    clockRate: 90000,
    parameters: { 'x-google-start-bitrate': 1000 },
  },
];
 
/** 세션방 안의 사람 한 명이 가진 통로 · 보내는 영상 · 받는 영상 */
interface Peer {
  transports: Map<string, types.WebRtcTransport>;
  producers: Map<string, types.Producer>;
  consumers: Map<string, types.Consumer>;
}
 
/** 세션방 하나 = Router 1개 + 사람들 */
interface Room {
  router: types.Router;
  peers: Map<number, Peer>; // key = userId
}
 
export interface ProducerInfo {
  producerId: string;
  userId: number;
  kind: types.MediaKind;
}
 
/** 마이크(오디오 producer)가 켜졌을 때 STT 분기(stt-bridge.service.ts)에 넘기는 정보 */
export interface AudioProducerInfo {
  sessionId: number;
  userId: number;
  role: 'MENTOR' | 'MENTEE';
  producer: types.Producer;
  router: types.Router;
}
 
@Injectable()
export class MediasoupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediasoupService.name);
  private readonly workers: types.Worker[] = [];
  private nextWorker = 0;
  /** sessionId → Room. 동시에 두 명이 입장해도 Router 가 하나만 생기도록 Promise 로 보관 */
  private readonly rooms = new Map<number, Promise<Room>>();
  /** 마이크가 켜질 때마다 불러 줄 함수들 (STT 분기가 등록) */
  private readonly audioListeners: Array<(info: AudioProducerInfo) => void> = [];
 
  constructor(
    private readonly config: ConfigService,
    private readonly realtime: RealtimeService,
  ) {}
 
  // ───────── 2) 서버 시작: Worker 만들기 ─────────
 
  async onModuleInit() {
    const count = Number(this.config.get('MEDIASOUP_WORKERS') ?? 1);
    const rtcMinPort = Number(this.config.get('MEDIASOUP_MIN_PORT') ?? 40000);
    const rtcMaxPort = Number(this.config.get('MEDIASOUP_MAX_PORT') ?? 40100);
 
    for (let i = 0; i < count; i++) {
      const worker = await mediasoup.createWorker({ logLevel: 'warn', rtcMinPort, rtcMaxPort });
      worker.on('died', (error) => {
        this.logger.error(`mediasoup worker(pid ${worker.pid}) 가 죽었습니다. 서버를 다시 켜 주세요.`, error?.stack);
      });
      this.workers.push(worker);
    }
    this.logger.log(`mediasoup worker ${count}개 시작 (RTC 포트 ${rtcMinPort}~${rtcMaxPort})`);
  }
 
  async onModuleDestroy() {
    for (const worker of this.workers) worker.close();
  }
 
  // ───────── 3) 세션방(Router) ─────────
 
  /** room:join 때 호출. 세션방이 없으면 만들고, 이 방에서 쓸 수 있는 코덱 목록을 돌려줌 */
  async getOrCreateRouter(sessionId: number): Promise<{ rtpCapabilities: unknown }> {
    let room = this.rooms.get(sessionId);
    if (!room) {
      room = this.createRoom(sessionId);
      this.rooms.set(sessionId, room);
      room.catch(() => this.rooms.delete(sessionId)); // 만들기 실패하면 다음 입장 때 다시 시도
    }
    const { router } = await room;
    return { rtpCapabilities: router.rtpCapabilities };
  }
 
  private async createRoom(sessionId: number): Promise<Room> {
    if (this.workers.length === 0) throw new Error('mediasoup worker 가 없습니다.');
    // 여러 worker 가 있으면 돌아가며 배정
    const worker = this.workers[this.nextWorker++ % this.workers.length];
    const router = await worker.createRouter({ mediaCodecs: MEDIA_CODECS });
    this.logger.log(`router 생성 (session ${sessionId})`);
    return { router, peers: new Map() };
  }
 
  // ───────── 4) 통로(Transport) 만들기 ─────────
 
  async createWebRtcTransport(userId: number, dto: CreateTransportDto) {
    const room = await this.requireRoom(dto.sessionId);
    const listenIp = this.config.get<string>('MEDIASOUP_LISTEN_IP') ?? '0.0.0.0';
    // 브라우저가 접속할 서버 주소. 내 컴퓨터에서만 테스트하면 127.0.0.1, 배포하면 서버 공인 IP
    const announcedAddress = this.config.get<string>('MEDIASOUP_ANNOUNCED_ADDRESS') ?? '127.0.0.1';
 
    const transport = await room.router.createWebRtcTransport({
      listenInfos: [
        { protocol: 'udp', ip: listenIp, announcedAddress },
        { protocol: 'tcp', ip: listenIp, announcedAddress },
      ],
      preferUdp: true,
      appData: { userId, direction: dto.direction },
    });
 
    const peer = this.getPeer(room, userId);
    peer.transports.set(transport.id, transport);
    transport.on('dtlsstatechange', (state) => {
      if (state === 'closed') transport.close();
    });
    transport.observer.on('close', () => peer.transports.delete(transport.id));
 
    // 프론트(mediasoup-client)의 device.createSendTransport / createRecvTransport 에 그대로 넘기는 값
    return {
      id: transport.id,
      iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters,
    };
  }
 
  // ───────── 5) 통로 연결 마무리 (암호화 열쇠 교환) ─────────
 
  async connectTransport(userId: number, dto: ConnectTransportDto): Promise<void> {
    const room = await this.requireRoom(dto.sessionId);
    const transport = this.requireTransport(this.getPeer(room, userId), dto.transportId);
    await transport.connect({ dtlsParameters: dto.dtlsParameters as unknown as types.DtlsParameters });
  }
 
  // ───────── 6) 내 카메라 · 마이크 보내기 ─────────
 
  async produce(userId: number, dto: ProduceDto, role: 'MENTOR' | 'MENTEE'): Promise<{ id: string }> {
    const room = await this.requireRoom(dto.sessionId);
    const peer = this.getPeer(room, userId);
    const transport = this.requireTransport(peer, dto.transportId);
 
    const producer = await transport.produce({
      kind: dto.kind,
      rtpParameters: dto.rtpParameters as unknown as types.RtpParameters,
      appData: { ...(dto.appData ?? {}), userId, role },
    });
    peer.producers.set(producer.id, producer);
    producer.observer.on('close', () => peer.producers.delete(producer.id));
 
    // 8) STT 분기: 마이크면 stt-bridge.service.ts 에 알림 → AI 서버로 소리 복사
    if (producer.kind === 'audio') {
      const info: AudioProducerInfo = { sessionId: dto.sessionId, userId, role, producer, router: room.router };
      for (const listener of this.audioListeners) listener(info);
    }
    return { id: producer.id };
  }
 
  /** STT 분기가 "마이크 켜지면 알려 줘"라고 등록할 때 사용 */
  onAudioProducer(listener: (info: AudioProducerInfo) => void) {
    this.audioListeners.push(listener);
  }
 
  /** 운행 시작 때 STT 분기가 이미 켜져 있던 마이크 목록을 가져갈 때 사용 */
  async listAudioProducers(sessionId: number): Promise<AudioProducerInfo[]> {
    const roomPromise = this.rooms.get(sessionId);
    if (!roomPromise) return [];
    const room = await roomPromise.catch(() => null);
    if (!room) return [];
    const list: AudioProducerInfo[] = [];
    for (const [peerUserId, peer] of room.peers) {
      for (const producer of peer.producers.values()) {
        if (producer.kind !== 'audio') continue;
        const role = producer.appData.role === 'MENTOR' ? 'MENTOR' : 'MENTEE';
        list.push({ sessionId, userId: peerUserId, role, producer, router: room.router });
      }
    }
    return list;
  }
 
  // ───────── 7) 다른 사람 영상 받기 ─────────
 
  async consume(userId: number, dto: ConsumeDto) {
    const room = await this.requireRoom(dto.sessionId);
    const rtpCapabilities = dto.rtpCapabilities as unknown as types.RtpCapabilities;
 
    if (!room.router.canConsume({ producerId: dto.producerId, rtpCapabilities })) {
      throw new BadRequestException('이 영상을 받을 수 없습니다. (없는 producer 이거나 코덱이 맞지 않음)');
    }
 
    const peer = this.getPeer(room, userId);
    const transport = this.requireTransport(peer, dto.transportId);
    // paused: false → 만들자마자 바로 재생 (resume 이벤트를 따로 두지 않아 프론트가 단순해짐)
    const consumer = await transport.consume({ producerId: dto.producerId, rtpCapabilities, paused: false });
 
    peer.consumers.set(consumer.id, consumer);
    consumer.observer.on('close', () => peer.consumers.delete(consumer.id));
    // 보내던 사람이 나가거나 카메라를 끄면 → 받던 사람에게 알려서 화면에서 지우게 함
    consumer.on('producerclose', () => {
      this.realtime.toUser(userId, MEDIA_PRODUCER_CLOSED, {
        sessionId: dto.sessionId,
        producerId: dto.producerId,
        consumerId: consumer.id,
      });
    });
 
    // 프론트의 recvTransport.consume({ id, producerId, kind, rtpParameters }) 에 그대로 넘기는 값
    return {
      id: consumer.id,
      producerId: dto.producerId,
      kind: consumer.kind,
      rtpParameters: consumer.rtpParameters,
    };
  }
 
  /** 늦게 들어온 사람용: 지금 세션방에서 보내고 있는 영상 목록 (나 자신 제외) */
  async listProducers(sessionId: number, exceptUserId: number): Promise<ProducerInfo[]> {
    const room = await this.requireRoom(sessionId);
    const list: ProducerInfo[] = [];
    for (const [peerUserId, peer] of room.peers) {
      if (peerUserId === exceptUserId) continue;
      for (const producer of peer.producers.values()) {
        list.push({ producerId: producer.id, userId: peerUserId, kind: producer.kind });
      }
    }
    return list;
  }
 
  // ───────── 정리 ─────────
 
  /** 한 사람이 나가거나 연결이 끊겼을 때: 그 사람의 통로를 닫으면 producer · consumer 도 같이 닫힘 */
  async closePeer(sessionId: number, userId: number): Promise<void> {
    const roomPromise = this.rooms.get(sessionId);
    if (!roomPromise) return;
    const room = await roomPromise.catch(() => null);
    const peer = room?.peers.get(userId);
    if (!room || !peer) return;
    for (const transport of peer.transports.values()) transport.close();
    room.peers.delete(userId);
  }
 
  /** 9) 세션 종료: Router 를 닫으면 안의 transport · producer · consumer 가 모두 정리됨 */
  async closeRouter(sessionId: number): Promise<void> {
    const roomPromise = this.rooms.get(sessionId);
    if (!roomPromise) return;
    this.rooms.delete(sessionId);
    const room = await roomPromise.catch(() => null);
    room?.router.close();
    this.logger.log(`router close (session ${sessionId})`);
  }
 
  // ───────── 도우미 ─────────
 
  private async requireRoom(sessionId: number): Promise<Room> {
    const room = this.rooms.get(sessionId);
    if (!room) throw new BadRequestException('세션방 화상 준비가 안 됐습니다. room:join 을 먼저 보내 주세요.');
    return room;
  }
 
  private getPeer(room: Room, userId: number): Peer {
    let peer = room.peers.get(userId);
    if (!peer) {
      peer = { transports: new Map(), producers: new Map(), consumers: new Map() };
      room.peers.set(userId, peer);
    }
    return peer;
  }
 
  private requireTransport(peer: Peer, transportId: string): types.WebRtcTransport {
    const transport = peer.transports.get(transportId);
    if (!transport) throw new NotFoundException('transport 를 찾을 수 없습니다. media:createTransport 를 먼저 보내 주세요.');
    return transport;
  }
}
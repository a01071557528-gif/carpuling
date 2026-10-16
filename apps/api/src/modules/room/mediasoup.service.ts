import { Injectable, Logger, NotImplementedException } from '@nestjs/common';
import { ConnectTransportDto, ConsumeDto, CreateTransportDto, ProduceDto } from './room.dto';

/**
 * mediasoup SFU 래퍼 — 설계서 1-2 / 1-7 (FR-05)
 *
 * ⚠️ 4단계에서 구현합니다. 지금은 시그널링 "자리"만 잡아 둔 상태라,
 *    나머지 기능(세션 · 채팅 · 미터기 · 영수증)을 화상 없이 먼저 개발할 수 있습니다.
 *
 * 구현 순서
 *  1) npm i mediasoup  (Linux 에서 C++ 워커가 빌드됨 — Docker 보다 로컬/VM 실행 권장)
 *  2) onModuleInit: CPU 코어 수만큼 mediasoup.createWorker({ rtcMinPort, rtcMaxPort })
 *  3) getOrCreateRouter: 세션마다 worker.createRouter({ mediaCodecs: [opus, VP8] })
 *  4) createWebRtcTransport: router.createWebRtcTransport({ listenInfos: [{ ip:'0.0.0.0', announcedAddress: 공인IP }] })
 *     → { id, iceParameters, iceCandidates, dtlsParameters } 를 클라이언트에 반환
 *  5) connectTransport: transport.connect({ dtlsParameters })
 *  6) produce: transport.produce({ kind, rtpParameters }) → 같은 room 에 media:newProducer 알림
 *     · 1:N 은 클라이언트에서 simulcast encodings 사용 (대역폭 조절)
 *  7) consume: router.canConsume() 확인 후 transport.consume({ producerId, rtpCapabilities, paused: true })
 *  8) STT 분기: audio producer 가 생기면 router.createPlainTransport({ comedia:false, rtcpMux:true })
 *     → plainTransport.connect({ ip: AI서버, port }) → plainTransport.consume({ producerId })
 *     → AI 서비스에 "이 포트 = speakerId N" 매핑을 알려줌 (docs/api-contract.md 참고)
 *  9) closeRouter: 세션 종료 시 router.close() (transport/producer/consumer 모두 정리됨)
 *
 * 주의: Router 는 이 프로세스 메모리에 있으므로 같은 세션의 소켓은 같은 서버로 붙어야 합니다.
 *       (서버 1대로 시연할 때는 신경 쓰지 않아도 됨)
 */
@Injectable()
export class MediasoupService {
  private readonly logger = new Logger(MediasoupService.name);

  /** 아직 mediasoup 미연동 → null (프론트는 rtpCapabilities 가 null 이면 화상 연결을 건너뜀) */
  async getOrCreateRouter(_sessionId: number): Promise<{ rtpCapabilities: unknown } | null> {
    return null;
  }

  async createWebRtcTransport(_userId: number, _dto: CreateTransportDto): Promise<unknown> {
    throw new NotImplementedException('mediasoup 연동 전입니다.');
  }

  async connectTransport(_userId: number, _dto: ConnectTransportDto): Promise<void> {
    throw new NotImplementedException('mediasoup 연동 전입니다.');
  }

  async produce(_userId: number, _dto: ProduceDto): Promise<{ id: string }> {
    throw new NotImplementedException('mediasoup 연동 전입니다.');
  }

  async consume(_userId: number, _dto: ConsumeDto): Promise<unknown> {
    throw new NotImplementedException('mediasoup 연동 전입니다.');
  }

  async closeRouter(sessionId: number): Promise<void> {
    this.logger.debug(`router close (session ${sessionId}) — 미연동`);
  }
}

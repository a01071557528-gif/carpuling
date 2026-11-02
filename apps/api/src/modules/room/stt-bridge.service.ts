import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import type { types } from 'mediasoup';
import { mkdir, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { DomainEvent, SessionEndedEvent, SessionStartedEvent } from '../../common/events';
import { AiClientService } from '../../infra/ai-client/ai-client.service';
import { AudioProducerInfo, MediasoupService } from './mediasoup.service';
 
/**
 * STT 분기 (mediasoup 구현 순서 8번, docs/api-contract.md 4번)
 *
 *   마이크(오디오 producer) ──> [Router] ──> 브라우저들          (원래 흐름)
 *                                  └──> PlainTransport ──> AI 서버 포트  (이 파일)
 *
 * 규칙
 *  - 운행 중(LIVE)일 때만 보냅니다. 운행 시작 전에 켜 둔 마이크는 session.started 때 한꺼번에 시작.
 *  - 포트 하나 = 목소리 하나. AI 는 포트로 speakerId 를 압니다.
 *  - AI 가 꺼져 있거나 실패해도 화상 통화는 계속됩니다. (경고 로그만)
 *  - 확인용으로 스트림마다 SDP 파일을 임시 폴더에 써 둡니다. ffmpeg 로 바로 녹음해 볼 수 있어요.
 *
 * 한계: "어느 세션이 운행 중인지"를 서버 메모리에 기억하므로, 운행 중에 서버를 재시작하면
 *       그 세션은 다시 운행을 시작할 때까지 STT 가 꺼져 있습니다. (개발 · 시연 단계에서는 충분)
 */
 
interface SttStream {
  sessionId: number;
  speakerId: number;
  producerId: string;
  streamId: string;
  transport: types.PlainTransport;
}
 
@Injectable()
export class SttBridgeService implements OnModuleInit {
  private readonly logger = new Logger(SttBridgeService.name);
  private readonly enabled: boolean;
  /** 우리 쪽(mediasoup)이 소리를 내보낼 때 쓰는 주소. AI 가 다른 컴퓨터면 0.0.0.0 */
  private readonly listenIp: string;
  private readonly sdpDir = join(tmpdir(), 'carpuling-stt');
  /** 운행 중인 세션 → 운행 시작 시각 */
  private readonly live = new Map<number, Date>();
  /** producerId → 보내고 있는 STT 스트림 */
  private readonly streams = new Map<string, SttStream>();
 
  constructor(
    config: ConfigService,
    private readonly mediasoup: MediasoupService,
    private readonly ai: AiClientService,
  ) {
    // .env 값은 글자라서 'false' 만 끄기로 봅니다. 없으면 켜짐.
    this.enabled = String(config.get('STT_ENABLED') ?? 'true') !== 'false';
    this.listenIp = config.get<string>('STT_LISTEN_IP') ?? '127.0.0.1';
  }
 
  onModuleInit() {
    if (!this.enabled) {
      this.logger.log('STT 분기 꺼짐 (STT_ENABLED=false)');
      return;
    }
    // 마이크가 새로 켜질 때마다 알려 달라고 mediasoup 에 등록
    this.mediasoup.onAudioProducer((info) => void this.start(info));
    this.logger.log(`STT 분기 켜짐 · 확인용 SDP 폴더: ${this.sdpDir}`);
  }
 
  // ───────── 운행 시작 / 종료 ─────────
 
  @OnEvent(DomainEvent.SessionStarted)
  async onSessionStarted(e: SessionStartedEvent) {
    if (!this.enabled) return;
    this.live.set(e.sessionId, e.startedAt);
    // 운행 시작 전에 이미 켜 둔 마이크들
    for (const info of await this.mediasoup.listAudioProducers(e.sessionId)) {
      await this.start(info);
    }
  }
 
  @OnEvent(DomainEvent.SessionEnded)
  async onSessionEnded(e: SessionEndedEvent) {
    this.live.delete(e.sessionId);
    for (const s of [...this.streams.values()]) {
      if (s.sessionId === e.sessionId) await this.stop(s.producerId);
    }
  }
 
  // ───────── 한 사람 목소리 보내기 시작 / 끝 ─────────
 
  private async start(info: AudioProducerInfo) {
    const { sessionId, userId, role, producer, router } = info;
    const startedAt = this.live.get(sessionId);
    if (!startedAt) return; // 아직 운행 전 → session.started 때 다시 시도
    if (this.streams.has(producer.id) || producer.closed) return;
 
    let transport: types.PlainTransport | undefined;
    try {
      // 1) 브라우저가 아닌 프로그램(AI)에게 보내는 단순한 통로
      transport = await router.createPlainTransport({
        listenInfo: { protocol: 'udp', ip: this.listenIp },
        rtcpMux: true, // RTP 와 RTCP 를 같은 포트로
        comedia: false, // 보낼 곳을 우리가 정함 (아래 connect)
      });
 
      // 2) 이 사람 목소리를 그 통로로 받아 오기 (AI 준비 전이라 일단 멈춤 상태)
      const consumer = await transport.consume({
        producerId: producer.id,
        rtpCapabilities: router.rtpCapabilities,
        paused: true,
      });
      const codec = consumer.rtpParameters.codecs[0];
      const ssrc = consumer.rtpParameters.encodings?.[0]?.ssrc ?? 0;
 
      // 3) AI 에게 "문 열어 줘" → 포트 받기
      const opened = await this.ai.openSttStream({
        sessionId,
        speakerId: userId,
        role,
        sessionStartedAt: startedAt.toISOString(),
        rtp: {
          codec: 'opus',
          clockRate: codec.clockRate,
          channels: codec.channels ?? 2,
          payloadType: codec.payloadType,
          ssrc,
        },
      });
 
      // 4) 그 포트로 연결하고 소리 보내기 시작
      await transport.connect({ ip: opened.ip, port: opened.port });
      await consumer.resume();
 
      this.streams.set(producer.id, {
        sessionId,
        speakerId: userId,
        producerId: producer.id,
        streamId: opened.streamId,
        transport,
      });
      // 마이크를 끄거나(나가기 · 연결 끊김 · 하차 포함) 통로가 닫히면 정리
      producer.observer.once('close', () => void this.stop(producer.id));
      transport.observer.once('close', () => void this.stop(producer.id));
 
      const sdpPath = await this.writeSdp(sessionId, userId, opened.port, codec);
      this.logger.log(
        `STT 스트림 시작 (세션 ${sessionId}, 회원 ${userId} → ${opened.ip}:${opened.port}) · SDP: ${sdpPath}`,
      );
    } catch (err) {
      transport?.close();
      this.logger.warn(
        `STT 스트림 시작 실패 (세션 ${sessionId}, 회원 ${userId}) — 화상 통화는 계속됩니다: ${(err as Error).message}`,
      );
    }
  }
 
  private async stop(producerId: string) {
    const s = this.streams.get(producerId);
    if (!s) return;
    this.streams.delete(producerId);
    if (!s.transport.closed) s.transport.close();
    try {
      await this.ai.closeSttStream(s.streamId);
    } catch (err) {
      this.logger.warn(`STT 스트림 닫기 실패 (${s.streamId}): ${(err as Error).message}`);
    }
    this.logger.log(`STT 스트림 종료 (세션 ${s.sessionId}, 회원 ${s.speakerId})`);
  }
 
  /** 확인용: 이 포트로 오는 소리를 ffmpeg 가 받을 수 있게 SDP 파일을 써 둠 */
  private async writeSdp(
    sessionId: number,
    speakerId: number,
    port: number,
    codec: types.RtpCodecParameters,
  ): Promise<string> {
    const sdp = [
      'v=0',
      'o=- 0 0 IN IP4 127.0.0.1',
      `s=carpuling session ${sessionId} speaker ${speakerId}`,
      'c=IN IP4 127.0.0.1',
      't=0 0',
      `m=audio ${port} RTP/AVP ${codec.payloadType}`,
      `a=rtpmap:${codec.payloadType} opus/${codec.clockRate}/${codec.channels ?? 2}`,
      'a=rtcp-mux',
      'a=recvonly',
      '',
    ].join('\n');
    await mkdir(this.sdpDir, { recursive: true });
    const path = join(this.sdpDir, `session${sessionId}-speaker${speakerId}.sdp`);
    await writeFile(path, sdp);
    return path;
  }
}
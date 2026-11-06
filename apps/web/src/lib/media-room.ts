import type { Device, types } from "mediasoup-client";
import type { Socket } from "socket.io-client";
import { ClientEvents, ServerEvents } from "@carpuling/shared";
import { ask } from "./socket";

/** 백엔드 RoomGateway 의 늦게 들어온 사람용 이벤트 (아직 shared 에 없음) */
const MEDIA_GET_PRODUCERS = "media:getProducers";
/** 백엔드 MediasoupService.MEDIA_PRODUCER_CLOSED */
const MEDIA_PRODUCER_CLOSED = "media:producerClosed";

interface ProducerInfo {
  producerId: string;
  userId: number;
  kind: "audio" | "video";
}

export interface RemoteTrack {
  producerId: string;
  userId: number;
  track: MediaStreamTrack;
}

interface Handlers {
  onTrack(t: RemoteTrack): void;
  onTrackEnded(producerId: string): void;
  onError(message: string): void;
}

/**
 * mediasoup 화상 연결 (docs/video-test.html 과 같은 순서)
 *  1) Device 준비  2) 보내기 · 받기 통로  3) 내 영상 보내기(publish)  4) 다른 사람 영상 받기
 */
export class MediaRoom {
  private device?: Device;
  private sendTransport?: types.Transport;
  private recvTransport?: types.Transport;
  private readonly producers: types.Producer[] = [];
  private readonly consumers = new Map<string, types.Consumer>();
  private readonly pending = new Set<string>();
  private closed = false;

  constructor(
    private readonly socket: Socket,
    private readonly sessionId: number,
    private readonly handlers: Handlers,
  ) {}

  async start(routerRtpCapabilities: unknown) {
    const { Device } = await import("mediasoup-client");
    const device = new Device();
    await device.load({ routerRtpCapabilities: routerRtpCapabilities as types.RtpCapabilities });
    this.device = device;

    // 보내기 통로
    const sendOpts = await ask<types.TransportOptions>(this.socket, ClientEvents.MEDIA_CREATE_TRANSPORT, {
      sessionId: this.sessionId,
      direction: "send",
    });
    const send = device.createSendTransport(sendOpts);
    send.on("connect", ({ dtlsParameters }, callback, errback) => {
      ask(this.socket, ClientEvents.MEDIA_CONNECT_TRANSPORT, {
        sessionId: this.sessionId,
        transportId: send.id,
        dtlsParameters,
      }).then(() => callback(), errback);
    });
    send.on("produce", ({ kind, rtpParameters }, callback, errback) => {
      ask<{ id: string }>(this.socket, ClientEvents.MEDIA_PRODUCE, {
        sessionId: this.sessionId,
        transportId: send.id,
        kind,
        rtpParameters,
      }).then(({ id }) => callback({ id }), errback);
    });
    this.sendTransport = send;

    // 받기 통로
    const recvOpts = await ask<types.TransportOptions>(this.socket, ClientEvents.MEDIA_CREATE_TRANSPORT, {
      sessionId: this.sessionId,
      direction: "recv",
    });
    const recv = device.createRecvTransport(recvOpts);
    recv.on("connect", ({ dtlsParameters }, callback, errback) => {
      ask(this.socket, ClientEvents.MEDIA_CONNECT_TRANSPORT, {
        sessionId: this.sessionId,
        transportId: recv.id,
        dtlsParameters,
      }).then(() => callback(), errback);
    });
    this.recvTransport = recv;

    this.socket.on(ServerEvents.MEDIA_NEW_PRODUCER, this.onNewProducer);
    this.socket.on(MEDIA_PRODUCER_CLOSED, this.onProducerClosed);
  }

  /** 내 카메라 · 마이크 보내기 */
  async publish(stream: MediaStream) {
    if (!this.sendTransport) throw new Error("화상 연결이 준비되지 않았어요.");
    for (const track of stream.getTracks()) {
      if (this.closed) return;
      this.producers.push(await this.sendTransport.produce({ track }));
    }
  }

  /** 먼저 들어와 있던 사람들의 영상 받기 */
  async consumeExisting() {
    const list = await ask<ProducerInfo[]>(this.socket, MEDIA_GET_PRODUCERS, { sessionId: this.sessionId });
    for (const p of list) await this.consume(p);
  }

  close() {
    this.closed = true;
    this.socket.off(ServerEvents.MEDIA_NEW_PRODUCER, this.onNewProducer);
    this.socket.off(MEDIA_PRODUCER_CLOSED, this.onProducerClosed);
    this.producers.forEach((p) => p.close());
    this.consumers.forEach((c) => c.close());
    this.consumers.clear();
    this.sendTransport?.close();
    this.recvTransport?.close();
  }

  private onNewProducer = (p: ProducerInfo) => {
    this.consume(p).catch((err: Error) => this.handlers.onError(err.message));
  };

  private onProducerClosed = ({ producerId }: { producerId: string }) => {
    const consumer = this.consumers.get(producerId);
    if (!consumer) return;
    consumer.close();
    this.consumers.delete(producerId);
    this.handlers.onTrackEnded(producerId);
  };

  private async consume({ producerId, userId }: ProducerInfo) {
    if (this.closed || !this.device || !this.recvTransport) return;
    if (this.consumers.has(producerId) || this.pending.has(producerId)) return;
    this.pending.add(producerId);
    try {
      const res = await ask<{ id: string; producerId: string; kind: "audio" | "video"; rtpParameters: types.RtpParameters }>(
        this.socket,
        ClientEvents.MEDIA_CONSUME,
        {
          sessionId: this.sessionId,
          transportId: this.recvTransport.id,
          producerId,
          rtpCapabilities: this.device.rtpCapabilities,
        },
      );
      if (this.closed) return;
      const consumer = await this.recvTransport.consume({
        id: res.id,
        producerId: res.producerId,
        kind: res.kind,
        rtpParameters: res.rtpParameters,
      });
      this.consumers.set(producerId, consumer);
      this.handlers.onTrack({ producerId, userId, track: consumer.track });
    } finally {
      this.pending.delete(producerId);
    }
  }
}

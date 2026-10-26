import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';
import { TokenService } from '../../modules/auth/token.service';

/**
 * Socket.io 서버 설정
 *  1) Redis Adapter: 서버가 여러 대여도 같은 room 에 브로드캐스트 
 *  2) 연결 시 JWT 인증: io(url, { auth: { token } }) → socket.data.user 에 저장
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name); //터미널에 로그를 찍는 도구
  private adapterConstructor?: ReturnType<typeof createAdapter>;  //Redis Adapter를 담아 둘 칸

  constructor(
    private readonly app: INestApplicationContext,  //NestJS 앱 전체
    private readonly corsOrigin: boolean | string[],  //어느 주소의 프론트가 연결해도 되는지. 
    //.env의 CORS_ORIGIN=http://localhost:3001이 여기로 들어옴
  ) {
    super(app);
  }

  //Redis 무전기 준비
  async connectToRedis(url: string) {
    //Redis 연결을 두 개 만듬
    const pubClient = new Redis(url); //(publish = 말하기): "이 방에 보내 주세요"를 Redis에 올림
    const subClient = pubClient.duplicate();  //(subscribe = 듣기): 다른 서버가 올린 방송을 계속 들음
    this.adapterConstructor = createAdapter(pubClient, subClient);
    this.redisLogger.log('Socket.io Redis Adapter 연결 완료');
  }

  //소켓 서버 만들기
  //CORS 설정만 덧붙임
  //CORS는 브라우저의 보안 규칙임. 프론트(3001번)와 백엔드(3000번)는 포트가 달라서 다른 사이트로 취급된다. 
  //백엔드가 “3001번은 허락할게”라고 해 줘야 브라우저가 연결을 허락한다.
  createIOServer(port: number, options?: ServerOptions): Server {
    const server: Server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.corsOrigin, credentials: true },
    });
    //앞에서 준비한 Redis Adapter를 끼움
    if (this.adapterConstructor) server.adapter(this.adapterConstructor);

    const tokens = this.app.get(TokenService);
    server.use((socket, next) => {
      try {
        const token = socket.handshake.auth?.token as string | undefined;
        if (!token) return next(new Error('UNAUTHORIZED'));
        socket.data.user = tokens.verifyAccess(token);
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    });
    return server;
  }
}

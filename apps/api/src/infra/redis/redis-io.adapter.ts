import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';
import { TokenService } from '../../modules/auth/token.service';

/**
 * Socket.io 서버 설정
 *  1) Redis Adapter: 서버가 여러 대여도 같은 room 에 브로드캐스트 (NFR-04, 설계서 2-6 ⑤)
 *  2) 연결 시 JWT 인증: io(url, { auth: { token } }) → socket.data.user 에 저장
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor?: ReturnType<typeof createAdapter>;

  constructor(
    private readonly app: INestApplicationContext,
    private readonly corsOrigin: boolean | string[],
  ) {
    super(app);
  }

  async connectToRedis(url: string) {
    const pubClient = new Redis(url);
    const subClient = pubClient.duplicate();
    this.adapterConstructor = createAdapter(pubClient, subClient);
    this.redisLogger.log('Socket.io Redis Adapter 연결 완료');
  }

  createIOServer(port: number, options?: ServerOptions): Server {
    const server: Server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.corsOrigin, credentials: true },
    });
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

import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const REDIS = Symbol('REDIS'); //Redis 연결에 붙이는 이름표

/** 캐시 · 미터기 상태 · 몰입도 집계용 Redis 클라이언트. 서비스에서 @Inject(REDIS) redis: Redis */
@Global() //모든 모듈에서 바로 쓸 수 있게
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],  //.env 읽는 도구를 받아서
      useFactory: (config: ConfigService) => new Redis(config.getOrThrow<string>('REDIS_URL')),
      //Redis 연결을 하나 만든다.
    },
  ],
  exports: [REDIS],
})
//서버가 꺼질 때 Redis 연결을 닫는 부분
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onApplicationShutdown() {
    await this.redis.quit();
  }
}

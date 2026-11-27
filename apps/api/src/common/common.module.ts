import { Global, MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CryptoService } from './crypto/crypto.service';
import { MdcInterceptor, MdcMiddleware } from './mdc';
import { RealtimeService } from './realtime/realtime.service';

@Global()
@Module({
  providers: [
    CryptoService,
    RealtimeService,
    // MDC: 모든 HTTP 컨트롤러 + 소켓 게이트웨이에 적용
    { provide: APP_INTERCEPTOR, useClass: MdcInterceptor },
  ],
  exports: [CryptoService, RealtimeService],
})
export class CommonModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // MDC: 모든 HTTP 요청에 requestId 메모장 열기
    consumer.apply(MdcMiddleware).forRoutes({ path: '{*splat}', method: RequestMethod.ALL });
  }
}

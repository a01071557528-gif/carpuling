import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { MdcLogger } from './common/mdc';
import { RedisIoAdapter } from './infra/redis/redis-io.adapter';

async function bootstrap() {
  // bufferLogs: 로거 교체 전 로그도 모아 뒀다가 MdcLogger 로 출력
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  // MDC: 모든 로그에 {requestId=… userId=… sessionId=…} 자동으로 붙이기
  app.useLogger(new MdcLogger());
  const config = app.get(ConfigService);

  const corsSetting = config.get<string>('CORS_ORIGIN') ?? '*';
  const origin = corsSetting === '*' ? true : corsSetting.split(',').map((s) => s.trim());
  // exposedHeaders: 프론트에서 응답의 X-Request-Id 를 읽을 수 있게 (에러 신고 시 로그 추적용)
  app.enableCors({ origin, credentials: true, exposedHeaders: ['X-Request-Id'] });

  // DTO 검증: 정의되지 않은 필드는 거부, 타입 자동 변환
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  // Socket.io + Redis Adapter + JWT 인증
  const ioAdapter = new RedisIoAdapter(app, origin);
  await ioAdapter.connectToRedis(config.getOrThrow<string>('REDIS_URL'));
  app.useWebSocketAdapter(ioAdapter);

  // API 문서: http://localhost:3000/docs (프론트 · AI 팀과 공유)
  const doc = new DocumentBuilder()
    .setTitle('카풀링 멘토링 API')
    .setDescription('택시 컨셉 멘토링 플랫폼 백엔드 — 소켓 이벤트는 packages/shared/src/socket-events.ts 참고')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, doc));

  app.enableShutdownHooks();
  const port = config.get<number>('PORT') ?? 3000;
  await app.listen(port);
  Logger.log(`🚕 API 서버: http://localhost:${port}  ·  문서: http://localhost:${port}/docs`, 'Bootstrap');
}
bootstrap();

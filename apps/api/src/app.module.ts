import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AppController } from './app.controller';
import { CommonModule } from './common/common.module';
import { envValidationSchema } from './config/env.validation';
import { AiClientModule } from './infra/ai-client/ai-client.module';
import { DatabaseModule } from './infra/database/database.module';
import { QueueModule } from './infra/queue/queue.module';
import { RedisModule } from './infra/redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { ChatModule } from './modules/chat/chat.module';
import { EngagementModule } from './modules/engagement/engagement.module';
import { MeterModule } from './modules/meter/meter.module';
import { NotificationModule } from './modules/notification/notification.module';
import { QualityModule } from './modules/quality/quality.module';
import { ReceiptModule } from './modules/receipt/receipt.module';
import { RoomModule } from './modules/room/room.module';
import { SessionModule } from './modules/session/session.module';
import { TranscriptModule } from './modules/transcript/transcript.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    // ── 기반 ──
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envValidationSchema }),
    EventEmitterModule.forRoot(),
    CommonModule,
    DatabaseModule,
    RedisModule,
    QueueModule,
    AiClientModule,

    // ── 기능 모듈 (설계서 1-4) ──
    AuthModule, //         공통
    UsersModule, //        공통 (마이페이지)
    SessionModule, //      FR-01 ~ 04  배차 · 승차
    RoomModule, //         FR-05       세션방 · WebRTC 시그널링
    MeterModule, //        FR-05       미터기
    TranscriptModule, //   FR-06       STT 대화록
    ChatModule, //         FR-07       1:N 채팅
    EngagementModule, //   FR-08       몰입도
    ReceiptModule, //      FR-09 ~ 11  영수증 · 설문
    QualityModule, //      FR-12, 14   운행리포트
    NotificationModule, // FR-13       알림
  ],
  controllers: [AppController],
})
export class AppModule {}

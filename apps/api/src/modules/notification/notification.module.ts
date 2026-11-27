import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Receipt } from '../receipt/entities/receipt.entity';
import { Survey } from '../receipt/entities/survey.entity';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Notification } from './entities/notification.entity';
import { NotificationController } from './notification.controller';
import { NotificationProcessor } from './notification.processor';
import { NotificationService } from './notification.service';
import { ReminderScheduler } from './reminder.scheduler';

@Module({
  imports: [TypeOrmModule.forFeature([Notification, Survey, Receipt, SessionParticipant])],
  controllers: [NotificationController],
  providers: [NotificationService, ReminderScheduler, NotificationProcessor],
})
export class NotificationModule {}

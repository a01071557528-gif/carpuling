import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Session } from '../session/entities/session.entity';
import { TranscriptModule } from '../transcript/transcript.module';
import { ChecklistItem } from './entities/checklist-item.entity';
import { Receipt } from './entities/receipt.entity';
import { Survey } from './entities/survey.entity';
import { ReceiptController } from './receipt.controller';
import { ReceiptProcessor } from './receipt.processor';
import { ReceiptService } from './receipt.service';
import { SurveyService } from './survey.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Receipt, ChecklistItem, Survey, Session, SessionParticipant]),
    TranscriptModule,
  ],
  controllers: [ReceiptController],
  providers: [ReceiptService, SurveyService, ReceiptProcessor],
})
export class ReceiptModule {}

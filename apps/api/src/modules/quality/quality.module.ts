import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EngagementLog } from '../engagement/entities/engagement-log.entity';
import { Receipt } from '../receipt/entities/receipt.entity';
import { Survey } from '../receipt/entities/survey.entity';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Session } from '../session/entities/session.entity';
import { MentorProfile } from '../users/entities/mentor-profile.entity';
import { QualityReport } from './entities/quality-report.entity';
import { QualityController } from './quality.controller';
import { QualityService } from './quality.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      QualityReport,
      Session,
      SessionParticipant,
      Survey,
      EngagementLog,
      Receipt,
      MentorProfile,
    ]),
  ],
  controllers: [QualityController],
  providers: [QualityService],
})
export class QualityModule {}

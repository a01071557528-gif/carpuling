import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Session } from '../session/entities/session.entity';
import { MeterGateway } from './meter.gateway';
import { MeterService } from './meter.service';

@Module({
  imports: [TypeOrmModule.forFeature([Session, SessionParticipant])],
  providers: [MeterService, MeterGateway],
})
export class MeterModule {}

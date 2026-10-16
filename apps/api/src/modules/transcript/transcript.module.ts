import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionModule } from '../session/session.module';
import { Transcript } from './entities/transcript.entity';
import { InternalTranscriptController, TranscriptController } from './transcript.controller';
import { TranscriptService } from './transcript.service';

@Module({
  imports: [TypeOrmModule.forFeature([Transcript]), SessionModule],
  controllers: [InternalTranscriptController, TranscriptController],
  providers: [TranscriptService],
  exports: [TranscriptService],
})
export class TranscriptModule {}

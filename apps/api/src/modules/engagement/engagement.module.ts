import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EngagementGateway } from './engagement.gateway';
import { EngagementService } from './engagement.service';
import { EngagementLog } from './entities/engagement-log.entity';

@Module({
  imports: [TypeOrmModule.forFeature([EngagementLog])],
  providers: [EngagementService, EngagementGateway],
})
export class EngagementModule {}

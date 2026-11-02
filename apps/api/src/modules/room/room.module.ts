import { Module } from '@nestjs/common';
import { AiClientModule } from '../../infra/ai-client/ai-client.module';
import { SessionModule } from '../session/session.module';
import { MediasoupService } from './mediasoup.service';
import { RoomGateway } from './room.gateway';
import { SttBridgeService } from './stt-bridge.service';
 
@Module({
  imports: [SessionModule, AiClientModule],
  providers: [RoomGateway, MediasoupService, SttBridgeService],
  exports: [MediasoupService],
})
export class RoomModule {}
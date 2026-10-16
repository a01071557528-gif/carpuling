import { Module } from '@nestjs/common';
import { SessionModule } from '../session/session.module';
import { MediasoupService } from './mediasoup.service';
import { RoomGateway } from './room.gateway';

@Module({
  imports: [SessionModule],
  providers: [RoomGateway, MediasoupService],
  exports: [MediasoupService],
})
export class RoomModule {}

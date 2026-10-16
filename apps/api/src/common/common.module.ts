import { Global, Module } from '@nestjs/common';
import { CryptoService } from './crypto/crypto.service';
import { RealtimeService } from './realtime/realtime.service';

@Global()
@Module({
  providers: [CryptoService, RealtimeService],
  exports: [CryptoService, RealtimeService],
})
export class CommonModule {}

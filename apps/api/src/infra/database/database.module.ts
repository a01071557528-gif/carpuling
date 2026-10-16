import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { types } from 'pg';

// PostgreSQL BIGINT(20) · NUMERIC(1700) 은 기본적으로 문자열로 반환됩니다.
// ID 와 점수를 숫자로 다루기 위해 파서를 바꿉니다. (ID 가 2^53 을 넘을 일은 없음)
types.setTypeParser(20, (v) => parseInt(v, 10));
types.setTypeParser(1700, (v) => parseFloat(v));

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('DATABASE_URL'),
        autoLoadEntities: true, // 각 모듈의 forFeature([...]) 엔티티를 자동 등록
        synchronize: config.get<boolean>('DB_SYNC') ?? false,
        logging: ['error', 'warn'],
      }),
    }),
  ],
})
export class DatabaseModule {}

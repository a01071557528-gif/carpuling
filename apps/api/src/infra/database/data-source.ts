/**
 * TypeORM CLI 용 설정 (마이그레이션 생성/실행)
 *   npm run migration:generate   → 엔티티 변경 사항으로 마이그레이션 파일 생성
 *   npm run migration:run        → DB 에 적용
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';

export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL ?? 'postgres://carpuling:carpuling@localhost:5432/carpuling',
  entities: [__dirname + '/../../modules/**/entities/*.entity.{ts,js}'],
  migrations: [__dirname + '/migrations/*.{ts,js}'],
});

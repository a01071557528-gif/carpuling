import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 3-4 transcripts — STT 대화록 (content 는 AES-256-GCM 암호문) */
@Entity('transcripts')
@Index('idx_transcript_session_start', ['sessionId', 'startMs'])
export class Transcript {
  @PrimaryGeneratedColumn('increment', { name: 'transcript_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'session_id', type: 'bigint' })
  sessionId!: number;

  @Column({ name: 'speaker_id', type: 'bigint' })
  speakerId!: number;

  @Column({ type: 'bytea' })
  content!: Buffer;

  /** 세션 시작 기준 ms */
  @Column({ name: 'start_ms', type: 'int' })
  startMs!: number;

  @Column({ name: 'end_ms', type: 'int' })
  endMs!: number;
}

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 3-4 chat_messages — 1:N 채팅 · 질문 여부 */
@Entity('chat_messages')
@Index('idx_chat_session_sent', ['sessionId', 'sentAt'])
export class ChatMessage {
  @PrimaryGeneratedColumn('increment', { name: 'message_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'session_id', type: 'bigint' })
  sessionId!: number;

  @Column({ name: 'sender_id', type: 'bigint' })
  senderId!: number;

  @Column({ type: 'varchar', length: 1000 })
  content!: string;

  /** 'Q.' 로 시작하면 질문으로 자동 등록 */
  @Column({ name: 'is_question', type: 'boolean', default: false })
  isQuestion!: boolean;

  @CreateDateColumn({ name: 'sent_at', type: 'timestamptz' })
  sentAt!: Date;
}

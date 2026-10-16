import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChatMessagePayload, ServerEvents } from '@carpuling/shared';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import { RealtimeService } from '../../common/realtime/realtime.service';
import { ChatMessage } from './entities/chat-message.entity';

/** "Q." 로 시작하면 질문으로 자동 등록 (설계서 2-6 ④) */
export const isQuestion = (content: string) => /^Q\./i.test(content.trim());

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(ChatMessage) private readonly messages: Repository<ChatMessage>,
    private readonly realtime: RealtimeService,
  ) {}

  async send(sessionId: number, sender: AuthUser, content: string) {
    const saved = await this.messages.save(
      this.messages.create({ sessionId, senderId: sender.userId, content, isQuestion: isQuestion(content) }),
    );
    const payload: ChatMessagePayload = {
      messageId: saved.id,
      sessionId,
      senderId: sender.userId,
      senderName: sender.name,
      content: saved.content,
      isQuestion: saved.isQuestion,
      sentAt: saved.sentAt.toISOString(),
    };
    this.realtime.toSession(sessionId, ServerEvents.CHAT_MESSAGE, payload);
    if (saved.isQuestion) this.realtime.toSession(sessionId, ServerEvents.CHAT_QUESTION, payload);
    return payload;
  }

  /** 채팅 기록 / 질문 모아보기 */
  history(sessionId: number, questionsOnly: boolean) {
    return this.messages.find({
      where: questionsOnly ? { sessionId, isQuestion: true } : { sessionId },
      order: { sentAt: 'ASC' },
      take: 500,
    });
  }
}

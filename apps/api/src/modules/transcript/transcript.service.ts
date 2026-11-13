import { BadRequestException, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SessionStatus } from '@carpuling/shared';
import { CryptoService } from '../../common/crypto/crypto.service';
import { DomainEvent, TranscriptsCompletedEvent } from '../../common/events';
import { TranscriptLine } from '../../infra/ai-client/ai-client.types';
import { SessionService } from '../session/session.service';
import { AppendTranscriptDto } from './dto/transcript.dto';
import { Transcript } from './entities/transcript.entity';

/**
 * STT 결과 수신 · 암호화 저장 (FR-06, NFR-02)
 *
 * 실시간 자막은 없앴습니다. AI 가 통화를 녹음해 두었다가 하차 후 파일 전체를 인식하고,
 * 문장들을 보낸 뒤 마지막에 "인식 완료"(complete)를 보냅니다.
 */
@Injectable()
export class TranscriptService {
  constructor(
    @InjectRepository(Transcript) private readonly transcripts: Repository<Transcript>,
    private readonly crypto: CryptoService,
    private readonly sessions: SessionService,
    private readonly events: EventEmitter2,
  ) {}

  async append(dto: AppendTranscriptDto) {
    const session = await this.sessions.getOrThrow(dto.sessionId);
    // 하차 후 인식이라 대부분 ENDED 상태에서 도착함 → 운행 시작 전만 거절
    if (session.status === SessionStatus.WAITING) {
      throw new BadRequestException('운행이 시작되지 않은 세션입니다.');
    }
    const saved = await this.transcripts.save(
      this.transcripts.create({
        sessionId: dto.sessionId,
        speakerId: dto.speakerId,
        content: this.crypto.encrypt(dto.text),
        startMs: dto.startMs,
        endMs: dto.endMs,
      }),
    );

    return { transcriptId: saved.id };
  }

  /** AI: 이 세션의 녹음 인식이 모두 끝남 → ReceiptService 가 요약 작업을 바로 시작 */
  async complete(sessionId: number) {
    await this.sessions.getOrThrow(sessionId); // 없는 세션이면 404 (AI 는 4xx 를 버림)
    this.events.emit(DomainEvent.TranscriptsCompleted, { sessionId } satisfies TranscriptsCompletedEvent);
    return { sessionId, accepted: true };
  }

  /** 복호화된 대화록 (AI 요약 작업 · 영수증 "전체 대화록 보기") */
  async getDecrypted(sessionId: number, mentorId: number): Promise<TranscriptLine[]> {
    const rows = await this.transcripts.find({ where: { sessionId }, order: { startMs: 'ASC' } });
    return rows.map((r) => ({
      speakerId: r.speakerId,
      role: r.speakerId === mentorId ? 'MENTOR' : 'MENTEE',
      text: this.crypto.decrypt(r.content),
      startMs: r.startMs,
      endMs: r.endMs,
    }));
  }
}

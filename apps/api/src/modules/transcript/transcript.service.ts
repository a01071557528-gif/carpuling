import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ServerEvents, SessionStatus, SttSegmentPayload } from '@carpuling/shared';
import { CryptoService } from '../../common/crypto/crypto.service';
import { RealtimeService } from '../../common/realtime/realtime.service';
import { TranscriptLine } from '../../infra/ai-client/ai-client.types';
import { SessionService } from '../session/session.service';
import { AppendTranscriptDto } from './dto/transcript.dto';
import { Transcript } from './entities/transcript.entity';

/** STT 결과 수신 · 암호화 저장 (FR-06, NFR-02) */
@Injectable()
export class TranscriptService {
  constructor(
    @InjectRepository(Transcript) private readonly transcripts: Repository<Transcript>,
    private readonly crypto: CryptoService,
    private readonly realtime: RealtimeService,
    private readonly sessions: SessionService,
  ) {}

  async append(dto: AppendTranscriptDto) {
    const session = await this.sessions.getOrThrow(dto.sessionId);
    // 종료 직후 늦게 도착한 청크는 받아줌 (요약 작업보다 먼저 들어오면 반영됨)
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

    // 실시간 자막 (S-04 ④) — 화면에는 평문, DB 에는 암호문
    const payload: SttSegmentPayload = {
      sessionId: dto.sessionId,
      speakerId: dto.speakerId,
      text: dto.text,
      startMs: dto.startMs,
      endMs: dto.endMs,
    };
    this.realtime.toSession(dto.sessionId, ServerEvents.STT_SEGMENT, payload);
    return { transcriptId: saved.id };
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

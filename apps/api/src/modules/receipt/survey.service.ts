import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SessionStatus } from '@carpuling/shared';
import { DomainEvent, SurveySubmittedEvent } from '../../common/events';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { SubmitSurveyDto } from './dto/receipt.dto';
import { Survey } from './entities/survey.entity';
import { ReceiptService } from './receipt.service';

/** S-06 하차 설문 (FR-11) — 제출해야 영수증이 열림 */
@Injectable()
export class SurveyService {
  constructor(
    @InjectRepository(Survey) private readonly surveys: Repository<Survey>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    private readonly receipts: ReceiptService,
    private readonly events: EventEmitter2,
  ) {}

  async submit(participantId: number, menteeId: number, dto: SubmitSurveyDto) {
    const p = await this.participants.findOne({ where: { id: participantId }, relations: { session: true } });
    if (!p) throw new NotFoundException('탑승 기록을 찾을 수 없습니다.');
    if (p.menteeId !== menteeId) throw new ForbiddenException('본인 탑승에만 설문할 수 있습니다.');
    if (p.session.status !== SessionStatus.ENDED) throw new BadRequestException('운행이 끝난 뒤 설문할 수 있습니다.');
    if (await this.surveys.exists({ where: { participantId } })) {
      throw new ConflictException('이미 설문을 제출했습니다.');
    }

    const survey = await this.surveys.save(this.surveys.create({ participantId, ...dto, comment: dto.comment ?? null }));
    await this.receipts.unlock(participantId);

    this.events.emit(DomainEvent.SurveySubmitted, {
      participantId,
      sessionId: p.sessionId,
    } satisfies SurveySubmittedEvent);
    return survey;
  }
}

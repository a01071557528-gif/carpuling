import { Body, Controller, Get, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { InternalApiKeyGuard } from '../../common/guards/internal-api-key.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { SessionService } from '../session/session.service';
import { AppendTranscriptDto, CompleteTranscriptDto } from './dto/transcript.dto';
import { TranscriptService } from './transcript.service';

/** AI 서비스 전용 내부 API — x-internal-key 헤더로 인증 */
@ApiTags('internal')
@ApiHeader({ name: 'x-internal-key', required: true })
@UseGuards(InternalApiKeyGuard)
@Controller('internal/transcripts')
export class InternalTranscriptController {
  constructor(private readonly transcripts: TranscriptService) {}

  /** STT Worker → TranscriptClient → 여기 (설계서 1-5) — 하차 후 인식한 문장 하나 */
  @Post()
  append(@Body() dto: AppendTranscriptDto) {
    return this.transcripts.append(dto);
  }

  /** 세션의 모든 녹음 인식 완료 → 영수증 분석 시작 신호 */
  @Post('complete')
  complete(@Body() dto: CompleteTranscriptDto) {
    return this.transcripts.complete(dto.sessionId);
  }
}

/** S-07 ⑤ 전체 대화록 보기 — 본인이 참여한 세션만 */
@ApiTags('transcripts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('sessions/:id/transcript')
export class TranscriptController {
  constructor(
    private readonly transcripts: TranscriptService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  async get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    const { session } = await this.sessions.getMembership(id, user.userId);
    return this.transcripts.getDecrypted(id, session.mentorId);
  }
}

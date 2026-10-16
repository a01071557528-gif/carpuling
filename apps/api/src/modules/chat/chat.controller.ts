import { Controller, Get, Param, ParseBoolPipe, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { SessionService } from '../session/session.service';
import { ChatService } from './chat.service';

@ApiTags('chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('sessions/:id/chat')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly sessions: SessionService,
  ) {}

  /** 채팅 기록 (재접속 시) / ?questionsOnly=true 질문 모아보기 */
  @Get()
  async history(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Query('questionsOnly', new ParseBoolPipe({ optional: true })) questionsOnly?: boolean,
  ) {
    await this.sessions.getMembership(id, user.userId);
    return this.chat.history(id, questionsOnly ?? false);
  }
}

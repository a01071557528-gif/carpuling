import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CreateSessionDto, JoinSessionDto } from './dto/session.dto';
import { SessionService } from './session.service';

@ApiTags('sessions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('sessions')
export class SessionController {
  constructor(private readonly sessions: SessionService) {}

  /** S-02 배차 요청 (FR-01) */
  @Post()
  @Roles('MENTOR')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    return this.sessions.create(user.userId, dto);
  }

  /** 운행 이력 (멘토) / 탑승 이력 (멘티) */
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.sessions.listMine(user);
  }

  /**
   * 공개 세션 목록 — 대기 중 세션 + 운행 중인 1:N 합승(중간 탑승), 멘토 품질지수 높은 순
   * ⚠️ ':id' 보다 위에 있어야 함 ('public' 이 :id 로 잡히지 않도록)
   */
  @Get('public')
  listPublic(@CurrentUser() user: AuthUser) {
    return this.sessions.listPublic(user.userId);
  }

  /** S-03 초대링크 진입 시 택시 정보 조회 */
  @Get('invite/:code')
  findByCode(@Param('code') code: string) {
    return this.sessions.findByCode(code);
  }

  @Get(':id')
  detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.sessions.getDetail(id, user.userId);
  }

  /**
   * S-03 탑승하기 (FR-02 ~ 04) — 기본요금 가짜 결제 포함
   * 운행 중인 1:N 합승은 중간 탑승 가능 (응답 meterStartedAt = 내 미터기 시작 시각)
   */
  @Post(':id/participants')
  @Roles('MENTEE')
  join(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Body() dto: JoinSessionDto) {
    return this.sessions.join(id, user.userId, dto);
  }

  /** S-02 운행 시작 */
  @Patch(':id/start')
  @Roles('MENTOR')
  start(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.sessions.start(id, user.userId);
  }

  /** S-04 하차(종료) */
  @Patch(':id/end')
  end(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.sessions.end(id, user);
  }
}

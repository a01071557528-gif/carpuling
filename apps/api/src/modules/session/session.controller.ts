import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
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

  /**
   * 운행 이력 (멘토) / 탑승 이력 (멘티)
   * 멘토 계정이 멘토 모드를 끄고 손님으로 탄 이력은 ?as=rider
   */
  @Get('mine')
  @ApiQuery({ name: 'as', required: false, enum: ['driver', 'rider'] })
  mine(@CurrentUser() user: AuthUser, @Query('as') as?: 'driver' | 'rider') {
    return this.sessions.listMine(user, as);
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

  /** S-03 탑승하기 (FR-02 ~ 04) — 멘토 계정도 멘토 모드를 끄면 다른 멘토의 세션에 손님으로 탑승 가능 */
  @Post(':id/participants')
  @Roles('MENTEE', 'MENTOR')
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

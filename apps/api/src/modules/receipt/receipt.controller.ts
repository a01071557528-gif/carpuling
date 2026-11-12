import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SubmitChecklistDto, SubmitSurveyDto } from './dto/receipt.dto';
import { ReceiptService } from './receipt.service';
import { SurveyService } from './survey.service';

@ApiTags('receipts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
// 손님으로 탑승한 멘토 계정도 설문 · 영수증 · 이행 체크를 씀. 본인 탑승인지는 서비스에서 검사
@Roles('MENTEE', 'MENTOR')
@Controller()
export class ReceiptController {
  constructor(
    private readonly receipts: ReceiptService,
    private readonly surveys: SurveyService,
  ) {}

  /** S-06 하차 설문 제출 → 영수증 잠금 해제 */
  @Post('participants/:id/survey')
  submitSurvey(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Body() dto: SubmitSurveyDto) {
    return this.surveys.submit(id, user.userId, dto);
  }

  /** S-06 잠긴 영수증 미리보기 / S-07 영수증 (status: PENDING | LOCKED | ISSUED | CLOSED) */
  @Get('participants/:id/receipt')
  byParticipant(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.receipts.getByParticipant(id, user.userId);
  }

  /** 내 영수증 목록 (멘티 홈) */
  @Get('receipts/mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.receipts.listMine(user.userId);
  }

  /** S-08 이행 체크 제출 (D+14 이후) */
  @Patch('receipts/:id/checklist')
  submitChecklist(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Body() dto: SubmitChecklistDto,
  ) {
    return this.receipts.submitChecklist(id, user.userId, dto);
  }
}

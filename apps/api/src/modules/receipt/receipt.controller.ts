import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CheckItemDto, SubmitChecklistDto, SubmitSurveyDto } from './dto/receipt.dto';
import { ReceiptService } from './receipt.service';
import { SurveyService } from './survey.service';

@ApiTags('receipts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('MENTEE')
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

  /** S-08 체크리스트 항목 하나 체크 / 해제 — 누르는 즉시 저장되고 멘토 품질지수에 바로 반영 */
  @Patch('receipts/:id/items/:itemId')
  checkItem(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @CurrentUser() user: AuthUser,
    @Body() dto: CheckItemDto,
  ) {
    return this.receipts.checkItems(id, user.userId, [{ itemId, isDone: dto.isDone }]);
  }

  /** S-08 여러 항목을 한 번에 체크 (영수증 발급 후 7일 동안) */
  @Patch('receipts/:id/checklist')
  submitChecklist(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Body() dto: SubmitChecklistDto,
  ) {
    return this.receipts.checkItems(id, user.userId, dto.items);
  }
}

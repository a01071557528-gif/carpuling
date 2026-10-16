import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { QualityService } from './quality.service';

@ApiTags('quality')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('quality')
export class QualityController {
  constructor(private readonly quality: QualityService) {}

  /** S-09 운행리포트 (멘토 대시보드) */
  @Get('me')
  @Roles('MENTOR')
  me(@CurrentUser() user: AuthUser) {
    return this.quality.dashboard(user.userId);
  }
}

import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { MentorProfileDto } from '../auth/dto/auth.dto';
import { UsersService } from './users.service';

/** 마이페이지 */
@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.users.getById(user.userId);
  }

  @Patch('me/mentor-profile')
  @Roles('MENTOR')
  updateProfile(@CurrentUser() user: AuthUser, @Body() dto: MentorProfileDto) {
    return this.users.updateMentorProfile(user.userId, dto);
  }
}

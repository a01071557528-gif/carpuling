import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { UserRole } from '@carpuling/shared';

export class MentorProfileDto {
  @IsOptional() @IsString() @Length(1, 50)
  company?: string;

  @IsOptional() @IsString() @Length(1, 50)
  jobTitle?: string;

  @IsOptional() @IsInt() @Min(0) @Max(60)
  careerYears?: number;
}

export class SignupDto {
  @IsEmail()
  email!: string;

  @IsString() @MinLength(8)
  password!: string;

  @IsString() @Length(1, 30)
  name!: string;

  @IsIn(Object.values(UserRole))
  role!: UserRole;

  /** role 이 MENTOR 일 때만 사용 */
  @IsOptional() @ValidateNested() @Type(() => MentorProfileDto)
  mentorProfile?: MentorProfileDto;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  password!: string;
}

export class RefreshDto {
  @IsString()
  refreshToken!: string;
}

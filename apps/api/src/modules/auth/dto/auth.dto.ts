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

/** POST /auth/kakao — 카카오가 리다이렉트로 준 인가 코드 */
export class KakaoLoginDto {
  @IsString() @Length(1, 512)
  code!: string;
}

/** POST /auth/kakao/signup — 처음 온 카카오 사용자의 역할 · 이름 입력 */
export class KakaoSignupDto {
  /** POST /auth/kakao 의 NEEDS_SIGNUP 응답으로 받은 10분짜리 토큰 */
  @IsString()
  signupToken!: string;

  @IsString() @Length(1, 30)
  name!: string;

  @IsIn(Object.values(UserRole))
  role!: UserRole;

  /** role 이 MENTOR 일 때만 사용 */
  @IsOptional() @ValidateNested() @Type(() => MentorProfileDto)
  mentorProfile?: MentorProfileDto;
}

export class RefreshDto {
  @IsString()
  refreshToken!: string;
}

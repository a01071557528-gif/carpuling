import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { KakaoLoginDto, KakaoSignupDto, LoginDto, RefreshDto, SignupDto } from './dto/auth.dto';

/** S-01 로그인 · 역할 선택 */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('signup')
  signup(@Body() dto: SignupDto) {
    return this.auth.signup(dto);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  /**
   * 카카오 로그인 — 프론트 /auth/kakao/callback 이 인가 코드를 넘김
   * 응답: { status: 'LOGGED_IN', accessToken, refreshToken, user }
   *     | { status: 'NEEDS_SIGNUP', signupToken, profile: { nickname, email } }
   */
  @Post('kakao')
  @HttpCode(200)
  kakao(@Body() dto: KakaoLoginDto) {
    return this.auth.kakaoLogin(dto.code);
  }

  /** 카카오로 처음 온 사용자 가입 (역할 · 이름 · 멘토 프로필). 응답은 /auth/login 과 같음 */
  @Post('kakao/signup')
  kakaoSignup(@Body() dto: KakaoSignupDto) {
    return this.auth.kakaoSignup(dto);
  }
}

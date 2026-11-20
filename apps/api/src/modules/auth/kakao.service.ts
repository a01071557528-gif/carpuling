import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** 카카오 사용자 정보 중 카풀링이 쓰는 값 */
export interface KakaoProfile {
  /** 카카오 회원번호 (문자열로 다룸 — bigint 컬럼과 비교하기 위해) */
  kakaoId: string;
  nickname: string | null;
  /** 사용자가 이메일 제공에 동의했고, 카카오가 인증한 이메일일 때만 값이 있음 */
  email: string | null;
}

const TOKEN_URL = 'https://kauth.kakao.com/oauth/token';
const USER_URL = 'https://kapi.kakao.com/v2/user/me';

/**
 * 카카오 로그인 REST API 호출 (서버 ↔ 카카오)
 *   1) 인가 코드 → 카카오 액세스 토큰   POST kauth.kakao.com/oauth/token
 *   2) 카카오 액세스 토큰 → 사용자 정보  GET  kapi.kakao.com/v2/user/me
 * 카카오 토큰은 사용자 정보를 받는 데만 쓰고 저장하지 않습니다. 이후 인증은 카풀링 JWT 로 합니다.
 */
@Injectable()
export class KakaoService {
  private readonly logger = new Logger(KakaoService.name);

  constructor(private readonly config: ConfigService) {}

  async getProfileByCode(code: string): Promise<KakaoProfile> {
    const accessToken = await this.exchangeCode(code);
    return this.fetchProfile(accessToken);
  }

  private async exchangeCode(code: string): Promise<string> {
    const clientId = this.config.get<string>('KAKAO_REST_API_KEY');
    if (!clientId) {
      throw new ServiceUnavailableException('카카오 로그인이 설정되지 않았습니다. (KAKAO_REST_API_KEY)');
    }
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      // 인가 코드를 요청할 때 쓴 redirect_uri 와 글자까지 같아야 함 (프론트 NEXT_PUBLIC_KAKAO_REDIRECT_URI)
      redirect_uri: this.config.getOrThrow<string>('KAKAO_REDIRECT_URI'),
      code,
    });
    const secret = this.config.get<string>('KAKAO_CLIENT_SECRET');
    if (secret) body.set('client_secret', secret);

    const res = await this.call(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body,
    });
    const json = (await res.json().catch(() => null)) as { access_token?: string; error_code?: string } | null;
    if (!res.ok || !json?.access_token) {
      // KOE320: 이미 쓴 인가 코드 · KOE006: redirect_uri 불일치 · KOE010: client_secret 오류
      this.logger.warn(`카카오 토큰 요청 실패 ${res.status} ${JSON.stringify(json)}`);
      throw new UnauthorizedException('카카오 인증에 실패했습니다. 다시 시도해 주세요.');
    }
    return json.access_token;
  }

  private async fetchProfile(accessToken: string): Promise<KakaoProfile> {
    const res = await this.call(USER_URL, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
    });
    const json = (await res.json().catch(() => null)) as KakaoUserResponse | null;
    if (!res.ok || json?.id == null) {
      this.logger.warn(`카카오 사용자 정보 요청 실패 ${res.status} ${JSON.stringify(json)}`);
      throw new UnauthorizedException('카카오 사용자 정보를 가져오지 못했습니다.');
    }
    const account = json.kakao_account ?? {};
    const verifiedEmail =
      account.email && account.is_email_valid !== false && account.is_email_verified ? account.email : null;
    return {
      kakaoId: String(json.id),
      nickname: account.profile?.nickname ?? json.properties?.nickname ?? null,
      email: verifiedEmail,
    };
  }

  private async call(url: string, init: RequestInit) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
    } catch (err) {
      this.logger.error(`카카오 서버 연결 실패: ${url}`, err as Error);
      throw new ServiceUnavailableException('카카오 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    }
  }
}

interface KakaoUserResponse {
  id: number;
  properties?: { nickname?: string };
  kakao_account?: {
    email?: string;
    is_email_valid?: boolean;
    is_email_verified?: boolean;
    profile?: { nickname?: string };
  };
}

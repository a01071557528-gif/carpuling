import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnalyzeParticipantRequest, AnalyzeParticipantResponse } from './ai-client.types';

/**
 * AI 서비스 호출 클라이언트.
 * AI_MOCK=true 이면 AI 서버 없이 가짜 결과를 돌려줘서, 백엔드 흐름을 먼저 완성할 수 있습니다.
 */
@Injectable()
export class AiClientService {
  private readonly logger = new Logger(AiClientService.name);
  private readonly baseUrl: string;
  private readonly mock: boolean;
  private readonly internalKey: string;

  constructor(config: ConfigService) {
    this.baseUrl = config.getOrThrow<string>('AI_BASE_URL');
    this.mock = config.get<boolean>('AI_MOCK') ?? true;
    this.internalKey = config.getOrThrow<string>('INTERNAL_API_KEY');
  }

  async analyzeParticipant(req: AnalyzeParticipantRequest): Promise<AnalyzeParticipantResponse> {
    if (this.mock) return this.mockAnalyze(req);

    const res = await fetch(`${this.baseUrl}/v1/analyze/participant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': this.internalKey },
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      // 에러를 던지면 BullMQ 가 backoff 후 재시도합니다.
      throw new Error(`AI 서비스 오류 ${res.status}: ${await res.text()}`);
    }
    return (await res.json()) as AnalyzeParticipantResponse;
  }

  private mockAnalyze(req: AnalyzeParticipantRequest): AnalyzeParticipantResponse {
    this.logger.debug(`[MOCK] participant ${req.participantId} 분석`);
    const menteeLines = req.transcript.filter((l) => l.speakerId === req.menteeId);
    const avgLen =
      menteeLines.reduce((sum, l) => sum + l.text.length, 0) / Math.max(menteeLines.length, 1);
    return {
      summary: `[MOCK] 목적지 "${req.destination}" 기준으로 나눈 대화 요약입니다. (발화 ${req.transcript.length}건)`,
      keyPoints: ['핵심 포인트 1', '핵심 포인트 2', '핵심 포인트 3'],
      checklist: ['포트폴리오 프로젝트 1개 README 정리', '관심 기업 3곳 채용공고 분석', '모의 면접 1회 진행'],
      specificityScore: Math.min(100, Math.round(avgLen * 2)),
    };
  }
}

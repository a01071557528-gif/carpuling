import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MDC, REQUEST_ID_HEADER } from '../../common/mdc';
import {
  AnalyzeParticipantRequest,
  AnalyzeParticipantResponse,
  OpenSttStreamRequest,
  OpenSttStreamResponse,
} from './ai-client.types';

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
  /** AI_MOCK 일 때 STT 소리를 보낼 첫 포트. 사람마다 2씩 늘어남 (5004, 5006, 5008 …) */
  private readonly mockSttBasePort: number;
  private mockSttCount = 0;

  constructor(config: ConfigService) {
    this.baseUrl = config.getOrThrow<string>('AI_BASE_URL');
    this.mock = config.get<boolean>('AI_MOCK') ?? true;
    this.internalKey = config.getOrThrow<string>('INTERNAL_API_KEY');
    this.mockSttBasePort = Number(config.get('STT_MOCK_PORT') ?? 5004);
  }

  async analyzeParticipant(req: AnalyzeParticipantRequest): Promise<AnalyzeParticipantResponse> {
    if (this.mock) return this.mockAnalyze(req);

    const res = await fetch(`${this.baseUrl}/v1/analyze/participant`, {
      method: 'POST',
      headers: this.headers({ 'content-type': 'application/json' }),
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      // 에러를 던지면 BullMQ 가 backoff 후 재시도합니다.
      throw new Error(`AI 서비스 오류 ${res.status}: ${await res.text()}`);
    }
    return (await res.json()) as AnalyzeParticipantResponse;
  }

  /** STT ①: AI 에게 "이 사람 목소리를 받을 포트를 열어 줘" */
  async openSttStream(req: OpenSttStreamRequest): Promise<OpenSttStreamResponse> {
    if (this.mock) {
      const port = this.mockSttBasePort + 2 * (this.mockSttCount++ % 50);
      this.logger.debug(`[MOCK] STT 스트림 열기: 회원 ${req.speakerId} → 127.0.0.1:${port}`);
      return { streamId: `mock-${req.sessionId}-${req.speakerId}-${port}`, ip: '127.0.0.1', port };
    }

    const res = await fetch(`${this.baseUrl}/v1/stt/streams`, {
      method: 'POST',
      headers: this.headers({ 'content-type': 'application/json' }),
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`AI STT 스트림 열기 실패 ${res.status}: ${await res.text()}`);
    return (await res.json()) as OpenSttStreamResponse;
  }

  /** STT ②: AI 에게 "그 포트 닫아도 돼" (이미 없으면 404 도 성공으로 봄) */
  async closeSttStream(streamId: string): Promise<void> {
    if (this.mock) {
      this.logger.debug(`[MOCK] STT 스트림 닫기: ${streamId}`);
      return;
    }

    const res = await fetch(`${this.baseUrl}/v1/stt/streams/${encodeURIComponent(streamId)}`, {
      method: 'DELETE',
      headers: this.headers(),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`AI STT 스트림 닫기 실패 ${res.status}: ${await res.text()}`);
    }
  }

  /** 공통 헤더 + MDC requestId 전달 → AI 서버 로그와 백엔드 로그를 같은 ID 로 맞춰 볼 수 있음 */
  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { ...extra, 'x-internal-key': this.internalKey };
    const requestId = MDC.get('requestId');
    if (requestId !== undefined) h[REQUEST_ID_HEADER] = String(requestId);
    return h;
  }

  private mockAnalyze(req: AnalyzeParticipantRequest): AnalyzeParticipantResponse {
    this.logger.debug(`[MOCK] participant ${req.participantId} 분석`);
    const menteeLines = req.transcript.filter((l) => l.speakerId === req.menteeId);
    const avgLen =
      menteeLines.reduce((sum, l) => sum + l.text.length, 0) / Math.max(menteeLines.length, 1);
    return {
      summary: `[MOCK] 목적지 "${req.destination}" 기준으로 나눈 대화 요약입니다. (발화 ${req.transcript.length}건)`,
      keyPoints: ['핵심 포인트 1', '핵심 포인트 2', '핵심 포인트 3'],
      shortTermChecklist: ['포트폴리오 프로젝트 1개 README 정리하기', '관심 기업 3곳 채용공고 분석하기', '모의 면접 1회 진행하기'],
      longTermChecklist: ['매주 알고리즘 문제 5개씩 풀기', '한 달 안에 사이드 프로젝트 배포하기'],
      specificityScore: Math.min(100, Math.round(avgLen * 2)),
      rubricVersion: 'mock', // 가짜 점수와 실제 AI 점수는 서로 비교하지 않게
    };
  }
}
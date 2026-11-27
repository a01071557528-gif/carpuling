import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { MDC } from '../../common/mdc';
import { Jobs, Queues } from '../../infra/queue/queue.constants';
import { ReceiptService } from './receipt.service';

/** BullMQ 'ai' 큐 작업 실행기 — 실패 시 지수 backoff 로 3회 재시도 */
@Processor(Queues.AI)
export class ReceiptProcessor extends WorkerHost {
  private readonly logger = new Logger(ReceiptProcessor.name);

  constructor(private readonly receipts: ReceiptService) {
    super();
  }

  async process(job: Job<{ sessionId: number }>) {
    // MDC: 큐 작업도 HTTP 요청처럼 메모장을 열어서 로그에 jobId · sessionId 가 붙게 함
    return MDC.run({ jobId: job.id, job: job.name, sessionId: job.data.sessionId }, () => this.handle(job));
  }

  private async handle(job: Job<{ sessionId: number }>) {
    switch (job.name) {
      case Jobs.SUMMARIZE_SESSION:
        return this.receipts.issueForSession(job.data.sessionId);
      default:
        this.logger.warn(`알 수 없는 작업: ${job.name}`);
    }
  }
}

import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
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
    switch (job.name) {
      case Jobs.SUMMARIZE_SESSION:
        return this.receipts.issueForSession(job.data.sessionId);
      default:
        this.logger.warn(`알 수 없는 작업: ${job.name}`);
    }
  }
}

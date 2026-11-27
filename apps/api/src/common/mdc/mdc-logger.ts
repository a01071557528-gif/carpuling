import { ConsoleLogger } from '@nestjs/common';
import { MDC } from './mdc';

/**
 * Nest 기본 로거에 MDC 값을 붙여 주는 로거 (main.ts 에서 app.useLogger 로 등록)
 *
 * 기존 코드의 new Logger(Xxx.name).log(...) 는 그대로 두면 됩니다.
 * 출력 예:
 *   [Nest] 1234 - ... LOG [ReceiptService] {requestId=3f9a1c2e userId=7 sessionId=12} 영수증 발급 완료
 */
export class MdcLogger extends ConsoleLogger {
  protected formatContext(context: string): string {
    const base = super.formatContext(context);
    const mdc = MDC.toLogString();
    return mdc ? `${base}{${mdc}} ` : base;
  }
}

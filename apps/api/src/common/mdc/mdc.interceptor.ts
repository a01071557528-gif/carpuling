import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import type { Socket } from 'socket.io';
import type { AuthUser } from '../decorators/current-user.decorator';
import { socketUser } from '../realtime/socket-session';
import { MDC } from './mdc';

/**
 * 전역 인터셉터 (CommonModule 에서 APP_INTERCEPTOR 로 등록)
 *
 * - HTTP: 미들웨어가 연 메모장에, 가드(JWT) 통과 후 알게 된 userId 를 추가
 * - 소켓: 소켓 이벤트는 HTTP 미들웨어를 안 거치므로, 이벤트마다 메모장을 새로 엶
 *         (socketId · userId · 이벤트 이름 · payload 의 sessionId)
 */
@Injectable()
export class MdcInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() === 'http') {
      const req = ctx.switchToHttp().getRequest<{ user?: AuthUser; params?: Record<string, string> }>();
      MDC.put('userId', req.user?.userId);
      return next.handle();
    }

    if (ctx.getType() === 'ws') {
      const ws = ctx.switchToWs();
      const client = ws.getClient<Socket>();
      const data = ws.getData<unknown>();
      const sessionId =
        typeof data === 'object' && data !== null ? (data as { sessionId?: unknown }).sessionId : undefined;

      const context = {
        requestId: MDC.newId(),
        socketId: client.id,
        userId: socketUser(client)?.userId,
        event: `${ctx.getClass().name}.${ctx.getHandler().name}`,
        sessionId,
      };

      // 핸들러는 subscribe 될 때 실행되므로, subscribe 자체를 메모장 안에서 해야 합니다.
      return new Observable((subscriber) => MDC.run(context, () => next.handle().subscribe(subscriber)));
    }

    return next.handle();
  }
}

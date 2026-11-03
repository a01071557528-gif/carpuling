import { ArgumentsHost, Catch, HttpException } from '@nestjs/common'; 
import { BaseWsExceptionFilter, WsException } from '@nestjs/websockets';  //기본 소켓 에러 처리기와 소켓용 에러

/**
 * Gateway 에서 Service 가 던진 HttpException(403, 404 …)을
 * 클라이언트가 읽을 수 있는 'exception' 이벤트로 바꿔줍니다.
 * (기본 필터는 HttpException 을 "Internal server error" 로만 보냄)
 */
@Catch()
export class WsAllExceptionsFilter extends BaseWsExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    if (exception instanceof HttpException) {
      const res = exception.getResponse();
      const message = typeof res === 'string' ? res : (res as { message?: unknown }).message;
      return super.catch(new WsException({ status: exception.getStatus(), message }), host);
    }
    return super.catch(exception, host);
  }
}

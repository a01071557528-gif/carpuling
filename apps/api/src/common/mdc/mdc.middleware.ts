import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MDC } from './mdc';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * HTTP 요청마다 MDC 메모장을 엽니다.
 * - 프론트/AI 가 X-Request-Id 를 보내면 그 값을 이어 쓰고, 없으면 새로 만듭니다.
 * - 응답 헤더에도 X-Request-Id 를 실어 보내서, 프론트에서 에러가 나면 이 ID 로 서버 로그를 찾을 수 있습니다.
 *
 * ※ main.ts 의 app.use() 가 아니라 CommonModule.configure() 에서 등록합니다.
 *   (body-parser 뒤에 붙어야 POST 요청에서도 메모장이 끊기지 않음)
 */
@Injectable()
export class MdcMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const incoming = req.header(REQUEST_ID_HEADER);
    const requestId = incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : MDC.newId();
    res.setHeader('X-Request-Id', requestId);

    MDC.run({ requestId, method: req.method, path: req.originalUrl.split('?')[0] }, () => next());
  }
}

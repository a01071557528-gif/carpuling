import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

/**
 * MDC (Mapped Diagnostic Context)
 *
 * 요청(HTTP) · 소켓 이벤트 · 큐 작업 하나마다 "메모장"을 하나 만들어 두고,
 * 그 안에서 실행되는 모든 코드(서비스, DB 호출, 로그)가 같은 메모장을 보게 합니다.
 * → 로그마다 requestId · userId · sessionId 가 자동으로 붙어서,
 *   "이 에러가 어느 요청/세션에서 났는지" 바로 추적할 수 있습니다.
 *
 * Node.js 기본 기능(AsyncLocalStorage)만 사용하므로 추가 패키지 설치가 필요 없습니다.
 */
export type MdcValue = string | number | boolean;
type MdcStore = Map<string, MdcValue>;

const storage = new AsyncLocalStorage<MdcStore>();

function isPresent(v: unknown): v is MdcValue {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

export const MDC = {
  /** 새 메모장을 열고 fn 을 그 안에서 실행. 바깥 메모장이 있으면 내용을 이어받습니다. */
  run<T>(initial: Record<string, unknown>, fn: () => T): T {
    const store: MdcStore = new Map(storage.getStore() ?? []);
    for (const [k, v] of Object.entries(initial)) if (isPresent(v)) store.set(k, v);
    return storage.run(store, fn);
  },

  /** 지금 메모장에 값 추가 (메모장 밖이면 아무 일도 안 함) */
  put(key: string, value: unknown): void {
    const store = storage.getStore();
    if (store && isPresent(value)) store.set(key, value);
  },

  get(key: string): MdcValue | undefined {
    return storage.getStore()?.get(key);
  },

  remove(key: string): void {
    storage.getStore()?.delete(key);
  },

  /** 메모장 전체 (JSON 로그 · 에러 응답 등에 활용) */
  getAll(): Record<string, MdcValue> {
    return Object.fromEntries(storage.getStore() ?? []);
  },

  /** 짧은 요청 ID (예: 3f9a1c2e) */
  newId(): string {
    return randomUUID().replace(/-/g, '').slice(0, 8);
  },

  /** 로그용 문자열: "requestId=3f9a1c2e userId=7 sessionId=12" */
  toLogString(): string {
    const store = storage.getStore();
    if (!store || store.size === 0) return '';
    return [...store].map(([k, v]) => `${k}=${v}`).join(' ');
  },
};

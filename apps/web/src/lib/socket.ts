import { io, type Socket } from "socket.io-client";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

/** 실시간 서버(Socket.io) 연결 — 백엔드 RedisIoAdapter 가 auth.token 으로 JWT 를 검사 */
export function connectSocket(token: string): Promise<Socket> {
  const socket = io(API_URL, { auth: { token } });
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", (err) => {
      socket.disconnect();
      reject(
        new Error(
          err.message === "UNAUTHORIZED"
            ? "로그인이 만료됐어요. 다시 로그인해 주세요."
            : `실시간 서버에 연결하지 못했어요 (${err.message})`,
        ),
      );
    });
  });
}

/** 서버 에러(exception 이벤트)의 message 를 사람이 읽을 문장으로 */
export function exceptionText(message: unknown): string {
  if (Array.isArray(message)) return String(message[0] ?? "요청을 처리하지 못했어요.");
  if (typeof message === "string") return message;
  return "요청을 처리하지 못했어요.";
}

/**
 * 이벤트를 보내고 답(ack)을 기다림.
 * 서버가 거절하면 ack 대신 exception 이벤트가 오므로, 그걸 받으면 바로 실패로 처리.
 */
export function ask<T>(socket: Socket, event: string, data: unknown, timeoutMs = 10_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onException = (e: { message?: unknown }) => {
      cleanup();
      reject(new Error(exceptionText(e?.message)));
    };
    const cleanup = () => socket.off("exception", onException);
    socket.once("exception", onException);
    socket
      .timeout(timeoutMs)
      .emitWithAck(event, data)
      .then((res: T) => {
        cleanup();
        resolve(res);
      })
      .catch(() => {
        cleanup();
        reject(new Error(`서버 응답이 없어요 (${event})`));
      });
  });
}

"""TranscriptClient: 대화록을 백엔드로 보낸다.

- 문장 하나:      POST /internal/transcripts
- 세션 인식 완료: POST /internal/transcripts/complete  → 백엔드가 이때 분석 작업을 시작한다

백엔드가 잠깐 꺼져 있어도 대화록이 사라지지 않도록, 보낼 것을 대기열에 넣고 순서대로 보낸다.
같은 대기열이라 "완료" 알림은 항상 그 세션의 문장들이 다 간 뒤에 도착한다.
- 연결 실패 · 5xx: 같은 문장을 잠시 뒤 다시 보낸다 (성공할 때까지)
- 4xx: 다시 보내도 똑같이 거절되므로 로그만 남기고 버린다 (예: 운행 시작 전 세션)
"""

import asyncio
import logging
from dataclasses import dataclass

import httpx

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Transcript:
    session_id: int
    speaker_id: int
    text: str
    start_ms: int
    end_ms: int

    def to_json(self) -> dict:
        return {
            "sessionId": self.session_id,
            "speakerId": self.speaker_id,
            "text": self.text,
            "startMs": self.start_ms,
            "endMs": self.end_ms,
        }


@dataclass(frozen=True)
class SessionTranscribed:
    """이 세션의 모든 목소리 인식이 끝났다는 알림."""

    session_id: int

    def to_json(self) -> dict:
        return {"sessionId": self.session_id}


PATHS = {Transcript: "/internal/transcripts", SessionTranscribed: "/internal/transcripts/complete"}


class TranscriptClient:
    def __init__(self, http: httpx.AsyncClient, internal_key: str, retry_delays=(1, 2, 5, 10)) -> None:
        self._http = http
        self._headers = {"x-internal-key": internal_key}
        self._retry_delays = list(retry_delays)
        self._queue: asyncio.Queue[Transcript | SessionTranscribed] = asyncio.Queue()
        self._worker: asyncio.Task | None = None

    def start(self) -> None:
        self._worker = asyncio.create_task(self._run())

    def enqueue(self, item: Transcript | SessionTranscribed) -> None:
        self._queue.put_nowait(item)

    async def complete(self, session_id: int) -> None:
        self.enqueue(SessionTranscribed(session_id))

    async def drain(self) -> None:
        """대기열이 빌 때까지 기다린다."""
        await self._queue.join()

    async def stop(self) -> None:
        if self._worker:
            self._worker.cancel()
        await self._http.aclose()

    async def _run(self) -> None:
        while True:
            item = await self._queue.get()
            try:
                await self._send_until_done(item)
            finally:
                self._queue.task_done()

    async def _send_until_done(self, item: Transcript | SessionTranscribed) -> None:
        attempt = 0
        while True:
            try:
                res = await self._http.post(PATHS[type(item)], json=item.to_json(), headers=self._headers)
                if res.is_success:
                    return
                if res.is_client_error:
                    logger.warning("대화록 전송 거절 %s: %s (버림)", res.status_code, res.text)
                    return
                logger.warning("대화록 전송 실패 %s, 다시 보냄", res.status_code)
            except httpx.HTTPError as err:
                logger.warning("백엔드 연결 실패 (%s), 다시 보냄", err)
            delay = self._retry_delays[min(attempt, len(self._retry_delays) - 1)]
            attempt += 1
            await asyncio.sleep(delay)

"""TranscriptClient: 끝난 발화를 백엔드 POST /internal/transcripts 로 보낸다.

백엔드가 잠깐 꺼져 있어도 자막이 사라지지 않도록, 보낼 문장을 대기열에 넣고 순서대로 보낸다.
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


class TranscriptClient:
    def __init__(self, http: httpx.AsyncClient, internal_key: str, retry_delays=(1, 2, 5, 10)) -> None:
        self._http = http
        self._headers = {"x-internal-key": internal_key}
        self._retry_delays = list(retry_delays)
        self._queue: asyncio.Queue[Transcript] = asyncio.Queue()
        self._worker: asyncio.Task | None = None

    def start(self) -> None:
        self._worker = asyncio.create_task(self._run())

    def enqueue(self, transcript: Transcript) -> None:
        self._queue.put_nowait(transcript)

    async def drain(self) -> None:
        """대기열이 빌 때까지 기다린다."""
        await self._queue.join()

    async def stop(self) -> None:
        if self._worker:
            self._worker.cancel()
        await self._http.aclose()

    async def _run(self) -> None:
        while True:
            transcript = await self._queue.get()
            try:
                await self._send_until_done(transcript)
            finally:
                self._queue.task_done()

    async def _send_until_done(self, transcript: Transcript) -> None:
        attempt = 0
        while True:
            try:
                res = await self._http.post("/internal/transcripts", json=transcript.to_json(), headers=self._headers)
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

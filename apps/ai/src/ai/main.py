import asyncio
import logging
from contextlib import asynccontextmanager
from functools import partial

import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from whisperlivekit import AudioProcessor

from ai.analysis.graph import Analyzer
from ai.analysis.judge import FakeJudge, JevJudge
from ai.analysis.summarizer import FakeSummarizer, MidmSummarizer
from ai.config import settings
from ai.routers import analyze, stt_streams
from ai.stt.engine import create_engine
from ai.stt.rtp import PortPool
from ai.stt.streams import StreamManager, SttStream
from ai.stt.transcript_client import TranscriptClient

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def create_analyzer(jev_http: httpx.AsyncClient) -> Analyzer:
    if settings.analysis_fake:
        print("분석: 가짜 모드 (ANALYSIS_FAKE=true)")
        return Analyzer(FakeSummarizer(), FakeJudge(default=0.5))
    if not settings.jev_api_key:
        raise RuntimeError("JEV_API_KEY 가 없습니다. .env 에 넣거나 ANALYSIS_FAKE=true 로 켜세요.")
    print(f"요약 모델({settings.summary_model}) 로딩 중...")
    summarizer = MidmSummarizer(settings.summary_model, settings.summary_device)
    print("요약 모델 로딩 완료")
    return Analyzer(summarizer, JevJudge(jev_http, settings.jev_api_key, settings.jev_model))


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(f"AI 서버 시작: STT 모델({settings.stt_model}) 로딩 중...")
    app.state.stt_engine = create_engine()
    print("STT 모델 로딩 완료")

    transcripts = TranscriptClient(
        http=httpx.AsyncClient(base_url=settings.backend_url, timeout=5),
        internal_key=settings.internal_api_key,
    )
    transcripts.start()
    app.state.streams = StreamManager(
        partial(SttStream, engine=app.state.stt_engine, transcripts=transcripts, listen_ip=settings.stt_listen_ip),
        PortPool(settings.stt_port_base, settings.stt_port_count),
        listen_ip=settings.stt_listen_ip,
    )
    jev_http = httpx.AsyncClient(timeout=30)
    app.state.analyzer = create_analyzer(jev_http)
    yield
    await app.state.streams.close_all()
    await transcripts.stop()
    await jev_http.aclose()
    print("AI 서버 종료")


app = FastAPI(title="Mentoring AI Service", lifespan=lifespan)
app.include_router(stt_streams.router)
app.include_router(analyze.router)


@app.get("/health")
async def health():
    return {"status": "ok", "stt_model": settings.stt_model}


@app.websocket("/stt/ws")
async def stt_websocket(websocket: WebSocket):
    """(테스트용) PCM 음성을 받아 실시간 자막(JSON)을 돌려준다. 연결 1개 = 화자 1명."""
    await websocket.accept()
    processor = AudioProcessor(transcription_engine=app.state.stt_engine)
    results = await processor.create_tasks()

    async def send_results():
        async for result in results:
            await websocket.send_json(result.to_dict())
        await websocket.send_json({"type": "ready_to_stop"})

    sender = asyncio.create_task(send_results())
    try:
        while True:
            pcm = await websocket.receive_bytes()
            await processor.process_audio(pcm)  # 빈 바이트(b"")를 받으면 마무리 처리 시작
    except WebSocketDisconnect:
        pass
    finally:
        await sender
        await processor.cleanup()

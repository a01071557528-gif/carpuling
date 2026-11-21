import asyncio
import logging
from contextlib import asynccontextmanager
from functools import partial
from pathlib import Path

import httpx
from fastapi import FastAPI

from ai.analysis.graph import Analyzer
from ai.analysis.judge import FakeJudge, JevJudge
from ai.analysis.summarizer import FakeSummarizer, MidmSummarizer
from ai.config import settings
from ai.routers import analyze, stt_streams
from ai.stt.engine import create_engine
from ai.stt.rtp import PortPool
from ai.stt.streams import StreamManager, SttStream
from ai.stt.transcriber import Transcriber
from ai.stt.transcript_client import TranscriptClient

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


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


def prepare_audio_dir(path: str) -> Path:
    """녹음 폴더를 만들고, 지난번에 비정상 종료돼 남은 녹음은 지운다 (개인 음성을 남기지 않음)."""
    audio_dir = Path(path)
    audio_dir.mkdir(parents=True, exist_ok=True)
    leftovers = list(audio_dir.glob("*.pcm"))
    for f in leftovers:
        f.unlink(missing_ok=True)
    if leftovers:
        logger.warning("지난 실행에서 남은 녹음 %d개를 지웠습니다", len(leftovers))
    return audio_dir


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(f"AI 서버 시작: STT 모델({settings.stt_model}) 로딩 중...")
    stt_model = create_engine()
    print("STT 모델 로딩 완료")

    transcripts = TranscriptClient(
        http=httpx.AsyncClient(base_url=settings.backend_url, timeout=5),
        internal_key=settings.internal_api_key,
    )
    transcripts.start()
    transcriber = Transcriber(stt_model, transcripts, settings.stt_language)
    app.state.streams = StreamManager(
        partial(SttStream, listen_ip=settings.stt_listen_ip, audio_dir=prepare_audio_dir(settings.stt_audio_dir)),
        PortPool(settings.stt_port_base, settings.stt_port_count),
        listen_ip=settings.stt_listen_ip,
        transcribe=transcriber.run,
        on_session_done=transcripts.complete,
    )
    jev_http = httpx.AsyncClient(timeout=30)
    app.state.analyzer = create_analyzer(jev_http)
    yield
    await app.state.streams.close_all()  # 열린 녹음까지 인식해서 보냄
    try:
        await asyncio.wait_for(transcripts.drain(), 10)
    except TimeoutError:
        logger.warning("백엔드로 못 보낸 대화록이 남은 채 종료합니다")
    await transcripts.stop()
    await jev_http.aclose()
    print("AI 서버 종료")


app = FastAPI(title="Mentoring AI Service", lifespan=lifespan)
app.include_router(stt_streams.router)
app.include_router(analyze.router)


@app.get("/health")
async def health():
    return {"status": "ok", "stt_model": settings.stt_model}

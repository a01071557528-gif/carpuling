import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from whisperlivekit import AudioProcessor

from ai.config import settings
from ai.stt.engine import create_engine


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(f"AI 서버 시작: STT 모델({settings.stt_model}) 로딩 중...")
    app.state.stt_engine = create_engine()
    print("STT 모델 로딩 완료")
    yield
    print("AI 서버 종료")


app = FastAPI(title="Mentoring AI Service", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "stt_model": settings.stt_model}


@app.websocket("/stt/ws")
async def stt_websocket(websocket: WebSocket):
    """PCM 음성을 받아 실시간 자막(JSON)을 돌려준다. 연결 1개 = 화자 1명."""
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

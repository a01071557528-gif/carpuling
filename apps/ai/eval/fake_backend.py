"""가짜 백엔드: POST /internal/transcripts 로 온 문장을 화면에 찍기만 한다.

실행: uv run uvicorn eval.fake_backend:app --port 3999
AI 서버는 BACKEND_URL=http://localhost:3999 로 켜기
"""

from fastapi import FastAPI, Header

app = FastAPI()
received: list[dict] = []


@app.post("/internal/transcripts", status_code=201)
async def append(body: dict, x_internal_key: str | None = Header(default=None)):
    received.append(body)
    print(f"[{body['startMs'] / 1000:6.1f}s ~ {body['endMs'] / 1000:6.1f}s] 회원 {body['speakerId']}: {body['text']}  (key={x_internal_key})", flush=True)
    return {"transcriptId": len(received)}

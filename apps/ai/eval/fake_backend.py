"""가짜 백엔드: AI 가 보낸 대화록 · 인식 완료 알림을 화면에 찍기만 한다.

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


@app.post("/internal/transcripts/complete", status_code=204)
async def complete(body: dict):
    print(f"== 세션 {body['sessionId']} 인식 완료 ({len(received)}문장 받음) → 여기서 분석 시작", flush=True)

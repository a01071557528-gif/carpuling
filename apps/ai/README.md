# apps/ai — AI 서비스 (Python · FastAPI)

STT Worker(faster-whisper) · 요약(LangGraph + GPT-4o) · 체크리스트 · 구체도 채점.
백엔드와 주고받는 스펙은 `docs/api-contract.md` 2 · 3번을 따릅니다.

## 실행 방법

> 명령은 `apps/ai` 폴더에서 실행합니다. Python 패키지 관리는 [uv](https://docs.astral.sh/uv/)를 씁니다.

```bash
cp .env.example .env      # 값은 담당자에게 따로 받기
uv sync                   # 의존성 설치 (torch CUDA 12.8 빌드)
uv run uvicorn ai.main:app --port 8000
```

- `GET /health` → `{"status": "ok", ...}` 이면 정상
- `http://localhost:8000/docs` 에서 API 문서(Swagger) 확인
- GPU가 없으면 `.env` 에서 `STT_DEVICE=cpu`, `STT_COMPUTE_TYPE=int8`

## 현재 API

| 주소 | 설명 |
|---|---|
| `GET /health` | 서버 상태 · 사용 중인 STT 모델 |
| `WS /stt/ws` | 실시간 STT (테스트용). 16kHz PCM을 보내면 자막 JSON을 돌려줌. 연결 1개 = 화자 1명 |

## 폴더 구조

```
src/ai/
├── main.py        FastAPI 앱 (모델은 시작할 때 한 번만 로드)
├── config.py      .env 설정
└── stt/
    ├── engine.py  faster-whisper + WhisperLiveKit 엔진
    └── filters.py 환각(무음 구간 가짜 문장) 필터
eval/              STT 평가 스크립트 (녹음 파일은 개인 음성이라 Git에 올리지 않음)
```

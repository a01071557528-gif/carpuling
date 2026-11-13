# apps/ai — AI 서비스 (Python · FastAPI)

STT Worker(faster-whisper) · 요약 · 체크리스트(LangGraph + 로컬 Mi:dm 2.0) · 발화 구체도 채점(Jev).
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

`/v1/*` 는 모두 `x-internal-key` 헤더 필요 (백엔드 `.env` 의 `INTERNAL_API_KEY` 와 같은 값).

| 주소 | 누가 부름 | 설명 |
|---|---|---|
| `GET /health` | - | 서버 상태 · 사용 중인 STT 모델 |
| `POST /v1/stt/streams` | 백엔드 (운행 시작 · 마이크 켬) | 목소리 하나를 받을 UDP 포트를 열고 `201 { streamId, ip, port }` |
| `DELETE /v1/stt/streams/{streamId}` | 백엔드 (하차 · 마이크 끔) | 바로 `204`. 마지막 문장 처리 · 전송은 뒤에서 마무리 (없는 스트림은 `404`) |
| `POST /v1/analyze/participant` | 백엔드 (하차 10초 뒤) | 요약 · 핵심 포인트 · 체크리스트 · 구체도. 실패하면 `503` (백엔드가 재시도) |
| `WS /stt/ws` | 테스트용 | 16kHz PCM을 보내면 자막 JSON을 돌려줌 |

## 실시간 자막 흐름

```
백엔드 mediasoup ──RTP(Opus)──> 포트(5004, 5006 …) ──> FFmpeg ──16kHz PCM──> VAD + Whisper
                                                                              │
          백엔드 POST /internal/transcripts  <── TranscriptClient  <── 끝난 문장
```

- 포트 하나 = 목소리 하나. 포트로 `speakerId` 를 안다
- 문장은 `. ? !` 로 끝나거나, 무음이 오거나, 8초가 넘으면 잘라서 보낸다
- `startMs` · `endMs` 는 운행 시작(`sessionStartedAt`) 기준
- 백엔드가 꺼져 있으면 대기열에 두고 다시 보낸다 (4xx 는 버림)

## 하차 후 분석 흐름

```
대화록 → 전처리(군말 · 짧은 발화 제거, 같은 화자 합치기) → PrivacyGuard(연락처 · 이메일 · 주민번호 가리기)
   ├─> 요약 · 핵심 포인트 · 체크리스트 : Mi:dm 2.0 Mini (로컬 GPU, 대화록이 밖으로 안 나감)
   └─> 발화 구체도 : 항목 5개 × 체크 4개를 Jev 가 예/아니오 확률로 판정 → 점수는 코드가 계산
```

- 루브릭(체크 문장 · 배점 · 버전)은 `analysis/rubric.py` 한 곳에. 바꾸면 `RUBRIC_VERSION` 을 올린다
- 체크 문장은 영어, 멘티 발화는 한국어 원문 그대로 넣는다
- 멘티 턴이 3개 미만이면 채점하지 않고 0점 (팀과 처리 방식 논의 중)
- `JEV_MODEL` 은 버전 고정 (`jev-1.14.0`). 바꾸면 이전 세션과 점수 비교가 안 된다
- GPU 메모리: Whisper 약 1GB + Mi:dm 약 4.6GB

## 혼자 테스트하기 (백엔드 · 브라우저 없이)

터미널 3개에서:

```bash
# 1) 가짜 백엔드 — 받은 문장을 화면에 찍음
uv run uvicorn eval.fake_backend:app --port 3999

# 2) AI 서버
BACKEND_URL=http://localhost:3999 uv run uvicorn ai.main:app --port 8000

# 3) 포트 열기 → 음성 파일을 Opus RTP 로 흘려보내기 → 닫기
curl -X POST localhost:8000/v1/stt/streams -H 'x-internal-key: change-me-internal' \
  -H 'content-type: application/json' \
  -d '{"sessionId":1,"speakerId":3,"role":"MENTEE","sessionStartedAt":"2026-11-03T00:00:00Z",
       "rtp":{"codec":"opus","clockRate":48000,"channels":2,"payloadType":100,"ssrc":1234}}'
eval/fake_sfu.sh 내음성.m4a 5004
curl -X DELETE localhost:8000/v1/stt/streams/1-3-5004 -H 'x-internal-key: change-me-internal'
```

실제 백엔드와 붙일 때는 백엔드 `.env` 에 `AI_MOCK=false`, `AI_BASE_URL=http://localhost:8000`.

## 테스트

```bash
uv run pytest
```

## 폴더 구조

```
src/ai/
├── main.py                 FastAPI 앱 (모델은 시작할 때 한 번만 로드)
├── config.py               .env 설정
├── auth.py                 x-internal-key 검사
├── schemas.py              백엔드와 주고받는 JSON 모양 (ai-client.types.ts 와 같음)
├── routers/
│   ├── stt_streams.py      POST · DELETE /v1/stt/streams
│   └── analyze.py          POST /v1/analyze/participant
├── analysis/
│   ├── graph.py            LangGraph: 전처리 → [요약] ∥ [구체도]
│   ├── preprocess.py       군말 · 턴 합치기 · 질문 찾기
│   ├── privacy.py          PrivacyGuard (정규식 마스킹)
│   ├── rubric.py           구체도 체크 20개 · 배점 · 버전
│   ├── specificity.py      체크 확률 → 단계 → 점수 (N/A · 질문별 평균)
│   ├── judge.py            Jev 판정기 + 테스트용 가짜
│   └── summarizer.py       Mi:dm 요약기 + 테스트용 가짜
└── stt/
    ├── engine.py           faster-whisper + WhisperLiveKit 엔진
    ├── filters.py          환각(무음 구간 가짜 문장) 필터
    ├── rtp.py              포트 배정 · SDP
    ├── streams.py          포트별 FFmpeg → STT → 전송
    ├── segments.py         끝난 문장 골라내기
    └── transcript_client.py  백엔드로 전송 + 재전송
tests/                      pytest
eval/                       STT 평가 · 가짜 SFU · 가짜 백엔드 (녹음 파일은 개인 음성이라 Git에 올리지 않음)
```

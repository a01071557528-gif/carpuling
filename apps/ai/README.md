# apps/ai — AI 서비스 (Python · FastAPI)

하차 후 STT(faster-whisper) · 요약 · 체크리스트(LangGraph + 로컬 Mi:dm 2.0) · 발화 구체도 채점(Jev).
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
| `DELETE /v1/stt/streams/{streamId}` | 백엔드 (하차 · 마이크 끔) | 바로 `204`. 녹음 파일 인식 · 전송은 뒤에서 (없는 스트림은 `404`) |
| `POST /v1/analyze/participant` | 백엔드 (인식 완료 알림을 받은 뒤) | 요약 · 핵심 포인트 · 체크리스트 · 구체도. 실패하면 `503` (백엔드가 재시도) |

## 녹음 → 하차 후 인식 흐름 (실시간 자막 없음)

```
통화 중:  백엔드 mediasoup ──RTP(Opus)──> 포트(5004, 5006 …) ──> FFmpeg ──16kHz PCM──> 파일 (STT_AUDIO_DIR)
닫힌 뒤:  파일 ──> Whisper(VAD) 통째 인식 ──> POST /internal/transcripts (문장마다) ──> 파일 삭제
세션의 모든 목소리 인식이 끝나면 ──> POST /internal/transcripts/complete { sessionId } ──> 백엔드가 분석 시작
```

- 포트 하나 = 목소리 하나. 포트로 `speakerId` 를 안다
- 실시간(8초씩 끊기)보다 정확하다: 261106 녹음 CER 6.6% (실시간 파이프라인 9.1%)
- 속도: 11.6분 녹음 12초, 44분 녹음 40초 (RTX 5070, large-v3-turbo). GPU 는 한 번에 파일 하나씩
- `startMs` · `endMs` 는 운행 시작(`sessionStartedAt`) 기준
- 완료 알림은 같은 대기열로 보내서, 항상 그 세션의 문장들이 다 도착한 뒤에 간다
- 운행 중 모두 잠깐 나가도 완료 알림이 갈 수 있다 → 백엔드는 운행이 끝난 세션만 분석
- 녹음 파일은 인식 직후 삭제, 서버가 비정상 종료돼 남은 파일은 다음 시작 때 삭제
- 백엔드가 꺼져 있으면 대기열에 두고 다시 보낸다 (4xx 는 버림)

## 하차 후 분석 흐름

```
대화록 → 전처리(군말 · 짧은 발화 제거, 같은 화자 합치기) → PrivacyGuard(연락처 · 이메일 · 주민번호 가리기)
   ├─> 요약 · 핵심 포인트 · 체크리스트 : Mi:dm 2.0 Mini (로컬 GPU, 대화록이 밖으로 안 나감)
   └─> 발화 구체도 : 항목 5개 × 체크 4개를 Jev 가 예/아니오 확률로 판정 → 점수는 코드가 계산
```

- 루브릭(체크 문장 · 배점 · 버전)은 `analysis/rubric.py` 한 곳에. 바꾸면 `RUBRIC_VERSION` 을 올린다
- 체크 문장은 영어, 멘티 발화는 한국어 원문 그대로 넣는다
- 멘티 턴이 3개 미만이면 채점하지 않고 `specificityScore: null` (0점과 구분)
- 응답에 `rubricVersion` · `judgeModel`(실제로 답한 모델) · `specificityItems`(항목별 레벨) · `uncertainCount` 를 함께 보낸다. 버전이 다르면 백엔드가 성장 비교를 하지 않는다
- 측정 오차: `uv run python eval/measure_mdc.py` — 같은 내용을 표현만 바꾼 가상 대화 30개(`eval/mdc_dialogs.jsonl`)를 3번씩 채점해 SEM · MDC 를 낸다. 루브릭 · 모델 버전이 바뀌면 다시 잰다
  - 2026-11-21 측정 (루브릭 2.1 · jev-1.14.0, 대화 10개 × 버전 3개 × 3회): SEM 2.63점 · MDC95 7.3점 (95% 범위 4.8~9.9) → **팀 결정 MDC = 8점** (백엔드 `SPECIFICITY_MDC`)
- `JEV_MODEL` 은 버전 고정 (`jev-1.14.0`). 바꾸면 이전 세션과 점수 비교가 안 된다
- GPU 메모리: Whisper 약 1GB + Mi:dm 약 4.6GB

## 혼자 테스트하기 (백엔드 · 브라우저 없이)

터미널 3개에서:

```bash
# 1) 가짜 백엔드 — 받은 문장 · 완료 알림을 화면에 찍음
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
# → 몇 초 뒤 1) 에 문장들과 "세션 1 인식 완료" 가 찍힘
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
    ├── engine.py           faster-whisper 모델
    ├── filters.py          환각(무음 구간 가짜 문장) 필터
    ├── rtp.py              포트 배정 · SDP
    ├── streams.py          포트별 FFmpeg → 녹음 파일, 세션별 인식 완료 추적
    ├── transcriber.py      녹음 파일 통째 인식 → 문장 전송 → 파일 삭제
    └── transcript_client.py  문장 · 완료 알림을 백엔드로 전송 + 재전송
tests/                      pytest
eval/                       STT 평가 · 가짜 SFU · 가짜 백엔드 (녹음 파일은 개인 음성이라 Git에 올리지 않음)
```

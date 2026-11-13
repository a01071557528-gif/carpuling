# 팀 간 API 계약서 (초안)

> 설계서 18p "도구 간 API는 사전 협의된 스펙을 따름" — 이 문서를 프론트 · AI 담당과 먼저 합의하세요.
> REST 전체 목록은 서버 실행 후 `http://localhost:3000/docs` (Swagger) 에서 확인할 수 있습니다.

## 1. 백엔드 ↔ 프론트: Socket.io 이벤트

- 이벤트 이름 · 페이로드 타입: `packages/shared/src/socket-events.ts` (프론트도 이 파일을 import)
- 연결: `io(API_URL, { auth: { token: accessToken } })` — 토큰이 없거나 만료되면 `connect_error: UNAUTHORIZED`
- 에러: 서버는 `exception` 이벤트로 `{ status, message }` 를 보냄

| 방향 | 이벤트 | 누가 | 설명 |
|---|---|---|---|
| C→S | `room:join` | 멘토 · 멘티 | 세션방 입장. ack: `{ role, participantId, rtpCapabilities }` |
| C→S | `room:leave` | 공통 | 나가기 |
| C→S | `chat:send` | 공통 | 1:N 채팅. `Q.` 로 시작하면 질문 |
| C→S | `engagement:tick` | **멘티만** | 5초마다 몰입도 수치 (영상 X) |
| C→S | `meter:extend` | **멘토만** | 추가요금 팝업: `{ extend: true }` = 10분 연장 |
| C→S | `media:*` | 공통 | mediasoup 시그널링 (4단계에서 구현) |
| S→C | `room:participants` | 세션 전체 | 현재 접속자 목록 |
| S→C | `session:started` / `session:ended` | 세션 전체 | ended 수신 시 멘티는 S-06 설문 화면으로 |
| S→C | `meter:tick` | 세션 전체 | 10초마다 경과 시간 · 현재 요금 |
| S→C | `meter:warn` | **멘토만** | 허용 시간 3분 전 |
| S→C | `meter:extended` | 세션 전체 | 연장 반영 |
| S→C | `engagement:update` | **멘토만** | 멘티 몰입도 + 평균 |
| S→C | `chat:message` / `chat:question` | 세션 전체 | 채팅 / 질문 |
| S→C | `notification:new` | 해당 사용자 | 알림 (접속 중일 때) |

## 2. AI 서비스 → 백엔드: 대화록 전송 (하차 후 녹음 일괄 인식)

실시간 자막은 없습니다. 통화 중에는 AI 가 목소리마다 녹음만 하고, 스트림이 닫히면(하차 · 마이크 끔) 파일 전체를 인식해 보냅니다.

```
① 문장 하나 (인식한 문장 수만큼)
POST /internal/transcripts
x-internal-key: <INTERNAL_API_KEY>
Content-Type: application/json

{ "sessionId": 12, "speakerId": 3, "text": "발화 내용", "startMs": 1000, "endMs": 4000 }
→ 201 { "transcriptId": 77 }

② 세션 인식 완료 (그 세션의 문장들이 모두 도착한 뒤)
POST /internal/transcripts/complete
x-internal-key: <INTERNAL_API_KEY>
Content-Type: application/json

{ "sessionId": 12 }
→ 201 { "sessionId": 12, "accepted": true }
```
- `speakerId` = users.user_id. 포트 하나 = 목소리 하나 (백엔드가 `POST /v1/stt/streams` 로 포트를 열 때 알려줌)
- `startMs`/`endMs` = 운행 시작 기준 ms
- 실패 시 AI 쪽 재전송 큐에서 재시도, 4xx 는 버림 (설계서 1-5 TranscriptClient)
- ② 를 받으면 백엔드가 바로 3번 분석을 시작. 운행 중(ENDED 전)에 온 ② 는 무시
- ② 가 끝내 안 오면(아무도 마이크를 안 켬 등) 하차 10분 뒤 예비로 분석 시작. `AI_MOCK=true` 면 하차 10초 뒤

## 3. 백엔드 → AI 서비스: 세션 종료 후 분석

```
POST {AI_BASE_URL}/v1/analyze/participant
x-internal-key: <INTERNAL_API_KEY>

요청
{
  "sessionId": 12,
  "participantId": 40,
  "menteeId": 3,                // 이 멘티의 발화만 구체도 채점
  "destination": "백엔드 신입 포트폴리오 방향",
  "readinessLevel": 2,
  "transcript": [
    { "speakerId": 3, "role": "MENTEE", "text": "...", "startMs": 1000, "endMs": 4000 },
    { "speakerId": 1, "role": "MENTOR", "text": "...", "startMs": 4500, "endMs": 8000 }
  ]
}

응답 200
{
  "summary": "목적지 기준 요약",
  "keyPoints": ["...", "...", "..."],     // 3~5개
  "checklist": ["...", "...", "..."],     // 3~5개, 각 200자 이내
  "specificityScore": 72.5               // 0~100
}
```
- 타입 정의: `apps/api/src/infra/ai-client/ai-client.types.ts`
- 1:N 세션은 멘티 수만큼 호출됨 (멘티별 영수증)
- 개인정보 마스킹(PrivacyGuard)은 AI 쪽 책임
- 응답이 오류면 백엔드 BullMQ 가 지수 backoff 로 3회 재시도
- AI 서버가 준비되기 전에는 백엔드 `.env` 의 `AI_MOCK=true` 로 가짜 응답 사용

## 4. 아직 정해야 할 것

- [ ] SFU → STT 오디오 전달 방식: PlainTransport RTP 포트 할당 규칙, 포트 ↔ speakerId 매핑을 AI 에 알리는 API
- [ ] 품질지수 산정 비율 (`apps/api/src/modules/quality/quality.formula.ts` 임시값)
- [ ] 이행 체크 미응답 처리 (언제 FINAL 로 볼지)
- [ ] AI 운행 피드백(FeedbackAnalyzer) 결과 저장 위치 — DB 설계서에 테이블 없음
- [ ] 결제 연동 여부 (현재는 total_fee 계산만)

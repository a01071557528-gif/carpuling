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
  "shortTermChecklist": ["...", "..."],  // 단기(1주일 안 · 필수) 2~4개, 각 200자 이내
  "longTermChecklist": ["..."],          // 장기(1주일 이후 · 선택) 0~3개 — 해내면 가산점
  "specificityScore": 72.5               // 0~100
}
```
- (2026-11-27 변경) 예전 `checklist` 하나로 보내도 백엔드가 받아 주지만, 그때는 전부 단기로 처리돼요.
- 타입 정의: `apps/api/src/infra/ai-client/ai-client.types.ts`
- 1:N 세션은 멘티 수만큼 호출됨 (멘티별 영수증)
- 개인정보 마스킹(PrivacyGuard)은 AI 쪽 책임
- 응답이 오류면 백엔드 BullMQ 가 지수 backoff 로 3회 재시도
- AI 서버가 준비되기 전에는 백엔드 `.env` 의 `AI_MOCK=true` 로 가짜 응답 사용

## 4. 공개 세션 · 중간 탑승 · 가짜 결제 (백엔드 ↔ 프론트 REST)

멘토를 모르는 멘티도 목록에서 골라 탑승할 수 있게 합니다. 화면 작업은 프론트 담당.

**① 배차 요청에 공개 여부 추가** — `POST /sessions`
```
{ "type": "GROUP", "title": "...", "baseFee": 15000, "maxParticipants": 4, "isPublic": true }
```
- `isPublic` : `true` 공개(목록 노출) · `false` 비공개(호출 코드로만). **S-02 화면에서 멘토가 반드시 고르게** 해 주세요. 안 보내면 비공개.

**② 공개 세션 목록** — `GET /sessions/public` (로그인 필요)
```
[
  {
    "id": 21, "type": "GROUP", "title": "신입 포트폴리오 리뷰", "status": "LIVE", "isPublic": true, "inviteCode": "K7F29Q",
    "baseMinutes": 40, "baseFee": 15000, "extraFeePer10min": 3000,
    "maxParticipants": 4, "currentParticipants": 2,
    "startedAt": "2026-11-20T05:00:00.000Z", "elapsedSec": 720,      // 대기 중이면 null
    "mentor": { "userId": 1, "name": "김멘토", "company": "카풀링", "jobTitle": "백엔드 개발자",
                "careerYears": 5, "cumulativeQi": "82.40" }
  }
]
```
- 보이는 세션: 공개 · 자리 남음 · (대기 중 1:1/1:N **또는** 운행 중 1:N 합승). 내 세션 · 이미 탄 세션은 빠짐
- 정렬: 멘토 누적 품질지수(`cumulativeQi`) 높은 순 → 최신 순, 최대 50개
- 공개 세션이라 `inviteCode` 도 내려줌 → [탑승하기]는 `/ride/{inviteCode}` (기존 S-03 탑승 화면 재사용)
- `cumulativeQi` 는 numeric 이라 문자열로 올 수 있음 → `Number()` 로 변환

**③ 탑승 (중간 탑승 · 가짜 결제)** — `POST /sessions/:id/participants` (기존 API, 응답 필드 추가)
```
응답 201
{
  "id": 40, "sessionId": 21, "menteeId": 3, "destination": "...", "readinessLevel": 2, "joinedAt": "...",
  "paidBaseFee": 15000, "paidAt": "...",
  "payment": { "baseFee": 15000, "paidAt": "...", "status": "PAID" },   // 가짜 결제 — 실제 결제 없음
  "midRide": true,                    // 운행 중에 탔는지
  "meterStartedAt": "..."             // 내 미터기 시작 시각 (대기 중 탑승이면 null → 운행 시작 시각부터)
}
```
- 운행 중 탑승은 **1:N 합승만** 가능. 운행 중 1:1 → 400 `이미 운행 중인 1:1 세션에는 탑승할 수 없습니다.`
- 정원 초과 409 `정원이 가득 찼습니다.` (동시에 눌러도 정원을 넘지 않음)
- 중간 탑승 후 `room:join` → `media:getProducers` 로 기존 영상을 받으면 바로 합류
- `meter:tick` 은 세션 전체 기준. 중간 탑승자 화면의 "내 요금"은 `meterStartedAt` 기준으로 따로 계산해 주세요

**④ 하차 정산 · 영수증** — 영수증 응답(`GET /participants/:id/receipt` 등)에 필드 추가
```
"rideStartedAt": "...",  // 내 미터기 시작 = max(운행 시작, 내 탑승)
"midRide": true,
"durationMin": 28,       // 내가 탄 시간
"paidBaseFee": 15000,    // 탈 때 결제
"extraFee": 3000,        // 하차 후 정산한 연장 요금
"totalFee": 18000        // = paidBaseFee + extraFee
```
- 요금 = 기본요금 + ceil(내 초과 시간 / 10분) × 10분당 추가요금. **중간 탑승자는 탄 시점부터** 계산

## 5. 아직 정해야 할 것

- [ ] SFU → STT 오디오 전달 방식: PlainTransport RTP 포트 할당 규칙, 포트 ↔ speakerId 매핑을 AI 에 알리는 API
- [ ] 품질지수 산정 비율 (`apps/api/src/modules/quality/quality.formula.ts` 임시값)
- [ ] 이행 체크 미응답 처리 (언제 FINAL 로 볼지)
- [ ] AI 운행 피드백(FeedbackAnalyzer) 결과 저장 위치 — DB 설계서에 테이블 없음
- [ ] 실제 결제(PG) 연동 여부 — 현재는 탑승 시 기본요금 가짜 결제 + 하차 후 연장 요금 계산만 (4번)

## 5. 실행 체크리스트 (2026-11-27 변경 · 백엔드 ↔ 프론트 REST)

- 영수증이 발급되면(설문 제출 후) 체크리스트가 **바로 열리고 7일 동안** 체크할 수 있어요.
- 항목은 `term` 으로 나뉘어요: `SHORT` = 1주일 안 · 필수, `LONG` = 1주일 이후 · 선택(해내면 가산점)
- 7일 동안 **하루 1번** 알림(`CHECKLIST_DAILY`)이 와요. 모든 항목을 끝내면 남은 알림은 오지 않아요.
- 이행률 = (단기 완료 + 장기 완료 × 2) ÷ 단기 개수 × 100, **최대 100점**. 항목을 누를 때마다 멘토 품질지수에 바로 반영.
- 7일 동안 하나도 안 누르면 그 멘토의 평균 이행률로 확정.

**① 항목 하나 체크 / 해제** — `PATCH /receipts/:id/items/:itemId` (멘티)
```
요청 { "isDone": true }
응답 { "receiptId": 7, "status": "ISSUED", "short": { "done": 2, "total": 3 }, "long": { "done": 0, "total": 2 },
       "items": [{ "itemId": 31, "seq": 1, "content": "...", "term": "SHORT", "isDone": true, "doneAt": "..." }] }
```
- 모든 항목을 끝내면 `status: "CLOSED"`. 기간 안에는 다시 해제할 수 있어요.

**② 영수증 조회 응답 변경** — `GET /participants/:id/receipt`
- `items[].term` 추가, `checkDueAt` = 체크리스트 열린 시각(발급), `checkCloseAt` = 마감(열린 뒤 7일), `checkedAt` = 마지막 체크 시각

**③ 알림함** — `GET /notifications`
- 각 알림에 `title`, `body`, `link`(누르면 갈 화면) 추가. 체크리스트 알림의 link = `/participants/{탑승 ID}/checklist`

**시연 팁**: 백엔드 `.env` 에 `CHECKLIST_DAY_MINUTES=1` 을 넣으면 "하루"가 1분이 돼서, 1분마다 알림 · 7분 뒤 마감으로 빠르게 확인할 수 있어요.

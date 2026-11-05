# 프론트엔드 작업 가이드 (apps/web)

> 프론트 담당용. 백엔드(`apps/api`)는 이미 동작하므로, 이 문서대로 붙이면 됩니다.
> API 목록은 서버 실행 후 http://localhost:3000/docs (Swagger), 소켓 스펙은 `packages/shared/src/socket-events.ts` 가 기준입니다.

---

## 1. 내가 건드리는 파일 / 건드리지 않는 파일

| 경로 | 권한 | 설명 |
|---|---|---|
| `apps/web/**` | ✅ 전부 내 영역 | Next.js 앱 전체 |
| 루트 `package.json` | ✏️ 한 번만 수정 | `workspaces` 에 `"apps/web"` 추가, `dev:web` 스크립트 추가 |
| `packages/shared/src/*` | ⚠️ 백엔드와 합의 후 | 소켓 이벤트 이름 · 페이로드 타입. **import 해서 쓰기만** 하고, 바꿀 일이 생기면 백엔드 담당과 같이 수정 |
| `docs/api-contract.md` | ⚠️ 합의 후 | 필요한 API · 이벤트가 생기면 여기에 먼저 적고 논의 |
| `apps/api/**` | ❌ | 백엔드 영역. 버그 · 요청은 이슈나 메시지로 |
| `docs/flow-test.http` | 👀 읽기만 | 화면별로 어떤 순서로 API 를 부르는지 보는 **최고의 참고서** |

---

## 2. 초기 세팅 (최초 1회)

### 2-1. Next.js 생성

```bash
cd apps/web
npx create-next-app@latest .   # TypeScript · ESLint · App Router · src/ 디렉터리 · Tailwind(선택)
```

`apps/web/README.md` 는 덮어써져도 됩니다.

### 2-2. 워크스페이스 연결

루트 `package.json`:

```jsonc
{
  "workspaces": ["packages/shared", "apps/api", "apps/web"],
  "scripts": {
    // 기존 스크립트 유지 + 추가
    "dev:web": "npm run build:shared && npm run dev -w web"
  }
}
```

> `-w web` 의 `web` 은 `apps/web/package.json` 의 `name` 값입니다. 다르면 맞춰 주세요.

`apps/web/package.json`:

```jsonc
{
  "scripts": {
    "dev": "next dev -p 3001"   // ★ 3001 포트 — 백엔드 CORS_ORIGIN 이 http://localhost:3001
  },
  "dependencies": {
    "@carpuling/shared": "0.1.0"
  }
}
```

그다음 **루트에서**:

```bash
npm install
npm i socket.io-client -w web
```

### 2-3. 공용 타입 패키지 주의

`@carpuling/shared` 는 `dist/` 로 빌드된 결과를 import 합니다 (`main: dist/index.js`).

- `dist/` 는 git 에 없으므로 **처음 받으면 `npm run build:shared` 가 필요**합니다 (`dev:web` 스크립트가 자동으로 해 줌).
- 백엔드가 `packages/shared` 를 바꾸고 push 하면 → pull 후 다시 `npm run build:shared`.

### 2-4. 환경변수 `apps/web/.env.local`

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:3000
```

`.env.local` 은 git 에 올리지 않습니다 (create-next-app 의 `.gitignore` 에 포함).

### 2-5. 백엔드 띄우기

프론트 작업 중에도 API 서버는 로컬에서 띄워야 합니다. 루트 `README.md` 의 "실행 방법" 참고:

1. 백엔드 담당에게 `apps/api/.env` 값을 받기
2. Cloud SQL 에 **내 IP 등록** (README 1-3, 장소가 바뀔 때마다)
3. `npm run dev:api` → http://localhost:3000/docs 열리면 성공

시연 · 테스트 편의를 위해 `.env` 에 `AI_MOCK=true`, `CHECKLIST_DUE_DAYS=0` 이면 하차 → 영수증 → 이행 체크까지 바로 확인할 수 있습니다.

---

## 3. 추천 폴더 구조

```
apps/web/src/
├── app/
│   ├── login/                 S-01 로그인 · 회원가입
│   ├── mentor/
│   │   ├── page.tsx           멘토 홈: 운행 이력 (GET /sessions/mine)
│   │   ├── sessions/new/      S-02 배차 요청 (세션 생성 → 호출 코드 공유)
│   │   └── report/            S-09 운행리포트
│   ├── mentee/
│   │   └── page.tsx           멘티 홈: 내 영수증 (GET /receipts/mine)
│   ├── ride/[code]/           S-03 택시 정보 + 탑승(목적지 · 준비도)  ← 백엔드가 inviteLink 를 /ride/{code} 로 줌
│   ├── sessions/[id]/         S-04 운행 중 화면 (화상 · 미터기 · 자막 · 채팅 · 몰입도)
│   └── participants/[id]/
│       ├── survey/            S-06 하차 설문 (+ 잠긴 영수증 미리보기)
│       ├── receipt/           S-07 영수증
│       └── checklist/         S-08 이행 체크
├── lib/
│   ├── api.ts                 fetch 래퍼 (토큰 첨부 · 401 시 refresh)
│   ├── auth.ts                토큰 저장 · 로그인 상태
│   └── socket.ts              socket.io 클라이언트 싱글톤
└── hooks/
    ├── useSocketEvent.ts      ServerEvents 구독 훅
    └── useEngagement.ts       MediaPipe → engagement:tick 5초 전송
```

> 라우트 이름은 자유입니다. 단, 탑승 링크(`/ride/{code}`)는 백엔드 응답과 맞춰 두면 편합니다.

---

## 4. 인증 (`lib/api.ts`, `lib/auth.ts`)

| API | 요청 | 응답 |
|---|---|---|
| `POST /auth/signup` | `{ email, password(8자+), name, role: 'MENTOR'\|'MENTEE', mentorProfile?: { company, jobTitle, careerYears } }` | 아래와 동일 |
| `POST /auth/login` | `{ email, password }` | `{ accessToken, refreshToken, user: { userId, email, name, role } }` |
| `POST /auth/refresh` | `{ refreshToken }` | 새 accessToken · refreshToken · user |
| `GET /users/me` | — | 내 정보 |

- 모든 보호 API: `Authorization: Bearer <accessToken>`
- Access 1시간 / Refresh 14일 → **401 이 오면 `/auth/refresh` 1회 시도 후 원래 요청 재시도**, 그것도 실패하면 로그인 화면으로.
- 로그인 후 `user.role` 로 홈 분기: MENTOR → `/mentor`, MENTEE → `/mentee`
- 로그아웃 API 는 없습니다 → 클라이언트에서 토큰 삭제.

**에러 응답 형식 (HTTP)** — NestJS 기본:

```json
{ "statusCode": 400, "message": "이미 종료된 운행입니다.", "error": "Bad Request" }
```

DTO 검증 실패 시 `message` 가 **문자열 배열**입니다. 둘 다 처리하세요:
`Array.isArray(e.message) ? e.message[0] : e.message`

---

## 5. 화면별 API 매핑

순서는 `docs/flow-test.http` 1~15번과 같습니다. 직접 ▶ 실행해 보며 응답 모양을 확인하세요.

### 멘토

| 화면 | 호출 | 비고 |
|---|---|---|
| S-02 배차 요청 | `POST /sessions` `{ type: 'ONE_ON_ONE'\|'GROUP', title, baseFee, baseMinutes?(기본 40), extraFeePer10min?, maxParticipants?(GROUP, 2~50) }` | 응답의 `inviteCode` · `inviteLink` 를 공유 UI 로 |
| 멘토 홈 | `GET /sessions/mine` | 세션 배열 (`status`: WAITING/LIVE/ENDED) |
| 대기실 | `GET /sessions/:id` | `participants[]` 에 탑승한 멘티 목적지 · 준비도 |
| 운행 시작 | `PATCH /sessions/:id/start` | 성공 시 소켓 `session:started` 가 방 전체에 감 |
| 하차 | `PATCH /sessions/:id/end` | 1:1 은 누구나, GROUP 은 멘토만 |
| S-09 운행리포트 | `GET /quality/me` | `{ cumulativeQi, change, breakdown, trend[], comments[] }` → 차트 |
| 프로필 수정 | `PATCH /users/me/mentor-profile` | |

### 멘티

| 화면 | 호출 | 비고 |
|---|---|---|
| S-03 택시 정보 | `GET /sessions/invite/:code` | 멘토 프로필 · 요금 · `cumulativeQi` · `currentParticipants` |
| S-03 탑승 | `POST /sessions/:id/participants` `{ destination(10자+), readinessLevel(1~5) }` | 응답 `id` = **participantId** (영수증 · 설문에 계속 씀, 저장해 두기) |
| 준비도 라벨 | `READINESS_LABELS` (`@carpuling/shared`) | 슬라이더 1~5 텍스트 |
| 멘티 홈 | `GET /receipts/mine` | 탑승별 영수증 목록 |
| S-06 설문 | `POST /participants/:id/survey` `{ qSatisfaction, qGoal, qClarity, qRecommend (1~5), comment?(500자) }` | 제출하면 영수증 잠금 해제 |
| S-06/07 영수증 | `GET /participants/:id/receipt` | 아래 상태 참고 |
| S-08 이행 체크 | `PATCH /receipts/:receiptId/checklist` `{ items: [{ itemId, isDone }] }` | `checkDueAt` 이전이면 400 |

### 공통

| 호출 | 비고 |
|---|---|
| `GET /sessions/:id/chat` · `?questionsOnly=true` | 채팅 기록 (재접속 시) · 질문 모아보기 |
| `GET /sessions/:id/transcript` | 자막 기록 |
| `GET /notifications` | 알림함 |

### 영수증 상태별 UI (`GET /participants/:id/receipt`)

| `status` | 의미 | UI |
|---|---|---|
| `PENDING` | AI 요약 생성 중 (하차 후 약 10초+) | 로딩 → **3~5초 간격 폴링** |
| `LOCKED` | 요약 완료, 설문 전 | `summary`·`items` 가 `null`, `itemCount` 만 → "설문 내면 열려요" 미리보기 |
| `ISSUED` | 열람 가능 | 요약 · 핵심 포인트 · 체크리스트 표시, `checkDueAt` 까지 D-day |
| `CLOSED` | 이행 체크 완료 | 결과 표시 (`isDone`, `doneAt`) |

---

## 6. 실시간 (Socket.io) — S-04 운행 중 화면

이벤트 이름 · 타입은 **반드시** `@carpuling/shared` 에서 import 하세요. 문자열 직접 입력 금지.

```ts
// lib/socket.ts
import { io, Socket } from 'socket.io-client';
import { ClientEvents, RoomJoinAck } from '@carpuling/shared';

export function createSocket(getToken: () => string | null): Socket {
  return io(process.env.NEXT_PUBLIC_API_URL!, {
    // 함수로 넘겨야 재연결할 때마다 최신 토큰을 씀 (Access 토큰 1시간 만료 대비)
    auth: (cb) => cb({ token: getToken() }),
  });
}

export async function joinRoom(socket: Socket, sessionId: number) {
  return (await socket.emitWithAck(ClientEvents.ROOM_JOIN, { sessionId })) as RoomJoinAck;
}
```

### 꼭 지켜야 할 규칙

1. **REST 로 탑승(`POST /sessions/:id/participants`)한 멘티 / 세션 멘토만** `room:join` 가능. 아니면 `exception` 이벤트로 403.
2. **`room:join` 을 먼저** 해야 chat · engagement · meter 이벤트가 받아들여집니다.
3. **재연결되면 `room:join` 을 다시** 보내야 합니다 (서버가 입장 정보를 소켓에 저장하므로 새 소켓엔 없음):
   ```ts
   socket.on('connect', () => joinRoom(socket, sessionId));
   ```
4. 연결 실패: `connect_error` 의 `err.message === 'UNAUTHORIZED'` → 토큰 refresh 후 `socket.connect()`.
5. 서버 에러: `socket.on(ServerEvents.ERROR, ({ status, message }) => toast(message))`

### 이벤트 정리

| 보냄 (C→S) | 누가 | 페이로드 |
|---|---|---|
| `room:join` / `room:leave` | 공통 | `{ sessionId }` — join 은 ack `{ role, participantId, rtpCapabilities }` |
| `chat:send` | 공통 | `{ sessionId, content }` — `Q.` 로 시작하면 질문 |
| `engagement:tick` | **멘티만** | `{ sessionId, score(0~100), gazeRatio(0~1), nodCount, absentSec(0~5), measuredAt(ISO) }` 5초마다 |
| `meter:extend` | **멘토만** | `{ sessionId, extend: boolean }` — `meter:warn` 팝업에서 선택 |

| 받음 (S→C) | 대상 | UI |
|---|---|---|
| `room:participants` | 전체 | 접속자 목록 |
| `session:started` | 전체 | 대기실 → 운행 화면 전환, 미터기 시작 |
| `meter:tick` | 전체 (10초마다) | 경과 시간 · 현재 요금. 사이 시간은 클라이언트에서 1초씩 보간하면 자연스러움 |
| `meter:warn` | 멘토 | "3분 남음 · 10분당 N원" 연장 팝업 |
| `meter:extended` | 전체 | 허용 시간 갱신 |
| `stt:segment` | 전체 | 실시간 자막 |
| `chat:message` / `chat:question` | 전체 | 채팅 / 질문 패널 |
| `engagement:update` | 멘토 | 멘티별 게이지 + `average` (합승 상태 바) |
| `session:ended` | 전체 | 멘티 → `/participants/{participantId}/survey`, 멘토 → 운행 이력 |
| `notification:new` | 해당 사용자 | 토스트 · 알림 뱃지 |

> `participantId` 는 `room:join` ack 에도 들어 있습니다 (멘토는 `null`).

### 몰입도 (`hooks/useEngagement.ts`)

- 멘티 브라우저에서 MediaPipe FaceMesh 로 얼굴 · 시선 · 끄덕임을 계산 → **수치만** 5초마다 `engagement:tick`. 영상은 서버로 보내지 않습니다.
- 처음엔 랜덤 · 고정값으로 보내는 더미 훅을 만들어 멘토 게이지 UI 부터 붙이고, MediaPipe 는 나중에 교체하는 걸 추천.

### 화상 (mediasoup) — ⚠️ 백엔드 미구현

- 현재 `rtpCapabilities` 는 `null` 이고 `media:*` 이벤트는 동작하지 않습니다.
- 지금은 `getUserMedia` 로 **내 카메라 미리보기 + 상대방 자리 플레이스홀더** 로 레이아웃만 잡아 두세요.
- 백엔드 연동 후 `mediasoup-client` 로: `room:join`(rtpCapabilities) → `Device.load` → `media:createTransport` → `media:connectTransport` → `media:produce` / `media:newProducer` 수신 시 `media:consume`.

---

## 7. 작업 순서 추천

| 단계 | 내용 | 확인 방법 |
|---|---|---|
| 1 | 세팅 · `lib/api.ts` · 로그인/회원가입 · role 분기 | 로그인 후 `/users/me` 표시 |
| 2 | 멘토: 배차 요청 · 운행 이력 · 대기실 / 멘티: 호출 코드 조회 · 탑승 | flow-test 3~5번을 화면으로 |
| 3 | 소켓 연결 · `room:join` · 접속자 목록 · 시작/종료 · `session:ended` 화면 전환 | 브라우저 2개(일반 + 시크릿)로 멘토/멘티 동시 로그인 |
| 4 | 미터기 · 연장 팝업 · 채팅 · 질문 모아보기 | `baseMinutes: 10` 으로 세션 만들면 7분 뒤 warn |
| 5 | 하차 설문 · 영수증(PENDING 폴링 → LOCKED → ISSUED) · 이행 체크 · 멘티 홈 | `CHECKLIST_DUE_DAYS=0` |
| 6 | 운행리포트 대시보드 · 알림 | 설문 · 체크 후 `/quality/me` |
| 7 | 자막(`stt:segment`) · 몰입도(더미 → MediaPipe) | 자막은 flow-test 7·8번으로 흉내 가능 |
| 8 | 화상 (백엔드 mediasoup 완료 후) | |

---

## 8. 협업 규칙

- 브랜치: `main` 에서 `feat/web-로그인` 처럼 따서 작업 → PR → 리뷰 후 merge. `main` 에 직접 push 하지 않기.
- 커밋 범위: 가능하면 `apps/web/` 안의 변경만. 루트 `package.json` · `packages/shared` 변경은 PR 설명에 따로 적기.
- 필요한 API 가 없거나 응답 모양이 불편하면 → **직접 고치지 말고** `docs/api-contract.md` 에 적어서 백엔드와 합의.
- `.env`, `.env.local` 은 절대 커밋하지 않기.

### 백엔드와 미리 정하면 좋은 것

- [ ] 운행 중 화면 진입 시 현재 미터기 값 (지금은 첫 `meter:tick` 까지 최대 10초 공백)
- [ ] 허용 시간이 지나면 자동 하차할지 (지금은 "정시 종료"를 골라도 직접 종료해야 끝남)
- [ ] 카카오 로그인 콜백 URL (백엔드 TODO)
- [ ] 화상 연동 일정 (mediasoup)

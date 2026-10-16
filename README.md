# 🚕 카풀링 멘토링 — 백엔드

택시 컨셉(배차 · 미터기 · 영수증 · 운행리포트) 화상 멘토링 플랫폼
상세설계서 1-4 "백엔드 모듈 구성"을 NestJS 모듈로 구현

```
carpuling/
├── apps/
│   ├── api/          NestJS 백엔드 (이 README의 대상)
│   ├── web/          Next.js 프론트 (자리만)
│   └── ai/           FastAPI AI 서비스 (자리만)
├── packages/shared/  소켓 이벤트 · 상태값 타입 (프론트 · 백엔드 공용)
├── docs/
│   ├── api-contract.md  팀 간 API 계약서 (프론트 · AI 와 먼저 합의!)
│   └── flow-test.http   프론트 없이 전체 흐름 테스트
└── docker-compose.yml   (선택) 로컬 Docker 로 PostgreSQL(pgvector) · Redis 를 띄울 때만 사용
```

## 인프라 구성

| 구성 요소             | 사용 서비스                                                  | 비고                                                            |
| --------------------- | ------------------------------------------------------------ | --------------------------------------------------------------- |
| PostgreSQL + pgvector | **Google Cloud SQL for PostgreSQL** (서울 `asia-northeast3`) | SSL 필수 · `vector` 확장 직접 활성화                            |
| Redis                 | **Upstash** (Free · GCP 도쿄)                                | TLS 필수 · Socket.io Adapter / BullMQ / 몰입도 버퍼 / 호출 코드 |

> Docker 없이 실행합니다. 로컬 디스크 · 메모리를 거의 쓰지 않습니다.
> Docker 로 로컬 실행하고 싶다면 `.env` 의 URL 만 `localhost` 로 바꾸면 그대로 동작합니다 (코드 수정 불필요).

---

## 실행 방법

> 모든 터미널 명령은 **프로젝트 루트**(`package.json` · `apps/` · `packages/` 가 보이는 폴더)에서 실행합니다.

### 0) 준비물

- [Node.js 20+](https://nodejs.org/) — `node -v` 로 확인
- Google Cloud 계정 (결제 계정 연결 필요 — 무료 체험 크레딧 사용 가능)
- [Upstash](https://upstash.com/) 계정 (무료, 카드 등록 불필요)

> 💡 **팀원은 1) · 2) 를 새로 만들 필요 없습니다.** 팀에서 만든 Cloud SQL · Upstash 를 같이 씁니다.
> 담당자에게 접속 정보(`.env` 값)를 따로 받고, **1-3) 내 IP 등록**만 직접 하세요.

### 1) PostgreSQL — Google Cloud SQL

#### 1-1. 인스턴스 만들기

Google Cloud 콘솔 → **Cloud SQL** → **인스턴스 만들기** → **PostgreSQL**

| 항목                          | 값                                   |
| ----------------------------- | ------------------------------------ |
| Cloud SQL 버전                | Enterprise                           |
| 버전 사전 설정                | 샌드박스                             |
| 인스턴스 ID                   | `carpuling-db`                       |
| 비밀번호                      | `postgres` 계정 비밀번호 (따로 보관) |
| 리전                          | `asia-northeast3 (서울)`             |
| 영역 가용성                   | 단일 영역                            |
| 머신 구성 (인스턴스 맞춤설정) | **공유 코어** 가장 작은 사양         |
| 데이터 보호                   | point-in-time recovery **사용 중지** |
| 연결                          | **공개 IP** 체크                     |

> ⚠️ 무료 체험(Free trial) 인스턴스는 사양이 커서 체험 종료 후 비쌉니다. 일반 인스턴스 + 크레딧 사용을 권장합니다.

#### 1-2. 데이터베이스 · pgvector

1. 인스턴스 생성 완료(✅) → 첫 백업이 끝날 때까지 몇 분 대기
2. 왼쪽 메뉴 **데이터베이스** → **데이터베이스 만들기** → 이름 `carpuling`
3. 왼쪽 메뉴 **Cloud SQL Studio** → 데이터베이스 `carpuling` · 사용자 `postgres` 로 로그인 → 실행:
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;
   ```
   > 안 하면 테이블 생성 시 `type "vector" does not exist` 에러가 납니다.

#### 1-3. 내 IP 등록 (팀원 각자 · 장소가 바뀔 때마다)

1. 내 IP 확인:
   ```bash
   curl -4 ifconfig.me
   ```
2. Cloud SQL → `carpuling-db` → **연결** → **네트워킹** → **승인된 네트워크** → **네트워크 추가**
   - 네트워크: `내IP/32` (예: `49.164.66.205/32`)
3. **완료** → 페이지 맨 아래 **저장** → 1~2분 대기

> 집 ↔ 학교 ↔ 카페처럼 장소가 바뀌거나, 집 IP 가 바뀌면 다시 등록해야 합니다.
> 학교 · 회사 와이파이는 5432 포트를 막을 수 있습니다 → 휴대폰 핫스팟으로 시도하세요.

### 2) Redis — Upstash

1. [Upstash 콘솔](https://console.upstash.com/) → **Redis** → **Create Database**
   - Name: `carpuling-redis` · Region: 도쿄(또는 서울) · Plan: **Free**
   - **Eviction: 끄기(OFF)** ← BullMQ 예약 작업이 지워지지 않도록 필수
2. 생성 후 **Endpoint** 아래 **TCP** 버튼 → 연결 URL 복사
   ```
   rediss://default:<비밀번호>@<endpoint>.upstash.io:6379
   ```
   > 화면의 **TOKEN** 은 REST API 용입니다. 비밀번호로 쓰지 마세요.

### 3) 패키지 설치

```bash
npm install
```

`deprecated` · `vulnerabilities` · `install-scripts` 경고는 무시해도 됩니다.
(`npm audit fix --force` 는 버전이 크게 바뀌어 프로젝트가 깨질 수 있으니 실행하지 마세요.)

### 4) 환경변수

```bash
cp apps/api/.env.example apps/api/.env
```

`apps/api/.env` 에서 아래 값을 바꿉니다.

```dotenv
# ── 데이터 ──
DATABASE_URL=postgres://postgres:<DB비밀번호>@<Cloud SQL 공개 IP>:5432/carpuling?sslmode=no-verify
REDIS_URL=rediss://default:<Redis비밀번호>@<endpoint>.upstash.io:6379
DB_SYNC=true
```

| 주의                  | 설명                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `?sslmode=no-verify`  | Cloud SQL 은 암호화 연결만 허용합니다. 빼면 `no encryption` 에러                                                                   |
| `rediss://` (s 두 개) | Upstash 는 TLS 연결만 허용합니다                                                                                                   |
| DB 비밀번호 특수문자  | URL 안에서는 인코딩 필요: `@`→`%40` `#`→`%23` `$`→`%24` `]`→`%5D` `\|`→`%7C` `` ` ``→`%60` `/`→`%2F` `:`→`%3A` `?`→`%3F` `%`→`%25` |

랜덤 키 4개를 한 번에 생성 → 출력된 4줄로 `.env` 의 같은 이름 줄을 교체:

```bash
node -e "const c=require('crypto');for(const k of ['JWT_ACCESS_SECRET','JWT_REFRESH_SECRET','TRANSCRIPT_ENC_KEY','INTERNAL_API_KEY'])console.log(k+'='+c.randomBytes(32).toString('base64'))"
```

> `.env` 는 비밀번호가 들어 있으므로 **절대 Git 에 올리지 마세요.** (`.gitignore` 에 `.env` 포함 확인)
> `.env` 를 바꾼 뒤에는 서버를 **Ctrl+C → 다시 실행**해야 반영됩니다 (watch 모드는 `.env` 변경을 감지하지 않음).

### 5) 개발 서버 실행

```bash
npm run dev:api
```

- API: http://localhost:3000 · Swagger 문서: http://localhost:3000/docs
- `DB_SYNC=true` 면 엔티티대로 테이블이 자동 생성됩니다 (개발용)
- 연결 확인: Cloud SQL Studio 탐색기 새로고침 → 테이블 생성 확인 / Upstash COMMANDS 증가 확인

---

## 흐름 테스트 (`docs/flow-test.http`)

1. VS Code 확장 **REST Client** (Huachao Mao) 설치
2. 테스트 전 준비
   - `flow-test.http` 맨 위 `@internalKey` 를 `.env` 의 `INTERNAL_API_KEY` 와 **같은 값**으로 (7번 내부 API 용)
   - `.env` 에 `CHECKLIST_DUE_DAYS=0` → 서버 재시작 (13번 이행 체크를 바로 테스트)
3. **1번부터 순서대로** ▶ Send Request (앞 요청의 토큰 · ID 를 뒤 요청이 사용)
4. 9번 하차 후 **10초 이상** 기다린 뒤 12번 진행 (영수증은 BullMQ 가 10초 뒤 생성)

> ⚠️ 커밋 전: `@internalKey` 는 `change-me-internal` 로, `CHECKLIST_DUE_DAYS` 는 `14` 로 되돌리세요.

### 테스트 데이터 초기화 (처음부터 다시)

DB 와 Redis 를 **둘 다** 비워야 합니다 (Redis 에 예약 작업이 남아 있음). 서버를 멈춘 뒤:

1. **DB** — Cloud SQL Studio (`carpuling` DB) 에서 실행. 테이블 구조 · pgvector 는 유지되고 데이터만 삭제됩니다.
   ```sql
   DO $$
   DECLARE r record;
   BEGIN
     FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
       EXECUTE 'TRUNCATE TABLE public.' || quote_ident(r.tablename) || ' RESTART IDENTITY CASCADE';
     END LOOP;
   END $$;
   ```
2. **Redis** — Upstash → **CLI** 탭에서 `FLUSHALL`
3. 서버 재시작 → 1번부터 다시

> ⚠️ 되돌릴 수 없습니다. 팀원과 DB 를 공유 중이면 실행 전에 꼭 알리세요.

---

## 자주 발생하는 문제

| 증상                                                       | 원인 / 해결                                                                                                                         |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `npm install` 시 `Could not read package.json`             | 루트가 아닌 폴더에서 실행 → `ls` 로 확인 후 `package.json` 있는 폴더로 `cd`                                                         |
| `connect ETIMEDOUT <IP>:5432`                              | 내 IP 가 승인된 네트워크에 없음 → 1-3) 다시                                                                                         |
| `pg_hba.conf rejects connection ... no encryption`         | `DATABASE_URL` 끝에 `?sslmode=no-verify` 누락                                                                                       |
| `password authentication failed`                           | DB 비밀번호 확인 · 특수문자 URL 인코딩 확인                                                                                         |
| `type "vector" does not exist`                             | 1-2) `CREATE EXTENSION vector;` 실행                                                                                                |
| `내부 API 키가 올바르지 않습니다` (401)                    | `flow-test.http` 의 `@internalKey` ≠ `.env` 의 `INTERNAL_API_KEY`                                                                   |
| `이행 체크는 ... 이후에 가능합니다` (400)                  | `CHECKLIST_DUE_DAYS=0` 후 재시작 → **데이터 초기화 후 다시** (기한은 영수증 생성 시 저장됨)                                         |
| 13번 `Expected property name ... in JSON`                  | 12번 응답에 영수증이 아직 없음 (`status: PENDING`) → 아래 행 참고                                                                   |
| 영수증이 계속 `PENDING`                                    | Upstash Data Browser 에 `bull:ai:...` 키가 있는지 확인. 없으면 BullMQ 의 Redis 연결 문제                                            |
| VS Code 에서 `tsconfig.json` 에 `rootDir` · `baseUrl` 경고 | VS Code 내장 TS 가 더 최신이라 생기는 경고 → **Ctrl+Shift+P** → `TypeScript: Select TypeScript Version` → **Use Workspace Version** |
| VS Code 에서 Ctrl+Shift+F 가 다른 프로그램(알캡처 등)을 염 | 단축키 충돌 → 왼쪽 🔍 아이콘 또는 `grep -rn "검색어" apps/api/src`                                                                  |

---

## 💰 비용 관리 (중요)

- Google Cloud **결제 → 예산 및 알림**에서 예산 알림 설정 (예: 10,000원). 메뉴가 안 보이면 결제 계정이 연결됐는지 확인
- 예산 알림은 **메일만 보낼 뿐 자동으로 멈추지 않습니다.**
- 무료 체험 기간에는 화면 상단 **[업그레이드]** 를 누르지 않는 한 카드로 결제되지 않습니다.
- 개발하지 않는 기간에는 Cloud SQL 인스턴스를 **중지**하세요.
- Upstash Free 는 월 명령 수 한도가 있습니다 (BullMQ 가 명령을 자주 보냄) → Details 화면의 COMMANDS 를 가끔 확인하세요.

---

## 백엔드 구조 (apps/api/src)

```
main.ts                     HTTP + Socket.io(Redis Adapter, JWT 인증) + Swagger
app.module.ts               모듈 조립
config/                     .env 검증 (Joi)
common/
  guards/                   JwtAuthGuard · RolesGuard · InternalApiKeyGuard(AI→BE)
  decorators/               @CurrentUser() · @Roles()
  crypto/                   AES-256-GCM 대화록 암호화
  realtime/                 RealtimeService(서비스에서 소켓 emit) · room 이름 규칙
  filters/                  소켓 에러를 클라이언트가 읽을 수 있게 변환
  events.ts                 ★ 모듈 간 도메인 이벤트 흐름 (먼저 읽어보세요)
infra/
  database/                 TypeORM 설정 · 마이그레이션 CLI
  redis/                    Redis 클라이언트 · Socket.io Redis Adapter
  queue/                    BullMQ 큐/작업 이름 · 작업 ID 규칙
  ai-client/                AI 서비스 호출 (AI_MOCK=true 면 가짜 응답)
modules/
  auth/        공통        회원가입 · 로그인 · JWT (Access 1h / Refresh 14d)
  users/       공통        users · mentor_profiles · 마이페이지
  session/     FR-01~04    배차(세션 생성 · 호출 코드) · 승차(목적지 · 준비도) · 시작/종료
  room/        FR-05       세션방 입장 · 접속자 목록 · mediasoup 시그널링 (⚠️ SFU 는 스텁)
  meter/       FR-05       미터기 tick · 추가요금 안내 · 정산
  transcript/  FR-06       STT 수신(내부 API) · 암호화 저장 · 실시간 자막
  chat/        FR-07       1:N 채팅 · 질문 모아보기
  engagement/  FR-08       몰입도 수신 · Redis 버퍼 → 일괄 저장 · 멘토 게이지
  receipt/     FR-09~11    AI 요약 작업 · 영수증 발급/잠금 해제 · 하차 설문 · 이행 체크
  quality/     FR-12,14    운행리포트 · 성장 판단 · 누적 품질지수 (공식은 임시)
  notification/FR-13       설문 리마인드(24h) · 이행 체크 알림(D+14) 예약 · 발송
```

각 모듈 안: `*.controller.ts`(REST) / `*.gateway.ts`(소켓) / `*.processor.ts`(BullMQ 작업) → 모두 `*.service.ts` 를 호출.
**비즈니스 로직은 Service 에만** 둡니다.

## 하차 이후 흐름 (설계서 1-8 ~ 1-10)

```
PATCH /sessions/:id/end
  └─ session.ended 이벤트
       ├─ MeterService.settle()          요금 확정 → session_participants.total_fee
       ├─ EngagementService.flush()      몰입도 버퍼 저장
       ├─ ReceiptService → BullMQ        summarize-session (10초 뒤)
       │     └─ AI 분석 → receipts(LOCKED) + checklist_items + specificity_score
       │          ├─ receipt.created   → D+14 이행 체크 알림 예약
       │          └─ specificity.scored → QualityService.applyGrowth() (직전 멘토에 성장 반영)
       └─ ReminderScheduler              24시간 뒤 설문 리마인드 예약

POST /participants/:id/survey
  ├─ ReceiptService.unlock()             LOCKED → ISSUED
  └─ survey.submitted → QualityService.calcSession()   설문 · 몰입도 → 운행리포트(PROVISIONAL)

PATCH /receipts/:id/checklist  (D+14 이후)
  └─ checklist.submitted → QualityService.applyChecklist()  이행률 → 전원 제출 시 FINAL
```

> ⚠️ `session.ended` 등 이벤트 리스너 안에서 난 에러는 터미널에 표시되지 않을 수 있습니다.
> 하차 후 영수증 · 알림이 안 생기면 Upstash Data Browser 에서 `bull:` 키부터 확인하세요.

## 다음에 할 일 (TODO)

1. **mediasoup 연동** — `modules/room/mediasoup.service.ts` 상단 주석에 단계별 구현 순서 정리
2. **품질지수 공식 확정** — `modules/quality/quality.formula.ts` 한 파일만 수정
3. 카카오 로그인 · FCM/이메일 발송 (코드에 TODO 표시 — `grep -rn "TODO" apps/api/src`)
4. AI 서버 연동 — AI 팀 FastAPI 준비되면 `AI_MOCK=false` · `AI_BASE_URL` 설정
5. 배포 전: `DB_SYNC=false` + `npm run migration:generate -w @carpuling/api` 로 마이그레이션 관리
6. 테스트 코드 (Jest) — `meter.calculator.ts`, `quality.formula.ts` 같은 순수 함수부터
7. ID 비교 점검 — 아래 "버그 수정 내역" 2번 참고

## 설계서와 다르게 / 추가로 정한 것

| 항목                  | 내용                                            | 이유                                          |
| --------------------- | ----------------------------------------------- | --------------------------------------------- |
| 프레임워크            | Express → **NestJS** (Express 어댑터)           | 설계서의 Module · Guard · Gateway 구조와 동일 |
| 인프라                | Docker 로컬 실행 → **Cloud SQL + Upstash**      | 로컬 용량 부족 · 팀원이 같은 DB 공유 가능     |
| `sessions.created_at` | 컬럼 추가                                       | 운행 이력 정렬                                |
| 1:N 종료 권한         | 멘토만 종료 가능                                | 멘티 한 명이 전체 세션을 끝내지 않도록        |
| 설문-요약 순서        | 설문이 먼저 와도 영수증 생성 시 바로 ISSUED     | 비동기 경쟁 상태 처리                         |
| 인덱스                | `session_participants(mentee_id, joined_at)` 등 | 성장 판단 · 조회 성능                         |

## 버그 수정 내역 (클라우드 전환 · 첫 흐름 테스트 중 발견)

| #   | 파일                                       | 증상                                                        | 수정                                                                                                              |
| --- | ------------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | `apps/api` devDependencies                 | `TS7016: Could not find a declaration file for module 'pg'` | `npm i -D @types/pg -w apps/api`                                                                                  |
| 2   | `modules/auth/token.service.ts`            | 본인인데 `403 본인 세션만…` · `403 참여자가 아닙니다`       | JWT `sub` 를 `Number()` 로 변환해 발급 · 검증 (토큰 ID가 문자열이라 `===` 비교 실패)                              |
| 2-1 | `modules/session/session.service.ts`       | 위와 동일                                                   | `start()` · `getMembership()` 의 ID 비교를 `Number()` 로 감쌈 (2번 이후엔 방어 코드)                              |
| 3   | `infra/queue/queue.module.ts`              | 하차 후 영수증이 영원히 `PENDING` (에러 로그 없음)          | BullMQ 연결에 `tls`(rediss 일 때) · `username` · `maxRetriesPerRequest: null` 추가, 비밀번호 `decodeURIComponent` |
| 4   | `infra/redis/redis-io.adapter.ts`          | `TS2415: Property 'logger' is private…`                     | 필드명 `logger` → `redisLogger` (부모 클래스 `IoAdapter` 와 충돌)                                                 |
| 5   | `modules/engagement/engagement.service.ts` | `TS2345: EngagementLog[][]`                                 | `insert(rows)` → `insert(rows.flat())`                                                                            |

> 3번 수정은 `redis://`(Docker) 일 때 TLS 를 자동으로 끄므로 로컬 Docker 환경에서도 그대로 동작합니다.
> 2번처럼 **ID 를 `===` / `!==` 로 비교하는 곳**이 더 있을 수 있습니다: `grep -rn "Id ===\|Id !==" apps/api/src`

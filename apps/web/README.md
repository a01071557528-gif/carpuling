# apps/web — 프론트엔드 (Next.js · TypeScript)

작업 가이드 · API 매핑은 [`docs/frontend-guide.md`](../../docs/frontend-guide.md) 참고.

## 실행

```bash
# 루트에서 (shared 빌드 후 http://localhost:3001 로 실행)
npm run dev:web
```

- `apps/web/.env.local` 에 `NEXT_PUBLIC_API_URL=http://localhost:3000` (커밋 금지)
- 카카오 로그인: `.env.local` 에 `NEXT_PUBLIC_KAKAO_REST_API_KEY=<REST API 키>` · `NEXT_PUBLIC_KAKAO_REDIRECT_URI=http://localhost:3001/auth/kakao/callback` (백엔드 `KAKAO_REDIRECT_URI` 와 같은 값)
- 화면을 실제로 쓰려면 백엔드도 띄워야 함: `npm run dev:api` → http://localhost:3000/docs

## 스택

- Next.js 16 (App Router · `src/` · `cacheComponents`) · React 19 · Tailwind CSS v4
- 디자인 토큰: `src/app/globals.css` 의 `@theme` (`taxi` 노랑 · `ink` 블랙 · `line` · `surface`)
- 이벤트 이름 · enum 은 `@carpuling/shared` 에서 import

## 구조

```
src/
├── app/
│   ├── home/                   S-00 홈 (역할에 따라 내용 분기, 목업)
│   ├── login/                  S-01 로그인
│   ├── signup/                 S-01 회원가입
│   ├── auth/kakao/callback/    S-01 카카오 로그인 콜백 · 첫 가입 정보 입력
│   ├── mentor/
│   │   ├── page.tsx            멘토 홈 (임시: 배차 요청으로 redirect)
│   │   ├── sessions/new/       S-02 배차 요청
│   │   └── report/             S-09 운행리포트
│   ├── ride/[code]/            S-03 택시 정보 + 승차 · 목적지 입력
│   ├── sessions/[id]/          S-04 운행 중 (화상 · 미터기 · 자막 · 채팅)
│   └── participants/[id]/      id = participantId
│       ├── survey/             S-06 하차 설문 + 잠긴 영수증 미리보기
│       ├── receipt/            S-07 영수증 · 실행 체크리스트 · 대화록 · PDF(인쇄)
│       └── checklist/          S-08 이행 체크
├── components/
│   ├── AppHeader.tsx           공통 상단바 (멘토 · 멘티 메뉴 옵션)
│   └── PageState.tsx           로딩 · 에러 박스
└── lib/
    ├── api.ts                  fetch 래퍼 (NestJS 에러 → ApiError)
    ├── auth.ts                 로그인 · 회원가입 · 카카오 · 토큰 저장 · 역할별 홈
    ├── kakao.ts                카카오 인가 페이지 이동 · state 검사
    ├── use-auth.ts             로그인 필요 화면 훅 (없거나 401 → /login?next=)
    ├── sessions.ts             세션 생성 · 조회 · 시작 · 탑승, participantId 저장
    ├── receipts.ts             설문 · 영수증 · 이행 체크 · 대화록
    ├── quality.ts              운행리포트 (GET /quality/me)
    ├── socket.ts · chat.ts     소켓 연결 · 채팅 기록
    ├── media-room.ts           mediasoup 화상
    └── engagement.ts           MediaPipe 몰입도 측정 (영상 전송 없이 숫자만)
```

## 진행 현황

| 화면 | 경로 | 상태 | 비고 |
|---|---|---|---|
| S-01 로그인 | `/login` | ✅ | 역할 선택 · 계정 역할 불일치 안내 · `?next=` 복귀 |
| S-01 회원가입 | `/signup` | ✅ | 역할 선택(`?role=` 이어받기) · 멘토 프로필(회사 · 직무 · 경력, 선택) · 가입 후 바로 로그인 · `?next=` 복귀 |
| S-01 카카오 로그인 | `/auth/kakao/callback` | ✅ | 인가 코드 → `POST /auth/kakao`. 처음이면 역할 · 이름 · 멘토 프로필 입력 후 `POST /auth/kakao/signup`. `state` 검사 · `?next=` 복귀 |
| S-02 배차 요청 | `/mentor/sessions/new` | ✅ | 호출 코드 발급 · 링크 복사/공유 · 탑승 인원 5초 폴링 · 운행 시작 |
| S-03 승차 · 목적지 | `/ride/[code]` | ✅ | 택시 정보 · 목적지(10자+) · 준비도 1~5 · 탑승 |
| S-00 홈 (멘토 · 멘티 공용) | `/home` | 🎨 목업 | 역할별 메뉴 · 세션방 만들기/코드 탑승. 멘토 계정은 뱃지로 멘토 모드 ON/OFF (OFF 면 멘티 화면). 로그인 없이 `?role=mentor` · `?role=mentee` 로 확인 |
| S-04 운행 중 | `/sessions/[id]` | ✅ | 화상 · 1:N · 자막 · 채팅 · 미터기. 하차 시 멘티는 S-06 으로 자동 이동. 몰입도: 멘티는 MediaPipe 로 5초마다 `engagement:tick`, 멘토는 게이지 |
| S-06 하차 설문 | `/participants/[id]/survey` | ✅ | 별점 4문항 · 한마디 · 잠긴 영수증 미리보기 (요약 생성 중이면 폴링) |
| S-07 영수증 | `/participants/[id]/receipt` | ✅ | PENDING 폴링 · 요금(기본+추가) · 대화록 · PDF(인쇄) · 이행 체크 안내 |
| S-08 이행 체크 | `/participants/[id]/checklist` | ✅ | 열리기 전 · 열림 · 마감 · 제출 완료 상태 |
| S-09 운행리포트 | `/mentor/report` | ✅ | 누적 QI · 점수 구성 · 추이 차트 · 멘티 한마디. AI 피드백은 백엔드 미구현 |

공통 미구현: 401 시 `/auth/refresh` 재시도, `lib/socket.ts` (탑승 인원 폴링은 소켓 연동 후 교체)

## 백엔드 합의 필요

- **멘토의 손님 탑승**: 멘토 모드를 끄면 다른 멘토의 세션에 탑승할 수 있어야 함 → 화면은 허용했지만 `POST /sessions/:id/participants` · 영수증 · 설문 API 가 `@Roles('MENTEE')` 라 지금은 403. 멘토가 **자기 세션**에 탑승하는 경우는 막아야 함
- **예정 일시**: S-02 디자인에 있지만 API 필드 없음 → 입력만 받고 전송 안 함, S-03 에서도 표시 안 함
- **호출 코드 유효기간**: 디자인은 "운행 시작 후 24시간", 백엔드는 발급 후 24시간(Redis TTL) → 화면은 "발급 후 24시간"
- **준비도 라벨**: 디자인(2 탐색 중 · 4 지원 가능)과 `READINESS_LABELS`(2 기초 다지는 중 · 4 거의 준비됨)가 다름 → 현재 shared 값 사용
- **자료 첨부 (S-03)**: 업로드 API 없음 → 파일 선택만 되고 전송 안 함
- **S-09 AI 운행 피드백**: `GET /quality/me` 에 필드 없음 (백엔드 TODO) → 안내 문구 + 멘티 한마디로 대체
- **S-09 기준 회차**: 디자인은 "최근 10회", 백엔드 누적 QI 는 최근 20회(`RECENT_LIMIT`) → 화면은 20회 기준으로 표시
- **영수증 URL**: 디자인은 `/receipts/R-20261014-01`, 백엔드는 participantId 기준 → `/participants/[id]/receipt` 사용
- **카톡 공유 (S-02)**: 카카오 JS SDK 키 필요 → 지금은 OS 공유 시트, 미지원 시 링크 복사

## 로컬 확인 방법

1. `flow-test.http` 1 · 2번으로 멘토 · 멘티 계정 생성 (`password123`)
2. 멘토 로그인 → 배차 요청에서 호출 코드 발급 → 링크 복사
3. 시크릿 창에서 링크 열기 → 멘티 로그인 → 목적지 · 준비도 입력 후 탑승
4. 멘토 화면 탑승 인원이 5초 안에 `1 / 1명` 으로 바뀌고 운행 시작 버튼 활성화

# apps/web — 프론트엔드 (Next.js · TypeScript)

작업 가이드 · API 매핑은 [`docs/frontend-guide.md`](../../docs/frontend-guide.md) 참고.

## 실행

```bash
# 루트에서 (shared 빌드 후 http://localhost:3001 로 실행)
npm run dev:web
```

- `apps/web/.env.local` 에 `NEXT_PUBLIC_API_URL=http://localhost:3000` (커밋 금지)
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
│   ├── mentor/
│   │   ├── page.tsx            멘토 홈 (임시: 배차 요청으로 redirect)
│   │   └── sessions/new/       S-02 배차 요청
│   └── ride/[code]/            S-03 택시 정보 + 승차 · 목적지 입력
├── components/AppHeader.tsx    공통 상단바 (멘토 메뉴 옵션)
└── lib/
    ├── api.ts                  fetch 래퍼 (NestJS 에러 → ApiError)
    ├── auth.ts                 로그인 · 토큰 저장 · 역할별 홈
    └── sessions.ts             세션 생성 · 조회 · 시작 · 탑승, participantId 저장
```

## 진행 현황

| 화면 | 경로 | 상태 | 비고 |
|---|---|---|---|
| S-01 로그인 | `/login` | ✅ | 역할 선택 · 계정 역할 불일치 안내 · `?next=` 복귀 |
| S-01 회원가입 | `/signup` | ⬜ | 로그인 화면에 링크만 있음 |
| S-02 배차 요청 | `/mentor/sessions/new` | ✅ | 호출 코드 발급 · 링크 복사/공유 · 탑승 인원 5초 폴링 · 운행 시작 |
| S-03 승차 · 목적지 | `/ride/[code]` | ✅ | 택시 정보 · 목적지(10자+) · 준비도 1~5 · 탑승 |
| S-00 홈 (멘토 · 멘티 공용) | `/home` | 🎨 목업 | 역할별 메뉴 · 세션방 만들기/코드 탑승. 멘토 계정은 뱃지로 멘토 모드 ON/OFF (OFF 면 멘티 화면). 로그인 없이 `?role=mentor` · `?role=mentee` 로 확인 |
| S-04 운행 중 | `/sessions/[id]` | ⬜ | S-02 운행 시작 · S-03 탑승 후 이동하는 곳 (현재 404) |
| S-06 설문 · S-07 영수증 · S-08 이행 체크 | `/participants/[id]/…` | ⬜ | |
| S-09 운행리포트 | `/mentor/report` | ⬜ | 상단 메뉴 링크만 있음 |

공통 미구현: 401 시 `/auth/refresh` 재시도, `lib/socket.ts` (탑승 인원 폴링은 소켓 연동 후 교체)

## 백엔드 합의 필요

- **멘토의 손님 탑승**: 멘토 모드를 끄면 다른 멘토의 세션에 탑승할 수 있어야 함 → 화면은 허용했지만 `POST /sessions/:id/participants` · 영수증 · 설문 API 가 `@Roles('MENTEE')` 라 지금은 403. 멘토가 **자기 세션**에 탑승하는 경우는 막아야 함
- **예정 일시**: S-02 디자인에 있지만 API 필드 없음 → 입력만 받고 전송 안 함, S-03 에서도 표시 안 함
- **호출 코드 유효기간**: 디자인은 "운행 시작 후 24시간", 백엔드는 발급 후 24시간(Redis TTL) → 화면은 "발급 후 24시간"
- **준비도 라벨**: 디자인(2 탐색 중 · 4 지원 가능)과 `READINESS_LABELS`(2 기초 다지는 중 · 4 거의 준비됨)가 다름 → 현재 shared 값 사용
- **자료 첨부 (S-03)**: 업로드 API 없음 → 파일 선택만 되고 전송 안 함
- **카톡 공유 (S-02)**: 카카오 JS SDK 키 필요 → 지금은 OS 공유 시트, 미지원 시 링크 복사

## 로컬 확인 방법

1. `flow-test.http` 1 · 2번으로 멘토 · 멘티 계정 생성 (`password123`)
2. 멘토 로그인 → 배차 요청에서 호출 코드 발급 → 링크 복사
3. 시크릿 창에서 링크 열기 → 멘티 로그인 → 목적지 · 준비도 입력 후 탑승
4. 멘토 화면 탑승 인원이 5초 안에 `1 / 1명` 으로 바뀌고 운행 시작 버튼 활성화

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { UserRole } from "@carpuling/shared";
import { loadAuth } from "@/lib/auth";
import PublicSessionList from "@/components/PublicSessionList";

/*
 * S-00 홈 (멘토 · 멘티 공용) — 목업. 멘티 화면의 "지금 탈 수 있는 택시"(PublicSessionList)만 실제 API 연동.
 * 역할: 로그인 정보 기준. 로그인 없이 볼 때는 멘티로 표시되고, ?role=mentor · ?role=mentee 로 바꿔 볼 수 있음.
 * 멘토 계정은 프로필의 뱃지로 멘토 모드를 끌 수 있고, 끄면 멘티와 같은 화면으로 다른 멘토의 세션에 탑승함.
 * 아직 없는 화면으로 가는 링크는 "#" 으로 둠.
 */

// ── 목업 데이터 ──
const MOCK_NAME = "김도현";
const MOCK_MY_SESSION_COUNT = 2;

const NAV: Record<UserRole, { label: string; href: string }[]> = {
  [UserRole.MENTOR]: [
    { label: "홈", href: "/home" },
    { label: "내 세션방", href: "/mentor/sessions" },
    { label: "운행리포트", href: "/mentor/report" },
  ],
  [UserRole.MENTEE]: [
    { label: "홈", href: "/home" },
    { label: "내 운행", href: "/me/rides" },
    { label: "영수증", href: "/me/receipts" },
    { label: "이행 체크", href: "/me/checklist" },
  ],
};

const FIELDS = ["전체", "반도체", "IT/SW", "데이터", "제조·품질", "금융", "공기업"];

const MENTORS = [
  { name: "박○○", years: 9, field: "반도체", job: "공정 엔지니어", tags: ["공정 데이터", "수율 분석"], score: 92.1, rating: 4.9, count: 41, free: true, lastRideDays: 3 },
  { name: "이○○", years: 6, field: "IT/SW", job: "백엔드 개발자", tags: ["Spring", "MSA"], score: 88.3, rating: 4.8, count: 36, free: true, lastRideDays: 1 },
  { name: "최○○", years: 7, field: "데이터", job: "데이터 사이언티스트", tags: ["ML", "SQL"], score: 90.6, rating: 4.9, count: 28, free: false, lastRideDays: 0 },
  { name: "정○○", years: 11, field: "제조·품질", job: "품질관리 엔지니어", tags: ["SPC", "6시그마"], score: 85.2, rating: 4.7, count: 19, free: true, lastRideDays: 8 },
  { name: "한○○", years: 8, field: "금융", job: "IT 기획", tags: ["디지털 전환", "PM"], score: 83.9, rating: 4.6, count: 22, free: true, lastRideDays: 5 },
  { name: "윤○○", years: 5, field: "IT/SW", job: "모바일 앱 개발자", tags: ["iOS", "Flutter"], score: 87.4, rating: 4.8, count: 31, free: false, lastRideDays: 0 },
  { name: "강○○", years: 10, field: "공기업", job: "전산직", tags: ["NCS", "인프라"], score: 84.0, rating: 4.7, count: 17, free: true, lastRideDays: 12 },
  { name: "오○○", years: 6, field: "반도체", job: "설비 엔지니어", tags: ["설비 보전", "PLC"], score: 86.7, rating: 4.8, count: 24, free: true, lastRideDays: 2 },
];

type Mentor = (typeof MENTORS)[number];

const SORTS: { label: string; compare: (a: Mentor, b: Mentor) => number }[] = [
  { label: "품질 점수순", compare: (a, b) => b.score - a.score },
  { label: "평점순", compare: (a, b) => b.rating - a.rating },
  { label: "최근 운행순", compare: (a, b) => a.lastRideDays - b.lastRideDays },
];

// ── 역할 · 이름 (브라우저에서만 알 수 있어 서버 렌더링 때는 null) ──
const subscribe = () => () => {};

function readRole(): UserRole {
  const preview = new URLSearchParams(window.location.search).get("role");
  if (preview === "mentor") return UserRole.MENTOR;
  if (preview === "mentee") return UserRole.MENTEE;
  return loadAuth()?.user.role ?? UserRole.MENTEE;
}

const readName = () => loadAuth()?.user.name ?? MOCK_NAME;

// ── 멘토 모드 (이 브라우저에 저장, 저장소를 못 쓰면 이번 탭에서만 유지) ──
const MENTOR_MODE_KEY = "carpuling.mentorMode";
const modeListeners = new Set<() => void>();
let mentorModeInTab: boolean | null = null;

function subscribeMentorMode(listener: () => void) {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

function readMentorMode() {
  if (mentorModeInTab !== null) return mentorModeInTab;
  try {
    return localStorage.getItem(MENTOR_MODE_KEY) !== "off";
  } catch {
    return true;
  }
}

function setMentorMode(on: boolean) {
  mentorModeInTab = on;
  try {
    localStorage.setItem(MENTOR_MODE_KEY, on ? "on" : "off");
  } catch {}
  modeListeners.forEach((listener) => listener());
}

// ── 페이지 ──
export default function HomePage() {
  const role = useSyncExternalStore(subscribe, readRole, () => null);
  const name = useSyncExternalStore(subscribe, readName, () => null);
  const mentorMode = useSyncExternalStore(subscribeMentorMode, readMentorMode, () => true);

  // 역할을 읽기 전에 멘티 화면이 잠깐 보이지 않도록 비워 둠
  if (!role || !name) return <div className="min-h-screen bg-[#F7F6F2]" />;

  const isMentorAccount = role === UserRole.MENTOR;
  const showMentorView = isMentorAccount && mentorMode;

  return (
    <div className="min-h-screen bg-[#F7F6F2]">
      <Header
        name={name}
        isMentorAccount={isMentorAccount}
        mentorMode={mentorMode}
        nav={NAV[showMentorView ? UserRole.MENTOR : UserRole.MENTEE]}
      />
      <main className="mx-auto flex max-w-[1240px] flex-col gap-10 px-4 pb-16 pt-8 sm:px-6">
        {showMentorView ? <MentorHero name={name} /> : <MenteeHero name={name} />}
        {/* 멘티 화면: 공개 세션 목록 (실제 API). 멘토 목록은 아직 목업 */}
        {!showMentorView && <PublicSessionList />}
        <MentorList />
      </main>
    </div>
  );
}

function Header({
  name,
  isMentorAccount,
  mentorMode,
  nav,
}: {
  name: string;
  isMentorAccount: boolean;
  mentorMode: boolean;
  nav: { label: string; href: string }[];
}) {
  return (
    <header className="border-b border-[#E7E5E0] bg-white">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3 sm:px-6">
        <Link href="/home" className="flex items-center gap-2.5">
          <span className="block h-[22px] w-[30px] rounded-[5px] bg-taxi" aria-hidden />
          <span className="text-[17px] font-black tracking-tight">카풀링 멘토링</span>
        </Link>
        <nav aria-label="주요 메뉴" className="order-last flex w-full flex-wrap gap-6 text-[15px] md:order-none md:w-auto">
          {nav.map((item, i) =>
            i === 0 ? (
              <Link key={item.label} href={item.href} aria-current="page" className="border-b-[3px] border-taxi py-2.5 font-bold">
                {item.label}
              </Link>
            ) : (
              <Link key={item.label} href={item.href} className="py-2.5 font-medium text-[#5A5A5A] transition hover:text-ink">
                {item.label}
              </Link>
            ),
          )}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            aria-label="알림"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#E7E5E0] bg-white"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
          </button>
          <div className={`flex items-center gap-2.5 rounded-[26px] border border-[#E7E5E0] py-1 pl-1 ${isMentorAccount ? "pr-1.5" : "pr-3.5"}`}>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-[15px] font-bold text-taxi">
              {/* 시안대로 세 글자 이름은 이름 첫 글자(김도현 → 도) */}
              {name.length === 3 ? name[1] : name[0]}
            </span>
            <span className="text-sm font-bold">{name}</span>
            {isMentorAccount && (
              <button
                type="button"
                role="switch"
                aria-checked={mentorMode}
                aria-label="멘토 모드"
                title={mentorMode ? "누르면 멘티 화면으로 전환돼요" : "누르면 멘토 화면으로 전환돼요"}
                onClick={() => setMentorMode(!mentorMode)}
                className={`flex items-center gap-1 whitespace-nowrap rounded-[14px] px-2.5 py-[5px] text-xs font-bold transition ${
                  mentorMode ? "bg-ink text-taxi" : "bg-[#ECEAE4] text-[#5A5A5A] hover:bg-[#E2DFD8]"
                }`}
              >
                <ShieldIcon size={12} />
                멘토 {mentorMode ? "ON" : "OFF"}
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

function Hero({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="환영"
      className="flex flex-wrap items-center justify-between gap-7 rounded-[18px] bg-ink px-6 py-8 text-white sm:px-10 sm:py-9"
    >
      {children}
    </section>
  );
}

function HeroText({ title, description }: { title: string; description: string }) {
  return (
    <>
      <h1 className="break-keep text-2xl font-black leading-[1.3] tracking-tight sm:text-[30px]">{title}</h1>
      <p className="text-[15px] leading-relaxed text-[#BDBDBD]">{description}</p>
    </>
  );
}

function MentorHero({ name }: { name: string }) {
  return (
    <Hero>
      <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5">
        <span className="flex items-center gap-1.5 self-start rounded-2xl bg-taxi px-3 py-1.5 text-[13px] font-bold text-ink">
          <ShieldIcon size={14} />
          인증 멘토
        </span>
        <HeroText
          title={`${name} 멘토님, 오늘도 안전하게 모셔다 드릴게요`}
          description="세션방을 만들고 코드를 공유하면 멘티가 바로 탑승할 수 있어요."
        />
      </div>
      <div className="flex flex-wrap gap-2.5">
        <Link
          href="/mentor/sessions/new"
          className="flex h-14 items-center gap-2 rounded-xl bg-taxi px-7 text-[17px] font-bold text-ink transition hover:brightness-95"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
          세션방 만들기
        </Link>
        <Link
          href="/mentor/sessions"
          className="flex h-14 items-center gap-2 rounded-xl border border-[#4A4A4A] px-[22px] text-[15px] font-medium transition hover:bg-white/5"
        >
          내 세션방
          <span className="rounded-[10px] bg-[#2E2E2E] px-2 py-0.5 text-[13px] font-bold text-taxi">
            {MOCK_MY_SESSION_COUNT}
          </span>
        </Link>
      </div>
    </Hero>
  );
}

function MenteeHero({ name }: { name: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    // 링크(localhost:3001/ride/ABC123)를 통째로 붙여 넣어도, "ABC-123" 처럼 하이픈을 넣어도 코드만 뽑아냄
    const raw = code.trim();
    const fromLink = raw.match(/ride\/([A-Za-z0-9-]+)/i)?.[1];
    const normalized = (fromLink ?? raw).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (normalized) router.push(`/ride/${encodeURIComponent(normalized)}`);
  }

  return (
    <Hero>
      <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5">
        <HeroText
          title={`${name}님, 오늘은 어디로 가볼까요?`}
          description="현직 멘토의 차에 함께 타고, 커리어 목적지까지 안전하게 이동하세요."
        />
      </div>
      <form onSubmit={onSubmit} className="flex flex-[0_1_460px] flex-wrap items-end gap-2.5">
        <div className="flex flex-[1_1_240px] flex-col gap-1.5">
          <label htmlFor="code" className="text-[13px] font-medium text-[#BDBDBD]">
            세션 코드로 탑승
          </label>
          <input
            id="code"
            type="text"
            autoComplete="off"
            value={code}
            onChange={(e) => {
              // 링크(…/ride/ABC123)를 붙여 넣으면 입력칸에는 코드만 남김
              const v = e.target.value;
              const fromLink = v.match(/ride\/([A-Za-z0-9-]+)/i)?.[1];
              setCode((fromLink ?? v).toUpperCase());
            }}
            placeholder="예: K7F-29Q"
            className="h-[52px] rounded-xl border border-[#3A3A3A] bg-[#222222] px-4 text-base tracking-[2px] text-white outline-none transition placeholder:text-[#8A8A8A] focus:border-taxi"
          />
        </div>
        <button
          type="submit"
          className="h-[52px] rounded-xl bg-taxi px-[26px] text-base font-bold text-ink transition hover:brightness-95"
        >
          탑승하기
        </button>
      </form>
    </Hero>
  );
}

function MentorList() {
  const [field, setField] = useState("전체");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(SORTS[0].label);

  const q = query.trim().toLowerCase();
  const mentors = MENTORS.filter((m) => field === "전체" || m.field === field)
    .filter((m) => !q || [m.name, m.field, m.job, ...m.tags].some((text) => text.toLowerCase().includes(q)))
    .sort(SORTS.find((s) => s.label === sort)?.compare);

  return (
    <section aria-labelledby="mentor-heading" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-baseline gap-2.5">
          <h2 id="mentor-heading" className="text-[22px] font-black tracking-tight">
            멘토 목록
          </h2>
          <span className="text-sm text-[#5A5A5A]">{mentors.length}명</span>
        </div>
        <div className="flex w-full flex-wrap gap-2.5 sm:w-auto">
          <div className="relative flex flex-1 items-center sm:flex-none">
            <svg className="absolute left-3.5" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5A5A5A" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <label htmlFor="q" className="sr-only">
              멘토 검색
            </label>
            <input
              id="q"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="직무, 회사, 키워드 검색"
              className="h-11 w-full min-w-[200px] rounded-[10px] border border-[#DAD7D0] bg-white pl-10 pr-3.5 text-sm outline-none transition focus:border-ink sm:w-[260px]"
            />
          </div>
          <label htmlFor="sort" className="sr-only">
            정렬
          </label>
          <select
            id="sort"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="h-11 rounded-[10px] border border-[#DAD7D0] bg-white px-3.5 text-sm"
          >
            {SORTS.map((s) => (
              <option key={s.label}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div role="group" aria-label="분야 필터" className="flex flex-wrap gap-2">
        {FIELDS.map((label) => {
          const on = label === field;
          return (
            <button
              key={label}
              type="button"
              aria-pressed={on}
              onClick={() => setField(label)}
              className={`h-10 rounded-full border px-[18px] text-sm ${
                on ? "border-ink bg-ink font-bold text-white" : "border-[#DAD7D0] bg-white font-medium"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {mentors.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {mentors.map((m) => (
            <MentorCard key={m.name} mentor={m} />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-[#E7E5E0] bg-white py-16 text-center text-[15px] text-[#5A5A5A]">
          조건에 맞는 멘토가 없어요.
        </p>
      )}
    </section>
  );
}

function MentorCard({ mentor: m }: { mentor: Mentor }) {
  return (
    <article className="flex flex-col gap-3.5 rounded-2xl border border-[#E7E5E0] bg-white p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 flex-none items-center justify-center rounded-full bg-[#F1ECDD] text-lg font-bold">
          {m.name[0]}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-base font-bold">{m.name} 멘토</span>
          <span className="text-[13px] text-[#5A5A5A]">경력 {m.years}년</span>
        </div>
        <span
          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-bold ${
            m.free ? "bg-taxi text-ink" : "bg-[#ECEAE4] text-[#4A4A4A]"
          }`}
        >
          {m.free ? "빈차" : "운행 중"}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-bold text-[#8A6A00]">{m.field}</span>
        <span className="text-[15px] font-medium">{m.job}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {m.tags.map((tag) => (
          <span key={tag} className="rounded-md bg-[#F4F3EF] px-2.5 py-1 text-xs text-[#3A3A3A]">
            {tag}
          </span>
        ))}
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-[#EFEDE8] pt-3.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] text-[#5A5A5A]">AI 품질 점수</span>
          <span className="text-lg font-black">{m.score.toFixed(1)}</span>
        </div>
        <div className="flex items-center gap-1 text-sm font-bold">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="#E0A800" stroke="#E0A800" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
            <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
          </svg>
          {m.rating.toFixed(1)}
          <span className="font-normal text-[#5A5A5A]">({m.count})</span>
        </div>
      </div>
      <Link
        href="#"
        className="flex h-11 items-center justify-center rounded-[10px] border border-ink text-sm font-bold transition hover:bg-ink hover:text-white"
      >
        프로필 보기
      </Link>
    </article>
  );
}

function ShieldIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

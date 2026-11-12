import Link from "next/link";

const MENTOR_NAV = [
  { key: "home", href: "/home", label: "홈" },
  { key: "sessions", href: "/mentor/sessions", label: "내 세션방" },
  { key: "report", href: "/mentor/report", label: "운행리포트" },
] as const;

type MentorNavKey = (typeof MENTOR_NAV)[number]["key"];

const MENTEE_NAV = [
  { key: "home", href: "/home", label: "홈" },
  { key: "rides", href: "/me/rides", label: "내 운행" },
  { key: "receipts", href: "/me/receipts", label: "영수증" },
  { key: "checklist", href: "/me/checklist", label: "이행 체크" },
] as const;

type MenteeNavKey = (typeof MENTEE_NAV)[number]["key"];

/** 모든 화면 공통 상단바: 로고 · (멘토 · 멘티 메뉴) · 알림 · 프로필 */
export default function AppHeader({
  mentorNav,
  menteeNav,
}: { mentorNav?: MentorNavKey; menteeNav?: MenteeNavKey } = {}) {
  const nav = mentorNav ? MENTOR_NAV : menteeNav ? MENTEE_NAV : null;
  const current = mentorNav ?? menteeNav;
  return (
    <header className="flex h-16 print:hidden shrink-0 items-center justify-between border-b border-line bg-white px-4 sm:px-7">
      <div className="flex items-center gap-6 sm:gap-9">
        <Link href="/home" className="flex items-center gap-2.5">
          <span className="block h-[18px] w-7 rounded-[4px] border-2 border-ink bg-taxi" aria-hidden />
          <span className="hidden text-lg font-extrabold tracking-tight sm:inline">카풀링 멘토링</span>
        </Link>
        {nav && (
          <nav className="flex items-center gap-5 text-[15px] sm:gap-7">
            {nav.map((n) => (
              <Link
                key={n.key}
                href={n.href}
                aria-current={n.key === current ? "page" : undefined}
                className={n.key === current ? "font-bold" : "text-ink-muted transition hover:text-ink"}
              >
                {n.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <div className="flex items-center gap-4">
        <button type="button" aria-label="알림" className="text-lg leading-none">
          🔔
        </button>
        <span className="block h-9 w-9 rounded-full bg-[#dcdcdc]" aria-label="프로필" />
      </div>
    </header>
  );
}

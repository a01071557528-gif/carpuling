import Link from "next/link";

/** 모든 화면 공통 상단바: 로고 · 알림 · 프로필 */
export default function AppHeader() {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-line bg-white px-4 sm:px-7">
      <Link href="/" className="flex items-center gap-2.5">
        <span className="block h-[18px] w-7 rounded-[4px] border-2 border-ink bg-taxi" aria-hidden />
        <span className="text-lg font-extrabold tracking-tight">카풀링 멘토링</span>
      </Link>
      <div className="flex items-center gap-4">
        <button type="button" aria-label="알림" className="text-lg leading-none">
          🔔
        </button>
        <span className="block h-9 w-9 rounded-full bg-[#dcdcdc]" aria-label="프로필" />
      </div>
    </header>
  );
}

import Link from "next/link";

/** 화면 로딩 · 에러 공통 박스 */
export function PageLoading({ text = "불러오는 중이에요…" }: { text?: string }) {
  return (
    <div className="flex min-h-[320px] items-center justify-center text-[15px] text-ink-muted" role="status">
      {text}
    </div>
  );
}

export function PageError({ message, href = "/home", linkLabel = "홈으로" }: { message: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mx-auto flex min-h-[320px] max-w-md flex-col items-center justify-center text-center" role="alert">
      <p className="text-lg font-bold">문제가 생겼어요</p>
      <p className="mt-2 text-[15px] text-ink-muted">{message}</p>
      <Link href={href} className="mt-6 inline-flex h-11 items-center rounded-xl bg-ink px-6 font-bold text-taxi">
        {linkLabel}
      </Link>
    </div>
  );
}

import Image from "next/image";

/** 카풀링 로고 (택시 정면). 원본 480×416 */
const RATIO = 480 / 416;

export default function Logo({
  height,
  onDark = false,
  dimmed = false,
  className = "",
}: {
  /** 로고 이미지 높이(px) */
  height: number;
  /** 어두운 배경 위: 검은 부분이 묻히지 않도록 흰 타일 위에 올림 */
  onDark?: boolean;
  /** 빈 상태 등 흐리게 보여줄 때 */
  dimmed?: boolean;
  className?: string;
}) {
  const img = (
    <Image
      src="/logo-front.png"
      alt=""
      aria-hidden
      width={Math.round(height * RATIO)}
      height={height}
      priority={!dimmed}
      className="block shrink-0"
    />
  );
  if (!onDark) return <span className={`block shrink-0 ${dimmed ? "opacity-30" : ""} ${className}`}>{img}</span>;
  const pad = Math.max(4, Math.round(height * 0.22));
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[22%] bg-white ${dimmed ? "opacity-30" : ""} ${className}`}
      style={{ padding: pad }}
    >
      {img}
    </span>
  );
}

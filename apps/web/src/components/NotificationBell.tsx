"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { loadAuth } from "@/lib/auth";
import {
  getNotifications,
  loadSeenAt,
  saveSeenAt,
  timeAgo,
  type NotificationView,
} from "@/lib/notifications";

/** 알림을 다시 불러오는 간격 — 실행 체크리스트 알림(하루 1번)을 놓치지 않게 */
const REFRESH_MS = 60_000;

const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};
const readToken = () => loadAuth()?.accessToken ?? null;

/**
 * 상단바 🔔 — 누르면 알림함이 펼쳐지고, 알림을 누르면 해당 화면으로 이동
 * 실행 체크리스트 알림(7일 동안 하루 1번) → 체크리스트 화면
 */
export default function NotificationBell() {
  const token = useSyncExternalStore(subscribe, readToken, () => null);
  const [items, setItems] = useState<NotificationView[]>([]);
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    if (!token) return;
    getNotifications(token)
      .then(setItems)
      .catch(() => {
        // 알림함은 보조 기능이라 실패해도 화면을 막지 않음
      });
  }, [token]);

  // 처음 · 알림함을 닫을 때 "읽은 시각"을 다시 읽음 → 펼쳐 둔 동안은 새 알림 표시가 유지됨
  useEffect(() => {
    if (!open) setSeenAt(loadSeenAt());
  }, [open]);

  useEffect(() => {
    if (!token) return;
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [token, load]);

  // 바깥을 누르거나 Esc 를 누르면 닫힘
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const sentTime = (n: NotificationView) => new Date(n.sentAt ?? n.scheduledAt).getTime();
  const unread = items.filter((n) => sentTime(n) > seenAt).length;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      load();
      saveSeenAt(Date.now());
    }
  };

  if (!token) {
    return (
      <span className="text-lg leading-none" aria-hidden>
        🔔
      </span>
    );
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={unread > 0 ? `알림 ${unread}개 새로 옴` : "알림"}
        aria-expanded={open}
        aria-haspopup="true"
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-lg leading-none transition hover:bg-surface"
      >
        🔔
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#e5484d] px-1 text-[11px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute top-full right-0 z-30 mt-2 w-[340px] overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
          <p className="border-b border-line px-5 py-3 text-[15px] font-extrabold">알림</p>
          {items.length === 0 ? (
            <p className="px-5 py-8 text-center text-[14px] text-ink-muted">아직 받은 알림이 없어요</p>
          ) : (
            <ul className="max-h-[420px] overflow-y-auto">
              {items.map((n) => {
                const isNew = sentTime(n) > seenAt;
                const body = (
                  <>
                    <span className="flex items-start justify-between gap-3">
                      <span className="text-[14px] font-bold">
                        {isNew && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-taxi align-middle" aria-label="새 알림" />}
                        {n.title}
                      </span>
                      <span className="shrink-0 text-[12px] text-ink-muted">{timeAgo(n.sentAt ?? n.scheduledAt)}</span>
                    </span>
                    <span className="mt-1 block text-[13px] leading-relaxed text-ink-muted">{n.body}</span>
                  </>
                );
                return (
                  <li key={n.id} className="border-b border-line last:border-b-0">
                    {n.link ? (
                      <Link
                        href={n.link}
                        onClick={() => setOpen(false)}
                        className={`block px-5 py-3.5 transition hover:bg-surface ${isNew ? "bg-taxi-soft" : ""}`}
                      >
                        {body}
                      </Link>
                    ) : (
                      <div className="px-5 py-3.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

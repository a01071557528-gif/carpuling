import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import MySessions from "./MySessions";

export const metadata: Metadata = { title: "내 세션방 · 카풀링 멘토링" };

/** 멘토: 내가 만든 세션방 (대기 · 운행 중 · 지난 운행) */
export default function MySessionsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader mentorNav="sessions" />
      <main className="mx-auto w-full max-w-[1000px] flex-1 px-4 py-8 sm:px-10">
        <MySessions />
      </main>
    </div>
  );
}

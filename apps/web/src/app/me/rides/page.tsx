import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import MyRides from "./MyRides";

export const metadata: Metadata = { title: "내 운행 · 카풀링 멘토링" };

/** 멘티: 내가 탄 운행 기록 */
export default function MyRidesPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader menteeNav="rides" />
      <main className="mx-auto w-full max-w-[1000px] flex-1 px-4 py-8 sm:px-10">
        <MyRides />
      </main>
    </div>
  );
}

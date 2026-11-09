import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import ReportDashboard from "./ReportDashboard";

export const metadata: Metadata = { title: "운행리포트 · 카풀링 멘토링" };

/** S-09 운행리포트 — 멘토 품질지수 대시보드 */
export default function ReportPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader mentorNav="report" />
      <main className="mx-auto w-full max-w-[1260px] flex-1 px-4 py-8 sm:px-10 sm:py-6">
        <ReportDashboard />
      </main>
    </div>
  );
}

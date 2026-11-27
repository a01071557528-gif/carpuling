import type { Metadata } from "next";
import { Suspense } from "react";
import AppHeader from "@/components/AppHeader";
import ChecklistBoard from "@/components/ChecklistBoard";

export const metadata: Metadata = { title: "실행 체크리스트 · 카풀링 멘토링" };

/** S-08 실행 체크리스트 — 🔔 알림(영수증 발급 후 7일간 하루 1번)을 누르면 들어오는 곳 */
export default function ChecklistPage({ params }: PageProps<"/participants/[id]/checklist">) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader menteeNav="checklist" />
      <main className="mx-auto w-full max-w-[1260px] flex-1 px-4 py-8 sm:px-10 sm:py-6">
        <Suspense fallback={null}>{params.then(({ id }) => <ChecklistBoard participantId={Number(id)} />)}</Suspense>
      </main>
    </div>
  );
}

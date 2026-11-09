import type { Metadata } from "next";
import { Suspense } from "react";
import AppHeader from "@/components/AppHeader";
import ChecklistCheck from "./ChecklistCheck";

export const metadata: Metadata = { title: "이행 체크 · 카풀링 멘토링" };

/** S-08 이행 체크 — 하차 D+14 에 알림을 받고 들어오는 곳 */
export default function ChecklistPage({ params }: PageProps<"/participants/[id]/checklist">) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader menteeNav="receipts" />
      <main className="mx-auto w-full max-w-[1260px] flex-1 px-4 py-8 sm:px-10 sm:py-6">
        <Suspense fallback={null}>{params.then(({ id }) => <ChecklistCheck participantId={Number(id)} />)}</Suspense>
      </main>
    </div>
  );
}

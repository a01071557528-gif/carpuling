import type { Metadata } from "next";
import { Suspense } from "react";
import AppHeader from "@/components/AppHeader";
import ReceiptView from "./ReceiptView";

export const metadata: Metadata = { title: "운행 영수증 · 카풀링 멘토링" };

/** S-07 영수증 — AI 요약 · 실행 체크리스트 · 이행 체크 안내 */
export default function ReceiptPage({ params }: PageProps<"/participants/[id]/receipt">) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader menteeNav="receipts" />
      <main className="mx-auto w-full max-w-[1260px] flex-1 px-4 py-8 sm:px-10 sm:py-8">
        <Suspense fallback={null}>{params.then(({ id }) => <ReceiptView participantId={Number(id)} />)}</Suspense>
      </main>
    </div>
  );
}

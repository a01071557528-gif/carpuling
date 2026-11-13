import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import ReceiptList from "@/components/ReceiptList";

export const metadata: Metadata = { title: "영수증 · 카풀링 멘토링" };

/** 멘티: 내 AI 영수증 목록 */
export default function Page() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader menteeNav="receipts" />
      <main className="mx-auto w-full max-w-[1000px] flex-1 px-4 py-8 sm:px-10">
        <ReceiptList mode="receipts" />
      </main>
    </div>
  );
}

import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import NewSessionForm from "./NewSessionForm";

export const metadata: Metadata = { title: "새 운행 만들기 · 카풀링 멘토링" };

/** S-02 배차 요청 */
export default function NewSessionPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader mentorNav="sessions" />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 sm:px-10 sm:py-10">
        <NewSessionForm />
      </main>
    </div>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import AppHeader from "@/components/AppHeader";
import SurveyForm from "./SurveyForm";

export const metadata: Metadata = { title: "하차 설문 · 카풀링 멘토링" };

/** S-06 하차 설문 (+ 잠긴 영수증 미리보기) — S-04 운행 종료 후 멘티가 오는 곳 */
export default function SurveyPage({ params }: PageProps<"/participants/[id]/survey">) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-[1220px] flex-1 px-4 py-8 sm:px-10 sm:py-10">
        <Suspense fallback={null}>{params.then(({ id }) => <SurveyForm participantId={Number(id)} />)}</Suspense>
      </main>
    </div>
  );
}

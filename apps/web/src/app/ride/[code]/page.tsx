import type { Metadata } from "next";
import { Suspense } from "react";
import AppHeader from "@/components/AppHeader";
import RideForm from "./RideForm";

export const metadata: Metadata = { title: "탑승하기 · 카풀링 멘토링" };

/** S-03 택시 정보 + 승차 · 목적지 입력 (멘토가 공유한 /ride/{호출 코드} 링크로 진입) */
export default function RidePage({ params }: PageProps<"/ride/[code]">) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 sm:px-10 sm:py-10">
        <Suspense fallback={null}>{params.then(({ code }) => <RideForm code={code} />)}</Suspense>
      </main>
    </div>
  );
}

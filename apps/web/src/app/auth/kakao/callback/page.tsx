import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import KakaoCallback from "./KakaoCallback";

export const metadata: Metadata = { title: "카카오 로그인 · 카풀링 멘토링" };

/** 카카오 인가 후 돌아오는 화면 — 로그인 처리, 처음이면 역할 · 이름 입력 */
export default function KakaoCallbackPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="flex flex-1 justify-center bg-white px-6 py-12 sm:px-16 md:pt-16">
        <div className="w-full max-w-[512px]">
          <KakaoCallback />
        </div>
      </main>
    </div>
  );
}

import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "로그인 · 카풀링 멘토링" };

/** S-01 로그인 */
export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="grid flex-1 md:grid-cols-2">
        {/* 왼쪽: 브랜드 소개 */}
        <section className="flex flex-col bg-ink px-6 py-12 text-white sm:px-16 md:pt-20">
          <span className="block h-16 w-24 rounded-xl border-4 border-white bg-taxi" aria-hidden />
          <h1 className="mt-14 text-3xl font-extrabold leading-snug tracking-tight sm:text-[2.6rem] sm:leading-[1.35]">
            목적지까지
            <br />
            안전하게 모셔다 드릴게요
          </h1>
          <p className="mt-6 text-[15px] text-white/70">현직자 멘토와 함께하는 AI 화상 멘토링</p>
        </section>

        {/* 오른쪽: 로그인 폼 */}
        <section className="flex justify-center bg-white px-6 py-12 sm:px-16 md:pt-16">
          <div className="w-full max-w-[512px]">
            <h2 className="text-[1.7rem] font-extrabold tracking-tight">로그인</h2>
            <LoginForm />
          </div>
        </section>
      </main>
    </div>
  );
}

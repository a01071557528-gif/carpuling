import type { Metadata } from "next";
import AppHeader from "@/components/AppHeader";
import SignupForm from "./SignupForm";

export const metadata: Metadata = { title: "회원가입 · 카풀링 멘토링" };

/** S-01 회원가입 */
export default function SignupPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="grid flex-1 md:grid-cols-2">
        {/* 왼쪽: 브랜드 소개 (로그인 화면과 동일) */}
        <section className="flex flex-col bg-ink px-6 py-12 text-white sm:px-16 md:pt-20">
          <span className="block h-16 w-24 rounded-xl border-4 border-white bg-taxi" aria-hidden />
          <h1 className="mt-14 text-3xl font-extrabold leading-snug tracking-tight sm:text-[2.6rem] sm:leading-[1.35]">
            카풀링에
            <br />
            탑승할 준비를 해 볼까요
          </h1>
          <p className="mt-6 text-[15px] text-white/70">현직자 멘토와 함께하는 AI 화상 멘토링</p>
        </section>

        {/* 오른쪽: 가입 폼 */}
        <section className="flex justify-center bg-white px-6 py-12 sm:px-16 md:pt-16">
          <div className="w-full max-w-[512px]">
            <h2 className="text-[1.7rem] font-extrabold tracking-tight">회원가입</h2>
            <SignupForm />
          </div>
        </section>
      </main>
    </div>
  );
}

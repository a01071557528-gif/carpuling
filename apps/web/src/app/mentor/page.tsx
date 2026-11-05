import { redirect } from "next/navigation";

/** 멘토 홈 — 운행 이력(GET /sessions/mine) 화면을 만들기 전까지 배차 요청으로 바로 보냄 */
export default function MentorHome() {
  redirect("/mentor/sessions/new");
}

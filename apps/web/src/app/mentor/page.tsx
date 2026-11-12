import { redirect } from "next/navigation";

/** 멘토 홈 → 내 세션방 목록 */
export default function MentorHome() {
  redirect("/mentor/sessions");
}

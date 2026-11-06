import type { Metadata } from "next";
import { Suspense } from "react";
import LiveRoom from "./LiveRoom";

export const metadata: Metadata = { title: "운행 중 · 카풀링 멘토링" };

/** S-04 운행 중 — S-02 운행 시작 · S-03 탑승 후 이동하는 화상 세션방 */
export default function LiveSessionPage({ params }: PageProps<"/sessions/[id]">) {
  return <Suspense fallback={null}>{params.then(({ id }) => <LiveRoom sessionId={Number(id)} />)}</Suspense>;
}

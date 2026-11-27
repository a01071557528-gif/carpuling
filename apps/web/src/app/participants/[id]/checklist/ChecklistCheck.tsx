"use client";

import ChecklistBoard from "@/components/ChecklistBoard";

/**
 * (2026-11-27) 실행 체크리스트 화면은 components/ChecklistBoard.tsx 로 옮겼어요.
 * 예전 import 가 남아 있어도 깨지지 않도록 같은 화면을 그대로 보여 줘요. 안 쓰면 지워도 돼요.
 */
export default function ChecklistCheck({ participantId }: { participantId: number }) {
  return <ChecklistBoard participantId={participantId} />;
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Socket } from "socket.io-client";
import {
  ClientEvents,
  ServerEvents,
  SessionStatus,
  SessionType,
  type MeterExtendedPayload,
  type MeterTickPayload,
  type MeterWarnPayload,
  type RoomJoinAck,
  type RoomParticipantsPayload,
  type ChatMessagePayload,
  type EngagementUpdatePayload,
} from "@carpuling/shared";
import { loadAuth } from "@/lib/auth";
import { MediaRoom } from "@/lib/media-room";
import { endSession, getSession, loadParticipantId, startSession, type Session } from "@/lib/sessions";
import { getChatHistory } from "@/lib/chat";
import { EngagementTracker } from "@/lib/engagement";
import { ask, connectSocket, exceptionText } from "@/lib/socket";

type Role = "MENTOR" | "MENTEE";
type Phase = "connecting" | "ready" | "ended" | "error";
type Member = RoomParticipantsPayload["members"][number];

const MAX_CHAT = 300;
type PanelTab = "chat" | "questions";

/** 인원 수에 맞춰 영상 칸 수 조절 (회의형: 모두가 모두를 봄) */
function gridColsClass(count: number) {
  if (count <= 1) return "";
  if (count <= 4) return "sm:grid-cols-2";
  if (count <= 9) return "sm:grid-cols-2 lg:grid-cols-3";
  return "sm:grid-cols-3 lg:grid-cols-4";
}
const roleLabel = (role: Role) => (role === "MENTOR" ? "멘토" : "멘티");
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/** 백엔드 meter.calculator.ts 와 같은 공식: 기본요금 + ceil(초과 시간 / 10분) × 10분당 추가요금 */
const fareOf = (s: Pick<Session, "baseMinutes" | "baseFee" | "extraFeePer10min">, elapsedSec: number) => {
  const overSec = Math.max(0, elapsedSec - Number(s.baseMinutes) * 60);
  return Number(s.baseFee) + Math.ceil(overSec / 600) * Number(s.extraFeePer10min);
};
const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

/** 카메라 + 마이크 → 안 되면 마이크만 → 그것도 안 되면 보기만 */
async function openLocalMedia(): Promise<{ stream: MediaStream | null; notice: string | null }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { stream: null, notice: "이 브라우저에서는 카메라 · 마이크를 쓸 수 없어요. 보기만 할 수 있어요." };
  }
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ video: true, audio: true }), notice: null };
  } catch {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      return { stream, notice: "카메라를 쓸 수 없어서 목소리만 보내요. (다른 창이 카메라를 쓰고 있을 수 있어요)" };
    } catch {
      return { stream: null, notice: "카메라 · 마이크 권한이 없어서 보기만 할 수 있어요. 주소창 왼쪽 아이콘에서 권한을 허용해 주세요." };
    }
  }
}

export default function LiveRoom({ sessionId }: { sessionId: number }) {
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  /** 내 탑승 시각 — 운행 중에 탔으면(중간 탑승) 내 미터기는 이때부터 */
  const [myJoinedAt, setMyJoinedAt] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [myUserId, setMyUserId] = useState<number | null>(null);
  /** 멘티의 탑승 번호 — 하차 후 설문(S-06)으로 이동할 때 사용 */
  const [participantId, setParticipantId] = useState<number | null>(null);
  const [members, setMembers] = useState<Member[]>([]);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  /** userId → 그 사람 영상 · 소리 (트랙이 바뀌면 remoteVersion 을 올려 다시 그림) */
  const remoteStreams = useRef(new Map<number, MediaStream>());
  const producerOwner = useRef(new Map<string, { userId: number; track: MediaStreamTrack }>());
  const [remoteIds, setRemoteIds] = useState<number[]>([]);

  const [chat, setChat] = useState<ChatMessagePayload[]>([]);
  const [tab, setTab] = useState<PanelTab>("chat");
  const [chatInput, setChatInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [meter, setMeter] = useState<MeterTickPayload | null>(null);
  const [warn, setWarn] = useState<MeterWarnPayload | null>(null);
  /** 멘토 화면: 멘티별 최근 몰입도 + 평균 (engagement:update) */
  const [engagement, setEngagement] = useState<{ byParticipant: Record<number, number>; average: number } | null>(null);
  /** 멘티 화면: 내 몰입도 측정 상태 */
  const [measuring, setMeasuring] = useState<"off" | "loading" | "on">("off");

  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const teardownRef = useRef<() => void>(() => {});

  const syncRemoteIds = useCallback(() => setRemoteIds([...remoteStreams.current.keys()]), []);

  // 하차 → 멘티는 잠깐 안내 후 하차 설문(S-06)으로
  useEffect(() => {
    if (phase !== "ended" || role !== "MENTEE" || !participantId) return;
    const t = setTimeout(() => router.replace(`/participants/${participantId}/survey`), 2500);
    return () => clearTimeout(t);
  }, [phase, role, participantId, router]);

  useEffect(() => {
    if (!Number.isInteger(sessionId) || sessionId < 1) {
      setError("잘못된 운행 번호예요.");
      setPhase("error");
      return;
    }
    const auth = loadAuth();
    if (!auth) {
      router.replace(`/login?next=${encodeURIComponent(`/sessions/${sessionId}`)}`);
      return;
    }
    setMyUserId(Number(auth.user.userId)); // bigint 라 문자열로 올 수 있음

    let disposed = false;
    let socket: Socket | null = null;
    let room: MediaRoom | null = null;
    let stream: MediaStream | null = null;
    const remotes = remoteStreams.current;
    const owners = producerOwner.current;

    const teardown = () => {
      room?.close();
      room = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      remotes.clear();
      owners.clear();
      if (socket) {
        if (socket.connected) socket.emit(ClientEvents.ROOM_LEAVE, { sessionId });
        socket.disconnect();
      }
      socket = null;
      socketRef.current = null;
    };
    teardownRef.current = teardown;

    (async () => {
      // 1) 세션 정보 (제목 · 상태 · 요금표)
      const s = await getSession(auth.accessToken, sessionId);
      if (disposed) return;
      setSession(s);
      setMyJoinedAt(s.participants?.find((p) => Number(p.menteeId) === Number(auth.user.userId))?.joinedAt ?? null);
      if (s.status === SessionStatus.ENDED) {
        setPhase("ended");
        return;
      }

      // 2) 실시간 서버 연결 + 이벤트 등록
      const sock = await connectSocket(auth.accessToken);
      if (disposed) {
        sock.disconnect();
        return;
      }
      socket = sock;
      socketRef.current = sock;

      sock.on(ServerEvents.ROOM_PARTICIPANTS, (p: RoomParticipantsPayload) => setMembers(p.members));
      sock.on(ServerEvents.SESSION_STARTED, (p: { startedAt: string }) =>
        setSession((prev) => (prev ? { ...prev, status: SessionStatus.LIVE, startedAt: p.startedAt } : prev)),
      );
      sock.on(ServerEvents.SESSION_ENDED, () => {
        teardown();
        setRemoteIds([]);
        setLocalStream(null);
        setPhase("ended");
      });
      sock.on(ServerEvents.CHAT_MESSAGE, (p: ChatMessagePayload) => setChat((prev) => mergeChat(prev, [p])));
      sock.on(ServerEvents.METER_TICK, (p: MeterTickPayload) => setMeter(p));
      // 멘토에게만 옴 — 멘티가 5초마다 보낸 몰입도
      sock.on(ServerEvents.ENGAGEMENT_UPDATE, (p: EngagementUpdatePayload) =>
        setEngagement((prev) => ({
          byParticipant: { ...prev?.byParticipant, [p.participantId]: p.score },
          average: p.average,
        })),
      );
      sock.on(ServerEvents.METER_WARN, (p: MeterWarnPayload) => setWarn(p));
      sock.on(ServerEvents.METER_EXTENDED, (p: MeterExtendedPayload) => {
        setWarn(null);
        setMeter((prev) => (prev ? { ...prev, allowedMinutes: p.allowedMinutes } : prev));
      });
      sock.on("disconnect", (reason) => {
        if (!disposed && reason !== "io client disconnect") setNotice("실시간 연결이 끊겼어요. 새로고침해 주세요.");
      });

      // 3) 세션방 입장
      const join = await ask<RoomJoinAck>(sock, ClientEvents.ROOM_JOIN, { sessionId });
      if (disposed) return;
      // 1:N 채팅 기록 (재접속 · 중간 탑승 시 이전 대화 보기)
      if (s.type === SessionType.GROUP) {
        getChatHistory(auth.accessToken, sessionId)
          .then((rows) => !disposed && setChat((prev) => mergeChat(prev, rows)))
          .catch(() => {});
      }
      setRole(join.role);
      setParticipantId(join.participantId ?? loadParticipantId(sessionId));
      if (!join.rtpCapabilities) throw new Error("화상 서버(mediasoup)가 준비되지 않았어요. 백엔드 로그를 확인해 주세요.");

      // 4) 화상 연결
      const media = new MediaRoom(sock, sessionId, {
        onTrack: ({ producerId, userId, track }) => {
          let remote = remotes.get(userId);
          if (!remote) {
            remote = new MediaStream();
            remotes.set(userId, remote);
          }
          remote.addTrack(track);
          owners.set(producerId, { userId, track });
          syncRemoteIds();
        },
        onTrackEnded: (producerId) => {
          const owner = owners.get(producerId);
          if (!owner) return;
          owners.delete(producerId);
          const remote = remotes.get(owner.userId);
          remote?.removeTrack(owner.track);
          if (remote && remote.getTracks().length === 0) remotes.delete(owner.userId);
          syncRemoteIds();
        },
        onError: (message) => setNotice(message),
      });
      room = media;
      await media.start(join.rtpCapabilities);
      if (disposed) return;

      // 5) 내 카메라 · 마이크
      const local = await openLocalMedia();
      if (disposed) {
        local.stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = local.stream;
      if (local.notice) setNotice(local.notice);
      if (local.stream) {
        setLocalStream(local.stream);
        setCamOn(local.stream.getVideoTracks().length > 0);
        await media.publish(local.stream);
      }

      // 6) 먼저 들어와 있던 사람 영상 받기
      await media.consumeExisting();
      if (!disposed) setPhase("ready");
    })().catch((err: unknown) => {
      if (disposed) return;
      setError(err instanceof Error ? err.message : "세션방에 들어가지 못했어요.");
      setPhase("error");
      teardown();
    });

    return () => {
      disposed = true;
      teardown();
    };
  }, [sessionId, router, syncRemoteIds]);

  // 멘티 · 운행 중 · 카메라 있음 → 몰입도 측정 시작 (5초마다 engagement:tick). 영상은 보내지 않고 숫자만
  const sessionStatus = session?.status;
  useEffect(() => {
    if (role !== "MENTEE" || sessionStatus !== SessionStatus.LIVE || !localStream?.getVideoTracks().length) return;

    const tracker = new EngagementTracker({
      sessionId,
      onTick: (payload) => {
        const sock = socketRef.current;
        if (sock?.connected) sock.emit(ClientEvents.ENGAGEMENT_TICK, payload);
      },
      onError: (message) => {
        setNotice(message);
        setMeasuring("off");
      },
    });
    setMeasuring("loading");
    tracker.start(localStream).then(() => setMeasuring((m) => (m === "loading" ? "on" : m)));
    return () => {
      tracker.stop();
      setMeasuring("off");
    };
  }, [role, sessionStatus, localStream, sessionId]);

  // ───────── 조작 ─────────

  function toggleMic() {
    const tracks = localStream?.getAudioTracks() ?? [];
    if (tracks.length === 0) return;
    const next = !micOn;
    tracks.forEach((t) => (t.enabled = next));
    setMicOn(next);
  }

  function toggleCam() {
    const tracks = localStream?.getVideoTracks() ?? [];
    if (tracks.length === 0) return;
    const next = !camOn;
    tracks.forEach((t) => (t.enabled = next));
    setCamOn(next);
  }

  async function onStart() {
    const token = loadAuth()?.accessToken;
    if (!token) return router.replace("/login");
    setBusy(true);
    try {
      const s = await startSession(token, sessionId);
      setSession((prev) => (prev ? { ...prev, status: s.status, startedAt: s.startedAt } : prev));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "운행을 시작하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  async function onEnd() {
    const token = loadAuth()?.accessToken;
    if (!token) return router.replace("/login");
    setBusy(true);
    try {
      await endSession(token, sessionId);
      // 서버가 session:ended 를 보내면 화면이 종료 상태로 바뀜. 혹시 못 받아도 여기서 정리
      teardownRef.current();
      setRemoteIds([]);
      setLocalStream(null);
      setPhase("ended");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "하차하지 못했어요.");
      setBusy(false);
      setConfirmEnd(false);
    }
  }

  /** 1:N 합승 멘티는 운행을 끝낼 수 없고 혼자 나가기만 */
  function onLeave() {
    teardownRef.current();
    router.push("/");
  }

  async function onSendChat(e: FormEvent) {
    e.preventDefault();
    const sock = socketRef.current;
    const content = chatInput.trim();
    if (!sock || !content || sendingChat) return;
    setSendingChat(true);
    try {
      const saved = await ask<ChatMessagePayload>(sock, ClientEvents.CHAT_SEND, { sessionId, content });
      setChat((prev) => mergeChat(prev, [saved]));
      setChatInput("");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "메시지를 보내지 못했어요.");
    } finally {
      setSendingChat(false);
    }
  }

  function onExtend(extend: boolean) {
    const sock = socketRef.current;
    if (!sock) return;
    ask(sock, ClientEvents.METER_EXTEND, { sessionId, extend })
      .then(() => setWarn(null))
      .catch((err: Error) => setNotice(exceptionText(err.message)));
  }

  // ───────── 화면 ─────────

  const nameOf = (userId: number) => {
    if (userId === myUserId) return "나";
    const m = members.find((x) => x.userId === userId);
    return m ? `${m.name} ${roleLabel(m.role)}` : `회원 ${userId}`;
  };

  if (phase === "error") {
    return (
      <CenterCard title="세션방에 들어가지 못했어요" body={error ?? ""}>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 h-12 rounded-xl bg-taxi px-6 font-bold text-ink transition hover:brightness-95"
        >
          다시 시도
        </button>
      </CenterCard>
    );
  }

  if (phase === "ended") {
    const surveyPath = role === "MENTEE" && participantId ? `/participants/${participantId}/survey` : null;
    return (
      <CenterCard
        title="운행이 끝났어요"
        body={
          role === "MENTOR"
            ? "수고하셨어요! 멘티의 하차 설문이 끝나면 AI 영수증이 발급돼요."
            : "탑승해 주셔서 고마워요. 잠시 후 하차 설문 화면으로 이동해요."
        }
      >
        <Link
          href={role === "MENTOR" ? "/mentor/report" : (surveyPath ?? "/home")}
          className="mt-6 inline-flex h-12 items-center rounded-xl bg-taxi px-6 font-bold text-ink transition hover:brightness-95"
        >
          {role === "MENTOR" ? "운행리포트 보기" : surveyPath ? "하차 설문하러 가기" : "홈으로"}
        </Link>
      </CenterCard>
    );
  }

  const live = session?.status === SessionStatus.LIVE;
  const waiting = session?.status === SessionStatus.WAITING;
  const isGroupMentee = session?.type === SessionType.GROUP && role === "MENTEE";
  const allowedSec = (meter?.allowedMinutes ?? session?.baseMinutes ?? 0) * 60;
  const overtime = meter ? meter.elapsedSec > allowedSec : false;
  // 중간 탑승자: 운행 시작 뒤에 탄 멘티는 미터기 · 요금을 탄 시점부터 따로 보여 줌 (정산도 이 기준)
  const startedMs = session?.startedAt ? new Date(session.startedAt).getTime() : null;
  const myOffsetSec =
    startedMs != null && myJoinedAt ? Math.max(0, Math.floor((new Date(myJoinedAt).getTime() - startedMs) / 1000)) : 0;
  const midRider = role === "MENTEE" && myOffsetSec > 0;
  const myElapsedSec = meter ? Math.max(0, meter.elapsedSec - myOffsetSec) : 0;
  const isGroup = session?.type === SessionType.GROUP;
  const menteeCount = members.filter((m) => m.role === "MENTEE").length;
  const mentorUserId = session ? Number(session.mentorId) : null;
  const questions = chat.filter((m) => m.isQuestion);
  const tiles = [
    { id: "me", userId: myUserId ?? -1, stream: localStream, muted: true, mirror: true, off: !camOn },
    ...remoteIds.map((id) => ({
      id: String(id),
      userId: id,
      stream: remoteStreams.current.get(id) ?? null,
      muted: false,
      mirror: false,
      off: false,
    })),
  ]
    // 1:N 에서는 멘토 화면을 맨 앞에
    .sort((a, b) => Number(b.userId === mentorUserId) - Number(a.userId === mentorUserId));

  return (
    <div className="flex min-h-screen flex-col bg-ink text-white">
      {/* 상단: 제목 · 상태 · 미터기 */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <span className="block h-[18px] w-7 shrink-0 rounded-[4px] border-2 border-white bg-taxi" aria-hidden />
          <div className="min-w-0">
            <p className="truncate text-base font-bold sm:text-lg">{session?.title ?? "세션방"}</p>
            <p className="text-xs text-white/60">
              {session?.type === SessionType.GROUP ? "1:N 합승 택시" : "1:1 개인 택시"}
              {role && ` · 나는 ${roleLabel(role)}`}
            </p>
          </div>
          <StatusBadge status={session?.status} connecting={phase === "connecting"} />
        </div>

        <div className="flex flex-wrap items-center gap-3">
        {role === "MENTOR" && live && <EngagementGauge engagement={engagement} isGroup={session?.type === SessionType.GROUP} />}
        {role === "MENTEE" && live && measuring !== "off" && (
          <span
            className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80"
            title="카메라 영상으로 화면 응시 · 끄덕임만 계산해요. 영상과 얼굴 사진은 어디에도 전송되지 않아요."
          >
            {measuring === "loading" ? "👀 몰입도 측정 준비 중…" : camOn ? "👀 몰입도 측정 중 · 영상은 전송 안 함" : "👀 카메라를 꺼서 측정 쉬는 중"}
          </span>
        )}
        <div className="flex items-center gap-4 rounded-xl bg-white/10 px-4 py-2" aria-label="미터기">
          {live && meter && midRider && session ? (
            <>
              <span
                className={`font-mono text-xl font-extrabold tabular-nums ${
                  myElapsedSec > session.baseMinutes * 60 ? "text-red-400" : "text-taxi"
                }`}
              >
                {clock(myElapsedSec)}
              </span>
              <span className="text-sm text-white/70">/ 기본 {session.baseMinutes}분</span>
              <span className="text-base font-bold">{won(fareOf(session, myElapsedSec))}</span>
              <span
                className="hidden text-xs leading-tight text-white/60 sm:block"
                title="운행 중에 합승해서 미터기와 요금이 탄 시점부터 계산돼요"
              >
                내 요금 (중간 탑승)
                <br />
                운행 전체 {clock(meter.elapsedSec)}
              </span>
            </>
          ) : live && meter ? (
            <>
              <span className={`font-mono text-xl font-extrabold tabular-nums ${overtime ? "text-red-400" : "text-taxi"}`}>
                {clock(meter.elapsedSec)}
              </span>
              <span className="text-sm text-white/70">/ {meter.allowedMinutes}분</span>
              <span className="text-base font-bold">{won(meter.currentFee)}</span>
            </>
          ) : (
            <span className="text-sm text-white/70">
              {live ? "미터기 준비 중…" : `기본 ${session?.baseMinutes ?? "-"}분 · ${session ? won(session.baseFee) : "-"}`}
            </span>
          )}
        </div>
        </div>
      </header>

      {/* 알림 줄 */}
      {notice && (
        <div role="status" className="flex items-start justify-between gap-3 bg-taxi/15 px-4 py-2.5 text-sm text-taxi sm:px-7">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="shrink-0 text-white/70 hover:text-white" aria-label="알림 닫기">
            ✕
          </button>
        </div>
      )}

      {/* 멘토 전용: 추가요금 안내 */}
      {warn && role === "MENTOR" && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-taxi px-4 py-3 text-ink sm:px-7">
          <p className="text-sm font-bold">
            허용 시간이 {Math.max(1, Math.round(warn.remainingSec / 60))}분 남았어요. 10분 연장하면 {won(warn.extraFeePer10min)}이
            추가돼요.
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => onExtend(true)} className="h-9 rounded-lg bg-ink px-4 text-sm font-bold text-taxi">
              10분 연장
            </button>
            <button type="button" onClick={() => onExtend(false)} className="h-9 rounded-lg bg-white/70 px-4 text-sm font-bold">
              정시 종료
            </button>
          </div>
        </div>
      )}

      <div className="grid min-h-0 flex-1 gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* 영상 */}
        <section className="flex min-w-0 flex-col gap-4">
          {waiting && (
            <div className="rounded-2xl border border-taxi/40 bg-taxi/10 px-5 py-4 text-sm">
              {role === "MENTOR" ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>
                    {menteeCount === 0
                      ? "멘티를 기다리는 중이에요. 멘티가 들어오면 운행을 시작할 수 있어요."
                      : `멘티 ${menteeCount}명이 들어왔어요. 운행을 시작하면 미터기와 대화 녹음이 시작돼요.`}
                  </span>
                  <button
                    type="button"
                    onClick={onStart}
                    disabled={busy || menteeCount === 0}
                    className="h-10 rounded-lg bg-taxi px-5 font-bold text-ink transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    운행 시작
                  </button>
                </div>
              ) : (
                <span>멘토가 운행을 시작하면 미터기와 대화 녹음이 시작돼요. 그 전에도 화상 대화는 할 수 있어요.</span>
              )}
            </div>
          )}

          <div className={`grid flex-1 content-start gap-4 ${gridColsClass(tiles.length)}`}>
            {tiles.map((t) => (
              <VideoTile
                key={t.id}
                stream={t.stream}
                muted={t.muted}
                mirror={t.mirror}
                off={t.off}
                badge={isGroup && t.userId === mentorUserId ? "멘토" : null}
                label={t.id === "me" ? `나${role ? ` (${roleLabel(role)})` : ""}` : nameOf(t.userId)}
              />
            ))}
            {remoteIds.length === 0 && phase === "ready" && (
              <div className="flex aspect-video items-center justify-center rounded-2xl border border-dashed border-white/20 text-center text-sm text-white/60">
                {role === "MENTOR" ? "멘티가 들어오기를 기다리고 있어요" : "멘토가 들어오기를 기다리고 있어요"}
              </div>
            )}
          </div>
        </section>

        {/* 녹음 안내 · (1:N) 채팅 · 질문 · 참여자 */}
        <aside className="flex min-h-[320px] flex-col rounded-2xl bg-white/5 p-4 lg:max-h-[calc(100vh-170px)]">
          {isGroup ? (
            <div role="tablist" aria-label="패널" className="grid grid-cols-2 gap-1 rounded-xl bg-black/30 p-1 text-sm">
              {(
                [
                  ["chat", "채팅"],
                  ["questions", `질문 ${questions.length}`],
                ] as [PanelTab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`h-10 rounded-lg font-bold transition ${tab === key ? "bg-taxi text-ink" : "text-white/70 hover:text-white"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <RecordingNotice live={live} />
          )}

          {isGroup && (
            <p className="mt-2 text-xs text-white/50">대화는 녹음되고, 하차 후 AI가 정리해 영수증으로 드려요.</p>
          )}
          {isGroup && (
            <ChatList
              messages={tab === "questions" ? questions : chat}
              myUserId={myUserId}
              mentorUserId={mentorUserId}
              members={members}
              empty={tab === "questions" ? "아직 질문이 없어요. Q. 로 시작하면 질문으로 모여요." : "첫 메시지를 보내 보세요."}
            />
          )}
          {isGroup && (
            <form onSubmit={onSendChat} className="mt-3 flex gap-2">
              <label htmlFor="chat-input" className="sr-only">
                메시지
              </label>
              <input
                id="chat-input"
                type="text"
                value={chatInput}
                maxLength={1000}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={tab === "questions" ? "Q. 궁금한 점을 적어 주세요" : "메시지 (Q. 로 시작하면 질문)"}
                className="h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-3 text-sm text-white outline-none placeholder:text-white/40 focus:border-taxi"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || sendingChat}
                className="h-11 rounded-lg bg-taxi px-4 text-sm font-bold text-ink transition hover:brightness-95 disabled:opacity-50"
              >
                보내기
              </button>
            </form>
          )}

          <h2 className="mt-4 text-sm font-bold text-white/80">
            접속 중 {members.length}명{isGroup && session ? ` · 정원 ${session.maxParticipants}명` : ""}
          </h2>
          <ul className="mt-2 flex flex-wrap gap-2 text-xs">
            {members.map((m) => (
              <li key={m.userId} className="rounded-full bg-white/10 px-3 py-1">
                {m.userId === myUserId ? "나" : m.name} · {roleLabel(m.role)}
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {/* 하단 조작 */}
      <footer className="flex flex-wrap items-center justify-center gap-3 border-t border-white/10 px-4 py-4">
        <ControlButton on={micOn} disabled={!localStream?.getAudioTracks().length} onClick={toggleMic} onLabel="마이크 끄기" offLabel="마이크 켜기" />
        <ControlButton on={camOn} disabled={!localStream?.getVideoTracks().length} onClick={toggleCam} onLabel="카메라 끄기" offLabel="카메라 켜기" />
        {isGroupMentee ? (
          <button type="button" onClick={onLeave} className="h-12 rounded-xl bg-white/15 px-6 font-bold transition hover:bg-white/25">
            나가기
          </button>
        ) : confirmEnd ? (
          <div className="flex items-center gap-2">
            <span className="text-sm text-white/80">운행을 끝낼까요?</span>
            <button
              type="button"
              onClick={onEnd}
              disabled={busy}
              className="h-12 rounded-xl bg-red-500 px-6 font-bold transition hover:bg-red-600 disabled:opacity-60"
            >
              {busy ? "하차 중…" : "하차"}
            </button>
            <button type="button" onClick={() => setConfirmEnd(false)} className="h-12 rounded-xl bg-white/15 px-5 font-bold">
              취소
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmEnd(true)}
            disabled={!live}
            title={live ? undefined : "운행 중일 때만 하차할 수 있어요"}
            className="h-12 rounded-xl bg-red-500 px-6 font-bold transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            하차 (운행 종료)
          </button>
        )}
      </footer>
    </div>
  );
}

// ───────── 작은 컴포넌트 ─────────

function VideoTile({
  stream,
  muted,
  mirror,
  off,
  label,
  badge = null,
}: {
  stream: MediaStream | null;
  muted: boolean;
  mirror: boolean;
  off: boolean;
  label: string;
  badge?: string | null;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const hasVideo = (stream?.getVideoTracks().length ?? 0) > 0;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) el.play().catch(() => {});
  }, [stream, hasVideo]);

  return (
    <div className="relative aspect-video overflow-hidden rounded-2xl bg-[#2a2a2a]">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted}
        className={`h-full w-full object-cover ${mirror ? "-scale-x-100" : ""} ${hasVideo && !off ? "" : "invisible"}`}
      />
      {(!hasVideo || off) && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/10 text-2xl font-bold">
            {label.slice(0, 1)}
          </span>
        </div>
      )}
      <span className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-md bg-black/60 px-2.5 py-1 text-xs font-medium">
        {badge && <span className="rounded bg-taxi px-1.5 py-0.5 text-[11px] font-bold text-ink">{badge}</span>}
        {label}
      </span>
    </div>
  );
}

/** 소켓으로 받은 것 · 기록 · 내가 보낸 것이 겹치지 않게 messageId 로 합침 */
function mergeChat(prev: ChatMessagePayload[], incoming: ChatMessagePayload[]) {
  const byId = new Map(prev.map((m) => [Number(m.messageId), m]));
  for (const m of incoming) byId.set(Number(m.messageId), m);
  return [...byId.values()]
    .sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime())
    .slice(-MAX_CHAT);
}

function ChatList({
  messages,
  myUserId,
  mentorUserId,
  members,
  empty,
}: {
  messages: ChatMessagePayload[];
  myUserId: number | null;
  mentorUserId: number | null;
  members: Member[];
  empty: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  return (
    <div className="mt-3 min-h-[160px] flex-1 overflow-y-auto rounded-xl bg-black/30 p-3 text-sm leading-relaxed" aria-live="polite">
      {messages.length === 0 ? (
        <p className="text-white/40">{empty}</p>
      ) : (
        messages.map((m) => {
          const mine = Number(m.senderId) === myUserId;
          const fromMentor = Number(m.senderId) === mentorUserId;
          return (
            <p key={m.messageId} className={`mb-2 ${m.isQuestion ? "rounded-lg bg-taxi/10 px-2 py-1.5" : ""}`}>
              <span className={`mr-2 font-bold ${fromMentor ? "text-taxi" : "text-white/80"}`}>
                {mine ? "나" : (members.find((x) => Number(x.userId) === Number(m.senderId))?.name ?? m.senderName)}
                {fromMentor && " (멘토)"}
              </span>
              {m.isQuestion && <span className="mr-1 rounded bg-taxi px-1 text-[11px] font-bold text-ink">질문</span>}
              {m.content}
            </p>
          );
        })
      )}
      <div ref={endRef} />
    </div>
  );
}

/** 1:1 — 실시간 자막 대신 녹음 상태 안내 (하차 후 일괄 인식 → 영수증) */
function RecordingNotice({ live }: { live: boolean }) {
  return (
    <div className="flex flex-1 flex-col">
      <h2 className="text-sm font-bold text-taxi">대화 기록</h2>
      <div className="mt-3 flex min-h-[120px] flex-1 flex-col justify-center gap-3 rounded-xl bg-black/30 p-4 text-sm leading-relaxed">
        <p className="flex items-center gap-2 font-bold" role="status">
          {live ? (
            <>
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" aria-hidden />
              녹음 중
            </>
          ) : (
            <span className="text-white/60">운행이 시작되면 녹음을 시작해요</span>
          )}
        </p>
        <p className="text-white/60">
          통화 중에는 자막이 나오지 않아요. 하차 후 AI가 대화를 정리해 영수증으로 드려요.
        </p>
      </div>
    </div>
  );
}

/** 멘토 전용: 멘티 몰입도 게이지 (1:1 은 그 멘티 점수, 1:N 은 평균) */
function EngagementGauge({
  engagement,
  isGroup,
}: {
  engagement: { byParticipant: Record<number, number>; average: number } | null;
  isGroup: boolean;
}) {
  if (!engagement) {
    return <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/60">👀 멘티 몰입도 측정 대기 중</span>;
  }
  const value = Math.max(0, Math.min(100, Math.round(engagement.average)));
  const color = value >= 70 ? "bg-emerald-400" : value >= 40 ? "bg-taxi" : "bg-red-400";
  const count = Object.keys(engagement.byParticipant).length;
  return (
    <div
      className="flex items-center gap-2.5 rounded-xl bg-white/10 px-3.5 py-2"
      aria-label={`멘티 몰입도 ${value}점`}
      title="멘티 화면 응시 · 끄덕임으로 5초마다 계산해요. 운행리포트 품질지수의 15%에 반영돼요."
    >
      <span className="text-xs text-white/70">{isGroup ? `몰입도 평균 (${count}명)` : "멘티 몰입도"}</span>
      <span className="block h-2 w-20 overflow-hidden rounded-full bg-white/15">
        <span className={`block h-full rounded-full transition-all duration-700 ${color}`} style={{ width: `${value}%` }} />
      </span>
      <span className="w-7 text-right font-mono text-sm font-bold tabular-nums">{value}</span>
    </div>
  );
}

function StatusBadge({ status, connecting }: { status?: Session["status"]; connecting: boolean }) {
  if (connecting) return <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-xs">연결 중…</span>;
  if (status === SessionStatus.LIVE)
    return <span className="shrink-0 rounded-full bg-red-500 px-3 py-1 text-xs font-bold">● 운행 중</span>;
  if (status === SessionStatus.WAITING)
    return <span className="shrink-0 rounded-full bg-taxi px-3 py-1 text-xs font-bold text-ink">배차 대기</span>;
  return null;
}

function ControlButton({
  on,
  disabled,
  onClick,
  onLabel,
  offLabel,
}: {
  on: boolean;
  disabled: boolean;
  onClick: () => void;
  onLabel: string;
  offLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={!on}
      className={`h-12 rounded-xl px-5 font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
        on ? "bg-white/15 hover:bg-white/25" : "bg-white text-ink"
      }`}
    >
      {on ? onLabel : offLabel}
    </button>
  );
}

function CenterCard({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-4">
      <div className="w-full max-w-md rounded-3xl bg-ink px-8 py-12 text-center text-white">
        <span className="mx-auto block h-12 w-[72px] rounded-xl border-4 border-white/30 bg-taxi/30" aria-hidden />
        <p className="mt-6 text-lg font-bold">{title}</p>
        <p className="mt-2 text-[15px] text-white/70">{body}</p>
        {children}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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
  type SttSegmentPayload,
} from "@carpuling/shared";
import { loadAuth } from "@/lib/auth";
import { MediaRoom } from "@/lib/media-room";
import { endSession, getSession, startSession, type Session } from "@/lib/sessions";
import { ask, connectSocket, exceptionText } from "@/lib/socket";

type Role = "MENTOR" | "MENTEE";
type Phase = "connecting" | "ready" | "ended" | "error";
type Member = RoomParticipantsPayload["members"][number];

interface Caption {
  key: string;
  speakerId: number;
  text: string;
}

const MAX_CAPTIONS = 30;
const roleLabel = (role: Role) => (role === "MENTOR" ? "멘토" : "멘티");
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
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
  const [role, setRole] = useState<Role | null>(null);
  const [myUserId, setMyUserId] = useState<number | null>(null);
  const [members, setMembers] = useState<Member[]>([]);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  /** userId → 그 사람 영상 · 소리 (트랙이 바뀌면 remoteVersion 을 올려 다시 그림) */
  const remoteStreams = useRef(new Map<number, MediaStream>());
  const producerOwner = useRef(new Map<string, { userId: number; track: MediaStreamTrack }>());
  const [remoteIds, setRemoteIds] = useState<number[]>([]);

  const [captions, setCaptions] = useState<Caption[]>([]);
  const [meter, setMeter] = useState<MeterTickPayload | null>(null);
  const [warn, setWarn] = useState<MeterWarnPayload | null>(null);

  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const teardownRef = useRef<() => void>(() => {});

  const syncRemoteIds = useCallback(() => setRemoteIds([...remoteStreams.current.keys()]), []);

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
    setMyUserId(auth.user.userId);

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
      sock.on(ServerEvents.STT_SEGMENT, (p: SttSegmentPayload) =>
        setCaptions((prev) =>
          [...prev, { key: `${p.speakerId}-${p.startMs}-${prev.length}`, speakerId: p.speakerId, text: p.text }].slice(
            -MAX_CAPTIONS,
          ),
        ),
      );
      sock.on(ServerEvents.METER_TICK, (p: MeterTickPayload) => setMeter(p));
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
      setRole(join.role);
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
    return (
      <CenterCard
        title="운행이 끝났어요"
        body={
          role === "MENTOR"
            ? "수고하셨어요! 멘티의 하차 설문이 끝나면 AI 영수증이 발급돼요."
            : "탑승해 주셔서 고마워요. 하차 설문 화면(S-06)은 준비 중이에요."
        }
      >
        <Link
          href={role === "MENTOR" ? "/mentor/sessions/new" : "/"}
          className="mt-6 inline-flex h-12 items-center rounded-xl bg-taxi px-6 font-bold text-ink transition hover:brightness-95"
        >
          {role === "MENTOR" ? "새 운행 만들기" : "홈으로"}
        </Link>
      </CenterCard>
    );
  }

  const live = session?.status === SessionStatus.LIVE;
  const waiting = session?.status === SessionStatus.WAITING;
  const isGroupMentee = session?.type === SessionType.GROUP && role === "MENTEE";
  const allowedSec = (meter?.allowedMinutes ?? session?.baseMinutes ?? 0) * 60;
  const overtime = meter ? meter.elapsedSec > allowedSec : false;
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
  ];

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

        <div className="flex items-center gap-4 rounded-xl bg-white/10 px-4 py-2" aria-label="미터기">
          {live && meter ? (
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
                  <span>운행을 시작하면 미터기와 AI 자막이 켜져요.</span>
                  <button
                    type="button"
                    onClick={onStart}
                    disabled={busy}
                    className="h-10 rounded-lg bg-taxi px-5 font-bold text-ink transition hover:brightness-95 disabled:opacity-60"
                  >
                    운행 시작
                  </button>
                </div>
              ) : (
                <span>멘토가 운행을 시작하면 미터기와 AI 자막이 켜져요. 그 전에도 화상 대화는 할 수 있어요.</span>
              )}
            </div>
          )}

          <div className={`grid flex-1 gap-4 ${tiles.length > 1 ? "sm:grid-cols-2" : ""}`}>
            {tiles.map((t) => (
              <VideoTile
                key={t.id}
                stream={t.stream}
                muted={t.muted}
                mirror={t.mirror}
                off={t.off}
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

        {/* 실시간 자막 · 참여자 */}
        <aside className="flex min-h-[240px] flex-col rounded-2xl bg-white/5 p-4 lg:max-h-[calc(100vh-170px)]">
          <h2 className="text-sm font-bold text-taxi">실시간 자막</h2>
          <p className="mt-1 text-xs text-white/50">운행 중 대화는 AI가 받아 적어 영수증을 만들 때 써요.</p>
          <CaptionList captions={captions} nameOf={nameOf} live={live} />
          <h2 className="mt-4 text-sm font-bold text-white/80">접속 중 {members.length}명</h2>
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
}: {
  stream: MediaStream | null;
  muted: boolean;
  mirror: boolean;
  off: boolean;
  label: string;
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
      <span className="absolute bottom-3 left-3 rounded-md bg-black/60 px-2.5 py-1 text-xs font-medium">{label}</span>
    </div>
  );
}

function CaptionList({ captions, nameOf, live }: { captions: Caption[]; nameOf: (id: number) => string; live: boolean }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [captions.length]);

  return (
    <div className="mt-3 min-h-[120px] flex-1 overflow-y-auto rounded-xl bg-black/30 p-3 text-sm leading-relaxed" aria-live="polite">
      {captions.length === 0 ? (
        <p className="text-white/40">{live ? "말하면 몇 초 뒤 여기에 자막이 나와요." : "운행이 시작되면 자막이 나와요."}</p>
      ) : (
        captions.map((c) => (
          <p key={c.key} className="mb-2">
            <span className="mr-2 font-bold text-taxi">{nameOf(c.speakerId)}</span>
            {c.text}
          </p>
        ))
      )}
      <div ref={endRef} />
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

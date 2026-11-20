import type { EngagementTickPayload } from "@carpuling/shared";

/**
 * 멘티 몰입도 측정 (FR-08) — 브라우저 안에서 MediaPipe Face Landmarker 로 얼굴만 보고 수치만 계산
 * 영상 · 얼굴 사진은 어디에도 보내지 않고, 5초마다 숫자 4개(EngagementTickPayload)만 서버로 보냅니다.
 *
 *   응시율(gazeRatio) : 5초 동안 얼굴이 화면 쪽을 보고 있던 비율 (고개를 크게 돌림 · 자리 비움 · 눈 감음 → 안 봄)
 *   끄덕임(nodCount)  : 고개를 아래로 숙였다가 돌아온 횟수 (맞장구 = 집중 신호)
 *   이탈(absentSec)   : 얼굴이 안 보이거나 다른 탭을 보던 시간 (0 ~ 5초)
 *   점수(score)       : 응시율 85% + 끄덕임 보너스(최대 15점), 0 ~ 100
 */

// MediaPipe 버전과 wasm 주소의 버전을 반드시 맞춤 (package.json 의 @mediapipe/tasks-vision 과 같은 값)
const MEDIAPIPE_VERSION = "0.10.35";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** 1초에 5번만 검사 — 화상통화와 같이 돌아가므로 CPU 를 아낌 */
const SAMPLE_MS = 200;
/** 서버로 보내는 주기 (백엔드 · 설계서와 맞춤) */
export const ENGAGEMENT_WINDOW_MS = 5000;

// 얼굴 랜드마크 번호 (MediaPipe Face Mesh 478점)
const NOSE_TIP = 1;
const RIGHT_EYE_OUTER = 33;
const LEFT_EYE_OUTER = 263;
const CHIN = 152;

/** 정면 판단 기준 — 코가 두 눈 가운데서 눈 사이 거리의 30% 넘게 벗어나면 고개를 돌린 것 */
const YAW_LIMIT = 0.3;
/** 고개 숙임 · 젖힘 판단 기준 (평소 자세 대비) */
const PITCH_LIMIT = 0.18;
/** 끄덕임: 평소보다 이만큼 숙였다가 */
const NOD_DOWN = 0.06;
/** 이만큼 안쪽으로 돌아오면 1회 */
const NOD_BACK = 0.025;
/** 양쪽 눈 감김 점수가 이보다 크고 3번(0.6초) 넘게 이어지면 "눈 감음" (깜빡임은 제외) */
const EYES_CLOSED = 0.55;
const EYES_CLOSED_FRAMES = 3;

type Landmarker = import("@mediapipe/tasks-vision").FaceLandmarker;

let landmarkerPromise: Promise<Landmarker> | null = null;

/** 모델은 처음 한 번만 받음 (약 3.6MB, 이후 브라우저 캐시) */
function loadLandmarker(): Promise<Landmarker> {
  landmarkerPromise ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const create = (delegate: "GPU" | "CPU") =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFaceBlendshapes: true,
      });
    // GPU 가 안 되는 PC 도 있으므로 실패하면 CPU 로
    return create("GPU").catch(() => create("CPU"));
  })().catch((err) => {
    landmarkerPromise = null; // 다음에 다시 시도할 수 있게
    throw err;
  });
  return landmarkerPromise;
}

interface WindowStats {
  frames: number;
  looking: number;
  absent: number;
  nods: number;
}

const emptyWindow = (): WindowStats => ({ frames: 0, looking: 0, absent: 0, nods: 0 });

export interface EngagementTrackerOptions {
  sessionId: number;
  /** 5초마다 호출 — 여기서 socket.emit("engagement:tick", payload) */
  onTick: (payload: EngagementTickPayload) => void;
  onError?: (message: string) => void;
}

/**
 * 내 카메라 스트림으로 몰입도를 재는 측정기. start() → stop()
 * 화면에 보이지 않는 별도 <video> 를 만들어 쓰므로 기존 화상 화면에는 영향이 없습니다.
 */
export class EngagementTracker {
  private video: HTMLVideoElement | null = null;
  private sampleTimer: ReturnType<typeof setInterval> | null = null;
  private windowTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  private win = emptyWindow();
  /** 평소 고개 각도 (정면을 볼 때의 값을 천천히 따라감) */
  private pitchBaseline: number | null = null;
  private nodding = false;
  private closedStreak = 0;
  private lastTs = 0;

  constructor(private readonly opts: EngagementTrackerOptions) {}

  async start(stream: MediaStream) {
    const track = stream.getVideoTracks()[0];
    if (!track) return;

    let landmarker: Landmarker;
    try {
      landmarker = await loadLandmarker();
    } catch {
      this.opts.onError?.("몰입도 측정 모델을 불러오지 못했어요. 화상 멘토링은 그대로 진행돼요.");
      return;
    }
    if (this.stopped) return;

    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    this.video = video;
    try {
      await video.play();
    } catch {
      // 자동 재생이 막혀도 프레임은 들어오는 경우가 많음 — 계속 진행
    }
    if (this.stopped) return this.cleanupVideo();

    this.sampleTimer = setInterval(() => this.sample(landmarker, track), SAMPLE_MS);
    this.windowTimer = setInterval(() => this.flush(), ENGAGEMENT_WINDOW_MS);
  }

  stop() {
    this.stopped = true;
    if (this.sampleTimer) clearInterval(this.sampleTimer);
    if (this.windowTimer) clearInterval(this.windowTimer);
    this.sampleTimer = this.windowTimer = null;
    this.cleanupVideo();
  }

  private cleanupVideo() {
    if (!this.video) return;
    this.video.pause();
    this.video.srcObject = null; // 트랙은 화상통화가 계속 쓰므로 stop() 하지 않음
    this.video = null;
  }

  /** 0.2초마다 한 장 검사 */
  private sample(landmarker: Landmarker, track: MediaStreamTrack) {
    const video = this.video;
    if (!video) return;
    // 카메라를 끈 동안은 재지 않음 (점수에 넣지도, 깎지도 않음) — 그 5초는 전송도 안 함
    if (!track.enabled || track.readyState !== "live") return;
    this.win.frames++;

    // 다른 탭을 보고 있거나 영상이 아직 안 나오면 = 자리 비움으로 봄
    if (document.hidden || video.readyState < 2) {
      this.win.absent++;
      return;
    }

    // VIDEO 모드는 타임스탬프가 계속 커져야 함
    const ts = Math.max(performance.now(), this.lastTs + 1);
    this.lastTs = ts;
    let result: ReturnType<Landmarker["detectForVideo"]>;
    try {
      result = landmarker.detectForVideo(video, ts);
    } catch {
      return; // 일시적 오류는 이번 프레임만 건너뜀
    }

    const points = result.faceLandmarks[0];
    if (!points) {
      this.win.absent++;
      this.closedStreak = 0;
      return;
    }

    // ① 좌우 (고개 돌림): 코끝이 두 눈 가운데에서 얼마나 벗어났나
    const r = points[RIGHT_EYE_OUTER];
    const l = points[LEFT_EYE_OUTER];
    const nose = points[NOSE_TIP];
    const chin = points[CHIN];
    const eyeDist = Math.hypot(l.x - r.x, l.y - r.y) || 1e-6;
    const eyeMidX = (l.x + r.x) / 2;
    const eyeMidY = (l.y + r.y) / 2;
    const yaw = (nose.x - eyeMidX) / eyeDist;

    // ② 위아래 (숙임 · 끄덕임): 눈 ~ 턱 사이에서 코끝의 위치 (숙이면 커짐)
    const faceHeight = chin.y - eyeMidY || 1e-6;
    const pitch = (nose.y - eyeMidY) / faceHeight;

    // ③ 눈 감음 (깜빡임은 제외)
    const shapes = result.faceBlendshapes?.[0]?.categories ?? [];
    const blink = (name: string) => shapes.find((c) => c.categoryName === name)?.score ?? 0;
    const bothClosed = blink("eyeBlinkLeft") > EYES_CLOSED && blink("eyeBlinkRight") > EYES_CLOSED;
    this.closedStreak = bothClosed ? this.closedStreak + 1 : 0;

    const facingSideways = Math.abs(yaw) > YAW_LIMIT;
    if (this.pitchBaseline === null) this.pitchBaseline = pitch;
    const pitchOffset = pitch - this.pitchBaseline;

    // 끄덕임: 평소보다 숙였다가 → 다시 돌아오면 1회
    if (!this.nodding && pitchOffset > NOD_DOWN) this.nodding = true;
    else if (this.nodding && pitchOffset < NOD_BACK) {
      this.nodding = false;
      this.win.nods++;
    }

    const looking = !facingSideways && Math.abs(pitchOffset) < PITCH_LIMIT && this.closedStreak < EYES_CLOSED_FRAMES;
    if (looking) {
      this.win.looking++;
      // 정면을 보고 있을 때만 평소 자세를 천천히 갱신 (끄덕이는 중에는 갱신 안 함)
      if (!this.nodding) this.pitchBaseline = this.pitchBaseline * 0.95 + pitch * 0.05;
    }
  }

  /** 5초마다 집계해서 전송 */
  private flush() {
    const w = this.win;
    this.win = emptyWindow();
    if (w.frames === 0) return;

    const gazeRatio = w.looking / w.frames;
    const absentSec = Math.min(5, Math.round((w.absent / w.frames) * 5));
    const nodCount = Math.min(100, w.nods);
    const score = Math.max(0, Math.min(100, Math.round(gazeRatio * 85 + Math.min(nodCount, 3) * 5)));

    this.opts.onTick({
      sessionId: this.opts.sessionId,
      score,
      gazeRatio: Math.round(gazeRatio * 1000) / 1000,
      nodCount,
      absentSec,
      measuredAt: new Date().toISOString(),
    });
  }
}

"""여러 Whisper 모델을 같은 음성 파일로 비교 (WBS 1.5)

실행: uv run python eval/compare_models.py eval/audio/audio_test.m4a
정답 스크립트(같은 이름의 .txt, 예: eval/audio/audio_test.txt)가 있으면 CER도 계산한다.
"""

import gc
import re
import subprocess
import sys
import time
from pathlib import Path

import torch  # noqa: F401  (CUDA 라이브러리 미리 로드, transcribe_file.py 참고)
import jiwer
from faster_whisper import WhisperModel

MODELS = ["large-v3", "large-v3-turbo", "medium", "small"]


def gpu_used_mib() -> int:
    out = subprocess.run(
        ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
        capture_output=True, text=True,
    )
    return int(out.stdout.strip().splitlines()[0])


def normalize(text: str) -> str:
    """CER 계산용: 띄어쓰기와 문장부호를 지워 글자만 비교한다."""
    return re.sub(r"[\s\.,!?~…\"'·]", "", text)


def run(model_id: str, audio_path: str) -> dict:
    base = gpu_used_mib()
    t0 = time.perf_counter()
    model = WhisperModel(model_id, device="cuda", compute_type="int8_float16")
    load_sec = time.perf_counter() - t0

    t1 = time.perf_counter()
    segments, info = model.transcribe(
        audio_path, language="ko", vad_filter=True, condition_on_previous_text=False,
    )
    lines = [f"[{s.start:6.2f}s → {s.end:6.2f}s] {s.text.strip()}" for s in segments]
    infer_sec = time.perf_counter() - t1
    vram = gpu_used_mib() - base

    del model
    gc.collect()
    return {
        "model": model_id, "load": load_sec, "infer": infer_sec,
        "speed": info.duration / infer_sec, "vram": vram, "lines": lines,
    }


def main(audio_path: str) -> None:
    ref_path = Path(audio_path).with_suffix(".txt")
    reference = normalize(ref_path.read_text()) if ref_path.exists() else None

    results = []
    for model_id in MODELS:
        print(f"\n===== {model_id} =====", flush=True)
        r = run(model_id, audio_path)
        print("\n".join(r["lines"]))
        if reference:
            hypothesis = normalize(" ".join(line.split("] ", 1)[1] for line in r["lines"]))
            r["cer"] = jiwer.cer(reference, hypothesis) * 100
        results.append(r)

    print("\n| 모델 | 로딩(초) | 변환(초) | 실시간 대비 | GPU 메모리(MiB) | CER |")
    print("|---|---|---|---|---|---|")
    for r in results:
        cer = f"{r['cer']:.1f}%" if "cer" in r else "정답 파일 없음"
        print(f"| {r['model']} | {r['load']:.1f} | {r['infer']:.2f} | {r['speed']:.1f}배 "
              f"| {r['vram']} | {cer} |")


if __name__ == "__main__":
    main(sys.argv[1])

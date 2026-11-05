"""음성 파일 1개를 텍스트로 바꾸는 테스트 (WBS 1.4)

실행: uv run python eval/transcribe_file.py <음성파일> [모델]
예시: uv run python eval/transcribe_file.py eval/audio/audio_test.m4a large-v3-turbo
"""

import sys
import time

# torch를 먼저 import하면 .venv 안의 CUDA 라이브러리(libcublas, libcudnn)가 미리 로드되어
# CTranslate2(faster-whisper)도 GPU 라이브러리를 찾을 수 있다.
import torch  # noqa: F401
from faster_whisper import WhisperModel

DEFAULT_MODEL = "large-v3-turbo"


def main(audio_path: str, model_id: str) -> None:
    t0 = time.perf_counter()
    model = WhisperModel(model_id, device="cuda", compute_type="int8_float16")
    load_sec = time.perf_counter() - t0
    print(f"모델 로딩: {load_sec:.1f}초")

    t1 = time.perf_counter()
    segments, info = model.transcribe(
        audio_path,
        language="ko",
        vad_filter=True,                   # 말하지 않는 구간은 건너뜀
        condition_on_previous_text=False,  # 앞 문장에 끌려가며 생기는 환각 줄이기
    )
    for seg in segments:  # segments는 반복할 때 실제로 계산됨
        print(f"[{seg.start:6.2f}s → {seg.end:6.2f}s] {seg.text.strip()}")
    infer_sec = time.perf_counter() - t1

    print(f"\n음성 길이: {info.duration:.1f}초 / 변환 시간: {infer_sec:.2f}초")
    print(f"실시간 대비 {info.duration / infer_sec:.1f}배 빠름")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else DEFAULT_MODEL)

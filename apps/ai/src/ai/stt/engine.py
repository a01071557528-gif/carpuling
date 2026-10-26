import types

import torch  # noqa: F401  (CTranslate2가 GPU 라이브러리를 찾도록 먼저 로드)
from whisperlivekit import TranscriptionEngine

from ai.config import settings
from ai.stt.filters import is_hallucination


def create_engine() -> TranscriptionEngine:
    """STT 엔진(모델)을 만든다. 서버 전체에서 1번만 호출한다."""
    engine = TranscriptionEngine(
        model_size=settings.stt_model,
        lan=settings.stt_language,
        backend="faster-whisper",          # 엔진: faster-whisper (CTranslate2)
        backend_policy="localagreement",   # 실시간 확정 방식: 연속으로 같게 나온 부분만 확정
        pcm_input=True,                    # 입력: 16kHz 모노 16bit PCM (FFmpeg 변환 생략)
    )
    _apply_fixes(engine.asr)
    return engine


def _apply_fixes(asr) -> None:
    """WhisperLiveKit(0.2.26) 기본 동작 중 한국어 실시간 인식을 망가뜨리는 두 가지를 바꾼다.

    1) 앞에서 확정된 문장을 힌트로 넣는 설정(condition_on_previous_text=True + initial_prompt)을 끈다.
       켜 두면 중간 문장이 "여보세요" 같은 환각으로 바뀌었다 (CER 11.5~32.1% → 끈 뒤 16.7~20.5%).
    2) 알려진 환각 문구 중 확률이 낮은 단어를 버린다 (filters.py). 적용 후 CER 10.3% (3회 동일).
    """
    original_ts_words = asr.ts_words

    def transcribe(self, audio, init_prompt=""):
        segments, _ = self.model.transcribe(
            audio,
            language=self.original_language,
            beam_size=5,
            word_timestamps=True,
            condition_on_previous_text=False,
            **self.transcribe_kargs,
        )
        return list(segments)

    def ts_words(self, segments):
        return [t for t in original_ts_words(segments) if not is_hallucination(t.text, t.probability)]

    asr.transcribe = types.MethodType(transcribe, asr)
    asr.ts_words = types.MethodType(ts_words, asr)

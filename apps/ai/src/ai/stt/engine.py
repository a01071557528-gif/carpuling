import torch  # noqa: F401  (CTranslate2가 GPU 라이브러리를 찾도록 먼저 로드)
from faster_whisper import WhisperModel

from ai.config import settings


def create_engine() -> WhisperModel:
    """STT 모델을 만든다. 서버 전체에서 1번만 호출한다."""
    return WhisperModel(settings.stt_model, device=settings.stt_device, compute_type=settings.stt_compute_type)

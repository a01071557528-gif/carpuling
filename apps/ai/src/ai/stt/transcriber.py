"""하차 후 녹음 파일 → 대화록

통화 중에는 목소리를 파일(16kHz 모노 PCM)로 모아 두기만 하고,
스트림이 닫히면 파일 전체를 한 번에 인식한다. 실시간(8초씩 끊기)보다 문맥을 다 볼 수 있어 정확하다.
(261106 녹음: 파일 통째 CER 6.6% / 실시간 파이프라인 9.1%)

인식이 끝나면 파일은 바로 지운다 (개인 음성을 남기지 않음).
"""

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import numpy as np

from ai.stt.filters import is_hallucination
from ai.stt.transcript_client import Transcript

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16000


@dataclass(frozen=True)
class Recording:
    session_id: int
    speaker_id: int
    path: Path
    session_started_at: datetime
    audio_started_at: datetime  # 파일 첫 소리가 들어온 시각


@dataclass(frozen=True)
class Utterance:
    text: str
    start: float  # 파일 시작 기준 초
    end: float


def session_ms(session_started_at: datetime, audio_started_at: datetime, seconds: float) -> int:
    """파일 안의 시각(초)을 운행 시작 기준 ms 로 바꾼다. 시계 차이로 음수가 되면 0."""
    offset_ms = (audio_started_at - session_started_at).total_seconds() * 1000
    return max(0, round(offset_ms + seconds * 1000))


def load_pcm(path: Path) -> np.ndarray:
    """16bit PCM 파일 → Whisper 입력(-1~1 float32)."""
    return np.fromfile(path, dtype=np.int16).astype(np.float32) / 32768.0


def recognize(model, audio: np.ndarray, language: str) -> list[Utterance]:
    """파일 전체 인식. 알려진 환각 문구 중 확률이 낮은 단어는 버린다 (filters.py)."""
    segments, _ = model.transcribe(
        audio,
        language=language,
        beam_size=5,
        vad_filter=True,                   # 말하지 않는 구간은 건너뜀
        condition_on_previous_text=False,  # 앞 문장에 끌려가며 생기는 환각 줄이기
        word_timestamps=True,
    )
    out = []
    for seg in segments:  # 반복할 때 실제로 계산됨
        words = [w for w in (seg.words or []) if not is_hallucination(w.word, w.probability)]
        text = "".join(w.word for w in words).strip()
        if text:
            out.append(Utterance(text, words[0].start, words[-1].end))
    return out


class Transcriber:
    """GPU 하나를 여러 세션이 나눠 쓰므로 파일은 한 번에 하나씩 인식한다."""

    def __init__(self, model, transcripts, language: str) -> None:
        self._model = model
        self._transcripts = transcripts
        self._language = language
        self._gpu = asyncio.Lock()

    async def run(self, rec: Recording) -> None:
        try:
            async with self._gpu:
                audio = await asyncio.to_thread(load_pcm, rec.path)
                if audio.size == 0:
                    return
                utterances = await asyncio.to_thread(recognize, self._model, audio, self._language)
            for u in utterances:
                self._transcripts.enqueue(Transcript(
                    session_id=rec.session_id,
                    speaker_id=rec.speaker_id,
                    text=u.text,
                    start_ms=session_ms(rec.session_started_at, rec.audio_started_at, u.start),
                    end_ms=session_ms(rec.session_started_at, rec.audio_started_at, u.end),
                ))
            logger.info("인식 완료: 세션 %s 회원 %s, %d문장 (%.0f초 분량)",
                        rec.session_id, rec.speaker_id, len(utterances), audio.size / SAMPLE_RATE)
        except Exception:
            logger.exception("인식 실패: 세션 %s 회원 %s", rec.session_id, rec.speaker_id)
        finally:
            rec.path.unlink(missing_ok=True)

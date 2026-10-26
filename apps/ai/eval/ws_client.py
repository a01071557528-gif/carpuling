"""음성 파일을 실시간처럼 0.1초씩 잘라 /stt/ws로 보내고 자막을 출력하는 테스트 클라이언트

실행: uv run python eval/ws_client.py eval/audio/audio_test.m4a
(서버가 먼저 켜져 있어야 한다)
"""

import asyncio
import json
import subprocess
import sys

import websockets

SERVER_URL = "ws://localhost:8000/stt/ws"
CHUNK_BYTES = 3200  # 0.1초 = 16000Hz × 2바이트 × 0.1


def to_pcm(audio_path: str) -> bytes:
    """FFmpeg로 음성 파일을 16kHz 모노 16bit PCM으로 변환한다."""
    return subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", audio_path, "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
        capture_output=True, check=True,
    ).stdout


async def main(audio_path: str) -> None:
    pcm = to_pcm(audio_path)
    async with websockets.connect(SERVER_URL) as ws:

        async def send_audio():
            for i in range(0, len(pcm), CHUNK_BYTES):
                await ws.send(pcm[i:i + CHUNK_BYTES])
                await asyncio.sleep(0.1)  # 실제 말하는 속도처럼 0.1초 간격으로 보냄
            await ws.send(b"")  # 음성 끝 신호

        sender = asyncio.create_task(send_audio())
        last = None
        async for message in ws:
            data = json.loads(message)
            if data.get("type") == "ready_to_stop":
                break
            text = " ".join(line["text"].strip() for line in data["lines"])
            current = f"확정: {text}  |  임시: {data['buffer_transcription'].strip()}"
            if current != last:
                print(current)
                last = current
        await sender


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))

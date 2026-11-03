#!/usr/bin/env bash
# 가짜 mediasoup: 음성 파일을 실제 말하는 속도로 Opus RTP 로 보낸다 (백엔드 PlainTransport 흉내)
# 사용법: eval/fake_sfu.sh <음성파일> <포트> [payloadType=100] [ssrc=1234]
set -euo pipefail
FILE=${1:?음성 파일 경로}
PORT=${2:?AI 가 열어 준 포트}
PT=${3:-100}
SSRC=${4:-1234}
exec ffmpeg -hide_banner -loglevel error -re -i "$FILE" \
  -c:a libopus -ar 48000 -ac 2 -b:a 64k \
  -payload_type "$PT" -ssrc "$SSRC" \
  -f rtp "rtp://127.0.0.1:${PORT}"

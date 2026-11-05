"""RTP 수신 준비: 포트 배정 + FFmpeg가 읽을 SDP 만들기"""


class PortsExhausted(Exception):
    pass


class PortPool:
    """목소리 하나에 UDP 포트 하나. FFmpeg가 RTCP용으로 port+1도 쓸 수 있어 2씩 띄운다."""

    def __init__(self, base: int, count: int) -> None:
        self._free = [base + 2 * i for i in range(count)]

    def allocate(self) -> int:
        if not self._free:
            raise PortsExhausted("STT용 포트가 모두 사용 중입니다.")
        return self._free.pop(0)

    def release(self, port: int) -> None:
        if port not in self._free:
            self._free.insert(0, port)


def build_sdp(ip: str, port: int, payload_type: int, clock_rate: int, channels: int) -> str:
    """"이 포트로 이런 Opus 소리가 온다"를 FFmpeg에 알려 주는 SDP 텍스트"""
    return "\n".join([
        "v=0",
        f"o=- 0 0 IN IP4 {ip}",
        "s=carpuling stt",
        f"c=IN IP4 {ip}",
        "t=0 0",
        f"m=audio {port} RTP/AVP {payload_type}",
        f"a=rtpmap:{payload_type} opus/{clock_rate}/{channels}",
        "a=rtcp-mux",
        "a=recvonly",
        "",
    ])

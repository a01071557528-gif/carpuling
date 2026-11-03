import pytest

from ai.stt.rtp import PortPool, PortsExhausted, build_sdp


def test_ports_are_even_and_step_by_two():
    pool = PortPool(base=5004, count=3)
    assert [pool.allocate(), pool.allocate(), pool.allocate()] == [5004, 5006, 5008]


def test_raises_when_all_ports_in_use():
    pool = PortPool(base=5004, count=1)
    pool.allocate()
    with pytest.raises(PortsExhausted):
        pool.allocate()


def test_released_port_can_be_reused():
    pool = PortPool(base=5004, count=1)
    port = pool.allocate()
    pool.release(port)
    assert pool.allocate() == port


def test_sdp_describes_opus_on_the_port():
    sdp = build_sdp(ip="127.0.0.1", port=5004, payload_type=100, clock_rate=48000, channels=2)
    assert "c=IN IP4 127.0.0.1" in sdp
    assert "m=audio 5004 RTP/AVP 100" in sdp
    assert "a=rtpmap:100 opus/48000/2" in sdp

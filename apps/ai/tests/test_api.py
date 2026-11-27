import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from ai.analysis.graph import Analyzer
from ai.analysis.judge import FakeJudge, JudgeError
from ai.analysis.summarizer import FakeSummarizer
from ai.config import settings
from ai.routers import analyze, stt_streams
from ai.stt.rtp import PortsExhausted
from ai.stt.streams import OpenedStream

KEY = {"x-internal-key": "test-key"}
OPEN_BODY = {
    "sessionId": 12,
    "speakerId": 3,
    "role": "MENTEE",
    "sessionStartedAt": "2026-11-03T05:00:00.000Z",
    "rtp": {"codec": "opus", "clockRate": 48000, "channels": 2, "payloadType": 100, "ssrc": 1234},
}


class FakeStreams:
    def __init__(self):
        self.opened = []
        self.closed = []
        self.full = False

    async def open(self, req):
        if self.full:
            raise PortsExhausted("full")
        self.opened.append(req)
        return OpenedStream(stream_id="s-1", ip="127.0.0.1", port=5004)

    async def close(self, stream_id):
        self.closed.append(stream_id)
        return stream_id == "s-1"


@pytest.fixture
def fake_streams():
    return FakeStreams()


@pytest.fixture
def client(monkeypatch, fake_streams):
    monkeypatch.setattr(settings, "internal_api_key", "test-key")
    app = FastAPI()
    app.include_router(stt_streams.router)
    app.include_router(analyze.router)
    app.dependency_overrides[stt_streams.get_streams] = lambda: fake_streams
    app.dependency_overrides[analyze.get_analyzer] = lambda: Analyzer(FakeSummarizer(), FakeJudge(default=0.9))
    return TestClient(app)


def test_rejects_missing_key(client):
    assert client.post("/v1/stt/streams", json=OPEN_BODY).status_code == 401


def test_rejects_wrong_key(client):
    res = client.post("/v1/stt/streams", json=OPEN_BODY, headers={"x-internal-key": "nope"})
    assert res.status_code == 401


def test_open_stream_returns_port(client, fake_streams):
    res = client.post("/v1/stt/streams", json=OPEN_BODY, headers=KEY)
    assert res.status_code == 201
    assert res.json() == {"streamId": "s-1", "ip": "127.0.0.1", "port": 5004}
    assert fake_streams.opened[0].speaker_id == 3
    assert fake_streams.opened[0].rtp.payload_type == 100


def test_open_stream_503_when_ports_run_out(client, fake_streams):
    fake_streams.full = True
    assert client.post("/v1/stt/streams", json=OPEN_BODY, headers=KEY).status_code == 503


def test_close_stream(client, fake_streams):
    assert client.delete("/v1/stt/streams/s-1", headers=KEY).status_code == 204
    assert fake_streams.closed == ["s-1"]


def test_close_unknown_stream_is_404(client):
    assert client.delete("/v1/stt/streams/unknown", headers=KEY).status_code == 404


def test_analyze_too_short_session_is_null_not_zero(client):
    body = {
        "sessionId": 12, "participantId": 40, "menteeId": 3,
        "destination": "백엔드 신입 포트폴리오 방향", "readinessLevel": 2,
        "transcript": [
            {"speakerId": 3, "role": "MENTEE", "text": "포트폴리오 어떻게 하죠", "startMs": 0, "endMs": 1000},
        ],
    }
    res = client.post("/v1/analyze/participant", json=body, headers=KEY)
    assert res.status_code == 200
    data = res.json()
    assert data["specificityScore"] is None  # 멘티 턴이 3개 미만 → 채점 불가 (0점과 구분)
    assert data["specificityItems"] == []
    assert data["rubricVersion"] == "2.1" and data["judgeModel"] == "fake-judge"  # 채점 불가여도 버전은 채움


ANALYZE_BODY = {
    "sessionId": 12, "participantId": 40, "menteeId": 3,
    "destination": "백엔드 신입 포트폴리오 방향", "readinessLevel": 2,
    "transcript": [
        {"speakerId": 3, "role": "MENTEE", "text": "컴공 4학년이고 Spring으로 게시판을 만들었어요", "startMs": 0, "endMs": 3000},
        {"speakerId": 9, "role": "MENTOR", "text": "좋아요 어떤 부분이 막혔어요", "startMs": 3000, "endMs": 5000},
        {"speakerId": 3, "role": "MENTEE", "text": "JWT 토큰 만료 처리가 어려웠어요", "startMs": 5000, "endMs": 8000},
        {"speakerId": 9, "role": "MENTOR", "text": "리프레시 토큰을 써 보세요", "startMs": 8000, "endMs": 10000},
        {"speakerId": 3, "role": "MENTEE", "text": "리프레시 토큰은 DB에 둘까요 Redis에 둘까요?", "startMs": 10000, "endMs": 13000},
    ],
}


def test_analyze_full_flow_with_fakes(client):
    res = client.post("/v1/analyze/participant", json=ANALYZE_BODY, headers=KEY)
    assert res.status_code == 200
    data = res.json()
    assert set(data) == {"summary", "keyPoints", "shortTermChecklist", "longTermChecklist", "specificityScore",
                         "rubricVersion", "judgeModel", "specificityItems", "uncertainCount"}
    assert 3 <= len(data["keyPoints"]) <= 5
    assert 2 <= len(data["shortTermChecklist"]) <= 4
    assert 0 <= len(data["longTermChecklist"]) <= 3
    assert data["specificityScore"] == 100  # 모든 체크 0.9 → 전부 참
    assert data["rubricVersion"] == "2.1" and data["judgeModel"] == "fake-judge"
    assert [i["key"] for i in data["specificityItems"]] == ["situation", "goal", "attempt", "question", "follow_up"]
    assert data["specificityItems"][0] == {"key": "situation", "level": 4, "weight": 25}
    assert data["uncertainCount"] == 0


class FailingJudge(FakeJudge):
    async def judge(self, state, checks, rules):
        raise JudgeError("down")


def test_analyze_returns_503_when_judge_fails(client):
    client.app.dependency_overrides[analyze.get_analyzer] = lambda: Analyzer(FakeSummarizer(), FailingJudge())
    assert client.post("/v1/analyze/participant", json=ANALYZE_BODY, headers=KEY).status_code == 503


def test_analyze_requires_key(client):
    assert client.post("/v1/analyze/participant", json={}).status_code == 401

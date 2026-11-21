import json

import httpx

from ai.stt.transcript_client import SessionTranscribed, Transcript, TranscriptClient

LINE = Transcript(session_id=12, speaker_id=3, text="안녕하세요", start_ms=1000, end_ms=2500)


def make_client(handler):
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://backend")
    return TranscriptClient(http=http, internal_key="secret", retry_delays=[0])


async def send_all(client, *lines):
    client.start()
    for line in lines:
        client.enqueue(line)
    await client.drain()
    await client.stop()


async def test_posts_camel_case_json_with_internal_key():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(201, json={"transcriptId": 1})

    await send_all(make_client(handler), LINE)

    assert seen[0].url.path == "/internal/transcripts"
    assert seen[0].headers["x-internal-key"] == "secret"
    assert json.loads(seen[0].content) == {
        "sessionId": 12, "speakerId": 3, "text": "안녕하세요", "startMs": 1000, "endMs": 2500,
    }


async def test_retries_until_backend_comes_back():
    statuses = [500, 500, 201]
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(statuses[len(calls) - 1])

    await send_all(make_client(handler), LINE)
    assert len(calls) == 3


async def test_retries_on_connection_error():
    calls = []

    def handler(request):
        calls.append(request)
        if len(calls) == 1:
            raise httpx.ConnectError("backend down")
        return httpx.Response(201)

    await send_all(make_client(handler), LINE)
    assert len(calls) == 2


async def test_drops_rejected_line_and_keeps_going():
    texts = []

    def handler(request):
        body = json.loads(request.content)
        texts.append(body["text"])
        return httpx.Response(400 if body["text"] == "bad" else 201)

    bad = Transcript(session_id=12, speaker_id=3, text="bad", start_ms=0, end_ms=1)
    await send_all(make_client(handler), bad, LINE)
    assert texts == ["bad", "안녕하세요"]


async def test_complete_notice_is_sent_after_the_lines_before_it():
    paths = []

    def handler(request):
        paths.append(request.url.path)
        return httpx.Response(201)

    client = make_client(handler)
    client.start()
    client.enqueue(LINE)
    await client.complete(12)
    await client.drain()
    await client.stop()
    assert paths == ["/internal/transcripts", "/internal/transcripts/complete"]


def test_complete_notice_body():
    assert SessionTranscribed(12).to_json() == {"sessionId": 12}

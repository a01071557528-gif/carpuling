"""백엔드(stt-bridge.service.ts)가 부르는 STT 스트림 API

운행 시작 · 마이크 켬 → POST   /v1/stt/streams            "이 사람 목소리 받을 포트 열어 줘"
하차 · 마이크 끔     → DELETE /v1/stt/streams/{streamId} "그 포트 닫아도 돼"
"""

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from ai.auth import verify_internal_key
from ai.schemas import OpenSttStreamRequest, OpenSttStreamResponse
from ai.stt.rtp import PortsExhausted

router = APIRouter(prefix="/v1/stt/streams", tags=["stt"], dependencies=[Depends(verify_internal_key)])


def get_streams(request: Request):
    return request.app.state.streams


@router.post("", status_code=201, response_model=OpenSttStreamResponse)
async def open_stream(body: OpenSttStreamRequest, streams=Depends(get_streams)):
    try:
        opened = await streams.open(body)
    except PortsExhausted as err:
        raise HTTPException(status_code=503, detail=str(err))
    return OpenSttStreamResponse(stream_id=opened.stream_id, ip=opened.ip, port=opened.port)


@router.delete("/{stream_id}", status_code=204)
async def close_stream(stream_id: str, streams=Depends(get_streams)):
    if not await streams.close(stream_id):
        raise HTTPException(status_code=404, detail="없는 스트림입니다.")
    return Response(status_code=204)

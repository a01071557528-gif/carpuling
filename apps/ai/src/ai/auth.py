from fastapi import Header, HTTPException

from ai.config import settings


def verify_internal_key(x_internal_key: str | None = Header(default=None)) -> None:
    """백엔드만 부를 수 있게 x-internal-key 헤더를 검사한다 (백엔드 InternalApiKeyGuard 와 같은 규칙)."""
    if x_internal_key != settings.internal_api_key:
        raise HTTPException(status_code=401, detail="내부 API 키가 올바르지 않습니다.")

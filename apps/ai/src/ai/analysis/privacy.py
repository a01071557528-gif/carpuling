"""PrivacyGuard: 외부 판정기(Jev)로 보내기 전에 대화록의 개인정보를 가린다.

지금은 규칙(정규식)으로 형식이 정해진 정보만 가린다: 주민번호 · 전화번호 · 이메일 · 계좌번호처럼 보이는 숫자.
사람 이름 · 회사 이름은 형식이 없어 아직 못 가린다 (한국어 개체명 인식 모델이 필요 — 다음 단계).
"""

import re

PATTERNS: tuple[tuple[re.Pattern, str], ...] = (
    (re.compile(r"\d{6}\s*-\s*[1-4]\d{6}"), "[주민번호]"),
    (re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+"), "[이메일]"),
    (re.compile(r"(01[016789]|0\d{1,2})[\s-]?\d{3,4}[\s-]?\d{4}"), "[연락처]"),
    (re.compile(r"\d{2,6}-\d{2,6}-\d{2,6}(-\d{1,6})?"), "[계좌번호]"),
)


def mask(text: str) -> str:
    for pattern, token in PATTERNS:
        text = pattern.sub(token, text)
    return text

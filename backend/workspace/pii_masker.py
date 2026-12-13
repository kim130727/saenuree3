from __future__ import annotations

import re
from typing import Any

# 민감정보(개인 연락처, 주민번호, 이메일, 계좌/카드 숫자열) 마스킹 패턴
_PHONE_RE = re.compile(r"\b(01[016789]|02|0[3-9][0-9])[-.\s]?\d{3,4}[-.\s]?\d{4}\b")
_RRN_RE = re.compile(r"\b\d{6}[-.\s]?[1-4]\d{6}\b")
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

SENSITIVE_FIELD_KEYS = {
    "phone",
    "mobile",
    "tel",
    "email",
    "address",
    "rrn",
    "resident_number",
    "bank_account",
    "counseling_note",
    "prayer_request",
    "pastoral_note",
}


def mask_pii_text(text: str) -> str:
    if not text:
        return text
    masked = _RRN_RE.sub("[주민번호 마스킹]", text)
    masked = _PHONE_RE.sub("[연락처 마스킹]", masked)
    masked = _EMAIL_RE.sub("[이메일 마스킹]", masked)
    return masked


def sanitize_payload_for_ai(data: Any) -> Any:
    """
    외부 AI/MCP 전송 전 상담·기도·연락처·개인정보 필드를 제거하거나 마스킹한다.
    """
    if isinstance(data, str):
        return mask_pii_text(data)
    if isinstance(data, list):
        return [sanitize_payload_for_ai(item) for item in data]
    if isinstance(data, dict):
        result: dict[str, Any] = {}
        for key, value in data.items():
            if str(key).lower() in SENSITIVE_FIELD_KEYS:
                result[key] = "[민감정보 제외]"
            else:
                result[key] = sanitize_payload_for_ai(value)
        return result
    return data

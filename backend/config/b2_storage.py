"""Backblaze B2 (S3-compatible) configuration helper.

Reads credentials from environment variables first, falling back to the
repository root `.env` file (matching `config/database.py`). Secrets are never
exposed in repr or error messages.
"""
from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from django.conf import settings
from dotenv import dotenv_values

_REQUIRED_KEYS = (
    "B2_ENDPOINT_URL",
    "B2_CONTENT_BUCKET",
    "B2_CONTENT_KEY_ID",
    "B2_CONTENT_APPLICATION_KEY",
)


@dataclass(frozen=True)
class B2Config:
    endpoint_url: str
    region: str
    bucket: str
    key_id: str
    application_key: str

    def __repr__(self) -> str:
        return (
            f"B2Config(endpoint_url={self.endpoint_url!r}, "
            f"region={self.region!r}, bucket={self.bucket!r})"
        )


def _normalize_endpoint(raw: str) -> str:
    cleaned = raw.strip().rstrip("/")
    if not cleaned:
        return ""
    if not cleaned.startswith(("https://", "http://")):
        return f"https://{cleaned}"
    return cleaned


def b2_config(base_dir: Path, env: Mapping[str, str] | None = None) -> B2Config | None:
    """Resolve Backblaze B2 config from `env` with fallback to root `.env`."""
    source = os.environ if env is None else env
    flag = (source.get("B2_STORAGE_ENABLED") or "").strip().lower()
    if flag in {"0", "false", "no", "off"}:
        return None

    root_file = base_dir.parent / ".env"
    file_vals: Mapping[str, str | None] = {}
    if root_file.is_file():
        file_vals = dotenv_values(root_file, interpolate=False)

    def _get(name: str) -> str:
        val = source.get(name)
        if val is None:
            val = file_vals.get(name) or ""
        return str(val).strip()

    if (_get("B2_STORAGE_ENABLED") or "").lower() in {"0", "false", "no", "off"}:
        return None

    if not all(_get(k) for k in _REQUIRED_KEYS):
        return None

    return B2Config(
        endpoint_url=_normalize_endpoint(_get("B2_ENDPOINT_URL")),
        region=_get("B2_REGION") or "us-west-004",
        bucket=_get("B2_CONTENT_BUCKET"),
        key_id=_get("B2_CONTENT_KEY_ID"),
        application_key=_get("B2_CONTENT_APPLICATION_KEY"),
    )


def get_active_b2_config() -> B2Config | None:
    if not getattr(settings, "B2_STORAGE_ENABLED", False):
        return None
    cfg = getattr(settings, "B2_CONFIG", None)
    if isinstance(cfg, B2Config):
        return cfg
    return None


def is_b2_enabled() -> bool:
    return get_active_b2_config() is not None


def get_b2_client(cfg: B2Config | None = None) -> Any:
    import boto3
    from botocore.config import Config

    active = cfg or get_active_b2_config()
    if active is None:
        raise RuntimeError("Backblaze B2 저장소가 설정되지 않았습니다.")

    client_config = Config(
        signature_version="s3v4",
        request_checksum_calculation="when_required",
        response_checksum_validation="when_required",
    )
    return boto3.client(
        "s3",
        endpoint_url=active.endpoint_url,
        region_name=active.region,
        aws_access_key_id=active.key_id,
        aws_secret_access_key=active.application_key,
        config=client_config,
    )

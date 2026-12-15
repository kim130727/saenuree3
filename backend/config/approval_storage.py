"""Unified Django default storage supporting Backblaze B2, Worker PostgreSQL attachments, and local fallback."""
from __future__ import annotations

import mimetypes
import os
import re

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.db import connection

from config.b2_storage import get_active_b2_config, get_b2_client, is_b2_enabled


def _is_not_found(exc: Exception) -> bool:
    resp = getattr(exc, "response", None)
    if not isinstance(resp, dict):
        return False
    code = str(resp.get("Error", {}).get("Code", ""))
    status = resp.get("ResponseMetadata", {}).get("HTTPStatusCode")
    return code in {"NoSuchKey", "404", "NotFound"} or status == 404


class ApprovalStorage(FileSystemStorage):
    """Stores new uploads in Backblaze B2 when configured, while preserving Worker PG and local files."""

    def _b2_key(self, name: str) -> str:
        return name.replace("\\", "/").lstrip("/")

    def _save(self, name, content):
        if not is_b2_enabled():
            return super()._save(name, content)

        cfg = get_active_b2_config()
        client = get_b2_client(cfg)
        key = self._b2_key(name)
        if hasattr(content, "seek"):
            content.seek(0)
        data = content.read()
        if isinstance(data, str):
            data = data.encode("utf-8")
        content_type = (
            getattr(content, "content_type", None)
            or mimetypes.guess_type(key)[0]
            or "application/octet-stream"
        )
        client.put_object(
            Bucket=cfg.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        return key

    def _open(self, name, mode="rb"):
        match = re.fullmatch(r"ea/([a-f0-9-]{36})/[^/]+", name)
        if match and connection.vendor == "postgresql":
            if mode != "rb":
                raise ValueError("Worker attachment is read only.")
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT u.filename, u.bytes, COALESCE(string_agg(p.payload, ''::bytea ORDER BY p.part), ''::bytea)
                    FROM ea.uploads u LEFT JOIN ea.parts p ON p.upload=u.id
                    WHERE u.id=%s AND u.attachment IS NOT NULL GROUP BY u.id
                    """,
                    [match[1]],
                )
                row = cursor.fetchone()
            if not row or len(row[2]) != row[1]:
                raise FileNotFoundError(name)
            return ContentFile(bytes(row[2]), name=row[0])

        if is_b2_enabled():
            if mode != "rb":
                raise ValueError("Backblaze B2 storage only supports binary read mode.")
            cfg = get_active_b2_config()
            client = get_b2_client(cfg)
            key = self._b2_key(name)
            try:
                resp = client.get_object(Bucket=cfg.bucket, Key=key)
                data = resp["Body"].read()
                return ContentFile(data, name=os.path.basename(key))
            except Exception as exc:
                if not _is_not_found(exc):
                    raise
                # Fall back to local disk for pre-existing files uploaded before B2 was enabled.

        return super()._open(name, mode)

    def exists(self, name):
        if is_b2_enabled():
            cfg = get_active_b2_config()
            client = get_b2_client(cfg)
            try:
                client.head_object(Bucket=cfg.bucket, Key=self._b2_key(name))
                return True
            except Exception as exc:
                if not _is_not_found(exc):
                    raise
        return super().exists(name)

    def delete(self, name):
        if is_b2_enabled():
            cfg = get_active_b2_config()
            client = get_b2_client(cfg)
            try:
                client.delete_object(Bucket=cfg.bucket, Key=self._b2_key(name))
            except Exception as exc:
                if not _is_not_found(exc):
                    raise
        if super().exists(name):
            super().delete(name)

    def size(self, name):
        if name.startswith("ea/") and connection.vendor == "postgresql":
            with self._open(name) as file:
                return file.size
        if is_b2_enabled():
            cfg = get_active_b2_config()
            client = get_b2_client(cfg)
            try:
                head = client.head_object(Bucket=cfg.bucket, Key=self._b2_key(name))
                return int(head.get("ContentLength") or 0)
            except Exception as exc:
                if not _is_not_found(exc):
                    raise
        return super().size(name)

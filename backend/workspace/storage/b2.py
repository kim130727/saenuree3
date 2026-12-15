from __future__ import annotations

import hashlib
import mimetypes
import posixpath
import re
import uuid
from datetime import datetime, timezone
from typing import Any

from config.b2_storage import B2Config, get_active_b2_config, get_b2_client

from .base import (
    StorageAdapter,
    StorageConflictError,
    StorageError,
    StorageFileContent,
    StorageFileMetadata,
    StorageNotConfiguredError,
    StorageNotFoundError,
)


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sanitize_segment(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._\-가-힣 ]+", "_", value.strip())
    cleaned = cleaned.replace("..", "_").strip(" .")
    return cleaned or "untitled"


def _is_not_found_error(exc: Exception) -> bool:
    resp = getattr(exc, "response", None)
    if not isinstance(resp, dict):
        return False
    code = str(resp.get("Error", {}).get("Code", ""))
    status = resp.get("ResponseMetadata", {}).get("HTTPStatusCode")
    return code in {"NoSuchKey", "404", "NotFound"} or status == 404


class BackblazeB2StorageAdapter(StorageAdapter):
    """Backblaze B2 (S3-compatible) StorageAdapter for workspace documents."""

    provider_name = "b2"

    def __init__(
        self,
        *,
        config: B2Config | None = None,
        client: Any | None = None,
        prefix: str = "workspace",
    ) -> None:
        self._config = config
        self._client = client
        self.prefix = prefix.strip("/")

    def _resolve_config(self) -> B2Config:
        cfg = self._config or get_active_b2_config()
        if cfg is None:
            raise StorageNotConfiguredError("Backblaze B2 저장소 환경변수가 설정되지 않았습니다.")
        return cfg

    def _get_client(self) -> tuple[Any, str]:
        cfg = self._resolve_config()
        client = self._client or get_b2_client(cfg)
        return client, cfg.bucket

    def _to_key(self, relative_path: str) -> str:
        cleaned = (relative_path or "").replace("\\", "/").strip("/")
        if not cleaned or ".." in cleaned.split("/"):
            raise StorageError("유효하지 않은 파일 경로입니다.")
        return f"{self.prefix}/{cleaned}" if self.prefix else cleaned

    def _from_key(self, key: str) -> str:
        if self.prefix and key.startswith(f"{self.prefix}/"):
            return key[len(self.prefix) + 1 :]
        return key

    def _folder_from_file_id(self, file_id: str) -> str | None:
        parent = posixpath.dirname(file_id)
        return parent or None

    def _build_metadata_from_head(self, file_id: str, head: dict[str, Any]) -> StorageFileMetadata:
        user_meta = head.get("Metadata") or {}
        raw_etag = str(head.get("ETag") or "").strip('"')
        sha256 = str(user_meta.get("sha256") or raw_etag)
        name = posixpath.basename(file_id)
        mime_type = head.get("ContentType") or mimetypes.guess_type(name)[0] or "application/octet-stream"
        size = int(head.get("ContentLength") or 0)
        modified = head.get("LastModified")
        if isinstance(modified, datetime) and modified.tzinfo is None:
            modified = modified.replace(tzinfo=timezone.utc)
        return StorageFileMetadata(
            file_id=file_id,
            name=name,
            mime_type=mime_type,
            size=size,
            etag=sha256,
            sha256=sha256,
            folder_id=self._folder_from_file_id(file_id),
            modified_at=modified,
        )

    def list(self, folder_id: str | None = None) -> list[StorageFileMetadata]:
        client, bucket = self._get_client()
        if folder_id:
            folder_parts = [_sanitize_segment(p) for p in folder_id.replace("\\", "/").split("/") if p]
            list_prefix = self._to_key("/".join(folder_parts)) + "/"
        else:
            list_prefix = f"{self.prefix}/" if self.prefix else ""

        results: list[StorageFileMetadata] = []
        token: str | None = None
        while True:
            kwargs: dict[str, Any] = {"Bucket": bucket, "Prefix": list_prefix}
            if token:
                kwargs["ContinuationToken"] = token
            resp = client.list_objects_v2(**kwargs)
            for obj in resp.get("Contents") or []:
                key = obj["Key"]
                if key.endswith("/"):
                    continue
                file_id = self._from_key(key)
                if folder_id and self._folder_from_file_id(file_id) != "/".join(folder_parts):
                    continue
                raw_etag = str(obj.get("ETag") or "").strip('"')
                name = posixpath.basename(file_id)
                mime_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
                modified = obj.get("LastModified")
                results.append(
                    StorageFileMetadata(
                        file_id=file_id,
                        name=name,
                        mime_type=mime_type,
                        size=int(obj.get("Size") or 0),
                        etag=raw_etag,
                        sha256=raw_etag,
                        folder_id=self._folder_from_file_id(file_id),
                        modified_at=modified,
                    )
                )
            if not resp.get("IsTruncated"):
                break
            token = resp.get("NextContinuationToken")
        return results

    def get(self, file_id: str) -> StorageFileContent:
        client, bucket = self._get_client()
        key = self._to_key(file_id)
        try:
            resp = client.get_object(Bucket=bucket, Key=key)
        except Exception as exc:
            if _is_not_found_error(exc):
                raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}") from exc
            raise StorageError(f"Backblaze B2 파일 읽기 실패: {exc}") from exc

        data = resp["Body"].read()
        digest = _sha256_bytes(data)
        name = posixpath.basename(file_id)
        mime_type = resp.get("ContentType") or mimetypes.guess_type(name)[0] or "application/octet-stream"
        modified = resp.get("LastModified")
        meta = StorageFileMetadata(
            file_id=file_id,
            name=name,
            mime_type=mime_type,
            size=len(data),
            etag=digest,
            sha256=digest,
            folder_id=self._folder_from_file_id(file_id),
            modified_at=modified,
        )
        return StorageFileContent(metadata=meta, content=data)

    def create(
        self,
        *,
        name: str,
        content: bytes,
        mime_type: str = "application/octet-stream",
        folder_id: str | None = None,
    ) -> StorageFileMetadata:
        client, bucket = self._get_client()
        safe_name = _sanitize_segment(name)
        unique_name = f"{uuid.uuid4().hex[:10]}_{safe_name}"
        if folder_id:
            folder_parts = [_sanitize_segment(p) for p in folder_id.replace("\\", "/").split("/") if p]
            rel_path = "/".join([*folder_parts, unique_name]) if folder_parts else unique_name
        else:
            rel_path = unique_name

        key = self._to_key(rel_path)
        digest = _sha256_bytes(content)
        resolved_mime = mime_type or mimetypes.guess_type(safe_name)[0] or "application/octet-stream"
        try:
            client.put_object(
                Bucket=bucket,
                Key=key,
                Body=content,
                ContentType=resolved_mime,
                Metadata={"sha256": digest},
            )
        except Exception as exc:
            raise StorageError(f"Backblaze B2 파일 저장 실패: {exc}") from exc

        return StorageFileMetadata(
            file_id=rel_path,
            name=safe_name,
            mime_type=resolved_mime,
            size=len(content),
            etag=digest,
            sha256=digest,
            folder_id=self._folder_from_file_id(rel_path),
            modified_at=datetime.now(timezone.utc),
        )

    def update(
        self,
        *,
        file_id: str,
        content: bytes,
        expected_etag: str | None = None,
    ) -> StorageFileMetadata:
        client, bucket = self._get_client()
        key = self._to_key(file_id)
        try:
            head = client.head_object(Bucket=bucket, Key=key)
        except Exception as exc:
            if _is_not_found_error(exc):
                raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}") from exc
            raise StorageError(f"Backblaze B2 파일 조회 실패: {exc}") from exc

        current_meta = self._build_metadata_from_head(file_id, head)
        if expected_etag and current_meta.etag != expected_etag:
            raise StorageConflictError("원격 파일이 다른 사용자 또는 세션에 의해 변경되었습니다.")

        digest = _sha256_bytes(content)
        try:
            client.put_object(
                Bucket=bucket,
                Key=key,
                Body=content,
                ContentType=current_meta.mime_type,
                Metadata={"sha256": digest},
            )
        except Exception as exc:
            raise StorageError(f"Backblaze B2 파일 수정 실패: {exc}") from exc

        return StorageFileMetadata(
            file_id=file_id,
            name=current_meta.name,
            mime_type=current_meta.mime_type,
            size=len(content),
            etag=digest,
            sha256=digest,
            folder_id=current_meta.folder_id,
            modified_at=datetime.now(timezone.utc),
        )

    def move(self, *, file_id: str, target_folder_id: str) -> StorageFileMetadata:
        client, bucket = self._get_client()
        src_key = self._to_key(file_id)
        try:
            head = client.head_object(Bucket=bucket, Key=src_key)
        except Exception as exc:
            if _is_not_found_error(exc):
                raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}") from exc
            raise StorageError(f"Backblaze B2 파일 조회 실패: {exc}") from exc

        folder_parts = [_sanitize_segment(p) for p in target_folder_id.replace("\\", "/").split("/") if p]
        base_name = posixpath.basename(file_id)
        dst_rel = "/".join([*folder_parts, base_name]) if folder_parts else base_name
        dst_key = self._to_key(dst_rel)
        if dst_key != src_key:
            client.copy_object(
                Bucket=bucket,
                CopySource={"Bucket": bucket, "Key": src_key},
                Key=dst_key,
            )
            client.delete_object(Bucket=bucket, Key=src_key)
        return self._build_metadata_from_head(dst_rel, head)

    def download(self, file_id: str) -> bytes:
        return self.get(file_id).content

    def delete(self, file_id: str) -> bool:
        client, bucket = self._get_client()
        key = self._to_key(file_id)
        try:
            client.head_object(Bucket=bucket, Key=key)
        except Exception as exc:
            if _is_not_found_error(exc):
                return False
            raise StorageError(f"Backblaze B2 파일 삭제 확인 실패: {exc}") from exc
        client.delete_object(Bucket=bucket, Key=key)
        return True

    def get_metadata(self, file_id: str) -> StorageFileMetadata:
        client, bucket = self._get_client()
        key = self._to_key(file_id)
        try:
            head = client.head_object(Bucket=bucket, Key=key)
        except Exception as exc:
            if _is_not_found_error(exc):
                raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}") from exc
            raise StorageError(f"Backblaze B2 메타데이터 조회 실패: {exc}") from exc
        return self._build_metadata_from_head(file_id, head)

    def get_version(self, file_id: str) -> str:
        return self.get_metadata(file_id).etag

from __future__ import annotations

import hashlib
import mimetypes
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from django.conf import settings

from .base import (
    StorageAdapter,
    StorageConflictError,
    StorageError,
    StorageFileContent,
    StorageFileMetadata,
    StorageNotFoundError,
)


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sanitize_segment(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._\-가-힣 ]+", "_", value.strip())
    cleaned = cleaned.replace("..", "_").strip(" .")
    return cleaned or "untitled"


class LocalStorageAdapter(StorageAdapter):
    """개발 및 테스트용 로컬 파일시스템 StorageAdapter (경로 순회 차단 + SHA-256 ETag 충돌 감지)"""

    provider_name = "local"

    def __init__(self, root_dir: Path | None = None) -> None:
        base = root_dir or (Path(settings.MEDIA_ROOT) / "workspace_storage")
        self.root_dir = base.resolve()
        self.root_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_safe(self, relative_path: str) -> Path:
        if not relative_path or relative_path.startswith(("/", "\\")):
            raise StorageError("유효하지 않은 파일 경로입니다.")
        candidate = (self.root_dir / relative_path).resolve()
        try:
            candidate.relative_to(self.root_dir)
        except ValueError as exc:
            raise StorageError("허용되지 않은 경로 접근입니다.") from exc
        return candidate

    def _build_metadata(self, path: Path) -> StorageFileMetadata:
        data = path.read_bytes()
        digest = _sha256_bytes(data)
        rel = path.relative_to(self.root_dir).as_posix()
        parent_rel = path.parent.relative_to(self.root_dir).as_posix()
        folder_id = None if parent_rel == "." else parent_rel
        mime, _ = mimetypes.guess_type(path.name)
        mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
        return StorageFileMetadata(
            file_id=rel,
            name=path.name,
            mime_type=mime or "application/octet-stream",
            size=len(data),
            etag=digest,
            sha256=digest,
            folder_id=folder_id,
            modified_at=mtime,
        )

    def list(self, folder_id: str | None = None) -> list[StorageFileMetadata]:
        target_dir = self._resolve_safe(folder_id) if folder_id else self.root_dir
        if not target_dir.exists():
            return []
        results: list[StorageFileMetadata] = []
        for item in sorted(target_dir.iterdir()):
            if item.is_file():
                results.append(self._build_metadata(item))
        return results

    def get(self, file_id: str) -> StorageFileContent:
        path = self._resolve_safe(file_id)
        if not path.is_file():
            raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}")
        content = path.read_bytes()
        return StorageFileContent(metadata=self._build_metadata(path), content=content)

    def create(
        self,
        *,
        name: str,
        content: bytes,
        mime_type: str = "application/octet-stream",
        folder_id: str | None = None,
    ) -> StorageFileMetadata:
        safe_name = _sanitize_segment(name)
        unique_name = f"{uuid.uuid4().hex[:10]}_{safe_name}"
        if folder_id:
            folder_parts = [_sanitize_segment(p) for p in folder_id.replace("\\", "/").split("/") if p]
            target_dir = self._resolve_safe("/".join(folder_parts)) if folder_parts else self.root_dir
        else:
            target_dir = self.root_dir
        target_dir.mkdir(parents=True, exist_ok=True)
        path = self._resolve_safe((target_dir / unique_name).relative_to(self.root_dir).as_posix())
        path.write_bytes(content)
        meta = self._build_metadata(path)
        return StorageFileMetadata(
            file_id=meta.file_id,
            name=safe_name,
            mime_type=mime_type or meta.mime_type,
            size=meta.size,
            etag=meta.etag,
            sha256=meta.sha256,
            folder_id=meta.folder_id,
            modified_at=meta.modified_at,
        )

    def update(
        self,
        *,
        file_id: str,
        content: bytes,
        expected_etag: str | None = None,
    ) -> StorageFileMetadata:
        path = self._resolve_safe(file_id)
        if not path.is_file():
            raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}")
        current_etag = _sha256_bytes(path.read_bytes())
        if expected_etag and current_etag != expected_etag:
            raise StorageConflictError("원격 파일이 다른 사용자 또는 세션에 의해 변경되었습니다.")
        path.write_bytes(content)
        return self._build_metadata(path)

    def move(self, *, file_id: str, target_folder_id: str) -> StorageFileMetadata:
        src = self._resolve_safe(file_id)
        if not src.is_file():
            raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}")
        folder_parts = [_sanitize_segment(p) for p in target_folder_id.replace("\\", "/").split("/") if p]
        target_dir = self._resolve_safe("/".join(folder_parts)) if folder_parts else self.root_dir
        target_dir.mkdir(parents=True, exist_ok=True)
        dst = self._resolve_safe((target_dir / src.name).relative_to(self.root_dir).as_posix())
        src.replace(dst)
        return self._build_metadata(dst)

    def download(self, file_id: str) -> bytes:
        return self.get(file_id).content

    def delete(self, file_id: str) -> bool:
        path = self._resolve_safe(file_id)
        if not path.is_file():
            return False
        path.unlink()
        return True

    def get_metadata(self, file_id: str) -> StorageFileMetadata:
        path = self._resolve_safe(file_id)
        if not path.is_file():
            raise StorageNotFoundError(f"파일을 찾을 수 없습니다: {file_id}")
        return self._build_metadata(path)

    def get_version(self, file_id: str) -> str:
        return self.get_metadata(file_id).etag

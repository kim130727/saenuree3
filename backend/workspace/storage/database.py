import hashlib
import uuid

from django.db import transaction

from .base import (
    StorageAdapter, StorageConflictError, StorageFileContent,
    StorageFileMetadata, StorageNotFoundError,
)
from ..models import WorkspaceFile


def metadata(row):
    return StorageFileMetadata(
        file_id=row.key, name=row.name, mime_type=row.mime_type, size=row.size,
        etag=row.digest, sha256=row.digest, folder_id=row.folder or None, modified_at=row.modified,
    )


class DatabaseStorageAdapter(StorageAdapter):
    provider_name = "database"

    def _find(self, file_id, *, lock=False, content=False):
        rows = WorkspaceFile.objects.all()
        if lock:
            rows = rows.select_for_update()
        if not content:
            rows = rows.defer("content")
        try:
            return rows.get(pk=file_id)
        except WorkspaceFile.DoesNotExist as exc:
            raise StorageNotFoundError("문서 원본을 찾을 수 없습니다.") from exc

    def list(self, folder_id=None):
        rows = WorkspaceFile.objects.filter(folder=folder_id or "").defer("content").order_by("name")
        return [metadata(row) for row in rows]

    def get(self, file_id):
        row = self._find(file_id, content=True)
        return StorageFileContent(metadata(row), bytes(row.content))

    def create(self, *, name, content, mime_type="application/octet-stream", folder_id=None):
        return metadata(WorkspaceFile.objects.create(
            key=uuid.uuid4().hex, name=name, folder=folder_id or "", mime_type=mime_type,
            content=content, size=len(content), digest=hashlib.sha256(content).hexdigest(),
        ))

    @transaction.atomic
    def update(self, *, file_id, content, expected_etag=None):
        row = self._find(file_id, lock=True)
        if expected_etag and expected_etag != row.digest:
            raise StorageConflictError("다른 사용자가 문서를 변경했습니다.")
        row.content = content
        row.digest = hashlib.sha256(content).hexdigest()
        row.size = len(content)
        row.save(update_fields=["content", "digest", "size", "modified"])
        return metadata(row)

    @transaction.atomic
    def move(self, *, file_id, target_folder_id):
        row = self._find(file_id, lock=True)
        row.folder = target_folder_id
        row.save(update_fields=["folder", "modified"])
        return metadata(row)

    def download(self, file_id):
        return self.get(file_id).content

    def delete(self, file_id):
        count, _ = WorkspaceFile.objects.filter(pk=file_id).delete()
        return bool(count)

    def get_metadata(self, file_id):
        return metadata(self._find(file_id))

    def get_version(self, file_id):
        return self._find(file_id).digest

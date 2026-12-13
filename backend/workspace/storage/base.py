from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime


class StorageError(Exception):
    """저장소 공통 예외"""


class StorageNotFoundError(StorageError):
    """파일 또는 폴더를 찾을 수 없음"""


class StorageConflictError(StorageError):
    """원격 파일 ETag/버전 충돌 감지"""


class StorageNotConfiguredError(StorageError):
    """저장소 OAuth 또는 설정이 완료되지 않음"""


@dataclass(frozen=True)
class StorageFileMetadata:
    file_id: str
    name: str
    mime_type: str
    size: int
    etag: str
    sha256: str
    folder_id: str | None = None
    modified_at: datetime | None = None


@dataclass(frozen=True)
class StorageFileContent:
    metadata: StorageFileMetadata
    content: bytes


class StorageAdapter(ABC):
    provider_name: str = ""

    @abstractmethod
    def list(self, folder_id: str | None = None) -> list[StorageFileMetadata]:
        raise NotImplementedError

    @abstractmethod
    def get(self, file_id: str) -> StorageFileContent:
        raise NotImplementedError

    @abstractmethod
    def create(
        self,
        *,
        name: str,
        content: bytes,
        mime_type: str = "application/octet-stream",
        folder_id: str | None = None,
    ) -> StorageFileMetadata:
        raise NotImplementedError

    @abstractmethod
    def update(
        self,
        *,
        file_id: str,
        content: bytes,
        expected_etag: str | None = None,
    ) -> StorageFileMetadata:
        raise NotImplementedError

    @abstractmethod
    def move(self, *, file_id: str, target_folder_id: str) -> StorageFileMetadata:
        raise NotImplementedError

    @abstractmethod
    def download(self, file_id: str) -> bytes:
        raise NotImplementedError

    @abstractmethod
    def delete(self, file_id: str) -> bool:
        raise NotImplementedError

    @abstractmethod
    def get_metadata(self, file_id: str) -> StorageFileMetadata:
        raise NotImplementedError

    @abstractmethod
    def get_version(self, file_id: str) -> str:
        raise NotImplementedError

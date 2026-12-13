from __future__ import annotations

import os

from .base import (
    StorageAdapter,
    StorageFileContent,
    StorageFileMetadata,
    StorageNotConfiguredError,
)


class GoogleDriveAdapter(StorageAdapter):
    """
    Google Drive v3 StorageAdapter 골격.
    - 최소 권한 스코프(drive.file) 원칙 준수
    - GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET 설정 및 사용자 OAuth 완료 후 활성화
    """

    provider_name = "google_drive"
    default_scope = "https://www.googleapis.com/auth/drive.file"

    def __init__(self, access_token: str | None = None) -> None:
        self.access_token = access_token

    @classmethod
    def is_oauth_configured(cls) -> bool:
        return bool(os.getenv("GOOGLE_OAUTH_CLIENT_ID") and os.getenv("GOOGLE_OAUTH_CLIENT_SECRET"))

    def _require_ready(self) -> None:
        if not self.is_oauth_configured():
            raise StorageNotConfiguredError(
                "Google Drive OAuth 환경변수(GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET)가 설정되지 않았습니다."
            )
        if not self.access_token:
            raise StorageNotConfiguredError("사용자의 Google Drive 계정 연결이 필요합니다.")

    def list(self, folder_id: str | None = None) -> list[StorageFileMetadata]:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 list 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def get(self, file_id: str) -> StorageFileContent:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 get 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def create(
        self,
        *,
        name: str,
        content: bytes,
        mime_type: str = "application/octet-stream",
        folder_id: str | None = None,
    ) -> StorageFileMetadata:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 create 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def update(
        self,
        *,
        file_id: str,
        content: bytes,
        expected_etag: str | None = None,
    ) -> StorageFileMetadata:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 update 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def move(self, *, file_id: str, target_folder_id: str) -> StorageFileMetadata:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 move 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def download(self, file_id: str) -> bytes:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 download 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def delete(self, file_id: str) -> bool:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 delete 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def get_metadata(self, file_id: str) -> StorageFileMetadata:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 get_metadata 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

    def get_version(self, file_id: str) -> str:
        self._require_ready()
        raise NotImplementedError("Google Drive API v3 get_version 연동은 OAuth 자격증명 연결 후 활성화됩니다.")

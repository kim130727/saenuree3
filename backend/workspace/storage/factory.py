from .b2 import BackblazeB2StorageAdapter
from .database import DatabaseStorageAdapter
from .base import StorageAdapter, StorageError
from .google_drive import GoogleDriveAdapter
from .local import LocalStorageAdapter


def get_storage_adapter(provider: str, *, access_token: str | None = None) -> StorageAdapter:
    if provider == BackblazeB2StorageAdapter.provider_name:
        return BackblazeB2StorageAdapter()
    if provider == DatabaseStorageAdapter.provider_name:
        return DatabaseStorageAdapter()
    if provider == LocalStorageAdapter.provider_name:
        return LocalStorageAdapter()
    if provider == GoogleDriveAdapter.provider_name:
        return GoogleDriveAdapter(access_token=access_token)
    raise StorageError(f"지원하지 않는 저장소 유형입니다: {provider}")

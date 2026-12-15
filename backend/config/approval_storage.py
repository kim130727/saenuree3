"""Read Worker attachments without changing existing local files or FileField paths."""
import re

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.db import connection


class ApprovalStorage(FileSystemStorage):
    def _open(self, name, mode="rb"):
        match = re.fullmatch(r"ea/([a-f0-9-]{36})/[^/]+", name)
        if not match or connection.vendor != "postgresql":
            return super()._open(name, mode)
        if mode != "rb":
            raise ValueError("Worker attachment is read only.")
        with connection.cursor() as cursor:
            cursor.execute("""
                SELECT u.filename, u.bytes, COALESCE(string_agg(p.payload, ''::bytea ORDER BY p.part), ''::bytea)
                FROM ea.uploads u LEFT JOIN ea.parts p ON p.upload=u.id
                WHERE u.id=%s AND u.attachment IS NOT NULL GROUP BY u.id
            """, [match[1]])
            row = cursor.fetchone()
        if not row or len(row[2]) != row[1]:
            raise FileNotFoundError(name)
        return ContentFile(bytes(row[2]), name=row[0])

    def size(self, name):
        if name.startswith("ea/") and connection.vendor == "postgresql":
            with self._open(name) as file:
                return file.size
        return super().size(name)

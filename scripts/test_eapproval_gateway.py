"""Run against a migrated, disposable localhost PostgreSQL DB. Never commit test fixtures."""
import base64
import hashlib
import os
from pathlib import Path
import sys
import uuid
from urllib.parse import urlparse

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
if urlparse(os.environ.get("DATABASE_URL", "")).hostname not in ("localhost", "127.0.0.1"):
    raise RuntimeError("Requires a local test database.")

os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.local"
import django
django.setup()
from django.contrib.auth import get_user_model
from django.db import connection, transaction, DatabaseError
from approvals.models import Attachment
from approvals.permissions import is_chair
from approvals.selectors import inbox_pending
import json


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


with transaction.atomic(), connection.cursor() as cursor:
    cursor.execute("SELECT to_regrole('ea_gateway'),to_regnamespace('ea')")
    role, schema = cursor.fetchone()
    if not role:
        cursor.execute("CREATE ROLE ea_gateway")
    for file in sorted((root / "frontend/worker/ea").glob("*.sql")):
        if schema and file.name.startswith("01"):
            continue
        cursor.execute(file.read_text(encoding="utf-8"))

    def call(token, op, **payload):
        cursor.execute("SET LOCAL ROLE ea_gateway")
        cursor.execute("SELECT ea.run(%s,%s,%s::jsonb,%s)", [digest(token), op, json.dumps(payload), digest(token)])
        value = cursor.fetchone()[0]
        cursor.execute("RESET ROLE")
        if isinstance(value, str):
            value = json.loads(value)
        return value

    def forbidden(*args, **kwargs):
        try:
            with transaction.atomic():
                result = call(*args, **kwargs)
                assert result.get("status") in (403, 404, 409), result
        except DatabaseError as exc:
            assert exc.__cause__.sqlstate in ("42501", "P0002", "P1001"), exc

    password = str(uuid.uuid4())
    for name in ["writer", "chair", "reader", "other", "consult"]:
        result = call(name, "signup", username=name, full_name=name, email="", hash=digest(password))
        assert result.get("id"), result
    User = get_user_model()
    writer = User.objects.get(username="writer")
    assert writer.check_password(password)
    writer.is_staff = True
    writer.save()
    chair = User.objects.get(username="chair")
    reader = User.objects.get(username="reader")
    consult = User.objects.get(username="consult")
    assert call("bad", "login", username="writer", hash=digest("wrong"))["status"] == 401
    assert call("good", "login", username="writer", hash=digest(password))["id"] == writer.id
    assert call("writer", "me")["staff"]
    forbidden("other", "group", id=chair.id, appoint=True)
    assert call("writer", "group", id=chair.id, appoint=True)["ok"]
    assert is_chair(chair)
    for user in [reader, consult]:
        assert call("chair", "group", id=user.id, appoint=True)["ok"]
    assert len(call("writer", "members")) >= 3
    data = b"demo"
    file = call("writer", "upload", name="sample.txt", size=len(data))["id"]
    call("writer", "part", upload=file, part=0, payload=base64.b64encode(data).decode())
    draft = dict(request_id=str(uuid.uuid4()), title="test", content="demo", CONSULT=[consult.id],
                 APPROVE=[chair.id], RECEIVE=[reader.id], uploads=[file], remove=[])
    forbidden("writer", "submit", **{**draft, "APPROVE": [writer.id]})
    doc = call("writer", "submit", **draft)["id"]
    assert call("writer", "submit", **draft)["id"] == doc
    assert inbox_pending(consult).filter(id=doc).exists()
    att = Attachment.objects.get(document_id=doc)
    assert att.file.read() == data
    assert base64.b64decode(call("chair", "download", id=att.id, part=0)["payload"]) == data
    forbidden("other", "download", id=att.id, part=0)
    forbidden("other", "detail", id=doc)
    assert call("other", "list") == []
    forbidden("chair", "approve", id=doc, rev=1)
    call("consult", "approve", id=doc, rev=1)
    assert inbox_pending(chair).filter(id=doc).exists()
    call("chair", "reject", id=doc, rev=2, comment="fix")
    forbidden("chair", "withdraw", id=doc, rev=3)
    call("writer", "withdraw", id=doc, rev=3)
    draft.update(id=doc, rev=4, request_id=str(uuid.uuid4()), CONSULT=[], remove=[att.id], uploads=[])
    call("writer", "draft", **draft)
    assert not Attachment.objects.filter(pk=att.id).exists()
    draft.update(rev=5, request_id=str(uuid.uuid4()), remove=[])
    call("writer", "submit", **draft)
    forbidden("chair", "approve", id=doc, rev=2)
    call("chair", "approve", id=doc, rev=6)
    detail = call("reader", "detail", id=doc)
    assert detail["status"] == "COMPLETED" and detail["lines"][-1]["decision"] == "READ"
    assert len(detail["history"]) == 7
    assert call("writer", "group", id=chair.id, appoint=False)["ok"]
    assert not is_chair(chair)
    assert not call("chair","me")["chair"]
    assert call("writer","logout")["ok"]
    assert call("writer","me")["status"] == 401
    transaction.set_rollback(True)
    print("PASS: Django/Worker auth, CHAIR, permission, order, replay, attachments, history, redraft and read")

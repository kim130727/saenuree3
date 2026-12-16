from __future__ import annotations

import csv
import hashlib
import io
import zipfile
from datetime import date
from xml.etree import ElementTree as ET

from django.db import transaction
from django.utils import timezone

from workspace.models import Church, Department
from workspace.services import get_or_create_default_church, record_audit

from .models import (
    ChurchGroup,
    GroupMembership,
    Household,
    HouseholdMembership,
    Member,
    MemberDepartment,
    MemberImportBatch,
    MemberImportRow,
    MembershipHistory,
)

MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_XLSX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024  # 20 MB

_HEADER_ALIASES = {
    "교적번호": "member_no",
    "번호": "member_no",
    "member_no": "member_no",
    "성명": "name",
    "이름": "name",
    "name": "name",
    "연락처": "phone",
    "전화번호": "phone",
    "휴대폰": "phone",
    "phone": "phone",
    "이메일": "email",
    "email": "email",
    "직분": "position",
    "position": "position",
    "상태": "status",
    "status": "status",
    "주소": "address",
    "address": "address",
    "성별": "gender",
    "gender": "gender",
    "생년월일": "birth_date",
    "birth_date": "birth_date",
    "등록일": "registered_at",
    "registered_at": "registered_at",
    "아동": "is_minor",
    "미성년": "is_minor",
    "is_minor": "is_minor",
}

_STATUS_MAP = {
    "재적": Member.Status.ACTIVE,
    "ACTIVE": Member.Status.ACTIVE,
    "새가족": Member.Status.NEWCOMER,
    "NEWCOMER": Member.Status.NEWCOMER,
    "휴면": Member.Status.DORMANT,
    "DORMANT": Member.Status.DORMANT,
    "이명": Member.Status.TRANSFERRED,
    "TRANSFERRED": Member.Status.TRANSFERRED,
    "소천": Member.Status.DECEASED,
    "DECEASED": Member.Status.DECEASED,
    "탈퇴": Member.Status.WITHDRAWN,
    "WITHDRAWN": Member.Status.WITHDRAWN,
}


def _next_member_no(church: Church) -> str:
    prefix = f"M{timezone.localdate().year}-"
    count = Member.objects.filter(church=church).count() + 1
    candidate = f"{prefix}{count:04d}"
    while Member.objects.filter(church=church, member_no=candidate).exists():
        count += 1
        candidate = f"{prefix}{count:04d}"
    return candidate


def _parse_iso_date(raw: str | None) -> date | None:
    text = (raw or "").strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10].replace(".", "-").replace("/", "-"))
    except ValueError:
        return None


def _parse_xlsx_rows(raw_bytes: bytes) -> list[list[str]]:
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        total_size = sum(info.file_size for info in zf.infolist())
        if total_size > MAX_XLSX_UNCOMPRESSED_BYTES:
            raise ValueError("압축 해제된 엑셀 크기가 허용 한도를 초과했습니다.")

        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall(".//{http://schemas.openxmlformats.org/spreadsheetml/2006/main}si"):
                texts = [
                    t.text or ""
                    for t in si.findall(".//{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                ]
                shared_strings.append("".join(texts))

        sheet_names = sorted(
            name for name in zf.namelist() if name.startswith("xl/worksheets/sheet") and name.endswith(".xml")
        )
        if not sheet_names:
            raise ValueError("엑셀 워크시트를 찾을 수 없습니다.")

        ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        sheet_root = ET.fromstring(zf.read(sheet_names[0]))
        rows: list[list[str]] = []
        for row_el in sheet_root.findall(f".//{ns}sheetData/{ns}row"):
            row_vals: list[str] = []
            for cell in row_el.findall(f"{ns}c"):
                cell_type = cell.attrib.get("t", "")
                val_el = cell.find(f"{ns}v")
                inline_el = cell.find(f"{ns}is")
                if cell_type == "s" and val_el is not None and (val_el.text or "").isdigit():
                    idx = int(val_el.text)
                    row_vals.append(shared_strings[idx] if idx < len(shared_strings) else "")
                elif cell_type == "inlineStr" and inline_el is not None:
                    row_vals.append("".join(t.text or "" for t in inline_el.findall(f".//{ns}t")))
                elif val_el is not None and val_el.text is not None:
                    row_vals.append(val_el.text)
                else:
                    row_vals.append("")
            rows.append(row_vals)
        return rows


def _parse_table_bytes(filename: str, raw_bytes: bytes) -> list[dict[str, str]]:
    if len(raw_bytes) > MAX_IMPORT_FILE_BYTES:
        raise ValueError("업로드 파일은 최대 5MB까지 허용됩니다.")
    lower = filename.lower()
    if lower.endswith(".xlsx"):
        matrix = _parse_xlsx_rows(raw_bytes)
    elif lower.endswith(".csv"):
        try:
            decoded = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            decoded = raw_bytes.decode("cp949", errors="replace")
        matrix = list(csv.reader(io.StringIO(decoded)))
    else:
        raise ValueError("CSV 또는 XLSX 파일만 가져올 수 있습니다.")

    if not matrix:
        return []
    raw_headers = [h.strip() for h in matrix[0]]
    mapped_headers = [_HEADER_ALIASES.get(h, _HEADER_ALIASES.get(h.lower(), h)) for h in raw_headers]
    records: list[dict[str, str]] = []
    for row in matrix[1:]:
        if not any((cell or "").strip() for cell in row):
            continue
        item = {}
        for idx, key in enumerate(mapped_headers):
            if not key:
                continue
            item[key] = (row[idx] if idx < len(row) else "").strip()
        records.append(item)
    return records


@transaction.atomic
def create_member(*, actor, data: dict, church: Church | None = None, request=None) -> Member:
    church = church or get_or_create_default_church()
    name = (data.get("name") or "").strip()
    if not name:
        raise ValueError("성명은 필수입니다.")

    member_no = (data.get("member_no") or "").strip() or _next_member_no(church)
    if Member.objects.filter(church=church, member_no=member_no).exists():
        raise ValueError(f"이미 사용 중인 교적번호입니다: {member_no}")

    status_val = _STATUS_MAP.get((data.get("status") or "ACTIVE").strip(), Member.Status.ACTIVE)
    gender_raw = (data.get("gender") or "U").strip().upper()
    gender = gender_raw if gender_raw in {c[0] for c in Member.Gender.choices} else Member.Gender.UNSPECIFIED

    member = Member.objects.create(
        church=church,
        member_no=member_no,
        user_id=data.get("user_id") or None,
        name=name,
        phone=(data.get("phone") or "").strip(),
        email=(data.get("email") or "").strip(),
        birth_date=_parse_iso_date(data.get("birth_date")),
        gender=gender,
        address=(data.get("address") or "").strip(),
        position=(data.get("position") or "성도").strip() or "성도",
        status=status_val,
        is_minor=bool(data.get("is_minor", False)),
        registered_at=_parse_iso_date(data.get("registered_at")) or timezone.localdate(),
        note=(data.get("note") or "").strip(),
    )
    MembershipHistory.objects.create(
        member=member,
        event_type=MembershipHistory.EventType.REGISTERED,
        event_date=member.registered_at or timezone.localdate(),
        note="교적 신규 등록",
        recorded_by=actor,
    )
    # 감사로그에는 개인 식별 상세(전화번호·주소·생년월일)를 기록하지 않는다.
    record_audit(
        actor=actor,
        action="MEMBER_CREATE",
        target_type="Member",
        target_id=str(member.id),
        request=request,
        metadata={"member_no": member.member_no, "status": member.status},
    )
    return member


@transaction.atomic
def update_member(*, actor, member: Member, data: dict, request=None) -> Member:
    changed_fields: list[str] = []
    old_status = member.status
    old_position = member.position

    for field in ("name", "phone", "email", "address", "position", "note"):
        if field in data and data[field] is not None:
            val = str(data[field]).strip()
            if field == "name" and not val:
                raise ValueError("성명은 비워둘 수 없습니다.")
            setattr(member, field, val)
            changed_fields.append(field)

    if "status" in data and data["status"]:
        mapped = _STATUS_MAP.get(str(data["status"]).strip())
        if not mapped:
            raise ValueError("유효하지 않은 교적 상태입니다.")
        member.status = mapped
        changed_fields.append("status")

    if "gender" in data and data["gender"]:
        g = str(data["gender"]).strip().upper()
        if g in {c[0] for c in Member.Gender.choices}:
            member.gender = g
            changed_fields.append("gender")

    if "is_minor" in data:
        member.is_minor = bool(data["is_minor"])
        changed_fields.append("is_minor")

    if "birth_date" in data:
        member.birth_date = _parse_iso_date(data.get("birth_date"))
        changed_fields.append("birth_date")

    if "registered_at" in data:
        member.registered_at = _parse_iso_date(data.get("registered_at"))
        changed_fields.append("registered_at")

    if changed_fields:
        member.save(update_fields=[*set(changed_fields), "updated_at"])
        if member.status != old_status:
            MembershipHistory.objects.create(
                member=member,
                event_type=MembershipHistory.EventType.STATUS_CHANGED,
                event_date=timezone.localdate(),
                note=f"{old_status} → {member.status}",
                recorded_by=actor,
            )
        if member.position != old_position:
            MembershipHistory.objects.create(
                member=member,
                event_type=MembershipHistory.EventType.POSITION_CHANGED,
                event_date=timezone.localdate(),
                note=f"{old_position} → {member.position}",
                recorded_by=actor,
            )
        record_audit(
            actor=actor,
            action="MEMBER_UPDATE",
            target_type="Member",
            target_id=str(member.id),
            request=request,
            metadata={"changed_fields": sorted(set(changed_fields))},
        )
    return member


@transaction.atomic
def stage_member_import(
    *,
    actor,
    filename: str,
    raw_bytes: bytes,
    church: Church | None = None,
    request=None,
) -> MemberImportBatch:
    church = church or get_or_create_default_church()
    file_hash = hashlib.sha256(raw_bytes).hexdigest()
    records = _parse_table_bytes(filename, raw_bytes)

    batch = MemberImportBatch.objects.create(
        church=church,
        filename=filename,
        file_sha256=file_hash,
        status=MemberImportBatch.Status.STAGED,
        uploaded_by=actor,
    )

    valid_count = 0
    duplicate_count = 0
    error_count = 0

    for idx, rec in enumerate(records, start=2):
        errors: list[str] = []
        name = (rec.get("name") or "").strip()
        member_no = (rec.get("member_no") or "").strip()
        phone = (rec.get("phone") or "").strip()
        if not name:
            errors.append("성명이 비어 있습니다.")

        dup = None
        if member_no:
            dup = Member.objects.filter(church=church, member_no=member_no).first()
        if dup is None and name and phone:
            dup = Member.objects.filter(church=church, name=name, phone=phone).first()

        if errors:
            error_count += 1
            resolution = MemberImportRow.Resolution.SKIP
        elif dup is not None:
            duplicate_count += 1
            resolution = MemberImportRow.Resolution.PENDING
        else:
            valid_count += 1
            resolution = MemberImportRow.Resolution.CREATE

        MemberImportRow.objects.create(
            batch=batch,
            row_number=idx,
            raw_data_json=rec,
            duplicate_member=dup,
            validation_errors_json=errors,
            resolution=resolution,
        )

    batch.summary_json = {
        "total_rows": len(records),
        "valid_rows": valid_count,
        "duplicate_rows": duplicate_count,
        "error_rows": error_count,
    }
    batch.save(update_fields=["summary_json"])
    record_audit(
        actor=actor,
        action="MEMBER_IMPORT_STAGE",
        target_type="MemberImportBatch",
        target_id=str(batch.id),
        request=request,
        metadata={"filename": filename, "summary": batch.summary_json},
    )
    return batch


@transaction.atomic
def apply_member_import_batch(*, actor, batch: MemberImportBatch, request=None) -> dict:
    if batch.status == MemberImportBatch.Status.APPLIED:
        return {"created": 0, "skipped": 0, "already_applied": True}

    created = 0
    skipped = 0
    for row in batch.rows.all():
        if row.validation_errors_json or row.resolution != MemberImportRow.Resolution.CREATE:
            skipped += 1
            continue
        raw = row.raw_data_json or {}
        create_member(actor=actor, data=raw, church=batch.church, request=request)
        row.resolution = MemberImportRow.Resolution.APPLIED
        row.save(update_fields=["resolution"])
        created += 1

    batch.status = MemberImportBatch.Status.APPLIED
    batch.save(update_fields=["status"])
    record_audit(
        actor=actor,
        action="MEMBER_IMPORT_APPLY",
        target_type="MemberImportBatch",
        target_id=str(batch.id),
        request=request,
        metadata={"created": created, "skipped": skipped},
    )
    return {"created": created, "skipped": skipped, "already_applied": False}

from __future__ import annotations

from datetime import date
from typing import Any

from .models import Church, DocumentTemplate, OfficeDocument, TemplateVersion


class SchemaValidationError(ValueError):
    def __init__(self, errors: dict[str, str]) -> None:
        self.errors = errors
        super().__init__("입력값 검증에 실패했습니다.")


def validate_submission_data(schema_json: dict[str, Any], data: dict[str, Any]) -> dict[str, Any]:
    """
    표준 JSON Schema (type=object, properties, required, enum, minimum, maximum, format=date)를
    서버 측에서 검증하고 정규화된 dict를 반환한다.
    """
    if not isinstance(data, dict):
        raise SchemaValidationError({"_root": "입력 데이터는 객체(JSON)여야 합니다."})

    properties: dict[str, dict[str, Any]] = schema_json.get("properties") or {}
    required_fields: list[str] = schema_json.get("required") or []
    errors: dict[str, str] = {}
    cleaned: dict[str, Any] = {}

    for key in required_fields:
        val = data.get(key)
        if val is None or (isinstance(val, str) and not val.strip()):
            label = properties.get(key, {}).get("title") or key
            errors[key] = f"'{label}' 항목은 필수입니다."

    for key, prop in properties.items():
        if key not in data or data[key] is None or data[key] == "":
            if "default" in prop and key not in errors:
                cleaned[key] = prop["default"]
            continue

        raw_val = data[key]
        expected_type = prop.get("type", "string")
        label = prop.get("title") or key

        if expected_type == "integer":
            try:
                val_int = int(raw_val)
            except (TypeError, ValueError):
                errors[key] = f"'{label}' 항목은 정수여야 합니다."
                continue
            if "minimum" in prop and val_int < prop["minimum"]:
                errors[key] = f"'{label}' 최소값은 {prop['minimum']}입니다."
                continue
            if "maximum" in prop and val_int > prop["maximum"]:
                errors[key] = f"'{label}' 최대값은 {prop['maximum']}입니다."
                continue
            cleaned[key] = val_int

        elif expected_type == "boolean":
            cleaned[key] = bool(raw_val)

        elif expected_type == "string":
            val_str = str(raw_val).strip()
            if prop.get("format") == "date":
                try:
                    date.fromisoformat(val_str)
                except ValueError:
                    errors[key] = f"'{label}' 항목은 YYYY-MM-DD 형식의 날짜여야 합니다."
                    continue
            if "enum" in prop and val_str not in prop["enum"]:
                errors[key] = f"'{label}' 허용되지 않은 선택값입니다."
                continue
            cleaned[key] = val_str

        else:
            cleaned[key] = raw_val

    if errors:
        raise SchemaValidationError(errors)
    return cleaned


def extract_normalized_columns(
    schema_json: dict[str, Any], cleaned_data: dict[str, Any]
) -> dict[str, Any]:
    """
    JSON Schema의 `x-normalize` 힌트 또는 표준 키를 읽어 DB 통계/검색용 정규화 컬럼을 추출한다.
    """
    properties: dict[str, dict[str, Any]] = schema_json.get("properties") or {}
    event_date: date | None = None
    amount_krw: int | None = None
    participant_count: int | None = None

    for key, prop in properties.items():
        if key not in cleaned_data:
            continue
        val = cleaned_data[key]
        norm = prop.get("x-normalize")
        if norm == "event_date" or (norm is None and key in {"event_date", "sermon_date"}):
            if isinstance(val, str) and val:
                try:
                    event_date = date.fromisoformat(val)
                except ValueError:
                    pass
        elif norm == "amount_krw" or (norm is None and key in {"expense", "amount_krw", "budget"}):
            if amount_krw is None or key == "expense":
                try:
                    amount_krw = int(val)
                except (TypeError, ValueError):
                    pass
        elif norm == "participant_count" or (norm is None and key in {"participants", "participant_count"}):
            try:
                participant_count = max(0, int(val))
            except (TypeError, ValueError):
                pass

    return {
        "event_date": event_date,
        "amount_krw": amount_krw,
        "participant_count": participant_count,
    }


def resolve_field_bindings(
    bindings_json: dict[str, Any], cleaned_data: dict[str, Any]
) -> dict[str, str]:
    """
    TemplateVersion.bindings_json과 입력값을 결합해
    RhwpOfficeAdapter.setFieldValuesBatch()에 바로 넘길 `{누름틀명: 값}` 맵을 생성한다.
    """
    resolved: dict[str, str] = {}
    for field_key, spec in (bindings_json or {}).items():
        if field_key not in cleaned_data:
            continue
        target = spec.get("target") if isinstance(spec, dict) else str(spec)
        if not target:
            continue
        val = cleaned_data[field_key]
        if isinstance(val, int) and isinstance(spec, dict) and spec.get("format") == "currency_krw":
            resolved[target] = f"{val:,}원"
        else:
            resolved[target] = str(val)
    return resolved


STARTER_TEMPLATES = [
    {
        "slug": "event-report",
        "name": "행사 결과 보고서",
        "category": DocumentTemplate.Category.EVENT,
        "doc_type": OfficeDocument.DocType.HWPX,
        "description": "교회 각 부서·위원회 행사 종료 후 참여 인원, 예산 대비 지출, 결과를 기록하고 전자결재에 상신하는 공식 양식입니다.",
        "requires_approval": True,
        "schema_json": {
            "type": "object",
            "required": ["event_name", "department_name", "event_date", "participants", "expense"],
            "properties": {
                "event_name": {"type": "string", "title": "행사명", "x-widget": "text"},
                "department_name": {"type": "string", "title": "담당 부서", "x-widget": "text"},
                "event_date": {
                    "type": "string",
                    "format": "date",
                    "title": "행사 일자",
                    "x-normalize": "event_date",
                },
                "participants": {
                    "type": "integer",
                    "title": "참여 인원(명)",
                    "minimum": 0,
                    "x-normalize": "participant_count",
                },
                "budget": {
                    "type": "integer",
                    "title": "예산(원)",
                    "minimum": 0,
                    "x-widget": "currency",
                },
                "expense": {
                    "type": "integer",
                    "title": "실제 지출(원)",
                    "minimum": 0,
                    "x-widget": "currency",
                    "x-normalize": "amount_krw",
                },
                "description": {"type": "string", "title": "행사 내용", "x-widget": "textarea"},
                "result": {"type": "string", "title": "행사 결과 및 평가", "x-widget": "textarea"},
            },
        },
        "bindings_json": {
            "event_name": {"target": "행사명", "kind": "hwp_field"},
            "department_name": {"target": "담당부서", "kind": "hwp_field"},
            "event_date": {"target": "행사일자", "kind": "hwp_field"},
            "participants": {"target": "참여인원", "kind": "hwp_field"},
            "budget": {"target": "예산", "kind": "hwp_field", "format": "currency_krw"},
            "expense": {"target": "지출액", "kind": "hwp_field", "format": "currency_krw"},
            "description": {"target": "행사내용", "kind": "hwp_field"},
            "result": {"target": "행사결과", "kind": "hwp_field"},
        },
    },
    {
        "slug": "sermon-manuscript",
        "name": "설교 원고",
        "category": DocumentTemplate.Category.SERMON,
        "doc_type": OfficeDocument.DocType.HWPX,
        "description": "주일·수요·금요 예배 설교 일자, 본문, 핵심 메시지 및 원고를 표준 서식으로 작성하고 아카이브하는 양식입니다.",
        "requires_approval": False,
        "schema_json": {
            "type": "object",
            "required": ["sermon_date", "sermon_title", "preacher", "scripture"],
            "properties": {
                "sermon_date": {
                    "type": "string",
                    "format": "date",
                    "title": "설교 일자",
                    "x-normalize": "event_date",
                },
                "service_type": {
                    "type": "string",
                    "title": "예배 구분",
                    "enum": ["주일예배", "수요예배", "금요기도회", "새벽기도회", "특별예배"],
                    "default": "주일예배",
                },
                "sermon_title": {"type": "string", "title": "설교 제목", "x-widget": "text"},
                "preacher": {"type": "string", "title": "설교자", "x-widget": "text"},
                "scripture": {"type": "string", "title": "성경 본문", "x-widget": "text"},
                "series": {"type": "string", "title": "설교 시리즈", "x-widget": "text"},
                "key_message": {"type": "string", "title": "핵심 메시지", "x-widget": "textarea"},
                "manuscript": {"type": "string", "title": "설교 원고 초안", "x-widget": "textarea"},
            },
        },
        "bindings_json": {
            "sermon_date": {"target": "설교일자", "kind": "hwp_field"},
            "service_type": {"target": "예배구분", "kind": "hwp_field"},
            "sermon_title": {"target": "설교제목", "kind": "hwp_field"},
            "preacher": {"target": "설교자", "kind": "hwp_field"},
            "scripture": {"target": "성경본문", "kind": "hwp_field"},
            "key_message": {"target": "핵심메시지", "kind": "hwp_field"},
            "manuscript": {"target": "설교원고", "kind": "hwp_field"},
        },
    },
    {
        "slug": "meeting-minutes",
        "name": "회의록",
        "category": DocumentTemplate.Category.ADMIN,
        "doc_type": OfficeDocument.DocType.HWPX,
        "description": "온라인(웨일온) 및 오프라인 회의 안건, 참석자, 결정 사항을 기록하고 전자결재에 상신하는 공식 양식입니다.",
        "requires_approval": True,
        "schema_json": {
            "type": "object",
            "required": ["meeting_title", "event_date", "attendees", "decisions"],
            "properties": {
                "meeting_title": {"type": "string", "title": "회의명", "x-widget": "text"},
                "event_date": {
                    "type": "string",
                    "format": "date",
                    "title": "회의 일자",
                    "x-normalize": "event_date",
                },
                "participants": {
                    "type": "integer",
                    "title": "참석 인원(명)",
                    "minimum": 0,
                    "x-normalize": "participant_count",
                },
                "attendees": {"type": "string", "title": "참석자 명단", "x-widget": "text"},
                "agenda": {"type": "string", "title": "회의 안건", "x-widget": "textarea"},
                "decisions": {"type": "string", "title": "결정 사항 및 후속 조치", "x-widget": "textarea"},
            },
        },
        "bindings_json": {
            "meeting_title": {"target": "회의명", "kind": "hwp_field"},
            "event_date": {"target": "회의일자", "kind": "hwp_field"},
            "attendees": {"target": "참석자", "kind": "hwp_field"},
            "agenda": {"target": "회의안건", "kind": "hwp_field"},
            "decisions": {"target": "결정사항", "kind": "hwp_field"},
        },
    },
    {
        "slug": "event-application",
        "name": "행사·교육 신청서",
        "category": DocumentTemplate.Category.EDUCATION,
        "doc_type": OfficeDocument.DocType.MD,
        "description": "성도용 수련회·성경공부·풍성한 삶 교육·교회 행사 온라인 신청 양식입니다.",
        "requires_approval": False,
        "schema_json": {
            "type": "object",
            "required": ["program_name", "applicant_name", "event_date"],
            "properties": {
                "program_name": {"type": "string", "title": "신청 행사/교육명", "x-widget": "text"},
                "applicant_name": {"type": "string", "title": "신청자 성명", "x-widget": "text"},
                "event_date": {
                    "type": "string",
                    "format": "date",
                    "title": "참여 희망 일자",
                    "x-normalize": "event_date",
                },
                "participants": {
                    "type": "integer",
                    "title": "신청 인원(명)",
                    "minimum": 1,
                    "default": 1,
                    "x-normalize": "participant_count",
                },
                "memo": {"type": "string", "title": "문의 및 참고사항", "x-widget": "textarea"},
            },
        },
        "bindings_json": {
            "program_name": {"target": "행사명", "kind": "text"},
            "applicant_name": {"target": "신청자", "kind": "text"},
            "event_date": {"target": "일자", "kind": "text"},
        },
    },
]


def ensure_starter_templates(church: Church) -> None:
    """교회에 기본 공식 템플릿(행사 결과 보고서, 설교 원고)이 없으면 멱등하게 생성한다."""
    for spec in STARTER_TEMPLATES:
        tpl, created = DocumentTemplate.objects.get_or_create(
            church=church,
            slug=spec["slug"],
            defaults={
                "name": spec["name"],
                "category": spec["category"],
                "doc_type": spec["doc_type"],
                "description": spec["description"],
                "visibility": OfficeDocument.Visibility.OFFICIAL,
                "requires_approval": spec["requires_approval"],
            },
        )
        if created or not tpl.versions.exists():
            TemplateVersion.objects.create(
                template=tpl,
                version_number=1,
                schema_json=spec["schema_json"],
                bindings_json=spec["bindings_json"],
                is_published=True,
            )

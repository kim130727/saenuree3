from __future__ import annotations

import csv
import io
import json
from datetime import date

from django.contrib.auth import get_user_model
from django.db.models import Sum
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from workspace.api_views import api_login_required
from workspace.models import Department
from workspace.services import get_or_create_default_church

from .importers import safe_csv_cell, stage_budget_import
from .models import (
    Account,
    BankTransaction,
    BudgetCategory,
    BudgetDirection,
    BudgetImportBatch,
    BudgetImportRow,
    BudgetItem,
    BudgetLine,
    BudgetVersion,
    Donation,
    ExpenseRequest,
    FiscalYear,
    Fund,
    JournalEntry,
    Payment,
    RecurringExpense,
)
from .permissions import (
    can_approve_budget,
    can_confirm_payment,
    can_create_expense,
    can_manage_accounting,
    can_manage_budget,
    can_manage_donations,
    can_view_budget,
    can_view_expense,
)
from .services import (
    approve_budget_version,
    confirm_expense_payment,
    create_and_post_journal_entry,
    create_expense_request,
    generate_recurring_occurrence,
    get_budget_line_balances,
    get_fund_ledger_summary,
    reconcile_bank_transaction,
    record_donation,
    reverse_journal_entry,
    submit_expense_request,
)


def _json_body(request) -> dict:
    if not request.body:
        return {}
    try:
        return json.loads(request.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {}


def _serialize_budget_line(line: BudgetLine) -> dict:
    bal = get_budget_line_balances(line)
    return {
        "id": line.id,
        "item_id": line.item_id,
        "item_code": line.item.code,
        "item_name": line.item.name,
        "direction": line.item.direction,
        "category_id": line.item.category_id,
        "category_name": line.item.category.name,
        "department_id": line.department_id,
        "department_name": line.department.name if line.department_id else "",
        "prev_year_budget": line.prev_year_budget,
        "prev_year_estimate": line.prev_year_estimate,
        "amount": line.amount,
        "basis_note": line.basis_note,
        "remark": line.remark,
        **bal,
    }


def _serialize_expense(expense: ExpenseRequest) -> dict:
    paid_total = expense.payments.aggregate(total=Sum("amount"))["total"] or 0
    return {
        "id": expense.id,
        "fiscal_year": expense.fiscal_year.year,
        "budget_version_id": expense.budget_version_id,
        "department_id": expense.department_id,
        "department_name": expense.department.name if expense.department_id else "",
        "title": expense.title,
        "description": expense.description,
        "total_amount": expense.total_amount,
        "paid_amount": int(paid_total),
        "remaining_amount": max(0, expense.total_amount - int(paid_total)),
        "status": expense.status,
        "status_label": expense.get_status_display(),
        "approval_document_id": expense.approval_document_id,
        "approval_status": expense.approval_document.status if expense.approval_document_id else None,
        "requested_by_id": expense.requested_by_id,
        "created_at": expense.created_at.isoformat(),
        "lines": [
            {
                "id": ln.id,
                "budget_line_id": ln.budget_line_id,
                "item_name": ln.budget_line.item.name,
                "amount": ln.amount,
                "memo": ln.memo,
            }
            for ln in expense.lines.select_related("budget_line__item")
        ],
    }


@require_http_methods(["GET", "POST"])
@api_login_required
def api_budgets(request):
    church = get_or_create_default_church()

    if request.method == "POST":
        if not can_manage_budget(request.user):
            return JsonResponse({"detail": "예산 편성/초안 작성 권한이 없습니다."}, status=403)
        data = _json_body(request)
        year = data.get("year") or timezone.localdate().year
        try:
            year_int = int(year)
        except (TypeError, ValueError):
            return JsonResponse({"detail": "유효한 회계연도가 필요합니다."}, status=400)

        fy, _ = FiscalYear.objects.get_or_create(
            church=church,
            year=year_int,
            defaults={
                "start_date": date(year_int, 1, 1),
                "end_date": date(year_int, 12, 31),
                "status": FiscalYear.Status.OPEN,
            },
        )
        version_id = data.get("version_id")
        if version_id:
            version = get_object_or_404(BudgetVersion, pk=version_id, church=church)
            if version.status in {
                BudgetVersion.Status.APPROVED,
                BudgetVersion.Status.ACTIVE,
                BudgetVersion.Status.CLOSED,
            }:
                return JsonResponse(
                    {"detail": "확정/집행중/마감된 예산 버전은 직접 수정할 수 없습니다. 새 버전을 생성하세요."},
                    status=409,
                )
        else:
            next_ver = (BudgetVersion.objects.filter(fiscal_year=fy).count() or 0) + 1
            title = (data.get("title") or f"{year_int}년 예산안 v{next_ver}").strip()
            batch = None
            if data.get("source_import_batch_id"):
                batch = get_object_or_404(
                    BudgetImportBatch, pk=data["source_import_batch_id"], church=church
                )
            version = BudgetVersion.objects.create(
                church=church,
                fiscal_year=fy,
                version_no=next_ver,
                title=title,
                status=BudgetVersion.Status.DRAFT,
                source_import_batch=batch,
                created_by=request.user,
            )

        # 선택적으로 예산 라인 일괄 추가/수정
        for idx, line_in in enumerate(data.get("lines") or [], start=1):
            direction = (line_in.get("direction") or BudgetDirection.EXPENSE).upper()
            if direction not in {BudgetDirection.INCOME, BudgetDirection.EXPENSE}:
                return JsonResponse({"detail": f"유효하지 않은 방향입니다: {direction}"}, status=400)
            cat_name = (line_in.get("category_name") or "기타").strip()
            item_name = (line_in.get("item_name") or "").strip()
            if not item_name:
                return JsonResponse({"detail": "예산 항목명은 필수입니다."}, status=400)

            cat_code = (line_in.get("category_code") or f"{direction.lower()}-{abs(hash(cat_name)) % 100000}").strip()[:60]
            category, _ = BudgetCategory.objects.get_or_create(
                church=church,
                code=cat_code,
                defaults={"name": cat_name, "direction": direction, "sort_order": idx},
            )
            item_code = (
                line_in.get("item_code")
                or f"{direction.lower()}-{abs(hash((cat_name, item_name))) % 1000000}"
            ).strip()[:80]
            dept = None
            if line_in.get("department_id"):
                dept = get_object_or_404(Department, pk=line_in["department_id"], church=church)
            item, _ = BudgetItem.objects.get_or_create(
                church=church,
                code=item_code,
                defaults={
                    "category": category,
                    "name": item_name,
                    "direction": direction,
                    "department": dept,
                },
            )
            raw_amt = line_in.get("amount")
            amount = None if raw_amt is None or raw_amt == "" else int(raw_amt)
            BudgetLine.objects.update_or_create(
                version=version,
                item=item,
                defaults={
                    "department": dept,
                    "amount": amount,
                    "prev_year_budget": line_in.get("prev_year_budget"),
                    "prev_year_estimate": line_in.get("prev_year_estimate"),
                    "basis_note": (line_in.get("basis_note") or "").strip(),
                    "remark": (line_in.get("remark") or "").strip(),
                },
            )

        return JsonResponse(
            {
                "version": {
                    "id": version.id,
                    "fiscal_year": fy.year,
                    "version_no": version.version_no,
                    "title": version.title,
                    "status": version.status,
                    "status_label": version.get_status_display(),
                },
                "lines": [_serialize_budget_line(l) for l in version.lines.select_related("item__category", "department")],
            },
            status=201,
        )

    # GET
    dept_filter = None
    dept_id = (request.GET.get("department_id") or "").strip()
    if dept_id.isdigit():
        dept_filter = get_object_or_404(Department, pk=int(dept_id), church=church)

    if not can_view_budget(request.user, dept_filter):
        return JsonResponse({"detail": "예산 조회 권한이 없습니다."}, status=403)

    years = list(FiscalYear.objects.filter(church=church).values("id", "year", "status"))
    year_param = (request.GET.get("year") or "").strip()
    version_id_param = (request.GET.get("version_id") or "").strip()

    versions_qs = BudgetVersion.objects.filter(church=church).select_related("fiscal_year")
    if year_param.isdigit():
        versions_qs = versions_qs.filter(fiscal_year__year=int(year_param))

    versions = [
        {
            "id": v.id,
            "fiscal_year": v.fiscal_year.year,
            "version_no": v.version_no,
            "title": v.title,
            "status": v.status,
            "status_label": v.get_status_display(),
            "approved_at": v.approved_at.isoformat() if v.approved_at else None,
        }
        for v in versions_qs[:20]
    ]

    selected_version = None
    if version_id_param.isdigit():
        selected_version = versions_qs.filter(pk=int(version_id_param)).first()
    if selected_version is None:
        selected_version = (
            versions_qs.filter(status=BudgetVersion.Status.ACTIVE).first()
            or versions_qs.first()
        )

    lines_data = []
    if selected_version is not None:
        line_qs = selected_version.lines.select_related("item__category", "department")
        if dept_filter is not None:
            line_qs = line_qs.filter(department=dept_filter)
        lines_data = [_serialize_budget_line(l) for l in line_qs]

    return JsonResponse(
        {
            "permissions": {
                "can_manage_budget": can_manage_budget(request.user),
                "can_approve_budget": can_approve_budget(request.user),
                "can_create_expense": can_create_expense(request.user, dept_filter),
                "can_confirm_payment": can_confirm_payment(request.user),
            },
            "fiscal_years": years,
            "versions": versions,
            "selected_version_id": selected_version.id if selected_version else None,
            "lines": lines_data,
        }
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_budget_imports(request):
    if not can_manage_budget(request.user):
        return JsonResponse({"detail": "예산 파일 업로드 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()

    if request.method == "POST":
        upload = request.FILES.get("file")
        if upload is None:
            return JsonResponse({"detail": "업로드할 .xlsx 또는 .csv 파일을 선택해 주세요."}, status=400)
        raw_year = request.POST.get("year") or timezone.localdate().year
        try:
            year_int = int(raw_year)
        except ValueError:
            return JsonResponse({"detail": "유효한 회계연도를 지정해 주세요."}, status=400)

        fy, _ = FiscalYear.objects.get_or_create(
            church=church,
            year=year_int,
            defaults={
                "start_date": date(year_int, 1, 1),
                "end_date": date(year_int, 12, 31),
                "status": FiscalYear.Status.OPEN,
            },
        )
        try:
            batch = stage_budget_import(
                actor=request.user,
                church=church,
                fiscal_year=fy,
                filename=upload.name,
                raw_bytes=upload.read(),
                request=request,
            )
        except ValueError as exc:
            return JsonResponse({"detail": str(exc)}, status=400)

        return JsonResponse(
            {
                "batch": {
                    "id": batch.id,
                    "fiscal_year": fy.year,
                    "filename": batch.filename,
                    "file_sha256": batch.file_sha256,
                    "status": batch.status,
                    "summary": batch.summary_json,
                }
            },
            status=201,
        )

    batches = [
        {
            "id": b.id,
            "fiscal_year": b.fiscal_year.year,
            "filename": b.filename,
            "status": b.status,
            "summary": b.summary_json,
            "created_at": b.created_at.isoformat(),
        }
        for b in BudgetImportBatch.objects.filter(church=church).select_related("fiscal_year")[:20]
    ]
    return JsonResponse({"batches": batches})


@require_GET
@api_login_required
def api_budget_import_detail(request, batch_id: int):
    if not can_manage_budget(request.user):
        return JsonResponse({"detail": "예산 검토 조회 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    batch = get_object_or_404(BudgetImportBatch, pk=batch_id, church=church)
    rows = [
        {
            "id": r.id,
            "sheet_name": r.sheet_name,
            "cell_ref": r.cell_ref,
            "row_index": r.row_index,
            "direction": r.direction,
            "category_name": r.category_name,
            "item_name": r.item_name,
            "stored_amount": r.stored_amount,
            "formula_text": r.formula_text,
            "has_formula_error": r.has_formula_error,
            "is_subtotal": r.is_subtotal,
            "discrepancy_note": r.discrepancy_note,
            "resolved": r.resolved,
            "resolution_note": r.resolution_note,
        }
        for r in batch.rows.all()[:300]
    ]
    return JsonResponse(
        {
            "batch": {
                "id": batch.id,
                "filename": batch.filename,
                "status": batch.status,
                "summary": batch.summary_json,
            },
            "rows": rows,
        }
    )


@require_POST
@api_login_required
def api_budget_import_resolve(request, batch_id: int):
    if not can_manage_budget(request.user):
        return JsonResponse({"detail": "예산 불일치 검토 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    batch = get_object_or_404(BudgetImportBatch, pk=batch_id, church=church)
    data = _json_body(request)
    row_id = data.get("row_id")
    row = get_object_or_404(BudgetImportRow, pk=row_id, batch=batch)
    note = (data.get("resolution_note") or "").strip()
    if not note:
        return JsonResponse({"detail": "채택/수정 근거를 입력해 주세요."}, status=400)
    if "stored_amount" in data:
        row.stored_amount = None if data["stored_amount"] is None else int(data["stored_amount"])
    row.resolved = True
    row.resolution_note = note[:300]
    row.resolved_by = request.user
    row.save(update_fields=["stored_amount", "resolved", "resolution_note", "resolved_by"])
    return JsonResponse({"row_id": row.id, "resolved": row.resolved, "resolution_note": row.resolution_note})


@require_POST
@api_login_required
def api_budget_version_approve(request, version_id: int):
    if not can_approve_budget(request.user):
        return JsonResponse({"detail": "예산 확정 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    version = get_object_or_404(BudgetVersion, pk=version_id, church=church)
    try:
        version = approve_budget_version(actor=request.user, version=version, request=request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)
    return JsonResponse(
        {
            "version": {
                "id": version.id,
                "status": version.status,
                "status_label": version.get_status_display(),
                "approved_at": version.approved_at.isoformat() if version.approved_at else None,
            }
        }
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_expenses(request):
    church = get_or_create_default_church()

    if request.method == "POST":
        data = _json_body(request)
        dept = None
        if data.get("department_id"):
            dept = get_object_or_404(Department, pk=data["department_id"], church=church)
        if not can_create_expense(request.user, dept):
            return JsonResponse({"detail": "지출 신청 작성 권한이 없습니다."}, status=403)
        version = get_object_or_404(BudgetVersion, pk=data.get("budget_version_id"), church=church)
        try:
            expense = create_expense_request(
                actor=request.user,
                church=church,
                budget_version=version,
                title=data.get("title") or "",
                description=data.get("description") or "",
                lines_payload=data.get("lines") or [],
                department=dept,
                request=request,
            )
        except ValueError as exc:
            return JsonResponse({"detail": str(exc)}, status=400)
        return JsonResponse({"expense": _serialize_expense(expense)}, status=201)

    qs = ExpenseRequest.objects.filter(church=church).select_related(
        "fiscal_year", "department", "approval_document"
    )
    visible = [_serialize_expense(e) for e in qs[:100] if can_view_expense(request.user, e)]
    return JsonResponse({"expenses": visible})


@require_POST
@api_login_required
def api_expense_submit(request, expense_id: int):
    church = get_or_create_default_church()
    expense = get_object_or_404(ExpenseRequest, pk=expense_id, church=church)
    if expense.requested_by_id != request.user.id and not can_manage_budget(request.user):
        return JsonResponse({"detail": "본인이 작성한 지출 신청만 상신할 수 있습니다."}, status=403)

    data = _json_body(request)
    User = get_user_model()
    consultants = list(User.objects.filter(id__in=data.get("consultant_ids") or []))
    approvers = list(User.objects.filter(id__in=data.get("approver_ids") or []))
    receivers = list(User.objects.filter(id__in=data.get("receiver_ids") or []))

    try:
        expense = submit_expense_request(
            actor=request.user,
            expense=expense,
            consultants=consultants,
            approvers=approvers,
            receivers=receivers,
            request=request,
        )
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=409)
    return JsonResponse({"expense": _serialize_expense(expense)})


@require_POST
@api_login_required
def api_expense_payments(request, expense_id: int):
    if not can_confirm_payment(request.user):
        return JsonResponse({"detail": "지급 확인은 재정부/관리자만 수행할 수 있습니다."}, status=403)
    church = get_or_create_default_church()
    expense = get_object_or_404(ExpenseRequest, pk=expense_id, church=church)
    data = _json_body(request)
    try:
        amount = int(data.get("amount"))
    except (TypeError, ValueError):
        return JsonResponse({"detail": "유효한 지급 금액(원)을 입력해 주세요."}, status=400)

    raw_date = (data.get("paid_date") or "").strip()
    try:
        paid_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
    except ValueError:
        return JsonResponse({"detail": "지급일 형식이 올바르지 않습니다 (YYYY-MM-DD)."}, status=400)

    try:
        payment = confirm_expense_payment(
            actor=request.user,
            expense=expense,
            amount=amount,
            paid_date=paid_date,
            method=(data.get("method") or Payment.Method.BANK_TRANSFER).strip(),
            reference_no=data.get("reference_no") or "",
            note=data.get("note") or "",
            request=request,
        )
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    expense.refresh_from_db()
    return JsonResponse(
        {
            "payment": {
                "id": payment.id,
                "amount": payment.amount,
                "paid_date": payment.paid_date.isoformat(),
                "method": payment.method,
                "reference_no": payment.reference_no,
            },
            "expense": _serialize_expense(expense),
        },
        status=201,
    )


@require_GET
@api_login_required
def api_budget_execution_report(request):
    church = get_or_create_default_church()
    if not can_view_budget(request.user):
        return JsonResponse({"detail": "예산 집행 보고서 열람 권한이 없습니다."}, status=403)

    year_param = (request.GET.get("year") or "").strip()
    versions_qs = BudgetVersion.objects.filter(church=church).select_related("fiscal_year")
    if year_param.isdigit():
        versions_qs = versions_qs.filter(fiscal_year__year=int(year_param))
    version = (
        versions_qs.filter(status=BudgetVersion.Status.ACTIVE).first()
        or versions_qs.first()
    )

    rows = []
    totals = {
        "income_budget": 0,
        "expense_budget": 0,
        "reserved_total": 0,
        "executed_total": 0,
        "available_total": 0,
    }
    if version is not None:
        for line in version.lines.select_related("item__category", "department"):
            item = _serialize_budget_line(line)
            rows.append(item)
            if item["direction"] == BudgetDirection.INCOME:
                totals["income_budget"] += item["approved_amount"]
            else:
                totals["expense_budget"] += item["approved_amount"]
                totals["reserved_total"] += item["reserved_amount"]
                totals["executed_total"] += item["executed_amount"]
                totals["available_total"] += item["available_amount"]

    if (request.GET.get("format") or "").lower() == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["구분", "분류", "항목명", "편성액", "예약액", "집행액", "가용액", "산정근거"])
        for r in rows:
            writer.writerow(
                [
                    safe_csv_cell(r["direction"]),
                    safe_csv_cell(r["category_name"]),
                    safe_csv_cell(r["item_name"]),
                    r["approved_amount"],
                    r["reserved_amount"],
                    r["executed_amount"],
                    r["available_amount"],
                    safe_csv_cell(r["basis_note"]),
                ]
            )
        resp = HttpResponse(buf.getvalue().encode("utf-8-sig"), content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = 'attachment; filename="budget-execution-report.csv"'
        return resp

    return JsonResponse(
        {
            "version": (
                {
                    "id": version.id,
                    "fiscal_year": version.fiscal_year.year,
                    "title": version.title,
                    "status": version.status,
                    "status_label": version.get_status_display(),
                }
                if version
                else None
            ),
            "totals": totals,
            "rows": rows,
        }
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_recurring_expenses(request):
    church = get_or_create_default_church()
    if request.method == "POST":
        if not can_manage_budget(request.user):
            return JsonResponse({"detail": "정기지출 등록 권한이 없습니다."}, status=403)
        data = _json_body(request)
        title = (data.get("title") or "").strip()
        if not title:
            return JsonResponse({"detail": "정기지출명은 필수입니다."}, status=400)
        bitem = get_object_or_404(BudgetItem, pk=data.get("budget_item_id"), church=church)
        try:
            expected_amount = int(data.get("expected_amount"))
            start_d = date.fromisoformat((data.get("start_date") or "").strip())
            end_d = date.fromisoformat(data["end_date"].strip()) if (data.get("end_date") or "").strip() else None
        except (TypeError, ValueError):
            return JsonResponse({"detail": "금액 또는 계약 일자 형식이 올바르지 않습니다."}, status=400)
        if expected_amount <= 0:
            return JsonResponse({"detail": "예상 금액은 0보다 커야 합니다."}, status=400)

        cycle = (data.get("cycle") or RecurringExpense.Cycle.MONTHLY).strip()
        if cycle not in {c[0] for c in RecurringExpense.Cycle.choices}:
            cycle = RecurringExpense.Cycle.MONTHLY
        sched = RecurringExpense.objects.create(
            church=church,
            title=title,
            budget_item=bitem,
            vendor_name=(data.get("vendor_name") or "").strip(),
            cycle=cycle,
            due_day=min(28, max(1, int(data.get("due_day") or 25))),
            expected_amount=expected_amount,
            start_date=start_d,
            end_date=end_d,
            basis_note=(data.get("basis_note") or "").strip(),
        )
        return JsonResponse(
            {
                "schedule": {
                    "id": sched.id,
                    "title": sched.title,
                    "expected_amount": sched.expected_amount,
                    "cycle": sched.cycle,
                    "start_date": sched.start_date.isoformat(),
                    "end_date": sched.end_date.isoformat() if sched.end_date else None,
                }
            },
            status=201,
        )

    if not can_view_budget(request.user):
        return JsonResponse({"detail": "정기지출 조회 권한이 없습니다."}, status=403)
    schedules = [
        {
            "id": s.id,
            "title": s.title,
            "budget_item_id": s.budget_item_id,
            "budget_item_name": s.budget_item.name,
            "vendor_name": s.vendor_name,
            "cycle": s.cycle,
            "cycle_label": s.get_cycle_display(),
            "due_day": s.due_day,
            "expected_amount": s.expected_amount,
            "start_date": s.start_date.isoformat(),
            "end_date": s.end_date.isoformat() if s.end_date else None,
            "is_active": s.is_active,
            "occurrences": [
                {
                    "id": o.id,
                    "occurrence_date": o.occurrence_date.isoformat(),
                    "expected_amount": o.expected_amount,
                    "status": o.status,
                    "status_label": o.get_status_display(),
                }
                for o in s.occurrences.all()[:12]
            ],
        }
        for s in RecurringExpense.objects.filter(church=church).select_related("budget_item")[:50]
    ]
    return JsonResponse({"schedules": schedules})


@require_POST
@api_login_required
def api_recurring_generate(request, schedule_id: int):
    if not can_manage_budget(request.user):
        return JsonResponse({"detail": "정기지출 예정 건 생성 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    sched = get_object_or_404(RecurringExpense, pk=schedule_id, church=church)
    data = _json_body(request)
    raw_date = (data.get("occurrence_date") or "").strip()
    try:
        occ_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate().replace(day=min(28, sched.due_day))
    except ValueError:
        return JsonResponse({"detail": "발생 예정일 형식이 올바르지 않습니다 (YYYY-MM-DD)."}, status=400)
    try:
        occ, created = generate_recurring_occurrence(
            actor=request.user, schedule=sched, occurrence_date=occ_date, request=request
        )
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)
    return JsonResponse(
        {
            "created": created,
            "occurrence": {
                "id": occ.id,
                "occurrence_date": occ.occurrence_date.isoformat(),
                "expected_amount": occ.expected_amount,
                "status": occ.status,
            },
        },
        status=201 if created else 200,
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_donations(request):
    church = get_or_create_default_church()
    if request.method == "POST":
        if not can_manage_donations(request.user):
            return JsonResponse({"detail": "헌금 기록 권한이 없습니다."}, status=403)
        data = _json_body(request)
        raw_date = (data.get("donated_date") or "").strip()
        try:
            don_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
        except ValueError:
            return JsonResponse({"detail": "헌금일 형식이 올바르지 않습니다 (YYYY-MM-DD)."}, status=400)
        member = None
        if data.get("member_id") and not data.get("is_anonymous"):
            from members.models import Member

            member = get_object_or_404(Member, pk=data["member_id"], church=church)
        try:
            donation = record_donation(
                actor=request.user,
                church=church,
                donated_date=don_date,
                allocations=data.get("allocations") or [],
                member=member,
                is_anonymous=bool(data.get("is_anonymous", False)),
                donor_label=data.get("donor_label") or "",
                method=data.get("method") or Payment.Method.BANK_TRANSFER,
                note=data.get("note") or "",
                request=request,
            )
        except ValueError as exc:
            return JsonResponse({"detail": str(exc)}, status=400)
        return JsonResponse(
            {
                "donation": {
                    "id": donation.id,
                    "donated_date": donation.donated_date.isoformat(),
                    "total_amount": donation.total_amount,
                    "is_anonymous": donation.is_anonymous,
                }
            },
            status=201,
        )

    # GET: 재정부는 전체 조회, 일반 성도는 본인 연결 Member 헌금만 조회
    if can_manage_donations(request.user):
        qs = Donation.objects.filter(church=church).select_related("member")
    else:
        qs = Donation.objects.filter(church=church, member__user=request.user).select_related("member")

    items = [
        {
            "id": d.id,
            "donated_date": d.donated_date.isoformat(),
            "donor_display": "무기명" if d.is_anonymous else (d.member.name if d.member_id else d.donor_label or "-"),
            "is_anonymous": d.is_anonymous,
            "method": d.method,
            "total_amount": d.total_amount,
            "note": d.note,
        }
        for d in qs[:50]
    ]
    return JsonResponse({"can_manage": can_manage_donations(request.user), "donations": items})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_funds(request):
    church = get_or_create_default_church()
    if request.method == "POST":
        if not can_manage_budget(request.user):
            return JsonResponse({"detail": "기금 등록 권한이 없습니다."}, status=403)
        data = _json_body(request)
        code = (data.get("code") or "").strip()
        name = (data.get("name") or "").strip()
        if not code or not name:
            return JsonResponse({"detail": "기금 코드와 기금명은 필수입니다."}, status=400)
        fund, _ = Fund.objects.update_or_create(
            church=church,
            code=code,
            defaults={
                "name": name,
                "is_restricted": bool(data.get("is_restricted", True)),
                "target_amount": data.get("target_amount"),
                "opening_balance": int(data.get("opening_balance") or 0),
                "policy_note": (data.get("policy_note") or "").strip(),
            },
        )
        return JsonResponse({"fund": get_fund_ledger_summary(fund)}, status=201)

    if not can_view_budget(request.user):
        return JsonResponse({"detail": "기금 원장 열람 권한이 없습니다."}, status=403)
    return JsonResponse({"funds": [get_fund_ledger_summary(f) for f in Fund.objects.filter(church=church)]})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_accounts(request):
    if not can_manage_accounting(request.user):
        return JsonResponse({"detail": "회계 계정과목 관리 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    if request.method == "POST":
        data = _json_body(request)
        code = (data.get("code") or "").strip()
        name = (data.get("name") or "").strip()
        atype = (data.get("account_type") or "").strip().upper()
        if not code or not name or atype not in {c[0] for c in Account.AccountType.choices}:
            return JsonResponse({"detail": "계정 코드, 계정명, 유효한 유형이 필요합니다."}, status=400)
        acc, _ = Account.objects.update_or_create(
            church=church, code=code, defaults={"name": name, "account_type": atype, "is_active": True}
        )
        return JsonResponse(
            {"account": {"id": acc.id, "code": acc.code, "name": acc.name, "account_type": acc.account_type}},
            status=201,
        )
    return JsonResponse(
        {
            "accounts": [
                {"id": a.id, "code": a.code, "name": a.name, "account_type": a.account_type}
                for a in Account.objects.filter(church=church, is_active=True)
            ]
        }
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_journal_entries(request):
    if not can_manage_accounting(request.user):
        return JsonResponse({"detail": "회계 전표 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    if request.method == "POST":
        data = _json_body(request)
        year = int(data.get("year") or timezone.localdate().year)
        fy, _ = FiscalYear.objects.get_or_create(
            church=church,
            year=year,
            defaults={"start_date": date(year, 1, 1), "end_date": date(year, 12, 31)},
        )
        raw_date = (data.get("entry_date") or "").strip()
        try:
            e_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
        except ValueError:
            return JsonResponse({"detail": "전표 일자 형식이 올바르지 않습니다."}, status=400)
        try:
            entry = create_and_post_journal_entry(
                actor=request.user,
                church=church,
                fiscal_year=fy,
                entry_date=e_date,
                description=data.get("description") or "",
                lines_payload=data.get("lines") or [],
                post_immediately=bool(data.get("post_immediately", True)),
                request=request,
            )
        except ValueError as exc:
            return JsonResponse({"detail": str(exc)}, status=400)
        return JsonResponse(
            {
                "entry": {
                    "id": entry.id,
                    "entry_no": entry.entry_no,
                    "entry_date": entry.entry_date.isoformat(),
                    "status": entry.status,
                    "description": entry.description,
                }
            },
            status=201,
        )

    entries = [
        {
            "id": e.id,
            "entry_no": e.entry_no,
            "entry_date": e.entry_date.isoformat(),
            "description": e.description,
            "status": e.status,
            "status_label": e.get_status_display(),
            "source_type": e.source_type,
            "total_debit": int(e.lines.aggregate(t=Sum("debit"))["t"] or 0),
            "total_credit": int(e.lines.aggregate(t=Sum("credit"))["t"] or 0),
        }
        for e in JournalEntry.objects.filter(church=church)[:50]
    ]
    return JsonResponse({"entries": entries})


@require_POST
@api_login_required
def api_journal_entry_reverse(request, entry_id: int):
    if not can_manage_accounting(request.user):
        return JsonResponse({"detail": "전표 역분개 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    entry = get_object_or_404(JournalEntry, pk=entry_id, church=church)
    data = _json_body(request)
    try:
        rev = reverse_journal_entry(
            actor=request.user, entry=entry, reason=data.get("reason") or "", request=request
        )
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)
    return JsonResponse(
        {
            "reversed_entry_id": entry.id,
            "reversal_entry": {"id": rev.id, "entry_no": rev.entry_no, "status": rev.status},
        },
        status=201,
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_bank_reconciliations(request):
    if not can_manage_accounting(request.user):
        return JsonResponse({"detail": "은행 대사 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    if request.method == "POST":
        data = _json_body(request)
        if data.get("bank_transaction_id") and data.get("journal_entry_id"):
            tx = get_object_or_404(BankTransaction, pk=data["bank_transaction_id"], church=church)
            entry = get_object_or_404(JournalEntry, pk=data["journal_entry_id"], church=church)
            try:
                tx = reconcile_bank_transaction(actor=request.user, tx=tx, entry=entry, request=request)
            except ValueError as exc:
                return JsonResponse({"detail": str(exc)}, status=400)
            return JsonResponse({"transaction": {"id": tx.id, "status": tx.status, "reconciled_entry_id": entry.id}})

        ext_key = (data.get("external_key") or "").strip()
        if not ext_key:
            return JsonResponse({"detail": "은행 원본 고유키(external_key)는 필수입니다."}, status=400)
        if BankTransaction.objects.filter(church=church, external_key=ext_key).exists():
            return JsonResponse({"detail": "이미 등록된 은행 거래 고유키입니다."}, status=409)
        try:
            tx_date = date.fromisoformat((data.get("tx_date") or "").strip())
            amount = int(data.get("amount"))
        except (TypeError, ValueError):
            return JsonResponse({"detail": "거래일 또는 거래액 형식이 올바르지 않습니다."}, status=400)
        tx = BankTransaction.objects.create(
            church=church,
            external_key=ext_key,
            tx_date=tx_date,
            amount=amount,
            counterparty=(data.get("counterparty") or "").strip()[:150],
            memo=(data.get("memo") or "").strip()[:300],
        )
        return JsonResponse(
            {"transaction": {"id": tx.id, "external_key": tx.external_key, "status": tx.status}},
            status=201,
        )

    txs = [
        {
            "id": t.id,
            "external_key": t.external_key,
            "tx_date": t.tx_date.isoformat(),
            "amount": t.amount,
            "counterparty": t.counterparty,
            "status": t.status,
            "status_label": t.get_status_display(),
            "reconciled_entry_id": t.reconciled_entry_id,
        }
        for t in BankTransaction.objects.filter(church=church)[:50]
    ]
    return JsonResponse({"transactions": txs})

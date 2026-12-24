from __future__ import annotations

from datetime import date

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from approvals.models import Document as ApprovalDocument
from approvals.services import create_document_with_lines_and_files
from workspace.models import Church, Department
from workspace.services import get_or_create_default_church, record_audit

from .models import (
    Account,
    BankTransaction,
    BudgetCategory,
    BudgetDirection,
    BudgetImportBatch,
    BudgetItem,
    BudgetLine,
    BudgetReservation,
    BudgetVersion,
    Donation,
    DonationAllocation,
    ExpenseRequest,
    ExpenseRequestLine,
    FiscalYear,
    Fund,
    JournalEntry,
    JournalLine,
    Payment,
    PaymentAllocation,
    RecurringExpense,
    RecurringOccurrence,
)


def get_budget_line_balances(line: BudgetLine) -> dict[str, int]:
    """
    가용 예산 = 승인된 최신 편성액 - 집행 확정액 - 활성 예약액
    """
    approved_amount = int(line.amount or 0)
    reserved_amount = (
        BudgetReservation.objects.filter(
            budget_line=line, status=BudgetReservation.Status.ACTIVE
        ).aggregate(total=Sum("amount"))["total"]
        or 0
    )
    executed_amount = (
        PaymentAllocation.objects.filter(budget_line=line).aggregate(total=Sum("amount"))["total"]
        or 0
    )
    available_amount = approved_amount - executed_amount - reserved_amount
    return {
        "approved_amount": approved_amount,
        "reserved_amount": int(reserved_amount),
        "executed_amount": int(executed_amount),
        "available_amount": int(available_amount),
    }


@transaction.atomic
def approve_budget_version(*, actor, version: BudgetVersion, request=None) -> BudgetVersion:
    if version.status in {BudgetVersion.Status.APPROVED, BudgetVersion.Status.ACTIVE, BudgetVersion.Status.CLOSED}:
        raise ValueError("이미 확정되었거나 마감된 예산 버전입니다.")

    if version.source_import_batch_id:
        unresolved = version.source_import_batch.rows.filter(
            resolved=False, has_formula_error=True
        ).count()
        if unresolved > 0:
            raise ValueError(
                f"연결된 예산 업로드에 미해결 수식 오류({unresolved}건)가 있어 확정할 수 없습니다."
            )

    if not version.lines.exists():
        raise ValueError("예산 항목이 1건 이상 있어야 확정할 수 있습니다.")

    # 동일 회계연도의 기존 ACTIVE 버전을 CLOSED로 전환하지 않고 APPROVED로 유지하거나 단일 ACTIVE 유지
    BudgetVersion.objects.filter(
        fiscal_year=version.fiscal_year, status=BudgetVersion.Status.ACTIVE
    ).exclude(pk=version.pk).update(status=BudgetVersion.Status.CLOSED)

    version.status = BudgetVersion.Status.ACTIVE
    version.approved_by = actor
    version.approved_at = timezone.now()
    version.save(update_fields=["status", "approved_by", "approved_at", "updated_at"])

    record_audit(
        actor=actor,
        action="ERP_BUDGET_VERSION_APPROVE",
        target_type="BudgetVersion",
        target_id=str(version.id),
        request=request,
        metadata={"fiscal_year": version.fiscal_year.year, "version_no": version.version_no},
    )
    return version


@transaction.atomic
def create_expense_request(
    *,
    actor,
    church: Church,
    budget_version: BudgetVersion,
    title: str,
    description: str,
    lines_payload: list[dict],
    department: Department | None = None,
    request=None,
) -> ExpenseRequest:
    if budget_version.status not in {BudgetVersion.Status.APPROVED, BudgetVersion.Status.ACTIVE}:
        raise ValueError("확정(집행중)된 예산 버전에 대해서만 지출 신청을 작성할 수 있습니다.")
    if budget_version.fiscal_year.status != FiscalYear.Status.OPEN:
        raise ValueError("마감된 회계연도에는 지출 신청을 작성할 수 없습니다.")

    clean_title = (title or "").strip()
    if not clean_title:
        raise ValueError("지출 건명은 필수입니다.")
    if not lines_payload:
        raise ValueError("최소 1개 이상의 예산 항목 배분이 필요합니다.")

    expense = ExpenseRequest.objects.create(
        church=church,
        fiscal_year=budget_version.fiscal_year,
        budget_version=budget_version,
        department=department,
        title=clean_title,
        description=(description or "").strip(),
        status=ExpenseRequest.Status.DRAFT,
        requested_by=actor,
    )

    total = 0
    for item in lines_payload:
        bl_id = item.get("budget_line_id")
        amount = item.get("amount")
        if not isinstance(amount, int) or amount <= 0:
            raise ValueError("각 지출 배분 금액은 0보다 큰 원 단위 정수여야 합니다.")
        budget_line = BudgetLine.objects.select_related("item").filter(
            pk=bl_id, version=budget_version
        ).first()
        if budget_line is None:
            raise ValueError(f"예산 라인({bl_id})을 찾을 수 없습니다.")
        if budget_line.item.direction != BudgetDirection.EXPENSE:
            raise ValueError(f"지출 항목이 아닙니다: {budget_line.item.name}")
        ExpenseRequestLine.objects.create(
            expense_request=expense,
            budget_line=budget_line,
            amount=amount,
            memo=(item.get("memo") or "").strip()[:255],
        )
        total += amount

    expense.total_amount = total
    expense.save(update_fields=["total_amount"])

    record_audit(
        actor=actor,
        action="ERP_EXPENSE_CREATE",
        target_type="ExpenseRequest",
        target_id=str(expense.id),
        request=request,
        metadata={"total_amount": total, "line_count": len(lines_payload)},
    )
    return expense


@transaction.atomic
def submit_expense_request(
    *,
    actor,
    expense: ExpenseRequest,
    consultants,
    approvers,
    receivers,
    request=None,
) -> ExpenseRequest:
    """
    상신과 예산 예약을 단일 DB 트랜잭션에서 처리한다.
    BudgetLine 행 잠금(select_for_update)으로 동시 신청 초과 집행을 방지한다.
    """
    expense = ExpenseRequest.objects.select_for_update().get(pk=expense.pk)
    if expense.status != ExpenseRequest.Status.DRAFT:
        raise ValueError("초안 상태의 지출 신청만 상신할 수 있습니다.")
    if expense.fiscal_year.status != FiscalYear.Status.OPEN:
        raise ValueError("마감된 회계연도에는 상신할 수 없습니다.")

    exp_lines = list(expense.lines.select_related("budget_line__item").order_by("budget_line_id", "id"))
    if not exp_lines:
        raise ValueError("지출 배분 항목이 없습니다.")

    # Deadlock 방지를 위해 budget_line_id 오름차순으로 행 잠금
    bl_ids = sorted({ln.budget_line_id for ln in exp_lines})
    locked_lines = {
        bl.id: bl for bl in BudgetLine.objects.select_for_update().filter(id__in=bl_ids).order_by("id")
    }

    # 라인별 요청 합계 집계 (같은 예산 라인이 여러 줄에 나눠져 있어도 정확히 검사)
    requested_by_bl: dict[int, int] = {}
    for ln in exp_lines:
        requested_by_bl[ln.budget_line_id] = requested_by_bl.get(ln.budget_line_id, 0) + ln.amount

    for bl_id, req_amt in requested_by_bl.items():
        balances = get_budget_line_balances(locked_lines[bl_id])
        if req_amt > balances["available_amount"]:
            item_name = locked_lines[bl_id].item.name
            raise ValueError(
                f"가용 예산 부족({item_name}): 신청 {req_amt:,}원 > 가용 {balances['available_amount']:,}원"
            )

    # 기존 전자결재 서비스 재사용 (협의·순차 결재·수신 규칙 보존)
    content_lines = [
        f"[Hanabok ERP 지출결의] #{expense.id}",
        f"회계연도: {expense.fiscal_year.year}년 ({expense.budget_version.title})",
        f"신청 총액: {expense.total_amount:,}원",
        "",
        "세부 예산 배분:",
    ]
    snapshot_lines = []
    for ln in exp_lines:
        content_lines.append(f"- {ln.budget_line.item.name}: {ln.amount:,}원 ({ln.memo or '내역 없음'})")
        snapshot_lines.append(
            {
                "expense_line_id": ln.id,
                "budget_line_id": ln.budget_line_id,
                "item_code": ln.budget_line.item.code,
                "item_name": ln.budget_line.item.name,
                "amount": ln.amount,
                "memo": ln.memo,
            }
        )
    if expense.description:
        content_lines.extend(["", "지출 사유:", expense.description])

    approval_doc = create_document_with_lines_and_files(
        creator=actor,
        title=f"[지출결의] {expense.title}",
        content="\n".join(content_lines),
        consultants=consultants,
        approvers=approvers,
        receivers=receivers,
        files=[],
        request=request,
    )

    for ln in exp_lines:
        BudgetReservation.objects.create(
            budget_line=locked_lines[ln.budget_line_id],
            expense_line=ln,
            amount=ln.amount,
            initial_amount=ln.amount,
            status=BudgetReservation.Status.ACTIVE,
            note=f"결재문서 #{approval_doc.id} 상신 예산 예약",
            created_by=actor,
        )

    expense.approval_document = approval_doc
    expense.submitted_snapshot_json = {
        "submitted_at": timezone.now().isoformat(),
        "budget_version_id": expense.budget_version_id,
        "total_amount": expense.total_amount,
        "approval_document_id": approval_doc.id,
        "lines": snapshot_lines,
    }
    expense.status = (
        ExpenseRequest.Status.APPROVED
        if approval_doc.status == ApprovalDocument.Status.COMPLETED
        else ExpenseRequest.Status.SUBMITTED
    )
    expense.save(update_fields=["approval_document", "submitted_snapshot_json", "status", "updated_at"])

    record_audit(
        actor=actor,
        action="ERP_EXPENSE_SUBMIT",
        target_type="ExpenseRequest",
        target_id=str(expense.id),
        request=request,
        metadata={"approval_document_id": approval_doc.id, "total_amount": expense.total_amount},
    )
    return expense


@transaction.atomic
def sync_expense_from_approval_document(doc: ApprovalDocument) -> ExpenseRequest | None:
    """
    기존 approvals 상태 전이(승인 완료, 반려, 회수) 시 idempotent하게 ERP 지출신청 및 예산 예약을 동기화한다.
    - REJECTED: 활성 예약 해제 + 지출 상태 REJECTED
    - DRAFT(회수): 활성 예약 해제 + 지출 상태 DRAFT
    - COMPLETED: 지출 상태 APPROVED(지급 대기). 예약은 실제 지급 시까지 ACTIVE 유지.
    """
    expense = (
        ExpenseRequest.objects.select_for_update()
        .filter(approval_document_id=doc.id)
        .first()
    )
    if expense is None:
        return None

    # 이미 지급이 시작되었거나 완료된 건은 결재 동기화로 되돌리지 않는다.
    if expense.status in {ExpenseRequest.Status.PARTIALLY_PAID, ExpenseRequest.Status.PAID}:
        return expense

    if doc.status == ApprovalDocument.Status.REJECTED:
        BudgetReservation.objects.filter(
            expense_line__expense_request=expense,
            status=BudgetReservation.Status.ACTIVE,
        ).update(
            amount=0,
            status=BudgetReservation.Status.RELEASED,
            note=f"결재문서 #{doc.id} 반려로 예약 해제",
            updated_at=timezone.now(),
        )
        if expense.status != ExpenseRequest.Status.REJECTED:
            expense.status = ExpenseRequest.Status.REJECTED
            expense.save(update_fields=["status", "updated_at"])
    elif doc.status == ApprovalDocument.Status.DRAFT:
        BudgetReservation.objects.filter(
            expense_line__expense_request=expense,
            status=BudgetReservation.Status.ACTIVE,
        ).update(
            amount=0,
            status=BudgetReservation.Status.RELEASED,
            note=f"결재문서 #{doc.id} 회수로 예약 해제",
            updated_at=timezone.now(),
        )
        if expense.status != ExpenseRequest.Status.DRAFT:
            expense.status = ExpenseRequest.Status.DRAFT
            expense.save(update_fields=["status", "updated_at"])
    elif doc.status == ApprovalDocument.Status.COMPLETED:
        # 결재 완료 = 지급 승인(지급 대기). 실제 지급 전까지 예약은 ACTIVE 유지.
        if expense.status != ExpenseRequest.Status.APPROVED:
            expense.status = ExpenseRequest.Status.APPROVED
            expense.save(update_fields=["status", "updated_at"])

    return expense


@transaction.atomic
def confirm_expense_payment(
    *,
    actor,
    expense: ExpenseRequest,
    amount: int,
    paid_date: date | None = None,
    method: str = Payment.Method.BANK_TRANSFER,
    reference_no: str = "",
    note: str = "",
    request=None,
) -> Payment:
    """
    실제 지급 확인 처리.
    예약액을 집행 확정액으로 전환하여 예산 중복 차감을 방지한다.
    """
    expense = ExpenseRequest.objects.select_for_update().get(pk=expense.pk)
    if expense.status not in {ExpenseRequest.Status.APPROVED, ExpenseRequest.Status.PARTIALLY_PAID}:
        raise ValueError("승인 완료(지급 대기) 또는 부분 지급 상태에서만 지급 확인이 가능합니다.")
    if not isinstance(amount, int) or amount <= 0:
        raise ValueError("지급액은 0보다 큰 원 단위 정수여야 합니다.")

    clean_ref = (reference_no or "").strip()
    if clean_ref and Payment.objects.filter(expense_request=expense, reference_no=clean_ref).exists():
        raise ValueError(f"동일한 참조번호({clean_ref})의 지급이 이미 등록되어 있습니다(중복 지급 차단).")

    already_paid = (
        Payment.objects.filter(expense_request=expense).aggregate(total=Sum("amount"))["total"] or 0
    )
    remaining_total = expense.total_amount - already_paid
    if amount > remaining_total:
        raise ValueError(f"지급액({amount:,}원)이 미지급 잔액({remaining_total:,}원)을 초과합니다.")

    if method not in {c[0] for c in Payment.Method.choices}:
        method = Payment.Method.BANK_TRANSFER

    payment = Payment.objects.create(
        church=expense.church,
        expense_request=expense,
        paid_date=paid_date or timezone.localdate(),
        amount=amount,
        method=method,
        reference_no=clean_ref,
        paid_by=actor,
        note=(note or "").strip()[:300],
    )

    # 라인별 미지급 잔액 순서대로 배분하고 활성 예약을 동일 금액만큼 차감(전환)
    to_allocate = amount
    for exp_line in expense.lines.select_related("budget_line").order_by("id"):
        if to_allocate <= 0:
            break
        line_paid = (
            PaymentAllocation.objects.filter(expense_line=exp_line).aggregate(total=Sum("amount"))["total"]
            or 0
        )
        line_remaining = exp_line.amount - line_paid
        if line_remaining <= 0:
            continue
        alloc = min(to_allocate, line_remaining)
        PaymentAllocation.objects.create(
            payment=payment,
            expense_line=exp_line,
            budget_line=exp_line.budget_line,
            amount=alloc,
        )

        # 활성 예약액을 alloc만큼 전환하여 중복 차감 방지
        reservation = (
            BudgetReservation.objects.select_for_update()
            .filter(expense_line=exp_line, status=BudgetReservation.Status.ACTIVE)
            .first()
        )
        if reservation:
            new_res_amt = max(0, reservation.amount - alloc)
            reservation.amount = new_res_amt
            if new_res_amt == 0:
                reservation.status = BudgetReservation.Status.CONVERTED
                reservation.note = f"지급 #{payment.id}으로 집행 전환 완료"
            else:
                reservation.note = f"지급 #{payment.id} 부분 집행 전환(잔여 예약 {new_res_amt:,}원)"
            reservation.save(update_fields=["amount", "status", "note", "updated_at"])

        to_allocate -= alloc

    new_total_paid = already_paid + amount
    expense.status = (
        ExpenseRequest.Status.PAID
        if new_total_paid >= expense.total_amount
        else ExpenseRequest.Status.PARTIALLY_PAID
    )
    expense.save(update_fields=["status", "updated_at"])

    record_audit(
        actor=actor,
        action="ERP_PAYMENT_CONFIRM",
        target_type="Payment",
        target_id=str(payment.id),
        request=request,
        metadata={"expense_request_id": expense.id, "amount": amount, "status": expense.status},
    )
    return payment


@transaction.atomic
def generate_recurring_occurrence(
    *, actor, schedule: RecurringExpense, occurrence_date: date, request=None
) -> tuple[RecurringOccurrence, bool]:
    """
    정기지출 예정 건 생성 (자동 송금/자동 승인 금지).
    (schedule, occurrence_date) 고유키로 중복 생성을 차단한다.
    """
    if not schedule.is_active:
        raise ValueError("비활성화된 정기지출 계약입니다.")
    if occurrence_date < schedule.start_date:
        raise ValueError("계약 시작일 이전의 예정 건은 생성할 수 없습니다.")
    if schedule.end_date and occurrence_date > schedule.end_date:
        raise ValueError("계약 종료일 이후의 예정 건은 생성할 수 없습니다.")

    occ, created = RecurringOccurrence.objects.get_or_create(
        schedule=schedule,
        occurrence_date=occurrence_date,
        defaults={
            "expected_amount": schedule.expected_amount,
            "status": RecurringOccurrence.Status.SCHEDULED,
        },
    )
    if created:
        record_audit(
            actor=actor,
            action="ERP_RECURRING_GENERATE",
            target_type="RecurringOccurrence",
            target_id=str(occ.id),
            request=request,
            metadata={"schedule_id": schedule.id, "occurrence_date": occurrence_date.isoformat()},
        )
    return occ, created


@transaction.atomic
def record_donation(
    *,
    actor,
    church: Church,
    donated_date: date,
    allocations: list[dict],
    member=None,
    is_anonymous: bool = False,
    donor_label: str = "",
    method: str = Payment.Method.BANK_TRANSFER,
    note: str = "",
    request=None,
) -> Donation:
    if not allocations:
        raise ValueError("헌금 배분 항목이 1건 이상 필요합니다.")
    total = 0
    for item in allocations:
        amt = item.get("amount")
        if not isinstance(amt, int) or amt <= 0:
            raise ValueError("헌금 배분 금액은 0보다 큰 원 단위 정수여야 합니다.")
        total += amt

    if is_anonymous:
        member = None
        donor_label = donor_label.strip() or "무기명"

    donation = Donation.objects.create(
        church=church,
        donated_date=donated_date,
        member=member,
        is_anonymous=is_anonymous,
        donor_label=donor_label.strip(),
        method=method if method in {c[0] for c in Payment.Method.choices} else Payment.Method.BANK_TRANSFER,
        total_amount=total,
        note=note.strip()[:300],
        recorded_by=actor,
    )
    for item in allocations:
        fund = Fund.objects.filter(pk=item.get("fund_id"), church=church).first() if item.get("fund_id") else None
        bitem = (
            BudgetItem.objects.filter(pk=item.get("budget_item_id"), church=church).first()
            if item.get("budget_item_id")
            else None
        )
        DonationAllocation.objects.create(
            donation=donation,
            budget_item=bitem,
            fund=fund,
            amount=item["amount"],
            purpose_note=(item.get("purpose_note") or "").strip()[:200],
        )

    # 감사로그에는 헌금자 개인정보를 기록하지 않는다.
    record_audit(
        actor=actor,
        action="ERP_DONATION_RECORD",
        target_type="Donation",
        target_id=str(donation.id),
        request=request,
        metadata={"donated_date": donated_date.isoformat(), "total_amount": total, "is_anonymous": is_anonymous},
    )
    return donation


def get_fund_ledger_summary(fund: Fund) -> dict:
    inflow = (
        DonationAllocation.objects.filter(fund=fund).aggregate(total=Sum("amount"))["total"] or 0
    )
    outflow = (
        PaymentAllocation.objects.filter(budget_line__fund=fund).aggregate(total=Sum("amount"))["total"]
        or 0
    )
    ending = int(fund.opening_balance) + int(inflow) - int(outflow)
    return {
        "id": fund.id,
        "code": fund.code,
        "name": fund.name,
        "is_restricted": fund.is_restricted,
        "target_amount": fund.target_amount,
        "opening_balance": int(fund.opening_balance),
        "inflow": int(inflow),
        "outflow": int(outflow),
        "ending_balance": ending,
        "policy_note": fund.policy_note,
    }


@transaction.atomic
def create_and_post_journal_entry(
    *,
    actor,
    church: Church,
    fiscal_year: FiscalYear,
    entry_date: date,
    description: str,
    lines_payload: list[dict],
    post_immediately: bool = False,
    source_type: str = "MANUAL",
    source_id: str = "",
    request=None,
) -> JournalEntry:
    if fiscal_year.status != FiscalYear.Status.OPEN:
        raise ValueError("마감된 회계연도에는 전표를 입력하거나 확정할 수 없습니다.")
    if not lines_payload or len(lines_payload) < 2:
        raise ValueError("복식부기 전표는 최소 2개 이상의 분개 라인이 필요합니다.")

    total_debit = 0
    total_credit = 0
    prepared: list[tuple[Account, int, int, str]] = []
    for ln in lines_payload:
        acc = Account.objects.filter(pk=ln.get("account_id"), church=church, is_active=True).first()
        if acc is None:
            raise ValueError(f"유효한 회계 계정({ln.get('account_id')})을 찾을 수 없습니다.")
        debit = int(ln.get("debit") or 0)
        credit = int(ln.get("credit") or 0)
        if debit < 0 or credit < 0 or (debit == 0 and credit == 0) or (debit > 0 and credit > 0):
            raise ValueError("각 분개 라인은 차변 또는 대변 중 한쪽만 양수여야 합니다.")
        total_debit += debit
        total_credit += credit
        prepared.append((acc, debit, credit, (ln.get("memo") or "").strip()[:255]))

    if total_debit != total_credit or total_debit <= 0:
        raise ValueError(f"차대 균형이 맞지 않습니다(차변 {total_debit:,}원 != 대변 {total_credit:,}원).")

    seq = JournalEntry.objects.filter(church=church, fiscal_year=fiscal_year).count() + 1
    entry_no = f"JE-{fiscal_year.year}-{seq:05d}"
    while JournalEntry.objects.filter(church=church, entry_no=entry_no).exists():
        seq += 1
        entry_no = f"JE-{fiscal_year.year}-{seq:05d}"

    entry = JournalEntry.objects.create(
        church=church,
        fiscal_year=fiscal_year,
        entry_no=entry_no,
        entry_date=entry_date,
        description=(description or "").strip()[:300] or entry_no,
        status=JournalEntry.Status.POSTED if post_immediately else JournalEntry.Status.DRAFT,
        source_type=source_type,
        source_id=str(source_id),
        posted_by=actor if post_immediately else None,
        posted_at=timezone.now() if post_immediately else None,
    )
    for acc, debit, credit, memo in prepared:
        JournalLine.objects.create(entry=entry, account=acc, debit=debit, credit=credit, memo=memo)

    record_audit(
        actor=actor,
        action="ERP_JOURNAL_CREATE",
        target_type="JournalEntry",
        target_id=str(entry.id),
        request=request,
        metadata={"entry_no": entry.entry_no, "status": entry.status, "amount": total_debit},
    )
    return entry


@transaction.atomic
def reverse_journal_entry(*, actor, entry: JournalEntry, reason: str, request=None) -> JournalEntry:
    entry = JournalEntry.objects.select_for_update().get(pk=entry.pk)
    if entry.status != JournalEntry.Status.POSTED:
        raise ValueError("확정(POSTED)된 전표만 역분개할 수 있습니다.")
    if entry.fiscal_year.status != FiscalYear.Status.OPEN:
        raise ValueError("마감된 회계연도의 전표는 역분개할 수 없습니다.")

    rev_lines = [
        {
            "account_id": ln.account_id,
            "debit": ln.credit,
            "credit": ln.debit,
            "memo": f"[역분개] {ln.memo}"[:255],
        }
        for ln in entry.lines.all()
    ]
    reversal = create_and_post_journal_entry(
        actor=actor,
        church=entry.church,
        fiscal_year=entry.fiscal_year,
        entry_date=timezone.localdate(),
        description=f"[역분개 {entry.entry_no}] {reason.strip() or '정정'}",
        lines_payload=rev_lines,
        post_immediately=True,
        source_type="REVERSAL",
        source_id=str(entry.id),
        request=request,
    )
    reversal.reversed_entry = entry
    reversal.save(update_fields=["reversed_entry"])

    entry.status = JournalEntry.Status.REVERSED
    entry.save(update_fields=["status"])
    return reversal


@transaction.atomic
def reconcile_bank_transaction(
    *, actor, tx: BankTransaction, entry: JournalEntry, request=None
) -> BankTransaction:
    if entry.status != JournalEntry.Status.POSTED:
        raise ValueError("확정(POSTED)된 전표와만 은행 대사가 가능합니다.")
    tx.reconciled_entry = entry
    tx.status = BankTransaction.Status.RECONCILED
    tx.save(update_fields=["reconciled_entry", "status"])
    record_audit(
        actor=actor,
        action="ERP_BANK_RECONCILE",
        target_type="BankTransaction",
        target_id=str(tx.id),
        request=request,
        metadata={"journal_entry_id": entry.id, "amount": tx.amount},
    )
    return tx

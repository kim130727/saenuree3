from django.conf import settings
from django.db import models

from approvals.models import Document as ApprovalDocument
from workspace.models import Church, Department, OfficeDocument


class FiscalYear(models.Model):
    class Status(models.TextChoices):
        OPEN = "OPEN", "진행중"
        CLOSED = "CLOSED", "마감"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="fiscal_years")
    year = models.PositiveIntegerField("회계연도")
    start_date = models.DateField("시작일")
    end_date = models.DateField("종료일")
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("church", "year")]
        ordering = ["-year"]

    def __str__(self) -> str:
        return f"{self.church.name} {self.year}년 ({self.get_status_display()})"


class Fund(models.Model):
    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="erp_funds")
    code = models.SlugField("기금 코드", max_length=60)
    name = models.CharField("기금명", max_length=120)
    is_restricted = models.BooleanField("목적 제한 기금 여부", default=True)
    target_amount = models.BigIntegerField("목표 적립액(원)", null=True, blank=True)
    opening_balance = models.BigIntegerField("기초 잔액(원)", default=0)
    policy_note = models.TextField("운영 기준 메모", blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("church", "code")]
        ordering = ["name", "id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.code})"


class BudgetDirection(models.TextChoices):
    INCOME = "INCOME", "수입"
    EXPENSE = "EXPENSE", "지출"


class BudgetCategory(models.Model):
    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="budget_categories")
    code = models.SlugField("분류 코드", max_length=60)
    name = models.CharField("분류명", max_length=120)
    direction = models.CharField("수입/지출 구분", max_length=10, choices=BudgetDirection.choices)
    sort_order = models.PositiveIntegerField("정렬 순서", default=0)

    class Meta:
        unique_together = [("church", "code")]
        ordering = ["direction", "sort_order", "id"]

    def __str__(self) -> str:
        return f"[{self.get_direction_display()}] {self.name}"


class BudgetItem(models.Model):
    """
    예산 항목. 수입·지출 양쪽에 동일 명칭이 존재할 수 있으므로
    direction + code를 독립 차원으로 유지한다.
    """

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="budget_items")
    category = models.ForeignKey(BudgetCategory, on_delete=models.CASCADE, related_name="items")
    code = models.SlugField("항목 코드", max_length=80)
    name = models.CharField("항목명(원문)", max_length=150)
    direction = models.CharField("수입/지출 구분", max_length=10, choices=BudgetDirection.choices)
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="budget_items"
    )
    fund = models.ForeignKey(
        Fund, null=True, blank=True, on_delete=models.SET_NULL, related_name="budget_items"
    )
    is_active = models.BooleanField("활성 여부", default=True)

    class Meta:
        unique_together = [("church", "code")]
        ordering = ["direction", "category__sort_order", "id"]

    def __str__(self) -> str:
        return f"[{self.get_direction_display()}] {self.category.name} / {self.name}"


class BudgetImportBatch(models.Model):
    class Status(models.TextChoices):
        STAGED = "STAGED", "검토 대기"
        REVIEWED = "REVIEWED", "검토 완료"
        APPLIED = "APPLIED", "초안 반영"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="budget_import_batches")
    fiscal_year = models.ForeignKey(FiscalYear, on_delete=models.CASCADE, related_name="import_batches")
    filename = models.CharField("파일명", max_length=255)
    file_sha256 = models.CharField("파일 해시", max_length=64, db_index=True)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.STAGED)
    summary_json = models.JSONField("재계산 및 불일치 요약", default=dict, blank=True)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="budget_import_batches",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["church", "fiscal_year", "file_sha256"])]


class BudgetImportRow(models.Model):
    batch = models.ForeignKey(BudgetImportBatch, on_delete=models.CASCADE, related_name="rows")
    sheet_name = models.CharField("시트명", max_length=120, default="Sheet1")
    cell_ref = models.CharField("셀 좌표", max_length=20, blank=True, default="")
    row_index = models.PositiveIntegerField("행 번호")
    direction = models.CharField(
        "수입/지출", max_length=10, choices=BudgetDirection.choices, default=BudgetDirection.EXPENSE
    )
    category_name = models.CharField("분류명", max_length=120, blank=True, default="")
    item_name = models.CharField("항목명", max_length=150, blank=True, default="")
    raw_text = models.TextField("원문 텍스트", blank=True, default="")
    # 빈값(None)과 0을 엄격히 구분한다.
    stored_amount = models.BigIntegerField("저장된 금액(원)", null=True, blank=True)
    formula_text = models.CharField("원본 수식", max_length=300, blank=True, default="")
    has_formula_error = models.BooleanField("수식 오류 여부", default=False)
    is_subtotal = models.BooleanField("소계/총계 행 여부", default=False)
    discrepancy_note = models.CharField("불일치/검토 사유", max_length=300, blank=True, default="")
    resolved = models.BooleanField("검토 해소 여부", default=False)
    resolution_note = models.CharField("채택/수정 근거", max_length=300, blank=True, default="")
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="resolved_budget_import_rows",
    )

    class Meta:
        ordering = ["sheet_name", "row_index", "id"]


class BudgetVersion(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "초안"
        REVIEW = "REVIEW", "검토중"
        APPROVED = "APPROVED", "확정"
        ACTIVE = "ACTIVE", "집행중"
        CLOSED = "CLOSED", "마감"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="budget_versions")
    fiscal_year = models.ForeignKey(FiscalYear, on_delete=models.CASCADE, related_name="budget_versions")
    version_no = models.PositiveIntegerField("버전 번호", default=1)
    title = models.CharField("예산 버전명", max_length=150)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.DRAFT)
    source_import_batch = models.ForeignKey(
        BudgetImportBatch,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="budget_versions",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_budget_versions",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approved_budget_versions",
    )
    approved_at = models.DateTimeField("확정 일시", null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("fiscal_year", "version_no")]
        ordering = ["-fiscal_year__year", "-version_no"]

    def __str__(self) -> str:
        return f"{self.fiscal_year.year} v{self.version_no} {self.title} ({self.get_status_display()})"


class BudgetLine(models.Model):
    version = models.ForeignKey(BudgetVersion, on_delete=models.CASCADE, related_name="lines")
    item = models.ForeignKey(BudgetItem, on_delete=models.CASCADE, related_name="budget_lines")
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="budget_lines"
    )
    fund = models.ForeignKey(
        Fund, null=True, blank=True, on_delete=models.SET_NULL, related_name="budget_lines"
    )
    prev_year_budget = models.BigIntegerField("전년도 예산(원)", null=True, blank=True)
    prev_year_estimate = models.BigIntegerField("전년도 결산예상(원)", null=True, blank=True)
    # 미편성(NULL)과 0원을 구분한다.
    amount = models.BigIntegerField("편성액(원)", null=True, blank=True)
    basis_note = models.TextField("산정근거 원문", blank=True, default="")
    remark = models.TextField("비고", blank=True, default="")

    class Meta:
        unique_together = [("version", "item")]
        ordering = ["item__direction", "item__category__sort_order", "id"]

    def __str__(self) -> str:
        return f"{self.version} - {self.item.name}: {self.amount}"


class ExpenseRequest(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "초안"
        SUBMITTED = "SUBMITTED", "결재 진행중"
        APPROVED = "APPROVED", "지급 대기(승인 완료)"
        REJECTED = "REJECTED", "반려"
        PARTIALLY_PAID = "PARTIALLY_PAID", "부분 지급"
        PAID = "PAID", "지급 완료"
        CANCELLED = "CANCELLED", "취소"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="expense_requests")
    fiscal_year = models.ForeignKey(FiscalYear, on_delete=models.CASCADE, related_name="expense_requests")
    budget_version = models.ForeignKey(BudgetVersion, on_delete=models.PROTECT, related_name="expense_requests")
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="expense_requests"
    )
    title = models.CharField("지출 건명", max_length=200)
    description = models.TextField("지출 내용 및 사유", blank=True, default="")
    total_amount = models.BigIntegerField("신청 총액(원)", default=0)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.DRAFT)
    approval_document = models.OneToOneField(
        ApprovalDocument,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="erp_expense_request",
    )
    submitted_snapshot_json = models.JSONField("상신 불변 스냅샷", default=dict, blank=True)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="erp_expense_requests",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"[{self.get_status_display()}] {self.title} ({self.total_amount:,}원)"


class ExpenseRequestLine(models.Model):
    expense_request = models.ForeignKey(ExpenseRequest, on_delete=models.CASCADE, related_name="lines")
    budget_line = models.ForeignKey(BudgetLine, on_delete=models.PROTECT, related_name="expense_lines")
    amount = models.BigIntegerField("배분 금액(원)")
    memo = models.CharField("세부 내역", max_length=255, blank=True, default="")

    class Meta:
        ordering = ["id"]


class BudgetReservation(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "예약중"
        RELEASED = "RELEASED", "해제됨"
        CONVERTED = "CONVERTED", "집행 전환"

    budget_line = models.ForeignKey(BudgetLine, on_delete=models.PROTECT, related_name="reservations")
    expense_line = models.ForeignKey(ExpenseRequestLine, on_delete=models.CASCADE, related_name="reservations")
    amount = models.BigIntegerField("현재 활성 예약액(원)")
    initial_amount = models.BigIntegerField("최초 예약액(원)")
    status = models.CharField("예약 상태", max_length=20, choices=Status.choices, default=Status.ACTIVE)
    note = models.CharField("이력 메모", max_length=255, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="budget_reservations",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["budget_line", "status"])]


class Payment(models.Model):
    class Method(models.TextChoices):
        BANK_TRANSFER = "BANK_TRANSFER", "계좌이체"
        CARD = "CARD", "법인/교회카드"
        CASH = "CASH", "현금"
        OTHER = "OTHER", "기타"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="erp_payments")
    expense_request = models.ForeignKey(ExpenseRequest, on_delete=models.PROTECT, related_name="payments")
    paid_date = models.DateField("실제 지급일")
    amount = models.BigIntegerField("지급액(원)")
    method = models.CharField("지급 수단", max_length=20, choices=Method.choices, default=Method.BANK_TRANSFER)
    reference_no = models.CharField("이체/영수증 참조번호", max_length=120, blank=True, default="")
    evidence_document = models.ForeignKey(
        OfficeDocument,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="erp_payments",
    )
    paid_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="confirmed_erp_payments",
    )
    note = models.CharField("비고", max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-paid_date", "-id"]


class PaymentAllocation(models.Model):
    payment = models.ForeignKey(Payment, on_delete=models.CASCADE, related_name="allocations")
    expense_line = models.ForeignKey(ExpenseRequestLine, on_delete=models.PROTECT, related_name="payment_allocations")
    budget_line = models.ForeignKey(BudgetLine, on_delete=models.PROTECT, related_name="payment_allocations")
    amount = models.BigIntegerField("집행 확정액(원)")

    class Meta:
        ordering = ["id"]


class RecurringExpense(models.Model):
    """ERP-04: 월세·공과금·차량할부·선교지원 등 반복/다년도 정기지출 계약."""

    class Cycle(models.TextChoices):
        MONTHLY = "MONTHLY", "매월"
        QUARTERLY = "QUARTERLY", "분기(연 4회)"
        YEARLY = "YEARLY", "매년"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="recurring_expenses")
    title = models.CharField("정기지출명", max_length=150)
    budget_item = models.ForeignKey(BudgetItem, on_delete=models.PROTECT, related_name="recurring_expenses")
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="recurring_expenses"
    )
    vendor_name = models.CharField("수취처/계약처", max_length=150, blank=True, default="")
    cycle = models.CharField("주기", max_length=20, choices=Cycle.choices, default=Cycle.MONTHLY)
    due_day = models.PositiveSmallIntegerField("지급 예정일(1~28)", default=25)
    expected_amount = models.BigIntegerField("예상 금액(원)")
    start_date = models.DateField("계약 시작일")
    end_date = models.DateField("계약 종료일", null=True, blank=True)
    basis_note = models.TextField("산정근거 원문", blank=True, default="")
    is_active = models.BooleanField("활성 여부", default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["title", "id"]


class RecurringOccurrence(models.Model):
    """월별/회차별 지급 예정 건. (schedule, occurrence_date) 고유키로 중복 생성을 방지한다."""

    class Status(models.TextChoices):
        SCHEDULED = "SCHEDULED", "지급 예정"
        REQUESTED = "REQUESTED", "결재 상신됨"
        PAID = "PAID", "지급 완료"
        SKIPPED = "SKIPPED", "중단/건너뜀"

    schedule = models.ForeignKey(RecurringExpense, on_delete=models.CASCADE, related_name="occurrences")
    occurrence_date = models.DateField("발생 예정일")
    expected_amount = models.BigIntegerField("예상액(원)")
    actual_amount = models.BigIntegerField("실제액(원)", null=True, blank=True)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.SCHEDULED)
    expense_request = models.ForeignKey(
        ExpenseRequest, null=True, blank=True, on_delete=models.SET_NULL, related_name="recurring_occurrences"
    )
    payment = models.ForeignKey(
        Payment, null=True, blank=True, on_delete=models.SET_NULL, related_name="recurring_occurrences"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("schedule", "occurrence_date")]
        ordering = ["-occurrence_date", "-id"]


class Donation(models.Model):
    """ERP-05: 헌금 기록 (선택적 성도 FK 및 익명 헌금 지원, 재정부 별도 권한)."""

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="erp_donations")
    donated_date = models.DateField("헌금일")
    member = models.ForeignKey(
        "members.Member",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="donations",
    )
    is_anonymous = models.BooleanField("무기명/익명 여부", default=False)
    donor_label = models.CharField("헌금자 표기", max_length=80, blank=True, default="")
    method = models.CharField("수단", max_length=20, choices=Payment.Method.choices, default=Payment.Method.BANK_TRANSFER)
    total_amount = models.BigIntegerField("헌금 총액(원)")
    note = models.CharField("비고", max_length=300, blank=True, default="")
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="recorded_donations"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-donated_date", "-id"]


class DonationAllocation(models.Model):
    donation = models.ForeignKey(Donation, on_delete=models.CASCADE, related_name="allocations")
    budget_item = models.ForeignKey(
        BudgetItem, null=True, blank=True, on_delete=models.SET_NULL, related_name="donation_allocations"
    )
    fund = models.ForeignKey(
        Fund, null=True, blank=True, on_delete=models.SET_NULL, related_name="donation_allocations"
    )
    amount = models.BigIntegerField("배분액(원)")
    purpose_note = models.CharField("헌금 목적", max_length=200, blank=True, default="")

    class Meta:
        ordering = ["id"]


class Account(models.Model):
    """ERP-06: 복식부기 회계 계정과목."""

    class AccountType(models.TextChoices):
        ASSET = "ASSET", "자산"
        LIABILITY = "LIABILITY", "부채"
        EQUITY = "EQUITY", "순자산/기금"
        REVENUE = "REVENUE", "수입"
        EXPENSE = "EXPENSE", "지출"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="erp_accounts")
    code = models.CharField("계정 코드", max_length=30)
    name = models.CharField("계정명", max_length=120)
    account_type = models.CharField("계정 유형", max_length=20, choices=AccountType.choices)
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="children")
    is_active = models.BooleanField("활성 여부", default=True)

    class Meta:
        unique_together = [("church", "code")]
        ordering = ["code", "id"]

    def __str__(self) -> str:
        return f"[{self.code}] {self.name}"


class JournalEntry(models.Model):
    """ERP-06: 복식부기 전표. 확정(POSTED) 후 불변이며 정정은 역분개로만 처리한다."""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "임시"
        POSTED = "POSTED", "확정(전기)"
        REVERSED = "REVERSED", "역분개됨"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="journal_entries")
    fiscal_year = models.ForeignKey(FiscalYear, on_delete=models.PROTECT, related_name="journal_entries")
    entry_no = models.CharField("전표 번호", max_length=40)
    entry_date = models.DateField("전표 일자")
    description = models.CharField("적요", max_length=300)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.DRAFT)
    source_type = models.CharField("원천 유형", max_length=30, default="MANUAL")
    source_id = models.CharField("원천 ID", max_length=60, blank=True, default="")
    reversed_entry = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="reversals"
    )
    posted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="posted_journal_entries",
    )
    posted_at = models.DateTimeField("확정 일시", null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("church", "entry_no")]
        ordering = ["-entry_date", "-id"]


class JournalLine(models.Model):
    entry = models.ForeignKey(JournalEntry, on_delete=models.CASCADE, related_name="lines")
    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="journal_lines")
    debit = models.BigIntegerField("차변(원)", default=0)
    credit = models.BigIntegerField("대변(원)", default=0)
    memo = models.CharField("라인 적요", max_length=255, blank=True, default="")

    class Meta:
        ordering = ["id"]


class BankTransaction(models.Model):
    """ERP-06: 은행 거래내역 및 전표 대사."""

    class Status(models.TextChoices):
        UNMATCHED = "UNMATCHED", "미대사"
        RECONCILED = "RECONCILED", "대사 완료"
        IGNORED = "IGNORED", "제외"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="bank_transactions")
    external_key = models.CharField("은행 원본 고유키", max_length=120)
    tx_date = models.DateField("거래일")
    amount = models.BigIntegerField("거래액(입금 +, 출금 -)")
    counterparty = models.CharField("거래처/적요", max_length=150, blank=True, default="")
    memo = models.CharField("비고", max_length=300, blank=True, default="")
    reconciled_entry = models.ForeignKey(
        JournalEntry, null=True, blank=True, on_delete=models.SET_NULL, related_name="bank_transactions"
    )
    status = models.CharField("대사 상태", max_length=20, choices=Status.choices, default=Status.UNMATCHED)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("church", "external_key")]
        ordering = ["-tx_date", "-id"]

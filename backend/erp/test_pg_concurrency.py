"""
PostgreSQL 환경 전용 동시성 테스트.
동일 예산 라인(1,000,000원)에 대해 600,000원 지출 신청 2건이 동시에 상신될 때
select_for_update 행 잠금으로 정확히 1건만 성공하고 1건은 예산 부족으로 거절되는지 검증한다.

실행 예 (로컬 PostgreSQL 연결 시):
  DATABASE_URL=postgresql://... python manage.py test erp.test_pg_concurrency -v 2
"""

from __future__ import annotations

import threading
from datetime import date
from unittest import skipUnless

from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection
from django.test import TransactionTestCase

from workspace.services import get_or_create_default_church

from .models import (
    BudgetCategory,
    BudgetDirection,
    BudgetItem,
    BudgetLine,
    BudgetVersion,
    FiscalYear,
)
from .services import create_expense_request, get_budget_line_balances, submit_expense_request

User = get_user_model()


@skipUnless(connection.vendor == "postgresql", "PostgreSQL 행 잠금(select_for_update) 실증 전용 테스트")
class PostgresBudgetConcurrencyTests(TransactionTestCase):
    def test_concurrent_expense_submissions_never_exceed_budget(self):
        church = get_or_create_default_church()
        user = User.objects.create_user(username="pg_conc_user", password="pw")
        approver = User.objects.create_user(username="pg_conc_approver", password="pw")

        fy = FiscalYear.objects.create(
            church=church, year=2027, start_date=date(2027, 1, 1), end_date=date(2027, 12, 31)
        )
        cat = BudgetCategory.objects.create(
            church=church, code="pg-mission", name="선교", direction=BudgetDirection.EXPENSE
        )
        item = BudgetItem.objects.create(
            church=church, category=cat, code="pg-domestic", name="국내선교", direction=BudgetDirection.EXPENSE
        )
        version = BudgetVersion.objects.create(
            church=church,
            fiscal_year=fy,
            version_no=1,
            title="동시성 테스트",
            status=BudgetVersion.Status.ACTIVE,
        )
        bl = BudgetLine.objects.create(version=version, item=item, amount=1000000)

        exp1 = create_expense_request(
            actor=user,
            church=church,
            budget_version=version,
            title="동시 신청 1",
            description="",
            lines_payload=[{"budget_line_id": bl.id, "amount": 600000}],
        )
        exp2 = create_expense_request(
            actor=user,
            church=church,
            budget_version=version,
            title="동시 신청 2",
            description="",
            lines_payload=[{"budget_line_id": bl.id, "amount": 600000}],
        )

        barrier = threading.Barrier(2)
        outcomes: list[str] = []
        lock = threading.Lock()

        def worker(expense):
            close_old_connections()
            barrier.wait()
            try:
                submit_expense_request(
                    actor=user,
                    expense=expense,
                    consultants=[],
                    approvers=[approver],
                    receivers=[],
                )
                with lock:
                    outcomes.append("OK")
            except ValueError:
                with lock:
                    outcomes.append("REJECTED")
            finally:
                close_old_connections()

        t1 = threading.Thread(target=worker, args=(exp1,))
        t2 = threading.Thread(target=worker, args=(exp2,))
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        self.assertEqual(sorted(outcomes), ["OK", "REJECTED"])
        bal = get_budget_line_balances(bl)
        self.assertEqual(bal["reserved_amount"], 600000)
        self.assertEqual(bal["available_amount"], 400000)

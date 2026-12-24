import json

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.urls import reverse

from approvals.models import Document as ApprovalDocument
from approvals.services import approve_or_consult, reject, withdraw_document
from workspace.models import Department, DepartmentMembership
from workspace.services import get_or_create_default_church

from .models import BudgetLine, BudgetReservation, ExpenseRequest
from .services import get_budget_line_balances

User = get_user_model()


class ChurchErpTests(TestCase):
    def setUp(self):
        self.church = get_or_create_default_church()
        self.dept_mission = Department.objects.create(church=self.church, name="선교위원회", code="mission")
        self.dept_finance = Department.objects.create(church=self.church, name="재정부", code="finance")

        self.finance = User.objects.create_user(username="erp_finance", password="pw")
        DepartmentMembership.objects.create(
            user=self.finance, department=self.dept_finance, role=DepartmentMembership.Role.FINANCE
        )

        self.requester = User.objects.create_user(username="erp_requester", password="pw")
        DepartmentMembership.objects.create(
            user=self.requester, department=self.dept_mission, role=DepartmentMembership.Role.MINISTER
        )

        self.approver = User.objects.create_user(username="erp_approver", password="pw")
        DepartmentMembership.objects.create(
            user=self.approver, department=self.dept_mission, role=DepartmentMembership.Role.CHAIR
        )

        self.outsider = User.objects.create_user(username="erp_outsider", password="pw")

    def test_budget_import_staging_formula_error_duplicate_and_approval_guard(self):
        self.client.force_login(self.finance)

        # 합성 예산 CSV (수식 오류 #REF!, 빈값 vs 0원, 수입/지출 동명 항목, 소계 포함)
        csv_bytes = (
            "구분,분류,항목,예산,산정근거\n"
            "수입,수입,지정헌금,5000000,합성 테스트\n"
            "지출,선교,국내선교지원,10000000,합성 테스트\n"
            "지출,기타,지정헌금,0,0원 편성\n"
            "지출,교육,신규사역,,미편성 빈칸\n"
            "지출,재정,오류항목,#REF!,원본 수식 오류\n"
            "지출,합계,지출 총계,10000000,소계행\n"
        ).encode("utf-8-sig")

        f1 = SimpleUploadedFile("synthetic_budget_2027.csv", csv_bytes, content_type="text/csv")
        res1 = self.client.post(reverse("erp:api_budget_imports"), {"file": f1, "year": "2027"})
        self.assertEqual(res1.status_code, 201)
        batch = res1.json()["batch"]
        self.assertEqual(batch["summary"]["formula_error_count"], 1)
        self.assertEqual(batch["summary"]["recalculated_income"], 5000000)
        self.assertEqual(batch["summary"]["recalculated_expense"], 10000000)

        # 동일 파일 해시 재업로드 중복 차단
        f_dup = SimpleUploadedFile("synthetic_budget_2027_copy.csv", csv_bytes, content_type="text/csv")
        res_dup = self.client.post(reverse("erp:api_budget_imports"), {"file": f_dup, "year": "2027"})
        self.assertEqual(res_dup.status_code, 400)

        # 업로드 배치와 연결된 초안 예산 생성
        ver_res = self.client.post(
            reverse("erp:api_budgets"),
            data=json.dumps(
                {
                    "year": 2027,
                    "title": "2027 합성 초안",
                    "source_import_batch_id": batch["id"],
                    "lines": [
                        {
                            "direction": "INCOME",
                            "category_name": "수입",
                            "item_name": "지정헌금",
                            "amount": 5000000,
                        },
                        {
                            "direction": "EXPENSE",
                            "category_name": "기타",
                            "item_name": "지정헌금",
                            "amount": 0,
                        },
                        {
                            "direction": "EXPENSE",
                            "category_name": "교육",
                            "item_name": "신규사역",
                            "amount": None,
                            "basis_note": "=SUM(A1:A2)",
                        },
                    ],
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(ver_res.status_code, 201)
        version_id = ver_res.json()["version"]["id"]
        lines = ver_res.json()["lines"]
        # 수입/지출 동명 항목 분리 및 0 vs None 구분 확인
        by_key = {(l["direction"], l["item_name"]): l for l in lines}
        self.assertEqual(by_key[("INCOME", "지정헌금")]["amount"], 5000000)
        self.assertEqual(by_key[("EXPENSE", "지정헌금")]["amount"], 0)
        self.assertIsNone(by_key[("EXPENSE", "신규사역")]["amount"])

        # 미해결 #REF! 오류가 있으면 예산 확정 차단
        approve_blocked = self.client.post(reverse("erp:api_budget_version_approve", args=[version_id]))
        self.assertEqual(approve_blocked.status_code, 400)

        # 불일치 행 검토 해소 후 확정 성공
        detail = self.client.get(reverse("erp:api_budget_import_detail", args=[batch["id"]])).json()
        err_row = next(r for r in detail["rows"] if r["has_formula_error"])
        resolve_res = self.client.post(
            reverse("erp:api_budget_import_resolve", args=[batch["id"]]),
            data=json.dumps({"row_id": err_row["id"], "stored_amount": 0, "resolution_note": "재정부 확인 완료"}),
            content_type="application/json",
        )
        self.assertEqual(resolve_res.status_code, 200)

        approve_ok = self.client.post(reverse("erp:api_budget_version_approve", args=[version_id]))
        self.assertEqual(approve_ok.status_code, 200)
        self.assertEqual(approve_ok.json()["version"]["status"], "ACTIVE")

        # 확정된 예산 버전은 직접 덮어쓰기 불가 (409)
        immutable_res = self.client.post(
            reverse("erp:api_budgets"),
            data=json.dumps({"year": 2027, "version_id": version_id, "lines": []}),
            content_type="application/json",
        )
        self.assertEqual(immutable_res.status_code, 409)

        # CSV 보고서 수식 주입 방지 검증 (=SUM -> '=SUM)
        csv_rep = self.client.get(reverse("erp:api_budget_execution_report") + "?year=2027&format=csv")
        self.assertEqual(csv_rep.status_code, 200)
        self.assertIn("'=SUM(A1:A2)", csv_rep.content.decode("utf-8-sig"))

    def test_expense_approval_reservation_reject_and_partial_payment_lifecycle(self):
        # 1) 재정부에서 2027 예산 생성 및 확정 (합성 금액 1,000,000원)
        self.client.force_login(self.finance)
        ver_res = self.client.post(
            reverse("erp:api_budgets"),
            data=json.dumps(
                {
                    "year": 2027,
                    "title": "2027 집행 테스트",
                    "lines": [
                        {
                            "direction": "EXPENSE",
                            "category_name": "선교",
                            "item_name": "국내선교지원",
                            "department_id": self.dept_mission.id,
                            "amount": 1000000,
                        }
                    ],
                }
            ),
            content_type="application/json",
        )
        version_id = ver_res.json()["version"]["id"]
        budget_line_id = ver_res.json()["lines"][0]["id"]
        self.assertEqual(
            self.client.post(reverse("erp:api_budget_version_approve", args=[version_id])).status_code,
            200,
        )

        # 비권한 사용자 예산/보고서 접근 차단 (403)
        self.client.force_login(self.outsider)
        self.assertEqual(self.client.get(reverse("erp:api_budgets")).status_code, 403)
        self.assertEqual(self.client.get(reverse("erp:api_budget_execution_report")).status_code, 403)

        # 2) 부서 담당자가 300,000원 지출 신청 작성 및 상신
        self.client.force_login(self.requester)
        exp_res = self.client.post(
            reverse("erp:api_expenses"),
            data=json.dumps(
                {
                    "budget_version_id": version_id,
                    "department_id": self.dept_mission.id,
                    "title": "국내선교 1차 지원",
                    "lines": [{"budget_line_id": budget_line_id, "amount": 300000, "memo": "교통비"}],
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(exp_res.status_code, 201)
        exp_id = exp_res.json()["expense"]["id"]

        sub_res = self.client.post(
            reverse("erp:api_expense_submit", args=[exp_id]),
            data=json.dumps({"approver_ids": [self.approver.id]}),
            content_type="application/json",
        )
        self.assertEqual(sub_res.status_code, 200)
        doc_id = sub_res.json()["expense"]["approval_document_id"]
        self.assertIsNotNone(doc_id)

        # 예약 반영 확인: 가용 700,000원, 예약 300,000원, 집행 0원
        bl = BudgetLine.objects.get(pk=budget_line_id)
        bal = get_budget_line_balances(bl)
        self.assertEqual(bal["reserved_amount"], 300000)
        self.assertEqual(bal["executed_amount"], 0)
        self.assertEqual(bal["available_amount"], 700000)

        # 가용 예산 초과(800,000원) 동시/추가 신청 상신 차단 (409)
        over_res = self.client.post(
            reverse("erp:api_expenses"),
            data=json.dumps(
                {
                    "budget_version_id": version_id,
                    "department_id": self.dept_mission.id,
                    "title": "예산 초과 신청",
                    "lines": [{"budget_line_id": budget_line_id, "amount": 800000}],
                }
            ),
            content_type="application/json",
        )
        over_id = over_res.json()["expense"]["id"]
        self.assertEqual(
            self.client.post(
                reverse("erp:api_expense_submit", args=[over_id]),
                data=json.dumps({"approver_ids": [self.approver.id]}),
                content_type="application/json",
            ).status_code,
            409,
        )

        # 3) 기존 결재 서비스로 반려 시 예약 자동 해제 -> 가용액 1,000,000원 복원
        doc = ApprovalDocument.objects.get(pk=doc_id)
        self.assertTrue(doc.content.startswith("[Hanabok ERP 지출결의] #"))
        reject(doc=doc, actor=self.approver, comment="증빙 보완 요청")
        bal_after_reject = get_budget_line_balances(bl)
        self.assertEqual(bal_after_reject["reserved_amount"], 0)
        self.assertEqual(bal_after_reject["available_amount"], 1000000)
        self.assertEqual(ExpenseRequest.objects.get(pk=exp_id).status, ExpenseRequest.Status.REJECTED)

        # 4) 재신청 -> 결재 완료(지급 대기) -> 부분 지급 -> 잔액 지급
        exp2_id = self.client.post(
            reverse("erp:api_expenses"),
            data=json.dumps(
                {
                    "budget_version_id": version_id,
                    "department_id": self.dept_mission.id,
                    "title": "국내선교 확정 지원",
                    "lines": [{"budget_line_id": budget_line_id, "amount": 300000}],
                }
            ),
            content_type="application/json",
        ).json()["expense"]["id"]
        sub2 = self.client.post(
            reverse("erp:api_expense_submit", args=[exp2_id]),
            data=json.dumps({"approver_ids": [self.approver.id]}),
            content_type="application/json",
        ).json()["expense"]
        doc2 = ApprovalDocument.objects.get(pk=sub2["approval_document_id"])
        approve_or_consult(doc=doc2, actor=self.approver, comment="승인")

        # 결재 완료 = 지급 대기(APPROVED). 실제 지급 전까지 예약 유지, 집행 0원
        self.assertEqual(ExpenseRequest.objects.get(pk=exp2_id).status, ExpenseRequest.Status.APPROVED)
        bal_approved = get_budget_line_balances(bl)
        self.assertEqual(bal_approved["reserved_amount"], 300000)
        self.assertEqual(bal_approved["executed_amount"], 0)

        # 신청자(비재정부)는 지급 확인 불가 (403)
        self.assertEqual(
            self.client.post(
                reverse("erp:api_expense_payments", args=[exp2_id]),
                data=json.dumps({"amount": 100000, "reference_no": "TX-001"}),
                content_type="application/json",
            ).status_code,
            403,
        )

        # 재정부 1차 부분 지급 (100,000원): 예약 200,000 + 집행 100,000 = 가용 700,000 (중복 차감 없음)
        self.client.force_login(self.finance)
        pay1 = self.client.post(
            reverse("erp:api_expense_payments", args=[exp2_id]),
            data=json.dumps({"amount": 100000, "reference_no": "TX-001"}),
            content_type="application/json",
        )
        self.assertEqual(pay1.status_code, 201)
        self.assertEqual(pay1.json()["expense"]["status"], ExpenseRequest.Status.PARTIALLY_PAID)
        bal_p1 = get_budget_line_balances(bl)
        self.assertEqual(bal_p1["reserved_amount"], 200000)
        self.assertEqual(bal_p1["executed_amount"], 100000)
        self.assertEqual(bal_p1["available_amount"], 700000)

        # 동일 참조번호 중복 지급 차단 (400)
        self.assertEqual(
            self.client.post(
                reverse("erp:api_expense_payments", args=[exp2_id]),
                data=json.dumps({"amount": 100000, "reference_no": "TX-001"}),
                content_type="application/json",
            ).status_code,
            400,
        )

        # 잔액 200,000원 지급 완료 -> 예약 0(CONVERTED), 집행 300,000, 가용 700,000
        pay2 = self.client.post(
            reverse("erp:api_expense_payments", args=[exp2_id]),
            data=json.dumps({"amount": 200000, "reference_no": "TX-002"}),
            content_type="application/json",
        )
        self.assertEqual(pay2.status_code, 201)
        self.assertEqual(pay2.json()["expense"]["status"], ExpenseRequest.Status.PAID)
        bal_p2 = get_budget_line_balances(bl)
        self.assertEqual(bal_p2["reserved_amount"], 0)
        self.assertEqual(bal_p2["executed_amount"], 300000)
        self.assertEqual(bal_p2["available_amount"], 700000)
        self.assertFalse(
            BudgetReservation.objects.filter(
                budget_line=bl, status=BudgetReservation.Status.ACTIVE
            ).exists()
        )

    def test_erp04_05_06_recurring_donations_funds_journal_and_bank(self):
        from members.models import Member

        self.client.force_login(self.finance)

        # 예산 항목 및 기금 생성
        ver_res = self.client.post(
            reverse("erp:api_budgets"),
            data=json.dumps(
                {
                    "year": 2027,
                    "title": "2027 확장 테스트",
                    "lines": [
                        {
                            "direction": "EXPENSE",
                            "category_name": "관리",
                            "item_name": "월세관리비",
                            "amount": 12000000,
                        }
                    ],
                }
            ),
            content_type="application/json",
        )
        item_id = ver_res.json()["lines"][0]["item_id"]

        # 1) ERP-04: 정기지출 등록 및 중복 없는 예정 건 생성 + 종료일 검증
        rec_res = self.client.post(
            reverse("erp:api_recurring_expenses"),
            data=json.dumps(
                {
                    "title": "교회당 월세",
                    "budget_item_id": item_id,
                    "vendor_name": "임대인(합성)",
                    "cycle": "MONTHLY",
                    "due_day": 25,
                    "expected_amount": 1000000,
                    "start_date": "2027-01-01",
                    "end_date": "2027-12-31",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(rec_res.status_code, 201)
        sched_id = rec_res.json()["schedule"]["id"]

        gen1 = self.client.post(
            reverse("erp:api_recurring_generate", args=[sched_id]),
            data=json.dumps({"occurrence_date": "2027-01-25"}),
            content_type="application/json",
        )
        self.assertEqual(gen1.status_code, 201)
        self.assertTrue(gen1.json()["created"])
        # 동일 (schedule, occurrence_date) 재호출 시 중복 생성 안 됨
        gen2 = self.client.post(
            reverse("erp:api_recurring_generate", args=[sched_id]),
            data=json.dumps({"occurrence_date": "2027-01-25"}),
            content_type="application/json",
        )
        self.assertEqual(gen2.status_code, 200)
        self.assertFalse(gen2.json()["created"])
        # 계약 종료일 초과 생성 차단 (400)
        gen_after = self.client.post(
            reverse("erp:api_recurring_generate", args=[sched_id]),
            data=json.dumps({"occurrence_date": "2028-01-25"}),
            content_type="application/json",
        )
        self.assertEqual(gen_after.status_code, 400)

        # 2) ERP-05: 지정기금 및 헌금 기록 + 성도 본인 열람 분리
        fund_res = self.client.post(
            reverse("erp:api_funds"),
            data=json.dumps(
                {
                    "code": "sabbatical",
                    "name": "안식년준비기금",
                    "opening_balance": 1000000,
                    "target_amount": 10000000,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(fund_res.status_code, 201)
        fund_id = fund_res.json()["fund"]["id"]

        member = Member.objects.create(
            church=self.church, member_no="M-DON-1", name="정헌금", user=self.requester
        )
        don_res = self.client.post(
            reverse("erp:api_donations"),
            data=json.dumps(
                {
                    "donated_date": "2027-01-10",
                    "member_id": member.id,
                    "allocations": [{"fund_id": fund_id, "amount": 500000, "purpose_note": "기금 적립"}],
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(don_res.status_code, 201)
        # 기금 잔액 = 기초 1,000,000 + 유입 500,000 = 1,500,000
        funds_list = self.client.get(reverse("erp:api_funds")).json()["funds"]
        self.assertEqual(funds_list[0]["ending_balance"], 1500000)

        # 타 사용자(outsider)는 본인 연결 헌금 없음 & 등록 불가 (403)
        self.client.force_login(self.outsider)
        self.assertEqual(len(self.client.get(reverse("erp:api_donations")).json()["donations"]), 0)
        self.assertEqual(
            self.client.post(
                reverse("erp:api_donations"),
                data=json.dumps({"allocations": [{"amount": 10000}]}),
                content_type="application/json",
            ).status_code,
            403,
        )

        # 3) ERP-06: 복식부기 차대균형, 역분개 및 은행 대사
        self.client.force_login(self.finance)
        acc_cash = self.client.post(
            reverse("erp:api_accounts"),
            data=json.dumps({"code": "1010", "name": "보통예금", "account_type": "ASSET"}),
            content_type="application/json",
        ).json()["account"]["id"]
        acc_rev = self.client.post(
            reverse("erp:api_accounts"),
            data=json.dumps({"code": "4010", "name": "헌금수입", "account_type": "REVENUE"}),
            content_type="application/json",
        ).json()["account"]["id"]

        # 차대 불균형 전표 차단 (400)
        unbalanced = self.client.post(
            reverse("erp:api_journal_entries"),
            data=json.dumps(
                {
                    "year": 2027,
                    "description": "불균형 전표",
                    "lines": [
                        {"account_id": acc_cash, "debit": 500000, "credit": 0},
                        {"account_id": acc_rev, "debit": 0, "credit": 400000},
                    ],
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(unbalanced.status_code, 400)

        # 정상 복식부기 전표 확정
        je_res = self.client.post(
            reverse("erp:api_journal_entries"),
            data=json.dumps(
                {
                    "year": 2027,
                    "description": "주일헌금 입금",
                    "lines": [
                        {"account_id": acc_cash, "debit": 500000, "credit": 0},
                        {"account_id": acc_rev, "debit": 0, "credit": 500000},
                    ],
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(je_res.status_code, 201)
        je_id = je_res.json()["entry"]["id"]

        # 은행 거래 등록 + 중복 키 차단 + 전표 대사
        tx_res = self.client.post(
            reverse("erp:api_bank_reconciliations"),
            data=json.dumps(
                {
                    "external_key": "BANK-20270110-001",
                    "tx_date": "2027-01-10",
                    "amount": 500000,
                    "counterparty": "주일헌금",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(tx_res.status_code, 201)
        tx_id = tx_res.json()["transaction"]["id"]
        self.assertEqual(
            self.client.post(
                reverse("erp:api_bank_reconciliations"),
                data=json.dumps(
                    {"external_key": "BANK-20270110-001", "tx_date": "2027-01-10", "amount": 500000}
                ),
                content_type="application/json",
            ).status_code,
            409,
        )
        rec_tx = self.client.post(
            reverse("erp:api_bank_reconciliations"),
            data=json.dumps({"bank_transaction_id": tx_id, "journal_entry_id": je_id}),
            content_type="application/json",
        )
        self.assertEqual(rec_tx.status_code, 200)
        self.assertEqual(rec_tx.json()["transaction"]["status"], "RECONCILED")

        # 확정 전표 역분개
        rev_res = self.client.post(
            reverse("erp:api_journal_entry_reverse", args=[je_id]),
            data=json.dumps({"reason": "계정 정정"}),
            content_type="application/json",
        )
        self.assertEqual(rev_res.status_code, 201)

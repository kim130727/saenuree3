from __future__ import annotations

from approvals.permissions import is_chair
from workspace.models import Department, DepartmentMembership
from workspace.permissions import can_access_department, is_workspace_admin

from .models import ExpenseRequest


def is_finance_admin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if is_workspace_admin(user):
        return True
    return DepartmentMembership.objects.filter(
        user=user,
        is_active=True,
        role__in=[DepartmentMembership.Role.CHURCH_ADMIN, DepartmentMembership.Role.FINANCE],
    ).exists()


def can_view_budget(user, department: Department | None = None) -> bool:
    if not user or not user.is_authenticated:
        return False
    if is_finance_admin(user) or is_chair(user):
        return True
    if DepartmentMembership.objects.filter(
        user=user,
        is_active=True,
        role__in=[
            DepartmentMembership.Role.PASTOR,
            DepartmentMembership.Role.CHAIR,
            DepartmentMembership.Role.APPROVER,
        ],
    ).exists():
        return True
    if department is not None and can_access_department(user, department):
        return True
    return False


def can_manage_budget(user) -> bool:
    return is_finance_admin(user)


def can_approve_budget(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    return is_finance_admin(user) or is_chair(user)


def can_create_expense(user, department: Department | None = None) -> bool:
    if not user or not user.is_authenticated:
        return False
    if is_finance_admin(user) or is_chair(user):
        return True
    if department is not None:
        return can_access_department(user, department)
    return DepartmentMembership.objects.filter(
        user=user,
        is_active=True,
        role__in=[
            DepartmentMembership.Role.CHURCH_ADMIN,
            DepartmentMembership.Role.PASTOR,
            DepartmentMembership.Role.MINISTER,
            DepartmentMembership.Role.CHAIR,
            DepartmentMembership.Role.APPROVER,
            DepartmentMembership.Role.FINANCE,
        ],
    ).exists()


def can_view_expense(user, expense: ExpenseRequest) -> bool:
    if not user or not user.is_authenticated:
        return False
    if is_finance_admin(user) or is_chair(user):
        return True
    if expense.requested_by_id == user.id:
        return True
    if expense.department_id and can_access_department(user, expense.department):
        return True
    if expense.approval_document_id:
        if expense.approval_document.lines.filter(user_id=user.id).exists():
            return True
    return False


def can_confirm_payment(user) -> bool:
    """지급 확인은 재정부/관리자만 수행할 수 있다."""
    return is_finance_admin(user)


def can_manage_donations(user) -> bool:
    """헌금 전체 조회/기록은 재정부/관리자만 가능하다(교적담당/목회자 기본 불가)."""
    return is_finance_admin(user)


def can_manage_accounting(user) -> bool:
    """복식부기 전표 확정/역분개 및 은행 대사는 재정부/관리자만 가능하다."""
    return is_finance_admin(user)

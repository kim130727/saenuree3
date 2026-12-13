from __future__ import annotations

from approvals.permissions import CHAIR_GROUP, is_chair

from .models import Department, DepartmentMembership, OfficeDocument


def is_workspace_admin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    return DepartmentMembership.objects.filter(
        user=user,
        is_active=True,
        role=DepartmentMembership.Role.CHURCH_ADMIN,
    ).exists()


def get_user_department_ids(user) -> set[int]:
    if not user or not user.is_authenticated:
        return set()
    return set(
        DepartmentMembership.objects.filter(user=user, is_active=True).values_list(
            "department_id", flat=True
        )
    )


def get_user_roles(user) -> list[str]:
    """
    서버 측 실제 권한 기준 역할을 반환한다.
    Profile.role(표시용 캐시)은 단독 권한 기준으로 사용하지 않는다.
    """
    if not user or not user.is_authenticated:
        return []
    roles: set[str] = set()
    if user.is_superuser:
        roles.add("SYSTEM_ADMIN")
    if is_chair(user) or user.groups.filter(name=CHAIR_GROUP).exists():
        roles.add("CHAIR")
    dept_roles = DepartmentMembership.objects.filter(
        user=user, is_active=True
    ).values_list("role", flat=True)
    roles.update(dept_roles)
    if not roles:
        roles.add("MEMBER")
    return sorted(roles)


def can_access_department(user, department: Department) -> bool:
    if not user or not user.is_authenticated:
        return False
    if is_workspace_admin(user):
        return True
    return DepartmentMembership.objects.filter(
        user=user, department=department, is_active=True
    ).exists()


def can_view_office_document(user, doc: OfficeDocument) -> bool:
    if not user or not user.is_authenticated or doc.is_deleted:
        return False
    if is_workspace_admin(user):
        return True
    if doc.created_by_id == user.id:
        return True
    if doc.visibility == OfficeDocument.Visibility.OFFICIAL:
        return True
    if doc.visibility == OfficeDocument.Visibility.DEPARTMENT and doc.department_id:
        return DepartmentMembership.objects.filter(
            user=user, department_id=doc.department_id, is_active=True
        ).exists()
    return False


def can_edit_office_document(user, doc: OfficeDocument) -> bool:
    if not user or not user.is_authenticated or doc.is_deleted:
        return False
    if is_workspace_admin(user):
        return True
    if doc.created_by_id == user.id:
        return True
    if doc.visibility == OfficeDocument.Visibility.DEPARTMENT and doc.department_id:
        return DepartmentMembership.objects.filter(
            user=user,
            department_id=doc.department_id,
            is_active=True,
            role__in=[
                DepartmentMembership.Role.CHURCH_ADMIN,
                DepartmentMembership.Role.PASTOR,
                DepartmentMembership.Role.MINISTER,
                DepartmentMembership.Role.CHAIR,
                DepartmentMembership.Role.APPROVER,
                DepartmentMembership.Role.FINANCE,
                DepartmentMembership.Role.MEMBER,
            ],
        ).exists()
    return False

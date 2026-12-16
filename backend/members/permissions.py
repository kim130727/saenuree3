from __future__ import annotations

from workspace.models import DepartmentMembership
from workspace.permissions import is_workspace_admin

from .models import Member


def can_manage_members(user) -> bool:
    """
    교적 등록/수정/목록 조회 권한.
    Profile.role(표시용 캐시)은 사용하지 않고 DepartmentMembership 및 superuser만 기준으로 삼는다.
    """
    if not user or not user.is_authenticated:
        return False
    if is_workspace_admin(user):
        return True
    return DepartmentMembership.objects.filter(
        user=user,
        is_active=True,
        role__in=[
            DepartmentMembership.Role.CHURCH_ADMIN,
            DepartmentMembership.Role.PASTOR,
            DepartmentMembership.Role.MINISTER,
        ],
    ).exists()


def can_view_member(user, member: Member) -> bool:
    if not user or not user.is_authenticated:
        return False
    if can_manage_members(user):
        return True
    # 검증된 본인 User 연결만 자기 교적 열람 허용 (가족관계만으로 타인 열람 불가)
    return bool(member.user_id and member.user_id == user.id)


def can_import_members(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if is_workspace_admin(user):
        return True
    return DepartmentMembership.objects.filter(
        user=user,
        is_active=True,
        role=DepartmentMembership.Role.PASTOR,
    ).exists()


def can_manage_pastoral_care(user) -> bool:
    """목양/심방/상담 기록은 목회자·사역자·관리자만 접근 가능하다(재정부/일반성도 차단)."""
    if not user or not user.is_authenticated:
        return False
    if is_workspace_admin(user):
        return True
    return DepartmentMembership.objects.filter(
        user=user,
        is_active=True,
        role__in=[DepartmentMembership.Role.PASTOR, DepartmentMembership.Role.MINISTER],
    ).exists()


def can_view_pastoral_care(user, care) -> bool:
    if not user or not user.is_authenticated:
        return False
    if is_workspace_admin(user):
        return True
    is_pastor = DepartmentMembership.objects.filter(
        user=user, is_active=True, role=DepartmentMembership.Role.PASTOR
    ).exists()
    if care.visibility == care.Visibility.ASSIGNED_ONLY:
        return care.assigned_staff_id == user.id or is_pastor
    if care.visibility == care.Visibility.PASTOR_ONLY:
        return is_pastor
    return can_manage_pastoral_care(user)

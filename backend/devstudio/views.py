import json
import os
import re
import subprocess
from datetime import timedelta
from functools import wraps

from django.conf import settings
from django.db import IntegrityError, OperationalError, connection, transaction
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from workspace.permissions import is_workspace_admin

from .models import DevRun, DevTask

PROVIDERS = ("Codex", "Antigravity", "Claude Code")
CHECKS = ("frontend-build", "backend-tests")
ACTIVE = ("RESERVED", "SUBMITTED")
LEASE = timedelta(hours=2)


def error(message, status=400):
    return JsonResponse({"detail": message}, status=status)


def endpoint(*methods, admin_only=False):
    def decorate(view):
        @never_cache
        @require_http_methods(methods)
        @wraps(view)
        def handle(request, **kwargs):
            if not request.user.is_authenticated:
                return error("로그인이 필요합니다.", 401)
            admin = is_workspace_admin(request.user)
            if admin_only and not admin:
                return error("관리자 권한이 필요합니다.", 403)
            try:
                data = json.loads(request.body or b"{}")
            except ValueError:
                return error("잘못된 요청입니다.")
            if not isinstance(data, dict):
                return error("잘못된 요청입니다.")
            try:
                return view(request.user, admin, data, method=request.method, **kwargs)
            except (DevTask.DoesNotExist, DevRun.DoesNotExist):
                return error("업무 또는 작업을 찾을 수 없습니다.", 404)
            except IntegrityError:
                return error("이미 예약된 업무가 있습니다. 목록을 새로고침해 주세요.", 409)
            except OperationalError as exc:
                if connection.vendor == "sqlite" and "locked" in str(exc).lower():
                    return error("다른 요청이 처리 중입니다. 잠시 후 다시 시도하세요.", 409)
                raise
        return handle
    return decorate


def specification(task):
    return {key: getattr(task, key) for key in (
        "title", "objective", "allowed_paths", "acceptance", "check_id", "priority", "revision",
    )}


def save_task(task, data):
    for field in ("title", "objective", "allowed_paths", "acceptance"):
        value = data.get(field)
        if not isinstance(value, str) or not 0 < len(value.strip()) <= (120 if field == "title" else 2000):
            return error("제목은 120자, 나머지 필수 항목은 2,000자 이내로 입력하세요.")
        setattr(task, field, value.strip())
    for path in task.allowed_paths.splitlines():
        if (not re.fullmatch(r"(frontend/(src|tests)|backend/(workspace|devstudio)|docs)/[\w./*-]+", path)
                or ".." in path or "/." in path or "//" in path):
            return error("허용된 폴더 아래의 상대 경로를 한 줄에 하나씩 입력하세요.")
    if (data.get("check_id") not in CHECKS or type(data.get("priority")) is not int
            or data["priority"] not in (1, 2, 3)):
        return error("검사와 우선순위를 확인하세요.")
    task.check_id = data["check_id"]
    task.priority = data["priority"]
    task.save()
    return JsonResponse({"id": task.pk})


def expire():
    DevRun.objects.filter(status="RESERVED", expires_at__lte=timezone.now()).update(
        status="EXPIRED", ended_at=timezone.now(),
    )


@endpoint("GET", "POST")
def tasks(user, admin, data, method):
    if method == "POST":
        if not admin:
            return error("관리자 권한이 필요합니다.", 403)
        return save_task(DevTask(created_by=user), data)
    active = DevRun.objects.filter(status__in=ACTIVE).exclude(
        status="RESERVED", expires_at__lte=timezone.now(),
    ).select_related("user")
    runs = {run.task_id: run for run in active}
    items = []
    for task in DevTask.objects.filter(archived=False).order_by("priority", "-id"):
        run = runs.get(task.pk)
        item = dict(specification(task), id=task.pk, status=run.status if run else "OPEN")
        if run and (admin or run.user_id == user.pk):
            item["run"] = {
                "id": run.pk, "mine": run.user_id == user.pk,
                "participant": run.user.get_username(), "provider": run.provider,
                "base_sha": run.base_sha, "expires_at": run.expires_at, "pr_url": run.pr_url,
            }
        items.append(item)
    return JsonResponse({"admin": admin, "tasks": items})


@endpoint("PUT", "DELETE", admin_only=True)
@transaction.atomic
def edit(user, admin, data, pk, method):
    task = DevTask.objects.select_for_update().get(pk=pk, archived=False)
    expire()
    if task.revision != data.get("revision") or task.devrun_set.filter(status__in=ACTIVE).exists():
        return error("변경되었거나 참여 중인 업무입니다.", 409)
    if method == "DELETE":
        task.archived = True
        task.save(update_fields=["archived"])
        return JsonResponse({"id": pk})
    task.revision += 1
    return save_task(task, data)


def main_sha():
    sha = os.getenv("DEVSTUDIO_MAIN_SHA")
    if not sha:
        try:
            sha = subprocess.check_output(
                ["git", "rev-parse", "--verify", "refs/remotes/origin/main^{commit}"],
                cwd=settings.BASE_DIR, text=True, timeout=3, stderr=subprocess.DEVNULL,
            ).strip()
        except (OSError, subprocess.SubprocessError):
            return None
    return sha if re.fullmatch("[0-9a-f]{40}", sha) else None


@endpoint("POST")
@transaction.atomic
def claim(user, admin, data, pk, method):
    # Acquire SQLite's write lock before reading the task. PostgreSQL locks the row below.
    expire()
    task = DevTask.objects.select_for_update().get(pk=pk, archived=False)
    if data.get("provider") not in PROVIDERS:
        return error("지원하는 도구를 선택하세요.")
    if task.revision != data.get("revision"):
        return error("업무 내용이 변경되었습니다. 다시 확인하세요.", 409)
    if task.devrun_set.filter(status__in=ACTIVE).exists():
        return error("이미 참여 중인 업무입니다.", 409)
    sha = main_sha()
    if not sha:
        return error("main 기준 커밋을 확인할 수 없어 예약하지 않았습니다.", 503)
    run = DevRun.objects.create(
        task=task, user=user, provider=data["provider"], base_sha=sha,
        specification=specification(task), expires_at=timezone.now() + LEASE,
    )
    return JsonResponse({"id": run.pk}, status=201)


@endpoint("POST")
@transaction.atomic
def transition(user, admin, data, pk, action, method):
    run = DevRun.objects.select_for_update().get(pk=pk, user=user)
    now = timezone.now()
    if run.status != "RESERVED" or run.expires_at <= now:
        return error("이미 종료되었거나 만료된 예약입니다.", 409)
    if action == "extend":
        run.expires_at = now + LEASE
    elif action == "cancel":
        run.status = "CANCELLED"
        run.ended_at = now
    elif action == "submit":
        url = data.get("pr_url")
        if not isinstance(url, str) or not re.fullmatch(
            r"https://github\.com/kim130727/saenuree3/pull/[1-9][0-9]{0,9}", url,
        ):
            return error("saenuree3 저장소의 GitHub PR 주소를 입력하세요.")
        run.pr_url = url
        run.status = "SUBMITTED"
        run.ended_at = now
    else:
        return error("지원하지 않는 작업입니다.")
    run.save()
    return JsonResponse({"status": run.status})

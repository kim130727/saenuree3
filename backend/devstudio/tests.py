from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connections
from django.test import Client, TestCase, TransactionTestCase
from django.utils import timezone

from .models import DevRun, DevTask

API = "/api/devstudio/"
SPEC = dict(title="일정", objective="모바일", allowed_paths="frontend/src/App.tsx",
            acceptance="360px", check_id="frontend-build", priority=1)
CLAIM = dict(provider="Codex", revision=1)


@patch("devstudio.views.main_sha", return_value="a" * 40)
class StudioTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.admin = users.create(username="admin", is_superuser=True)
        self.members = [users.create(username=str(i)) for i in range(3)]
        self.task = DevTask.objects.create(**SPEC, created_by=self.admin)
        self.path = f"tasks/{self.task.pk}/"

    def call(self, user, path, data=None, method="post"):
        self.client.force_login(user)
        return getattr(self.client, method)(API + path, data or {}, content_type="application/json")

    def test_permissions_crud(self, sha):
        self.assertEqual(self.client.get(API + "tasks/").status_code, 401)
        self.assertEqual(self.call(self.members[0], "tasks/", SPEC).status_code, 403)
        self.assertEqual(self.call(self.admin, "tasks/", SPEC).status_code, 200)
        for method in ("put", "delete"):
            self.assertEqual(self.call(self.members[1], self.path, SPEC, method).status_code, 403)
        updated = dict(SPEC, revision=1, title="수정")
        self.assertEqual(self.call(self.admin, self.path, updated, "put").status_code, 200)
        self.assertEqual(self.call(self.members[0], self.path + "claim/", CLAIM).status_code, 409)
        self.assertEqual(self.call(self.admin, self.path, {"revision": 2}, "delete").status_code, 200)
        self.assertEqual(self.client.get(API + "tasks/").json()["tasks"][0]["title"], "일정")

    def test_session_login(self, sha):
        user = self.members[0]
        user.set_password("local-test")
        user.save()
        client = Client(enforce_csrf_checks=True)
        token = client.get("/api/v1/me/").json()["csrf_token"]
        login = client.post("/api/v1/auth/login/", {"username": user.username, "password": "local-test"},
                            content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertTrue(login.json()["authenticated"])
        path = API + self.path + "claim/"
        self.assertEqual(client.post(path, CLAIM, content_type="application/json").status_code, 403)
        self.assertEqual(client.post(path, CLAIM, content_type="application/json",
                                     HTTP_X_CSRFTOKEN=login.json()["csrf_token"]).status_code, 201)

    def test_competing_claims(self, sha):
        results = [self.call(u, self.path + "claim/", CLAIM).status_code for u in self.members]
        self.assertEqual(results, [201, 409, 409])
        self.assertNotIn("run", self.client.get(API + "tasks/").json()["tasks"][0])
        self.assertEqual(DevRun.objects.count(), 1)
        self.assertEqual(self.call(self.admin, self.path, CLAIM, "delete").status_code, 409)
        other = DevTask.objects.create(**SPEC, created_by=self.admin)
        self.assertEqual(self.call(self.members[0], f"tasks/{other.pk}/claim/", CLAIM).status_code, 409)

    def test_three_participants(self, sha):
        for member, provider in zip(self.members, ["Codex", "Antigravity", "Claude Code"]):
            task = DevTask.objects.create(**SPEC, created_by=self.admin)
            result = self.call(member, f"tasks/{task.pk}/claim/", dict(CLAIM, provider=provider))
            self.assertEqual(result.status_code, 201)
        self.assertEqual(DevRun.objects.filter(base_sha="a"*40).count(), 3)

    def test_expire_cancel(self, sha):
        member = self.members[0]
        self.call(member, self.path + "claim/", CLAIM)
        run = DevRun.objects.get()
        path = f"runs/{run.pk}/"
        self.assertEqual(self.call(self.members[1], path + "cancel/").status_code, 404)
        self.assertEqual(self.call(member, path + "extend/").status_code, 200)
        DevRun.objects.update(expires_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.call(member, path + "extend/").status_code, 409)
        new = self.call(self.members[1], self.path + "claim/", CLAIM).json()["id"]
        self.assertEqual(self.call(self.members[1], f"runs/{new}/cancel/").status_code, 200)
        run.refresh_from_db()
        self.assertEqual(run.status, "EXPIRED")

    def test_submission(self, sha):
        member = self.members[0]
        pk = self.call(member, self.path + "claim/", CLAIM).json()["id"]
        path = f"runs/{pk}/submit/"
        url = {"pr_url": "https://github.com/kim130727/saenuree3/pull/23"}
        self.assertEqual(self.call(self.members[1], path, url).status_code, 404)
        self.assertEqual(self.call(member, path, {"pr_url": "https://example.org"}).status_code, 400)
        self.assertEqual(self.call(member, path, url).json()["status"], "SUBMITTED")
        self.assertEqual(self.call(self.members[2], self.path + "claim/", CLAIM).status_code, 409)

    def test_invalid_input(self, sha):
        for change in (dict(check_id="shell"), dict(allowed_paths="docs/../.env"),
                       dict(allowed_paths="backend/accounts/**")):
            self.assertEqual(self.call(self.admin, "tasks/", dict(SPEC, **change)).status_code, 400)
        sha.return_value = None
        self.assertEqual(self.call(self.members[0], self.path + "claim/", CLAIM).status_code, 503)
        self.assertFalse(DevRun.objects.exists())


class ConcurrentClaims(TransactionTestCase):
    @patch("devstudio.views.main_sha", return_value="a" * 40)
    def test_simultaneous_claims(self, sha):
        clients = []
        for i in range(3):
            user = get_user_model().objects.create(username=f"member{i}")
            client = Client()
            client.force_login(user)
            clients.append(client)
        task = DevTask.objects.create(**SPEC, created_by=user)
        barrier = Barrier(3)

        def reserve(client):
            try:
                barrier.wait(timeout=5)
                return client.post(f"{API}tasks/{task.pk}/claim/", CLAIM,
                                   content_type="application/json").status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=3) as pool:
            self.assertEqual(sorted(pool.map(reserve, clients)), [201, 409, 409])
        self.assertEqual(DevRun.objects.count(), 1)

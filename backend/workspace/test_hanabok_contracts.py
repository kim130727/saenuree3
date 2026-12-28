"""Exercise the host contract before swapping any embedded product for a package."""
import hashlib
import json
from pathlib import Path
from string import Formatter

from django.contrib.auth import get_user_model
from django.test import Client, SimpleTestCase, TestCase
from django.urls import resolve, reverse

from members.models import Member

from .models import Department, DepartmentMembership
from .services import get_or_create_default_church

ROOT = Path(__file__).resolve().parents[2]
ROUTES = json.loads((ROOT / "contracts/v1/routes.json").read_text(encoding="utf-8"))


class HostContractTests(SimpleTestCase):
    def test_product_versions(self):
        products = json.loads((ROOT / "products.json").read_text(encoding="utf-8"))
        lock = json.loads((ROOT / "frontend/package-lock.json").read_text(encoding="utf-8"))["packages"]
        repositories = {
            "office": "hanabok-office",
            "approval-erp": "hanabok-erp",
            "members": "hanabok-members",
        }
        self.assertEqual(set(products), set(repositories))
        for key, repository in repositories.items():
            with self.subTest(product=key):
                product = products[key]
                self.assertEqual(product["repository"], repository)
                self.assertEqual(product["source"], "package")
                package = product["package"]
                self.assertEqual(package, repository.replace("hanabok-", "@hanabok/"))
                self.assertRegex(product["commit"], r"^[a-f0-9]{40}$")
                archive = f"vendor/{repository}-{product['version']}.tgz"
                self.assertEqual(lock[""]["dependencies"][package], "file:" + archive)
                installed = lock["node_modules/" + package]
                self.assertEqual(installed["resolved"], "file:" + archive)
                self.assertEqual(installed["version"], product["version"])
                digest = hashlib.sha256((ROOT / "frontend" / archive).read_bytes()).hexdigest()
                self.assertEqual(digest, product["sha256"].lower())
                self.assertEqual(product["api"], "v1")
                self.assertRegex(product["version"], r"^(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}$")
        self.assertEqual(products["approval-erp"]["members"], products["members"]["version"])

    def test_public_paths(self):
        for name, path in ROUTES.items():
            with self.subTest(name=name):
                params = {key: 17 for _, key, _, _ in Formatter().parse(path) if key}
                url = path.format(**params)
                self.assertEqual(reverse(name, kwargs=params), url)
                self.assertEqual(resolve(url).view_name, name)


class SharedSessionTests(TestCase):
    def test_single_session_across_products(self):
        client = Client(enforce_csrf_checks=True)
        church = get_or_create_default_church()
        dept = Department.objects.create(church=church, code="demo", name="테스트 부서")
        user = get_user_model().objects.create_user(username="demo-user", password="demo-only")
        DepartmentMembership.objects.create(user=user, department=dept, role=DepartmentMembership.Role.MEMBER)
        Member.objects.create(church=church, member_no="M-01", name="가상 교인")
        own = Member.objects.create(church=church, member_no="M-02", name="본인", user=user)

        lists = {
            "workspace:api_documents": "documents",
            "workspace:api_approvals_summary": "inbox",
            "erp:api_expenses": "expenses",
            "members:api_members": "members",
        }
        guest = client.get(ROUTES["workspace:api_me"]).json()
        self.assertFalse(guest["authenticated"])
        self.assertIsNone(guest["user"])
        credentials = {"username": user.username, "password": "demo-only"}
        login = ROUTES["workspace:api_login"]
        self.assertEqual(client.post(login, credentials, content_type="application/json").status_code, 403)
        session = client.post(login, credentials, content_type="application/json",
                              HTTP_X_CSRFTOKEN=guest["csrf_token"]).json()
        self.assertTrue(session["authenticated"])
        self.assertEqual(session["church"]["id"], church.pk)
        self.assertEqual(session["user"]["id"], user.pk)
        self.assertEqual(session["user"]["departments"][0]["department_id"], dept.pk)
        self.assertIn("MEMBER", session["user"]["roles"])
        for name, key in lists.items():
            with self.subTest(name=name):
                response = client.get(ROUTES[name])
                self.assertEqual(response.status_code, 200)
                self.assertIsInstance(response.json()[key], list)
        result = client.get(ROUTES["members:api_members"]).json()
        self.assertFalse(result["can_manage"])
        self.assertEqual([item["id"] for item in result["members"]], [own.pk])
        self.assertEqual(client.get(ROUTES["members:api_pastoral_care"]).status_code, 403)
        self.assertEqual(client.get(ROUTES["erp:api_budgets"]).status_code, 403)
        logout = client.post(ROUTES["workspace:api_logout"], HTTP_X_CSRFTOKEN=session["csrf_token"])
        self.assertEqual(logout.status_code, 200)
        for name in lists:
            with self.subTest(logged_out=name):
                self.assertEqual(client.get(ROUTES[name]).status_code, 401)

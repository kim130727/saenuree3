from django.contrib.auth import get_user_model
from django.test import TestCase


class WorkspaceNavigationTests(TestCase):
    def test_public_auth_pages_do_not_advertise_approvals(self):
        for url in ["/accounts/login/", "/accounts/signup/"]:
            response = self.client.get(url)
            self.assertNotContains(response, "전자결재")
            self.assertNotContains(response, 'href="/approvals/')

    def test_workspace_session_opens_approval_pages(self):
        self.assertRedirects(self.client.get("/approvals/docs/"), "/accounts/login/?next=/approvals/docs/")
        user = get_user_model().objects.create_user(username="navigation")
        self.client.force_login(user)
        response = self.client.get("/approvals/docs/")
        self.assertContains(response, 'href="/?workspace=approvals"')
        self.assertContains(response, 'href="/?workspace=home"')
        self.assertContains(response, 'aria-current="page"')
        self.assertTrue(self.client.get("/api/v1/me/").json()["authenticated"])

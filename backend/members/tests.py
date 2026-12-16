import json

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.urls import reverse

from workspace.models import AuditLog, Department, DepartmentMembership
from workspace.services import get_or_create_default_church

from .models import Member

User = get_user_model()


class ChurchMembersTests(TestCase):
    def setUp(self):
        self.church = get_or_create_default_church()
        self.dept = Department.objects.create(church=self.church, name="교구행정", code="parish-admin")

        self.pastor = User.objects.create_user(username="chms_pastor", password="pw")
        DepartmentMembership.objects.create(
            user=self.pastor, department=self.dept, role=DepartmentMembership.Role.PASTOR
        )

        self.member_user = User.objects.create_user(username="chms_saint", password="pw")
        self.other_user = User.objects.create_user(username="chms_other", password="pw")

    def test_member_crud_minor_masking_and_permission_isolation(self):
        self.client.force_login(self.pastor)

        # 1) 로그인 계정 없는 성도 및 아동 등록
        res_adult = self.client.post(
            reverse("members:api_members"),
            data=json.dumps(
                {
                    "name": "김성도",
                    "phone": "010-1111-2222",
                    "position": "집사",
                    "status": "ACTIVE",
                    "user_id": self.member_user.id,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(res_adult.status_code, 201)
        adult_id = res_adult.json()["member"]["id"]

        res_minor = self.client.post(
            reverse("members:api_members"),
            data=json.dumps(
                {
                    "name": "김어린이",
                    "phone": "010-9999-8888",
                    "position": "유초등부",
                    "status": "ACTIVE",
                    "is_minor": True,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(res_minor.status_code, 201)
        minor_id = res_minor.json()["member"]["id"]
        # 아동 연락처는 기본 응답에서 비노출
        self.assertEqual(res_minor.json()["member"]["phone"], "")

        # 감사로그에 전화번호 원문이 기록되지 않아야 함
        audit = AuditLog.objects.filter(action="MEMBER_CREATE", target_id=str(adult_id)).first()
        self.assertIsNotNone(audit)
        self.assertNotIn("010-1111-2222", json.dumps(audit.metadata_json, ensure_ascii=False))

        # 가정 연결 (가족관계만으로 타인 교적 열람 권한이 부여되지 않아야 함)
        hh_res = self.client.post(
            reverse("members:api_households"),
            data=json.dumps({"display_name": "김성도 가정", "member_id": adult_id, "relation": "HEAD"}),
            content_type="application/json",
        )
        self.assertEqual(hh_res.status_code, 201)
        hh_no = hh_res.json()["household"]["household_no"]
        self.client.post(
            reverse("members:api_households"),
            data=json.dumps(
                {"household_no": hh_no, "display_name": "김성도 가정", "member_id": minor_id, "relation": "CHILD"}
            ),
            content_type="application/json",
        )

        # 2) 일반 성도는 본인 연결 교적만 열람 가능, 타인(가족 포함) 열람/등록 차단
        self.client.force_login(self.member_user)
        list_res = self.client.get(reverse("members:api_members"))
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.json()["members"]), 1)
        self.assertEqual(list_res.json()["members"][0]["id"], adult_id)

        self.assertEqual(
            self.client.get(reverse("members:api_member_detail", args=[adult_id])).status_code, 200
        )
        self.assertEqual(
            self.client.get(reverse("members:api_member_detail", args=[minor_id])).status_code, 403
        )
        self.assertEqual(
            self.client.post(
                reverse("members:api_members"),
                data=json.dumps({"name": "무단등록"}),
                content_type="application/json",
            ).status_code,
            403,
        )

        # 미연결 타 사용자 접근 차단
        self.client.force_login(self.other_user)
        self.assertEqual(
            self.client.get(reverse("members:api_member_detail", args=[adult_id])).status_code, 403
        )

    def test_member_csv_staging_duplicate_detection_and_apply(self):
        self.client.force_login(self.pastor)
        Member.objects.create(
            church=self.church, member_no="M-EXISTING", name="박기존", phone="010-2222-3333"
        )

        csv_content = (
            "교적번호,성명,연락처,직분,상태\n"
            "M-EXISTING,박기존,010-2222-3333,집사,재적\n"
            "M-NEW-01,이새가족,010-3333-4444,성도,새가족\n"
            "M-BAD-01,,010-0000-0000,성도,재적\n"
        ).encode("utf-8-sig")

        upload = SimpleUploadedFile("members_sample.csv", csv_content, content_type="text/csv")
        stage_res = self.client.post(reverse("members:api_member_imports"), {"file": upload})
        self.assertEqual(stage_res.status_code, 201)
        batch = stage_res.json()["batch"]
        self.assertEqual(batch["summary"]["total_rows"], 3)
        self.assertEqual(batch["summary"]["valid_rows"], 1)
        self.assertEqual(batch["summary"]["duplicate_rows"], 1)
        self.assertEqual(batch["summary"]["error_rows"], 1)

        apply_res = self.client.post(reverse("members:api_member_import_apply", args=[batch["id"]]))
        self.assertEqual(apply_res.status_code, 200)
        self.assertEqual(apply_res.json()["created"], 1)
        self.assertEqual(apply_res.json()["skipped"], 2)
        self.assertTrue(Member.objects.filter(church=self.church, member_no="M-NEW-01").exists())

    def test_chms03_newcomer_attendance_and_pastoral_care_isolation(self):
        self.client.force_login(self.pastor)
        newcomer = Member.objects.create(
            church=self.church, member_no="M-NC-1", name="최새가족", status=Member.Status.NEWCOMER
        )

        # 1) 새가족 단계 전이: REGISTERED 도달 시 성도 상태도 ACTIVE로 전환
        nc_res = self.client.patch(
            reverse("members:api_member_newcomer", args=[newcomer.id]),
            data=json.dumps({"stage": "REGISTERED", "notes": "새가족 4주 수료"}),
            content_type="application/json",
        )
        self.assertEqual(nc_res.status_code, 200)
        newcomer.refresh_from_db()
        self.assertEqual(newcomer.status, Member.Status.ACTIVE)

        # 2) 출석 기록
        att_res = self.client.post(
            reverse("members:api_attendance"),
            data=json.dumps(
                {
                    "title": "주일 2부 예배",
                    "event_date": "2026-12-13",
                    "session_type": "WORSHIP",
                    "records": [{"member_id": newcomer.id, "status": "PRESENT"}],
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(att_res.status_code, 201)
        self.assertEqual(att_res.json()["session"]["record_count"], 1)

        # 3) 목양/심방 기록 (제한 열람 & 감사로그 원문 비기록)
        care_res = self.client.post(
            reverse("members:api_pastoral_care"),
            data=json.dumps(
                {
                    "member_id": newcomer.id,
                    "care_type": "COUNSELING",
                    "visibility": "PASTOR_ONLY",
                    "protected_note": "매우 민감한 개인 상담 내용",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(care_res.status_code, 201)
        care_id = care_res.json()["care"]["id"]
        audit = AuditLog.objects.filter(action="PASTORAL_CARE_CREATE", target_id=str(care_id)).first()
        self.assertIsNotNone(audit)
        self.assertNotIn("매우 민감한 개인 상담 내용", json.dumps(audit.metadata_json, ensure_ascii=False))

        # 일반 성도는 목양 기록 열람 불가 (403)
        self.client.force_login(self.member_user)
        self.assertEqual(self.client.get(reverse("members:api_pastoral_care")).status_code, 403)

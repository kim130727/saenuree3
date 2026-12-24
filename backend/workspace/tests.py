import json
import tempfile
from pathlib import Path

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse

from approvals.permissions import CHAIR_GROUP
from approvals.services import create_document_with_lines_and_files

from .models import (
    AuditLog,
    Church,
    Department,
    DepartmentMembership,
    OfficeDocument,
    StorageConnection,
)
from .permissions import get_user_roles
from .pii_masker import mask_pii_text, sanitize_payload_for_ai
from .storage import LocalStorageAdapter, StorageConflictError, StorageError

User = get_user_model()


class LocalStorageAdapterTests(TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.adapter = LocalStorageAdapter(root_dir=Path(self.tmp_dir.name))

    def tearDown(self):
        self.tmp_dir.cleanup()

    def test_create_read_update_and_conflict_detection(self):
        meta = self.adapter.create(
            name="설교원고.md",
            content="초안 본문".encode("utf-8"),
            mime_type="text/markdown",
            folder_id="pastor_1",
        )
        self.assertEqual(self.adapter.download(meta.file_id).decode("utf-8"), "초안 본문")

        updated = self.adapter.update(
            file_id=meta.file_id,
            content="수정된 본문".encode("utf-8"),
            expected_etag=meta.etag,
        )
        self.assertNotEqual(updated.etag, meta.etag)

        with self.assertRaises(StorageConflictError):
            self.adapter.update(
                file_id=meta.file_id,
                content="충돌 본문".encode("utf-8"),
                expected_etag=meta.etag,
            )

    def test_path_traversal_is_blocked(self):
        with self.assertRaises(StorageError):
            self.adapter.get("../secret.txt")
        with self.assertRaises(StorageError):
            self.adapter.get("/etc/passwd")


@override_settings(MEDIA_ROOT=tempfile.mkdtemp(prefix="church_ws_test_"))
class WorkspaceApiTests(TestCase):
    def setUp(self):
        self.church = Church.objects.create(name="새누리3교회", slug="saenuree3")
        self.dept_youth = Department.objects.create(
            church=self.church, name="청년부", code="youth"
        )
        self.dept_worship = Department.objects.create(
            church=self.church, name="예배위원회", code="worship"
        )

        self.pastor = User.objects.create_user(username="pastor1", password="pw123456!", email="p@church.kr")
        self.chair = User.objects.create_user(username="chair1", password="pw123456!", email="c@church.kr")
        self.outsider = User.objects.create_user(username="member1", password="pw123456!", email="m@church.kr")

        chair_group, _ = Group.objects.get_or_create(name=CHAIR_GROUP)
        self.chair.groups.add(chair_group)

        DepartmentMembership.objects.create(
            user=self.pastor,
            department=self.dept_youth,
            role=DepartmentMembership.Role.PASTOR,
            is_primary=True,
        )
        DepartmentMembership.objects.create(
            user=self.chair,
            department=self.dept_youth,
            role=DepartmentMembership.Role.CHAIR,
        )
        DepartmentMembership.objects.create(
            user=self.outsider,
            department=self.dept_worship,
            role=DepartmentMembership.Role.MEMBER,
        )

    def test_unauthenticated_api_returns_401(self):
        resp = self.client.get(reverse("workspace:api_dashboard"))
        self.assertEqual(resp.status_code, 401)

    def test_roles_use_groups_and_memberships_not_profile_cache(self):
        # Profile.role을 임의로 CHAIR로 변조해도 권한 기준은 groups/memberships여야 함
        self.outsider.profile.role = "CHAIR"
        self.outsider.profile.save(update_fields=["role"])
        self.assertNotIn("CHAIR", get_user_roles(self.outsider))
        self.assertIn("CHAIR", get_user_roles(self.chair))

    def test_document_crud_permission_isolation_and_conflict(self):
        self.client.force_login(self.pastor)

        # 1) 부서 문서 생성
        create_resp = self.client.post(
            reverse("workspace:api_documents"),
            data=json.dumps(
                {
                    "title": "청년부 수련회 계획서",
                    "doc_type": "MD",
                    "visibility": "DEPARTMENT",
                    "department_id": self.dept_youth.id,
                    "content": "# 청년부 수련회\n초안입니다.",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(create_resp.status_code, 201)
        doc_data = create_resp.json()["document"]
        doc_id = doc_data["id"]
        etag_v1 = doc_data["remote_etag"]

        # 2) 같은 부서 위원장은 열람 가능
        self.client.force_login(self.chair)
        detail_resp = self.client.get(reverse("workspace:api_document_detail", args=[doc_id]))
        self.assertEqual(detail_resp.status_code, 200)
        self.assertIn("초안입니다.", detail_resp.json()["text_content"])

        # 3) 다른 부서 성도는 접근 차단 (403)
        self.client.force_login(self.outsider)
        denied_resp = self.client.get(reverse("workspace:api_document_detail", args=[doc_id]))
        self.assertEqual(denied_resp.status_code, 403)

        # 4) 정상 수정 후 구버전 ETag로 수정 시 409 충돌 감지
        self.client.force_login(self.pastor)
        patch_ok = self.client.patch(
            reverse("workspace:api_document_detail", args=[doc_id]),
            data=json.dumps({"content": "# 청년부 수련회\n수정본", "expected_etag": etag_v1}),
            content_type="application/json",
        )
        self.assertEqual(patch_ok.status_code, 200)
        self.assertEqual(patch_ok.json()["document"]["version"], 2)

        patch_conflict = self.client.patch(
            reverse("workspace:api_document_detail", args=[doc_id]),
            data=json.dumps({"content": "구버전 덮어쓰기 시도", "expected_etag": etag_v1}),
            content_type="application/json",
        )
        self.assertEqual(patch_conflict.status_code, 409)
        self.assertEqual(patch_conflict.json()["code"], "CONFLICT")
        self.assertTrue(AuditLog.objects.filter(action="DOCUMENT_CREATE", target_id=str(doc_id)).exists())

    def test_storage_connection_and_default_folder(self):
        self.client.force_login(self.pastor)
        conn_resp = self.client.post(
            reverse("workspace:api_storage_connections"),
            data=json.dumps(
                {
                    "provider": StorageConnection.Provider.GOOGLE_DRIVE,
                    "ownership": StorageConnection.Ownership.PERSONAL,
                    "account_email": "pastor@saenuree3.org",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(conn_resp.status_code, 201)

        folder_resp = self.client.post(
            reverse("workspace:api_storage_folders"),
            data=json.dumps(
                {
                    "name": "설교 원고함",
                    "external_folder_id": "gdrive_folder_sermons_001",
                    "purpose": "PERSONAL_DEFAULT",
                    "provider": StorageConnection.Provider.GOOGLE_DRIVE,
                    "folder_path": "/Hanabok Workspace/설교 원고함",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(folder_resp.status_code, 201)

        list_folders = self.client.get(reverse("workspace:api_storage_folders"))
        self.assertEqual(list_folders.status_code, 200)
        self.assertEqual(len(list_folders.json()["folders"]), 1)

    def test_eapproval_integration_summary_and_dashboard(self):
        create_document_with_lines_and_files(
            creator=self.pastor,
            title="행사 결과 보고 결재 요청",
            content="결재 본문",
            consultants=[],
            approvers=[self.chair],
            receivers=[],
            files=[],
        )

        self.client.force_login(self.chair)
        dash = self.client.get(reverse("workspace:api_dashboard"))
        self.assertEqual(dash.status_code, 200)
        self.assertEqual(dash.json()["approvals"]["inbox_count"], 1)

        summary = self.client.get(reverse("workspace:api_approvals_summary"))
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(len(summary.json()["inbox"]), 1)
        self.assertEqual(summary.json()["inbox"][0]["title"], "행사 결과 보고 결재 요청")

    def test_binary_hwp_upload_content_fetch_and_save_with_conflict(self):
        self.client.force_login(self.pastor)

        # 1) 허용되지 않는 확장자는 400 차단
        bad_file = SimpleUploadedFile("malware.exe", b"MZ...", content_type="application/octet-stream")
        bad_resp = self.client.post(reverse("workspace:api_document_upload"), {"file": bad_file})
        self.assertEqual(bad_resp.status_code, 400)

        # 2) HWPX 바이너리 업로드
        sample_hwpx = b"PK\x03\x04sample-hwpx-v1"
        upload_file = SimpleUploadedFile(
            "주일설교원고.hwpx",
            sample_hwpx,
            content_type="application/hwp+zip",
        )
        up_resp = self.client.post(
            reverse("workspace:api_document_upload"),
            {"file": upload_file, "visibility": "PRIVATE"},
        )
        self.assertEqual(up_resp.status_code, 201)
        doc = up_resp.json()["document"]
        self.assertEqual(doc["doc_type"], "HWPX")
        self.assertEqual(doc["title"], "주일설교원고")
        doc_id = doc["id"]
        etag_v1 = doc["remote_etag"]

        # 3) 바이너리 콘텐츠 조회 (ETag 헤더 포함)
        content_url = reverse("workspace:api_document_content", args=[doc_id])
        get_resp = self.client.get(content_url)
        self.assertEqual(get_resp.status_code, 200)
        self.assertEqual(get_resp.content, sample_hwpx)
        self.assertEqual(get_resp["ETag"], etag_v1)

        # 4) 타 사용자 접근 차단 (403)
        self.client.force_login(self.outsider)
        self.assertEqual(self.client.get(content_url).status_code, 403)
        self.assertEqual(
            self.client.put(content_url, data=b"hacked", content_type="application/octet-stream").status_code,
            403,
        )

        # 5) 소유자 바이너리 저장 성공 (v2) 및 구버전 ETag 충돌 감지 (409)
        self.client.force_login(self.pastor)
        sample_hwpx_v2 = b"PK\x03\x04sample-hwpx-v2-edited"
        put_ok = self.client.put(
            content_url,
            data=sample_hwpx_v2,
            content_type="application/octet-stream",
            HTTP_X_EXPECTED_ETAG=etag_v1,
            HTTP_X_SAVE_NOTE="rhwp 편집 저장",
        )
        self.assertEqual(put_ok.status_code, 200)
        self.assertEqual(put_ok.json()["document"]["version"], 2)
        self.assertEqual(self.client.get(content_url).content, sample_hwpx_v2)

        put_conflict = self.client.put(
            content_url,
            data=b"stale-overwrite",
            content_type="application/octet-stream",
            HTTP_X_EXPECTED_ETAG=etag_v1,
        )
        self.assertEqual(put_conflict.status_code, 409)
        self.assertEqual(put_conflict.json()["code"], "CONFLICT")

    def test_starter_templates_event_report_and_sermon_submission(self):
        self.client.force_login(self.pastor)

        # 1) 기본 템플릿(행사 결과 보고서, 설교 원고) 자동 시드 확인
        tpl_resp = self.client.get(reverse("workspace:api_templates"))
        self.assertEqual(tpl_resp.status_code, 200)
        templates = {t["slug"]: t for t in tpl_resp.json()["templates"]}
        self.assertIn("event-report", templates)
        self.assertIn("sermon-manuscript", templates)

        event_tpl = templates["event-report"]
        sermon_tpl = templates["sermon-manuscript"]

        # 2) 필수 항목 누락 시 400 + 필드별 오류 반환
        bad_sub = self.client.post(
            reverse("workspace:api_submissions"),
            data=json.dumps(
                {
                    "template_version_id": event_tpl["latest_version"]["id"],
                    "data_json": {"event_name": "청년부 수련회"},
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(bad_sub.status_code, 400)
        self.assertIn("event_date", bad_sub.json()["errors"])

        # 3) 행사 결과 보고서 정상 제출 → 정규화 컬럼 + 누름틀 바인딩 + OfficeDocument 생성 확인
        ok_event = self.client.post(
            reverse("workspace:api_submissions"),
            data=json.dumps(
                {
                    "template_version_id": event_tpl["latest_version"]["id"],
                    "department_id": self.dept_youth.id,
                    "data_json": {
                        "event_name": "2026 여름 청년부 수련회",
                        "department_name": "청년부",
                        "event_date": "2026-08-14",
                        "participants": 48,
                        "budget": 2000000,
                        "expense": 1850000,
                        "description": "2박 3일 말씀 집회",
                        "result": "은혜롭게 마침",
                    },
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(ok_event.status_code, 201)
        sub_event = ok_event.json()["submission"]
        self.assertEqual(sub_event["event_date"], "2026-08-14")
        self.assertEqual(sub_event["amount_krw"], 1850000)
        self.assertEqual(sub_event["participant_count"], 48)
        self.assertEqual(sub_event["field_bindings"]["행사명"], "2026 여름 청년부 수련회")
        self.assertEqual(sub_event["field_bindings"]["지출액"], "1,850,000원")
        self.assertIsNotNone(sub_event["office_document_id"])

        # 4) 설교 원고 정상 제출 검증
        ok_sermon = self.client.post(
            reverse("workspace:api_submissions"),
            data=json.dumps(
                {
                    "template_version_id": sermon_tpl["latest_version"]["id"],
                    "data_json": {
                        "sermon_date": "2026-12-13",
                        "service_type": "주일예배",
                        "sermon_title": "은혜 위에 은혜",
                        "preacher": "김목사",
                        "scripture": "요한복음 1:16",
                        "key_message": "충만한 은혜",
                    },
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(ok_sermon.status_code, 201)
        self.assertEqual(ok_sermon.json()["submission"]["field_bindings"]["성경본문"], "요한복음 1:16")

        # 5) 템플릿 v2 배포 후에도 과거 v1 제출 기록과 스키마가 훼손되지 않음(시나리오 E)
        v2_resp = self.client.post(
            reverse("workspace:api_template_versions", args=[event_tpl["id"]]),
            data=json.dumps(
                {
                    "schema_json": {
                        "type": "object",
                        "required": ["event_name", "new_field"],
                        "properties": {
                            "event_name": {"type": "string", "title": "행사명"},
                            "new_field": {"type": "string", "title": "신규 항목"},
                        },
                    },
                    "bindings_json": {"event_name": {"target": "행사명"}},
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(v2_resp.status_code, 201)
        self.assertEqual(v2_resp.json()["version"]["version_number"], 2)

        past_sub = self.client.get(
            reverse("workspace:api_submission_detail", args=[sub_event["id"]])
        )
        self.assertEqual(past_sub.status_code, 200)
        self.assertEqual(past_sub.json()["submission"]["template_version_number"], 1)
        self.assertIn("participants", past_sub.json()["submission"]["schema_json"]["properties"])

        # 6) 타 부서 일반 성도는 청년부 제출물 접근 불가 (403)
        self.client.force_login(self.outsider)
        denied = self.client.get(
            reverse("workspace:api_submission_detail", args=[sub_event["id"]])
        )
        self.assertEqual(denied.status_code, 403)

    def test_phase4_scenario_b_and_snapshot_immutability_during_approval(self):
        self.client.force_login(self.pastor)

        # 1) 행사 결과 보고서 작성 및 HWPX 원본 바이트 저장
        tpls = {t["slug"]: t for t in self.client.get(reverse("workspace:api_templates")).json()["templates"]}
        event_ver_id = tpls["event-report"]["latest_version"]["id"]
        sub_resp = self.client.post(
            reverse("workspace:api_submissions"),
            data=json.dumps(
                {
                    "template_version_id": event_ver_id,
                    "department_id": self.dept_youth.id,
                    "data_json": {
                        "event_name": "추수감사 청년 축제",
                        "department_name": "청년부",
                        "event_date": "2026-11-22",
                        "participants": 65,
                        "budget": 1500000,
                        "expense": 1420000,
                    },
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(sub_resp.status_code, 201)
        sub_id = sub_resp.json()["submission"]["id"]
        office_doc_id = sub_resp.json()["submission"]["office_document_id"]

        original_hwpx = b"PK\x03\x04frozen-for-approval-v1"
        save_v1 = self.client.put(
            reverse("workspace:api_document_content", args=[office_doc_id]),
            data=original_hwpx,
            content_type="application/octet-stream",
        )
        self.assertEqual(save_v1.status_code, 200)
        frozen_sha = save_v1.json()["document"]["content_sha256"]

        # 2) 전자결재 상신 (결재자: 위원장)
        submit_resp = self.client.post(
            reverse("workspace:api_submit_submission_approval", args=[sub_id]),
            data=json.dumps({"approvers": [self.chair.id], "note": "검토 부탁드립니다."}),
            content_type="application/json",
        )
        self.assertEqual(submit_resp.status_code, 201)
        approval_id = submit_resp.json()["approval_document"]["id"]
        self.assertEqual(submit_resp.json()["snapshot"]["content_sha256"], frozen_sha)
        self.assertTrue(submit_resp.json()["snapshot"]["is_approval_snapshot"])

        # 3) 시나리오 E: 결재 진행 중 기안자가 원본 문서를 수정해도 승인 스냅샷 해시는 불변
        mutated_hwpx = b"PK\x03\x04mutated-after-submit-v2"
        save_v2 = self.client.put(
            reverse("workspace:api_document_content", args=[office_doc_id]),
            data=mutated_hwpx,
            content_type="application/octet-stream",
        )
        self.assertEqual(save_v2.status_code, 200)
        self.assertNotEqual(save_v2.json()["document"]["content_sha256"], frozen_sha)

        # 4) 위원장 결재 승인 및 스냅샷 무결성 조회
        self.client.force_login(self.chair)
        snap_resp = self.client.get(reverse("workspace:api_approval_snapshots", args=[approval_id]))
        self.assertEqual(snap_resp.status_code, 200)
        self.assertEqual(snap_resp.json()["snapshots"][0]["content_sha256"], frozen_sha)

        approve_resp = self.client.post(
            reverse("workspace:api_approval_action", args=[approval_id]),
            data=json.dumps({"action": "approve", "comment": "수고하셨습니다."}),
            content_type="application/json",
        )
        self.assertEqual(approve_resp.status_code, 200)
        self.assertEqual(approve_resp.json()["approval_document"]["status"], "COMPLETED")

        # 5) 최종 승인 후 제출물 상태가 APPROVED로 동기화되고 덮어쓰기 수정은 차단됨
        self.client.force_login(self.pastor)
        sub_after = self.client.get(reverse("workspace:api_submission_detail", args=[sub_id]))
        self.assertEqual(sub_after.json()["submission"]["status"], "APPROVED")

        overwrite_denied = self.client.patch(
            reverse("workspace:api_submission_detail", args=[sub_id]),
            data=json.dumps({"title": "승인 후 무단 변경"}),
            content_type="application/json",
        )
        self.assertEqual(overwrite_denied.status_code, 400)

        # 6) 권한 없는 외부 사용자는 결재 스냅샷 조회 불가 (403)
        self.client.force_login(self.outsider)
        self.assertEqual(
            self.client.get(reverse("workspace:api_approval_snapshots", args=[approval_id])).status_code,
            403,
        )

    def test_phase6_worship_studio_and_phase7_scenario_d_analytics(self):
        self.client.force_login(self.pastor)

        # Phase 6: 설교 등록 및 예배 순서 등록
        sermon_resp = self.client.post(
            reverse("workspace:api_sermons"),
            data=json.dumps(
                {
                    "sermon_date": "2026-12-20",
                    "service_type": "주일예배",
                    "title": "성탄의 기쁨",
                    "preacher": "김담임목사",
                    "scripture": "누가복음 2:10-14",
                    "series": "대림절 시리즈",
                    "key_message": "온 백성에게 미칠 큰 기쁨의 좋은 소식",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(sermon_resp.status_code, 201)
        sermon_id = sermon_resp.json()["sermon"]["id"]

        worship_resp = self.client.post(
            reverse("workspace:api_worship_services"),
            data=json.dumps(
                {
                    "service_date": "2026-12-20",
                    "service_name": "주일 2부 예배",
                    "theme": "성탄 감사",
                    "sermon_id": sermon_id,
                    "hymns": [{"title": "기쁘다 구주 오셨네", "hymn_number": "115장"}],
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(worship_resp.status_code, 201)
        self.assertEqual(worship_resp.json()["service"]["sermon"]["id"], sermon_id)

        # Phase 7 (시나리오 D): 임시저장 1건 + 최종 승인 1건 생성 후 공식 통계는 승인 건만 집계 확인
        tpls = {t["slug"]: t for t in self.client.get(reverse("workspace:api_templates")).json()["templates"]}
        event_ver_id = tpls["event-report"]["latest_version"]["id"]

        draft_sub = self.client.post(
            reverse("workspace:api_submissions"),
            data=json.dumps(
                {
                    "template_version_id": event_ver_id,
                    "department_id": self.dept_youth.id,
                    "data_json": {
                        "event_name": "미승인 임시 행사",
                        "department_name": "청년부",
                        "event_date": "2026-09-01",
                        "participants": 999,
                        "expense": 9999999,
                    },
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(draft_sub.status_code, 201)

        approved_sub = self.client.post(
            reverse("workspace:api_submissions"),
            data=json.dumps(
                {
                    "template_version_id": event_ver_id,
                    "department_id": self.dept_youth.id,
                    "data_json": {
                        "event_name": "가을 성경학교",
                        "department_name": "청년부",
                        "event_date": "2026-10-10",
                        "participants": 50,
                        "expense": 1200000,
                    },
                }
            ),
            content_type="application/json",
        )
        sub_id = approved_sub.json()["submission"]["id"]

        submit_res = self.client.post(
            reverse("workspace:api_submit_submission_approval", args=[sub_id]),
            data=json.dumps({"approvers": [self.chair.id]}),
            content_type="application/json",
        )
        approval_id = submit_res.json()["approval_document"]["id"]

        self.client.force_login(self.chair)
        self.client.post(
            reverse("workspace:api_approval_action", args=[approval_id]),
            data=json.dumps({"action": "approve"}),
            content_type="application/json",
        )

        # 공식 통계 (기본 only_approved=true) -> 승인된 1건(50명, 1,200,000원)만 집계
        self.client.force_login(self.pastor)
        stats_official = self.client.get(reverse("workspace:api_data_analytics") + "?year=2026")
        self.assertEqual(stats_official.status_code, 200)
        summary = stats_official.json()["summary"]
        self.assertEqual(summary["submission_count"], 1)
        self.assertEqual(summary["total_participants"], 50)
        self.assertEqual(summary["total_amount_krw"], 1200000)

        # CSV 내보내기 검증
        csv_resp = self.client.get(reverse("workspace:api_data_export_csv") + "?year=2026")
        self.assertEqual(csv_resp.status_code, 200)
        self.assertIn("가을 성경학교", csv_resp.content.decode("utf-8"))
        self.assertNotIn("미승인 임시 행사", csv_resp.content.decode("utf-8"))

    def test_phase8_pii_masking_and_mcp_security_guardrails(self):
        # 1) 개인정보 및 상담 메모 마스킹 검증
        raw_text = "연락처 010-1234-5678, 이메일 pastor@church.kr, 주민번호 900101-1234567"
        masked = mask_pii_text(raw_text)
        self.assertNotIn("010-1234-5678", masked)
        self.assertNotIn("pastor@church.kr", masked)
        self.assertNotIn("900101-1234567", masked)

        sanitized = sanitize_payload_for_ai(
            {"title": "행사", "counseling_note": "비밀 상담 내용", "prayer_request": "개인 기도"}
        )
        self.assertEqual(sanitized["counseling_note"], "[민감정보 제외]")
        self.assertEqual(sanitized["prayer_request"], "[민감정보 제외]")

        # 2) MCP 도구 목록 조회 (기본 ai_enabled=False, pii_masking_enabled=True)
        self.client.force_login(self.pastor)
        tools_resp = self.client.get(reverse("workspace:api_mcp_tools"))
        self.assertEqual(tools_resp.status_code, 200)
        self.assertFalse(tools_resp.json()["ai_enabled"])
        self.assertTrue(tools_resp.json()["pii_masking_enabled"])

        # 3) 고권한 결재 승인 도구는 자율 실행 차단 (403)
        blocked_resp = self.client.post(
            reverse("workspace:api_mcp_call"),
            data=json.dumps({"tool": "approval_approve", "arguments": {"approval_id": 1}}),
            content_type="application/json",
        )
        self.assertEqual(blocked_resp.status_code, 403)

        # 4) 허용된 template_list 호출 및 감사 로그 기록
        ok_resp = self.client.post(
            reverse("workspace:api_mcp_call"),
            data=json.dumps({"tool": "template_list", "arguments": {}}),
            content_type="application/json",
        )
        self.assertEqual(ok_resp.status_code, 200)
        self.assertGreaterEqual(len(ok_resp.json()["result"]["templates"]), 2)
        self.assertTrue(AuditLog.objects.filter(action="MCP_TOOL_CALL", target_id="template_list").exists())

    def test_phase5_onlyoffice_adapter_config_and_callback_security(self):
        import os
        from unittest.mock import patch

        self.client.force_login(self.pastor)
        doc_resp = self.client.post(
            reverse("workspace:api_documents"),
            data=json.dumps({"title": "주보안내", "doc_type": "DOCX", "visibility": "PRIVATE"}),
            content_type="application/json",
        )
        doc_id = doc_resp.json()["document"]["id"]

        # 1) ONLYOFFICE_SERVER_URL 미설정 시 configured=False 폴백
        with patch.dict(os.environ, {"ONLYOFFICE_SERVER_URL": ""}, clear=False):
            cfg_off = self.client.get(reverse("workspace:api_onlyoffice_config", args=[doc_id]))
            self.assertEqual(cfg_off.status_code, 200)
            self.assertFalse(cfg_off.json()["configured"])

        # 2) ONLYOFFICE_SERVER_URL 설정 시 script_url 및 서명된 callbackUrl 반환
        with patch.dict(
            os.environ, {"ONLYOFFICE_SERVER_URL": "https://onlyoffice.church.local"}, clear=False
        ):
            cfg_on = self.client.get(reverse("workspace:api_onlyoffice_config", args=[doc_id]))
            self.assertEqual(cfg_on.status_code, 200)
            self.assertTrue(cfg_on.json()["configured"])
            self.assertEqual(cfg_on.json()["config"]["documentType"], "word")

            # 타 사용자 접근 차단 (403)
            self.client.force_login(self.outsider)
            self.assertEqual(
                self.client.get(reverse("workspace:api_onlyoffice_config", args=[doc_id])).status_code,
                403,
            )

            # 위조된 서명 콜백 차단 (403)
            bad_cb = self.client.post(
                reverse("workspace:api_onlyoffice_callback", args=[doc_id])
                + f"?uid={self.pastor.id}&sig=invalid_sig",
                data=json.dumps({"status": 2, "url": "https://onlyoffice.church.local/file.docx"}),
                content_type="application/json",
            )
            self.assertEqual(bad_cb.status_code, 403)

            # 정상 발급된 callbackUrl 추출 후 SSRF 우회 호스트 차단 검증 (403)
            import time
            import urllib.parse
            from workspace.onlyoffice_views import _sign_callback_token

            callback_url = cfg_on.json()["config"]["editorConfig"]["callbackUrl"]
            parsed_cb = urllib.parse.urlparse(callback_url)
            cb_path_with_query = f"{parsed_cb.path}?{parsed_cb.query}"
            for ssrf_url in (
                "https://onlyoffice.church.local.attacker.com/file.docx",
                "http://onlyoffice.church.local/file.docx",
                "https://onlyoffice.church.local@attacker.com/file.docx",
            ):
                ssrf_resp = self.client.post(
                    cb_path_with_query,
                    data=json.dumps({"status": 2, "url": ssrf_url}),
                    content_type="application/json",
                )
                self.assertEqual(ssrf_resp.status_code, 403, f"SSRF URL should be blocked: {ssrf_url}")

            # 만료된 콜백 서명 차단 (403)
            expired_ts = int(time.time()) - 10
            expired_sig = _sign_callback_token(doc_id, self.pastor.id, expired_ts)
            expired_resp = self.client.post(
                reverse("workspace:api_onlyoffice_callback", args=[doc_id])
                + f"?uid={self.pastor.id}&exp={expired_ts}&sig={expired_sig}",
                data=json.dumps({"status": 2, "url": "https://onlyoffice.church.local/file.docx"}),
                content_type="application/json",
            )
            self.assertEqual(expired_resp.status_code, 403)

            # 유효한 서명 + 허용된 출처 콜백 정상 저장 (200)
            with patch(
                "workspace.onlyoffice_views._download_onlyoffice_bytes",
                return_value=b"PK\x03\x04updated-docx-bytes",
            ) as mock_dl:
                ok_cb = self.client.post(
                    cb_path_with_query,
                    data=json.dumps({"status": 2, "url": "https://onlyoffice.church.local/cache/file.docx"}),
                    content_type="application/json",
                )
                self.assertEqual(ok_cb.status_code, 200)
                self.assertEqual(ok_cb.json()["error"], 0)
                mock_dl.assert_called_once()

    def test_prod_settings_requires_secure_secret_key_and_stream_logging(self):
        import os
        import subprocess
        import sys
        from django.conf import settings as django_settings

        # 1) base.py LOGGING에 컨테이너 부팅 오류를 유발하는 file 핸들러가 없어야 함
        self.assertNotIn("file", django_settings.LOGGING["handlers"])
        self.assertEqual(django_settings.LOGGING["handlers"]["console"]["class"], "logging.StreamHandler")

        # 2) prod.py는 SECRET_KEY 미설정 또는 django-insecure- 값일 때 RuntimeError 발생
        backend_dir = str(django_settings.BASE_DIR)
        base_prod_env = {
            **os.environ,
            "DATABASE_URL": "postgresql://user:pass@localhost:5432/db",
            "ALLOWED_HOSTS": "app.church.org",
            "RENDER_EXTERNAL_HOSTNAME": "",
            "EXTRA_ALLOWED_HOSTS": "",
        }
        for bad_secret in ("", "django-insecure-change-me"):
            proc = subprocess.run(
                [sys.executable, "-c", "import config.settings.prod"],
                cwd=backend_dir,
                env={**base_prod_env, "SECRET_KEY": bad_secret},
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("RuntimeError", proc.stderr)

        # 3) prod.py는 ALLOWED_HOSTS / RENDER_EXTERNAL_HOSTNAME 미설정 시 RuntimeError 발생
        proc_no_hosts = subprocess.run(
            [sys.executable, "-c", "import config.settings.prod"],
            cwd=backend_dir,
            env={**base_prod_env, "SECRET_KEY": "prod-super-secret-key", "ALLOWED_HOSTS": ""},
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(proc_no_hosts.returncode, 0)
        self.assertIn("RuntimeError", proc_no_hosts.stderr)

        # 4) RENDER_EXTERNAL_HOSTNAME + CSRF_TRUSTED_ORIGINS 환경변수 기반 로드 검증
        proc_ok = subprocess.run(
            [
                sys.executable,
                "-c",
                (
                    "import json, config.settings.prod as p; "
                    "print(json.dumps({'hosts': p.ALLOWED_HOSTS, 'origins': p.CSRF_TRUSTED_ORIGINS}))"
                ),
            ],
            cwd=backend_dir,
            env={
                **base_prod_env,
                "SECRET_KEY": "prod-super-secret-key",
                "ALLOWED_HOSTS": "",
                "RENDER_EXTERNAL_HOSTNAME": "saenuree3.onrender.com",
                "CSRF_TRUSTED_ORIGINS": "https://saenuree3.kim130727.workers.dev",
            },
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc_ok.returncode, 0, proc_ok.stderr)
        loaded = json.loads(proc_ok.stdout.strip())
        self.assertEqual(loaded["hosts"], ["saenuree3.onrender.com"])
        self.assertIn("https://saenuree3.kim130727.workers.dev", loaded["origins"])
        self.assertIn("https://saenuree3.onrender.com", loaded["origins"])

    def test_social_link_publication_and_editing(self):
        endpoint = reverse("workspace:api_cms_social_posts")

        def save(url, **extra):
            return self.client.post(endpoint, {"external_url": url, **extra}, content_type="application/json")

        video = "https://www.youtube.com/watch?v=qYDf1e_2Ky8"
        profile = "https://www.instagram.com/saenuree3church/"
        self.client.force_login(self.pastor)
        for bad_url in ("http://youtu.be/qYDf1e_2Ky8", "https://evil.test\\@www.instagram.com/", profile + "x"*500):
            self.assertEqual(save(bad_url).status_code, 400)
        post = save(video).json()["post"]
        self.assertEqual(post["embed_id"], "qYDf1e_2Ky8")
        self.assertEqual(save("https://youtu.be/qYDf1e_2Ky8").status_code, 409)
        self.client.force_login(self.outsider)
        self.assertEqual(save(profile, id=post["id"]).status_code, 403)
        self.client.force_login(self.pastor)
        self.assertEqual(save(profile, id=post["id"]).status_code, 200)
        self.client.logout()
        feed = self.client.get(reverse("workspace:api_public_home")).json()["social"]["latest_feed"]
        self.assertEqual(len(feed), 1)
        self.assertEqual(feed[0]["external_url"], profile)
        self.assertEqual(feed[0]["provider"], "instagram")
        self.assertEqual(feed[0]["embed_id"], "")

        # Instagram 릴스 등록 + 중복 방지 + 삭제 검증
        self.client.force_login(self.pastor)
        reel_url = "https://www.instagram.com/reel/C8xYzAb1234/?igsh=abc"
        reel_res = save(reel_url)
        self.assertEqual(reel_res.status_code, 201)
        reel_post = reel_res.json()["post"]
        self.assertEqual(reel_post["provider"], "instagram")
        self.assertEqual(reel_post["embed_id"], "reel/C8xYzAb1234")
        self.assertIn("릴스", reel_post["title"])
        # 동일 릴스 다른 URL 형식(/reels/ 및 /<username>/reel/) 중복 차단
        self.assertEqual(save("https://instagram.com/reels/C8xYzAb1234/").status_code, 409)
        self.assertEqual(save("https://www.instagram.com/saenuree3church/reel/C8xYzAb1234/").status_code, 409)
        # 삭제 권한 및 삭제 동작 검증
        del_url = reverse("workspace:api_cms_social_post_delete", kwargs={"post_id": reel_post["id"]})
        self.client.force_login(self.outsider)
        self.assertEqual(self.client.delete(del_url).status_code, 403)
        self.client.force_login(self.pastor)
        self.assertEqual(self.client.delete(del_url).status_code, 200)
        self.assertEqual(self.client.delete(del_url).status_code, 404)

    def test_social_feed_auto_sync_youtube_instagram_and_cron_auth(self):
        import os
        from unittest.mock import patch

        sample_yt_xml = """<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
              xmlns:media="http://search.yahoo.com/mrss/"
              xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <yt:videoId>AbCdEf12345</yt:videoId>
            <title>2026-12-20 주일설교</title>
            <published>2026-12-20T02:00:00+00:00</published>
            <media:group><media:thumbnail url="https://i.ytimg.com/vi/AbCdEf12345/hqdefault.jpg"/></media:group>
          </entry>
        </feed>""".encode("utf-8")

        sample_ig_json = json.dumps(
            {
                "data": [
                    {
                        "id": "1001",
                        "media_type": "VIDEO",
                        "caption": "주일 릴스 요약\n#새누리3교회",
                        "permalink": "https://www.instagram.com/reel/SyncReel999/",
                        "thumbnail_url": "https://scontent.cdninstagram.com/thumb.jpg",
                        "timestamp": "2026-12-20T03:00:00+0000",
                    }
                ]
            }
        ).encode("utf-8")

        def fake_fetch(url, timeout=12):
            if "youtube.com/feeds/videos.xml" in url:
                return sample_yt_xml
            if "graph.instagram.com" in url:
                return sample_ig_json
            raise AssertionError(f"Unexpected URL: {url}")

        # 비권한 사용자 동기화 차단 (403)
        self.client.force_login(self.outsider)
        self.assertEqual(self.client.post(reverse("workspace:api_cms_social_sync")).status_code, 403)

        # 관리자/목회자 수동 동기화 (YouTube + Instagram)
        self.client.force_login(self.pastor)
        with patch("workspace.social_sync._fetch_bytes", side_effect=fake_fetch), patch.dict(
            os.environ, {"INSTAGRAM_ACCESS_TOKEN": "test-ig-token", "SOCIAL_SYNC_SECRET": "cron-secret-123"}
        ):
            res = self.client.post(reverse("workspace:api_cms_social_sync"))
            self.assertEqual(res.status_code, 200)
            body = res.json()["result"]
            self.assertEqual(body["youtube"]["created"], 1)
            self.assertEqual(body["instagram"]["created"], 1)

            # 재실행 시 중복 생성되지 않아야 함
            res2 = self.client.post(reverse("workspace:api_cms_social_sync"))
            self.assertEqual(res2.json()["result"]["youtube"]["created"], 0)
            self.assertEqual(res2.json()["result"]["instagram"]["created"], 0)

            # Cron 엔드포인트: 잘못된 토큰 차단 (403), 올바른 Bearer 토큰 허용 (200)
            self.client.logout()
            self.assertEqual(
                self.client.post(
                    reverse("workspace:api_cms_social_sync_cron"),
                    HTTP_AUTHORIZATION="Bearer wrong",
                ).status_code,
                403,
            )
            cron_ok = self.client.post(
                reverse("workspace:api_cms_social_sync_cron"),
                HTTP_AUTHORIZATION="Bearer cron-secret-123",
            )
            self.assertEqual(cron_ok.status_code, 200)

    def test_v11_bulletin_home_social_whaleon_meeting_and_notifications(self):
        # 1) 비로그인 상태에서 공개 홈페이지 접근 가능 & 내부 회의/문서는 401 차단
        pub_home_init = self.client.get(reverse("workspace:api_public_home"))
        self.assertEqual(pub_home_init.status_code, 200)
        self.assertEqual(pub_home_init.json()["sections"], [])
        self.assertEqual(self.client.get(reverse("workspace:api_meetings")).status_code, 401)

        # 2) 목회자가 전자주보 초안 생성 (XSS 페이로드 정제 + 초안은 비공개 유지)
        self.client.force_login(self.pastor)
        b_resp = self.client.post(
            reverse("workspace:api_bulletins"),
            data=json.dumps(
                {
                    "service_date": "2026-12-20",
                    "service_type": "주일예배",
                    "title": "2026 성탄 주일 주보",
                    "sermon_title": "임마누엘의 은혜",
                    "preacher": "김담임목사",
                    "scripture": "마태복음 1:23",
                    "custom_html": "<script>alert('xss')</script><p onclick='evil()'>환영합니다</p>",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(b_resp.status_code, 201)
        b_id = b_resp.json()["bulletin"]["id"]
        self.assertEqual(b_resp.json()["bulletin"]["status"], "DRAFT")
        self.assertNotIn("<script>", b_resp.json()["bulletin"]["public_html"])
        self.assertNotIn("onclick", b_resp.json()["bulletin"]["public_html"])

        # 초안 상태에서는 비로그인 공개 최신 주보에 노출되지 않아야 함
        self.client.logout()
        self.assertIsNone(self.client.get(reverse("workspace:api_public_bulletin_latest")).json()["bulletin"])

        # 3) 발행(PUBLISHED) 전환 후 비로그인 열람 가능 + 알림 자동 생성
        self.client.force_login(self.pastor)
        pub_resp = self.client.post(
            reverse("workspace:api_bulletin_transition", args=[b_id]),
            data=json.dumps({"status": "PUBLISHED"}),
            content_type="application/json",
        )
        self.assertEqual(pub_resp.status_code, 200)

        self.client.logout()
        latest_pub = self.client.get(reverse("workspace:api_public_bulletin_latest"))
        self.assertEqual(latest_pub.status_code, 200)
        self.assertEqual(latest_pub.json()["bulletin"]["title"], "2026 성탄 주일 주보")
        by_date = self.client.get(reverse("workspace:api_public_bulletin_by_date", args=["2026-12-20"]))
        self.assertEqual(by_date.status_code, 200)

        # 4) SNS 콘텐츠 등록 (비공식 도메인 차단 400 + 공식 YouTube/Instagram 허용)
        self.client.force_login(self.pastor)
        bad_sns = self.client.post(
            reverse("workspace:api_cms_social_posts"),
            data=json.dumps(
                {"provider": "youtube", "title": "악성", "external_url": "https://evil.example.com/v=1"}
            ),
            content_type="application/json",
        )
        self.assertEqual(bad_sns.status_code, 400)

        ok_yt = self.client.post(
            reverse("workspace:api_cms_social_posts"),
            data=json.dumps(
                {
                    "provider": "youtube",
                    "title": "주일 설교 영상",
                    "external_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(ok_yt.status_code, 201)
        self.assertEqual(ok_yt.json()["post"]["embed_id"], "dQw4w9WgXcQ")

        # 5) 네이버 웨일온 화상회의: 악성 링크 차단(400) + 공식 링크 등록 및 부서 격리
        bad_meet = self.client.post(
            reverse("workspace:api_meetings"),
            data=json.dumps(
                {
                    "title": "피싱 회의",
                    "start_at": "2026-12-21T20:00:00+09:00",
                    "join_url": "https://phishing.example.com/join",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(bad_meet.status_code, 400)

        ok_meet = self.client.post(
            reverse("workspace:api_meetings"),
            data=json.dumps(
                {
                    "title": "청년부 임원 온라인 회의",
                    "meeting_type": "COMMITTEE",
                    "department_id": self.dept_youth.id,
                    "start_at": "2026-12-21T20:00:00+09:00",
                    "join_url": "https://whaleon.us/r/saenuree3-youth",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(ok_meet.status_code, 201)

        # 같은 부서 위원장은 회의 및 알림 조회 가능, 타 부서 성도는 비공개 회의 미노출
        self.client.force_login(self.chair)
        chair_meetings = self.client.get(reverse("workspace:api_meetings")).json()["meetings"]
        self.assertEqual(len(chair_meetings), 1)
        chair_notifs = self.client.get(reverse("workspace:api_notifications")).json()
        self.assertGreaterEqual(chair_notifs["unread_count"], 2)  # 주보 발행 + 회의 안내

        self.client.force_login(self.outsider)
        outsider_meetings = self.client.get(reverse("workspace:api_meetings")).json()["meetings"]
        self.assertEqual(len(outsider_meetings), 0)


class MemberSessionTests(TestCase):
    def test_signup_uses_django_credentials_and_session(self):
        import secrets
        from django.test import Client

        client = Client(enforce_csrf_checks=True)
        signup = reverse("workspace:api_signup")
        login = reverse("workspace:api_login")
        me = reverse("workspace:api_me")
        data = {"username": "member-test", "full_name": "신규 회원", "email": "",
                "password1": secrets.token_urlsafe(24), "password2": "wrong", "is_staff": "true"}
        self.assertEqual(client.post(signup, data, content_type="application/json").status_code, 403)
        client.defaults["HTTP_X_CSRFTOKEN"] = client.get(me).json()["csrf_token"]
        self.assertEqual(client.post(signup, data, content_type="application/json").status_code, 400)
        data["password2"] = data["password1"]
        self.assertEqual(client.post(signup, data, content_type="application/json").status_code, 201)
        self.assertEqual(client.post(signup, data, content_type="application/json").status_code, 400)
        result = client.post(login, {"username": data["username"], "password": data["password1"]},
                             content_type="application/json").json()
        self.assertEqual(result["user"]["display_name"], "신규 회원")
        self.assertFalse(result["user"]["is_superuser"])
        self.assertFalse(User.objects.get(pk=result["user"]["id"]).is_staff)
        self.assertTrue(client.get(me).json()["authenticated"])
        client.defaults["HTTP_X_CSRFTOKEN"] = result["csrf_token"]
        self.assertEqual(client.post(reverse("workspace:api_logout")).status_code, 200)
        self.assertFalse(client.get(me).json()["authenticated"])


class DatabaseStorageTests(TestCase):
    def test_binary_round_trip_and_conflict(self):
        from .storage import get_storage_adapter

        store = get_storage_adapter("database")
        file = store.create(name="주보.hwpx", content=bytes(range(256)), folder_id="one")
        self.assertEqual(store.download(file.file_id), bytes(range(256)))
        self.assertEqual(store.list("one"), [file])
        saved = store.update(file_id=file.file_id, content=b"two", expected_etag=file.etag)
        with self.assertRaises(StorageConflictError):
            store.update(file_id=file.file_id, content=b"old", expected_etag=file.etag)
        store.move(file_id=file.file_id, target_folder_id="two")
        self.assertEqual(store.get_version(file.file_id), saved.etag)
        self.assertEqual(store.download(file.file_id), b"two")
        self.assertTrue(store.delete(file.file_id))


class _InMemoryS3Client:
    """Minimal S3 mock for offline Backblaze B2 unit tests."""

    def __init__(self):
        self.objects = {}

    def _not_found(self):
        exc = Exception("NoSuchKey")
        exc.response = {"Error": {"Code": "NoSuchKey"}, "ResponseMetadata": {"HTTPStatusCode": 404}}
        return exc

    def put_object(self, *, Bucket, Key, Body, ContentType="application/octet-stream", Metadata=None):
        data = Body if isinstance(Body, bytes) else Body.read()
        self.objects[(Bucket, Key)] = {
            "Body": data,
            "ContentType": ContentType,
            "Metadata": dict(Metadata or {}),
            "ETag": f'"{len(data)}"',
        }

    def head_object(self, *, Bucket, Key):
        obj = self.objects.get((Bucket, Key))
        if obj is None:
            raise self._not_found()
        return {
            "ContentLength": len(obj["Body"]),
            "ContentType": obj["ContentType"],
            "Metadata": obj["Metadata"],
            "ETag": obj["ETag"],
        }

    def get_object(self, *, Bucket, Key):
        import io

        obj = self.objects.get((Bucket, Key))
        if obj is None:
            raise self._not_found()
        return {
            "Body": io.BytesIO(obj["Body"]),
            "ContentType": obj["ContentType"],
            "Metadata": obj["Metadata"],
            "ETag": obj["ETag"],
        }

    def list_objects_v2(self, *, Bucket, Prefix="", ContinuationToken=None):
        contents = [
            {"Key": key, "Size": len(obj["Body"]), "ETag": obj["ETag"]}
            for (b, key), obj in sorted(self.objects.items())
            if b == Bucket and key.startswith(Prefix)
        ]
        return {"Contents": contents, "IsTruncated": False}

    def copy_object(self, *, Bucket, CopySource, Key):
        src = self.objects[(CopySource["Bucket"], CopySource["Key"])]
        self.objects[(Bucket, Key)] = dict(src)

    def delete_object(self, *, Bucket, Key):
        self.objects.pop((Bucket, Key), None)


class BackblazeB2StorageTests(TestCase):
    def test_b2_adapter_round_trip_and_conflict(self):
        from config.b2_storage import B2Config
        from .storage import BackblazeB2StorageAdapter

        cfg = B2Config(
            endpoint_url="https://s3.us-west-004.backblazeb2.com",
            region="us-west-004",
            bucket="test-bucket",
            key_id="kid",
            application_key="secret",
        )
        self.assertNotIn("secret", repr(cfg))
        client = _InMemoryS3Client()
        store = BackblazeB2StorageAdapter(config=cfg, client=client)

        created = store.create(name="주보.hwpx", content=b"hello-b2", folder_id="user_1")
        self.assertEqual(store.download(created.file_id), b"hello-b2")
        self.assertEqual(len(store.list("user_1")), 1)
        updated = store.update(file_id=created.file_id, content=b"updated-b2", expected_etag=created.etag)
        with self.assertRaises(StorageConflictError):
            store.update(file_id=created.file_id, content=b"stale", expected_etag=created.etag)
        moved = store.move(file_id=created.file_id, target_folder_id="archive")
        self.assertTrue(moved.file_id.startswith("archive/"))
        self.assertEqual(store.get_version(moved.file_id), updated.etag)
        self.assertEqual(store.download(moved.file_id), b"updated-b2")
        self.assertTrue(store.delete(moved.file_id))
        self.assertFalse(store.delete(moved.file_id))

    def test_approval_storage_uses_b2_when_enabled(self):
        from unittest.mock import patch
        from django.core.files.base import ContentFile
        from django.test import override_settings
        from config.approval_storage import ApprovalStorage
        from config.b2_storage import B2Config

        cfg = B2Config(
            endpoint_url="https://s3.us-west-004.backblazeb2.com",
            region="us-west-004",
            bucket="test-bucket",
            key_id="kid",
            application_key="secret",
        )
        fake_client = _InMemoryS3Client()
        storage = ApprovalStorage()
        with (
            override_settings(B2_STORAGE_ENABLED=True, B2_CONFIG=cfg),
            patch("config.approval_storage.get_b2_client", return_value=fake_client),
        ):
            saved_name = storage.save("attachments/2026/12/receipt.pdf", ContentFile(b"%PDF-1.7 test"))
            self.assertEqual(saved_name, "attachments/2026/12/receipt.pdf")
            self.assertTrue(storage.exists(saved_name))
            self.assertEqual(storage.size(saved_name), len(b"%PDF-1.7 test"))
            with storage.open(saved_name, "rb") as fh:
                self.assertEqual(fh.read(), b"%PDF-1.7 test")
            storage.delete(saved_name)
            self.assertFalse(storage.exists(saved_name))

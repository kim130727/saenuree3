from django.urls import path

from . import (
    analytics_views,
    api_views,
    approval_views,
    bulletin_views,
    home_views,
    mcp_views,
    meeting_views,
    onlyoffice_views,
    template_views,
    worship_views,
)

app_name = "workspace"

urlpatterns = [
    path("me/", api_views.api_me, name="api_me"),
    path("auth/signup/", api_views.api_signup, name="api_signup"),
    path("auth/login/", api_views.api_login, name="api_login"),
    path("auth/logout/", api_views.api_logout, name="api_logout"),
    path("users/directory/", approval_views.api_user_directory, name="api_user_directory"),
    path("dashboard/", api_views.api_dashboard, name="api_dashboard"),
    path("approvals/summary/", api_views.api_approvals_summary, name="api_approvals_summary"),
    path(
        "approvals/<int:approval_id>/action/",
        approval_views.api_approval_action,
        name="api_approval_action",
    ),
    path(
        "approvals/<int:approval_id>/snapshots/",
        approval_views.api_approval_snapshots,
        name="api_approval_snapshots",
    ),
    path("departments/", api_views.api_departments, name="api_departments"),
    path("storage/connections/", api_views.api_storage_connections, name="api_storage_connections"),
    path("storage/folders/", api_views.api_storage_folders, name="api_storage_folders"),
    path("documents/", api_views.api_documents, name="api_documents"),
    path("documents/upload/", api_views.api_document_upload, name="api_document_upload"),
    path("documents/<int:doc_id>/", api_views.api_document_detail, name="api_document_detail"),
    path(
        "documents/<int:doc_id>/content/",
        api_views.api_document_content,
        name="api_document_content",
    ),
    path(
        "documents/<int:doc_id>/download/",
        api_views.api_document_download,
        name="api_document_download",
    ),
    path(
        "documents/<int:doc_id>/submit-approval/",
        approval_views.api_submit_document_approval,
        name="api_submit_document_approval",
    ),
    # Phase 3: Hanabok Forms (템플릿 및 구조화 제출 데이터)
    path("templates/", template_views.api_templates, name="api_templates"),
    path(
        "templates/<int:template_id>/versions/",
        template_views.api_template_versions,
        name="api_template_versions",
    ),
    path("submissions/", template_views.api_submissions, name="api_submissions"),
    path(
        "submissions/<int:submission_id>/",
        template_views.api_submission_detail,
        name="api_submission_detail",
    ),
    path(
        "submissions/<int:submission_id>/submit-approval/",
        approval_views.api_submit_submission_approval,
        name="api_submit_submission_approval",
    ),
    # Phase 6: Worship Studio (설교 및 예배 준비, 실시간 송출 제외)
    path("worship/sermons/", worship_views.api_sermons, name="api_sermons"),
    path("worship/services/", worship_views.api_worship_services, name="api_worship_services"),
    # Phase 7: Hanabok Data (사역 통계 및 CSV 내보내기)
    path("data/analytics/", analytics_views.api_church_data_analytics, name="api_data_analytics"),
    path("data/export.csv", analytics_views.api_church_data_export_csv, name="api_data_export_csv"),
    # Phase 8: Hanabok AI & MCP (권한 검사 및 PII 마스킹 적용)
    path("mcp/tools/", mcp_views.api_mcp_tools, name="api_mcp_tools"),
    path("mcp/call/", mcp_views.api_mcp_call, name="api_mcp_call"),
    # Phase 5: ONLYOFFICE DocumentServer 선택적 어댑터 API (AGPL 소스 비결합)
    path(
        "office/onlyoffice/<int:doc_id>/config/",
        onlyoffice_views.api_onlyoffice_config,
        name="api_onlyoffice_config",
    ),
    path(
        "office/onlyoffice/<int:doc_id>/callback/",
        onlyoffice_views.api_onlyoffice_callback,
        name="api_onlyoffice_callback",
    ),
    # v1.1 공개 API (비로그인 열람 허용: 공개 홈페이지 & 발행된 전자주보만 노출)
    path("public/home/", home_views.api_public_home, name="api_public_home"),
    path(
        "public/bulletins/latest/",
        bulletin_views.api_public_bulletin_latest,
        name="api_public_bulletin_latest",
    ),
    path(
        "public/bulletins/archive/",
        bulletin_views.api_public_bulletin_archive,
        name="api_public_bulletin_archive",
    ),
    path(
        "public/bulletins/<str:service_date>/",
        bulletin_views.api_public_bulletin_by_date,
        name="api_public_bulletin_by_date",
    ),
    # v1.1 내부 관리 API (전자주보, CMS/SNS, 웨일온 회의, 통합 알림)
    path("bulletins/", bulletin_views.api_bulletins, name="api_bulletins"),
    path(
        "bulletins/<int:bulletin_id>/transition/",
        bulletin_views.api_bulletin_transition,
        name="api_bulletin_transition",
    ),
    path("cms/sections/", home_views.api_cms_sections, name="api_cms_sections"),
    path("cms/social/posts/", home_views.api_cms_social_posts, name="api_cms_social_posts"),
    path("cms/social/sync/", home_views.api_cms_social_sync, name="api_cms_social_sync"),
    path("cms/social/sync/cron/", home_views.api_cms_social_sync_cron, name="api_cms_social_sync_cron"),
    path(
        "cms/social/posts/<int:post_id>/",
        home_views.api_cms_social_post_delete,
        name="api_cms_social_post_delete",
    ),
    path(
        "meetings/capabilities/",
        meeting_views.api_meeting_capabilities,
        name="api_meeting_capabilities",
    ),
    path("meetings/rooms/", meeting_views.api_meeting_rooms, name="api_meeting_rooms"),
    path("meetings/", meeting_views.api_meetings, name="api_meetings"),
    path("notifications/", meeting_views.api_notifications, name="api_notifications"),
    path(
        "notifications/read/",
        meeting_views.api_notifications_mark_read,
        name="api_notifications_mark_read",
    ),
    path(
        "notifications/preferences/",
        meeting_views.api_notification_preferences,
        name="api_notification_preferences",
    ),
]

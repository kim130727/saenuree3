from django.conf import settings
from django.db import models


class Church(models.Model):
    name = models.CharField("교회명", max_length=150, default="새누리3교회")
    slug = models.SlugField("식별자", max_length=80, unique=True, default="saenuree3")
    logo_url = models.CharField("로고 경로", max_length=300, blank=True, default="")
    settings_json = models.JSONField("교회 설정", default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return self.name


class Department(models.Model):
    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="departments")
    name = models.CharField("부서/위원회명", max_length=120)
    code = models.SlugField("부서 코드", max_length=60)
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="children"
    )
    description = models.TextField("설명", blank=True, default="")
    is_active = models.BooleanField("활성 여부", default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("church", "code")]
        ordering = ["name", "id"]

    def __str__(self) -> str:
        return f"{self.church.name} - {self.name}"


class DepartmentMembership(models.Model):
    class Role(models.TextChoices):
        CHURCH_ADMIN = "CHURCH_ADMIN", "교회 관리자"
        PASTOR = "PASTOR", "목회자"
        MINISTER = "MINISTER", "사역자"
        CHAIR = "CHAIR", "위원장"
        APPROVER = "APPROVER", "결재 담당자"
        FINANCE = "FINANCE", "재정 담당자"
        MEMBER = "MEMBER", "일반 성도"
        VIEWER = "VIEWER", "열람 전용"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="department_memberships"
    )
    department = models.ForeignKey(
        Department, on_delete=models.CASCADE, related_name="memberships"
    )
    role = models.CharField("역할", max_length=20, choices=Role.choices, default=Role.MEMBER)
    is_primary = models.BooleanField("주 소속 여부", default=False)
    is_active = models.BooleanField("활성 여부", default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("user", "department")]
        ordering = ["department__name", "id"]

    def __str__(self) -> str:
        return f"{self.user} @ {self.department.name} ({self.role})"


class StorageConnection(models.Model):
    class Provider(models.TextChoices):
        LOCAL = "local", "로컬 스토리지(개발/테스트)"
        GOOGLE_DRIVE = "google_drive", "Google Drive"

    class Ownership(models.TextChoices):
        PERSONAL = "PERSONAL", "개인 계정"
        CHURCH_OFFICIAL = "CHURCH_OFFICIAL", "교회 공식 계정"

    class Status(models.TextChoices):
        CONNECTED = "CONNECTED", "연결됨"
        DISCONNECTED = "DISCONNECTED", "연결 해제"
        EXPIRED = "EXPIRED", "만료됨"
        ERROR = "ERROR", "오류"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="storage_connections"
    )
    provider = models.CharField("저장소 유형", max_length=30, choices=Provider.choices)
    ownership = models.CharField(
        "소유 구분", max_length=20, choices=Ownership.choices, default=Ownership.PERSONAL
    )
    account_email = models.EmailField("연결 계정 이메일", blank=True, default="")
    oauth_scope = models.CharField(
        "OAuth 스코프",
        max_length=300,
        blank=True,
        default="https://www.googleapis.com/auth/drive.file",
    )
    # 운영 시 Fernet 암호화된 토큰만 저장 (평문 저장/응답 노출 금지)
    encrypted_access_token = models.TextField(blank=True, default="")
    encrypted_refresh_token = models.TextField(blank=True, default="")
    token_expires_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.CONNECTED)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("user", "provider", "ownership")]
        ordering = ["-updated_at"]

    def __str__(self) -> str:
        return f"{self.user} - {self.provider} ({self.status})"


class StorageFolder(models.Model):
    class Purpose(models.TextChoices):
        PERSONAL_DEFAULT = "PERSONAL_DEFAULT", "개인 기본 폴더"
        DEPARTMENT_SHARED = "DEPARTMENT_SHARED", "부서 공유 폴더"
        MINISTRY_DEFAULT = "MINISTRY_DEFAULT", "사역 기본 폴더"
        OFFICIAL_ARCHIVE = "OFFICIAL_ARCHIVE", "공식 승인 문서함"

    connection = models.ForeignKey(
        StorageConnection, on_delete=models.CASCADE, related_name="folders"
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="storage_folders"
    )
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="storage_folders"
    )
    purpose = models.CharField("용도", max_length=30, choices=Purpose.choices)
    name = models.CharField("폴더명", max_length=200)
    external_folder_id = models.CharField("외부 폴더 ID", max_length=255)
    folder_path = models.CharField("표시 경로", max_length=500, blank=True, default="")
    is_default = models.BooleanField("기본 폴더 여부", default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_default", "name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.purpose})"


class WorkspaceFile(models.Model):
    """Server-managed binary content for the database storage adapter."""

    key = models.CharField(max_length=32, primary_key=True)
    name = models.CharField(max_length=512)
    folder = models.CharField(max_length=500, blank=True)
    mime_type = models.CharField(max_length=255)
    content = models.BinaryField()
    size = models.PositiveBigIntegerField()
    digest = models.CharField(max_length=64)
    modified = models.DateTimeField(auto_now=True)


class OfficeDocument(models.Model):
    class DocType(models.TextChoices):
        HWP = "HWP", "한글 (HWP)"
        HWPX = "HWPX", "한글 (HWPX)"
        DOCX = "DOCX", "워드 (DOCX)"
        XLSX = "XLSX", "엑셀 (XLSX)"
        PPTX = "PPTX", "파워포인트 (PPTX)"
        PDF = "PDF", "PDF"
        MD = "MD", "Markdown"
        TXT = "TXT", "텍스트"

    class Visibility(models.TextChoices):
        PRIVATE = "PRIVATE", "개인 문서"
        DEPARTMENT = "DEPARTMENT", "부서 문서"
        OFFICIAL = "OFFICIAL", "공식 문서"

    class SyncStatus(models.TextChoices):
        SYNCED = "SYNCED", "동기화됨"
        PENDING_SYNC = "PENDING_SYNC", "동기화 대기"
        SYNC_FAILED = "SYNC_FAILED", "동기화 실패"
        CONFLICT = "CONFLICT", "충돌 감지"

    title = models.CharField("문서 제목", max_length=255)
    doc_type = models.CharField("문서 형식", max_length=10, choices=DocType.choices, default=DocType.HWPX)
    mime_type = models.CharField("MIME 타입", max_length=150, blank=True, default="application/octet-stream")
    visibility = models.CharField(
        "공개 범위", max_length=20, choices=Visibility.choices, default=Visibility.PRIVATE
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="office_documents"
    )
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="office_documents"
    )
    storage_provider = models.CharField(
        "저장소",
        max_length=30,
        choices=[*StorageConnection.Provider.choices, ("database", "데이터베이스")],
        default=StorageConnection.Provider.LOCAL,
    )
    storage_folder = models.ForeignKey(
        StorageFolder, null=True, blank=True, on_delete=models.SET_NULL, related_name="documents"
    )
    external_file_id = models.CharField("저장소 파일 ID", max_length=500, blank=True, default="")
    file_size = models.BigIntegerField("파일 크기(bytes)", default=0)
    content_sha256 = models.CharField("SHA-256 해시", max_length=64, blank=True, default="")
    remote_etag = models.CharField("원격 ETag", max_length=128, blank=True, default="")
    sync_status = models.CharField(
        "동기화 상태", max_length=20, choices=SyncStatus.choices, default=SyncStatus.SYNCED
    )
    version = models.PositiveIntegerField("버전", default=1)
    is_starred = models.BooleanField("즐겨찾기", default=False)
    is_deleted = models.BooleanField("삭제 여부", default=False)
    # 기존 approvals.Document와 느슨한 연결 (Phase 4에서 상신 스냅샷 연동)
    approval_document = models.ForeignKey(
        "approvals.Document",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="office_documents",
    )
    metadata_json = models.JSONField("추가 메타데이터", default=dict, blank=True)
    last_opened_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        indexes = [
            models.Index(fields=["created_by", "is_deleted", "-updated_at"]),
            models.Index(fields=["department", "visibility", "is_deleted"]),
            models.Index(fields=["doc_type", "is_deleted"]),
        ]

    def __str__(self) -> str:
        return f"[{self.doc_type}] {self.title} (v{self.version})"


class DocumentRevision(models.Model):
    document = models.ForeignKey(
        OfficeDocument, on_delete=models.CASCADE, related_name="revisions"
    )
    version_number = models.PositiveIntegerField("버전 번호")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="office_revisions"
    )
    content_sha256 = models.CharField("SHA-256 해시", max_length=64)
    file_size = models.BigIntegerField("파일 크기", default=0)
    external_revision_id = models.CharField("외부 리비전 ID", max_length=255, blank=True, default="")
    is_approval_snapshot = models.BooleanField("결재 승인 스냅샷 여부", default=False)
    snapshot_json = models.JSONField("구조화 데이터 스냅샷", default=dict, blank=True)
    note = models.CharField("변경 메모", max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("document", "version_number")]
        ordering = ["-version_number"]

    def __str__(self) -> str:
        return f"{self.document_id} v{self.version_number}"


class AuditLog(models.Model):
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="workspace_audit_logs",
    )
    action = models.CharField("행위", max_length=80)
    target_type = models.CharField("대상 유형", max_length=80)
    target_id = models.CharField("대상 ID", max_length=100, blank=True, default="")
    ip_address = models.GenericIPAddressField("IP 주소", null=True, blank=True)
    metadata_json = models.JSONField("상세 정보", default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["target_type", "target_id"]),
            models.Index(fields=["action", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.action} ({self.target_type}:{self.target_id})"


class DocumentTemplate(models.Model):
    class Category(models.TextChoices):
        WORSHIP = "WORSHIP", "예배"
        SERMON = "SERMON", "설교"
        EVENT = "EVENT", "행사/보고"
        FINANCE = "FINANCE", "재정/결의"
        ADMIN = "ADMIN", "행정/시설"
        EDUCATION = "EDUCATION", "교육"
        MISSION = "MISSION", "선교"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="templates")
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="templates"
    )
    name = models.CharField("템플릿 이름", max_length=150)
    slug = models.SlugField("템플릿 코드", max_length=80)
    category = models.CharField("분류", max_length=20, choices=Category.choices, default=Category.ADMIN)
    doc_type = models.CharField(
        "원본 문서 형식",
        max_length=10,
        choices=OfficeDocument.DocType.choices,
        default=OfficeDocument.DocType.HWPX,
    )
    description = models.TextField("설명", blank=True, default="")
    visibility = models.CharField(
        "공개 범위",
        max_length=20,
        choices=OfficeDocument.Visibility.choices,
        default=OfficeDocument.Visibility.OFFICIAL,
    )
    requires_approval = models.BooleanField("결재 필요 여부", default=False)
    default_approval_line_json = models.JSONField("기본 결재선", default=dict, blank=True)
    default_storage_folder = models.ForeignKey(
        StorageFolder, null=True, blank=True, on_delete=models.SET_NULL, related_name="templates"
    )
    is_active = models.BooleanField("사용 여부", default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="templates_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("church", "slug")]
        ordering = ["category", "name"]

    def __str__(self) -> str:
        return f"[{self.get_category_display()}] {self.name}"


class TemplateVersion(models.Model):
    template = models.ForeignKey(
        DocumentTemplate, on_delete=models.CASCADE, related_name="versions"
    )
    version_number = models.PositiveIntegerField("버전 번호", default=1)
    source_file_id = models.CharField("원본 템플릿 파일 ID", max_length=500, blank=True, default="")
    source_file_name = models.CharField("원본 파일명", max_length=255, blank=True, default="")
    schema_json = models.JSONField("JSON Schema 입력 정의", default=dict)
    bindings_json = models.JSONField("문서 필드/누름틀 바인딩", default=dict, blank=True)
    is_published = models.BooleanField("배포 여부", default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="template_versions_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("template", "version_number")]
        ordering = ["-version_number"]

    def __str__(self) -> str:
        return f"{self.template.name} v{self.version_number}"


class DocumentSubmission(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "임시저장"
        SUBMITTED = "SUBMITTED", "제출됨"
        APPROVED = "APPROVED", "승인완료"
        REJECTED = "REJECTED", "반려됨"

    template_version = models.ForeignKey(
        TemplateVersion, on_delete=models.PROTECT, related_name="submissions"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="template_submissions"
    )
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="submissions"
    )
    title = models.CharField("문서 제목", max_length=255)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.DRAFT)
    data_json = models.JSONField("구조화 입력 데이터", default=dict)

    # 통계·검색용 정규화 컬럼 (금액은 원 단위 정수, 부동소수점 금지)
    event_date = models.DateField("기준 일자", null=True, blank=True, db_index=True)
    amount_krw = models.BigIntegerField("금액(원)", null=True, blank=True, db_index=True)
    participant_count = models.PositiveIntegerField("참여 인원", null=True, blank=True)

    office_document = models.ForeignKey(
        OfficeDocument,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="submissions",
    )
    approval_document = models.ForeignKey(
        "approvals.Document",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="template_submissions",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        indexes = [
            models.Index(fields=["status", "event_date"]),
            models.Index(fields=["department", "status"]),
            models.Index(fields=["created_by", "-updated_at"]),
        ]

    def __str__(self) -> str:
        return f"[{self.get_status_display()}] {self.title}"


class Sermon(models.Model):
    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="sermons")
    sermon_date = models.DateField("설교 일자", db_index=True)
    service_type = models.CharField("예배 구분", max_length=50, default="주일예배")
    title = models.CharField("설교 제목", max_length=255)
    preacher = models.CharField("설교자", max_length=120)
    scripture = models.CharField("성경 본문", max_length=255)
    series = models.CharField("설교 시리즈", max_length=150, blank=True, default="")
    tags_json = models.JSONField("주제/태그", default=list, blank=True)
    key_message = models.TextField("핵심 메시지", blank=True, default="")
    summary = models.TextField("설교 요약", blank=True, default="")
    small_group_questions = models.TextField("소그룹 나눔 질문", blank=True, default="")
    manuscript_document = models.ForeignKey(
        OfficeDocument,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="sermons",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="sermons_created"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-sermon_date", "-id"]

    def __str__(self) -> str:
        return f"[{self.sermon_date}] {self.title} ({self.preacher})"


class WorshipService(models.Model):
    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="worship_services")
    service_date = models.DateField("예배 일자", db_index=True)
    service_name = models.CharField("예배명", max_length=150, default="주일예배")
    theme = models.CharField("예배 주제", max_length=255, blank=True, default="")
    sermon = models.ForeignKey(
        Sermon, null=True, blank=True, on_delete=models.SET_NULL, related_name="worship_services"
    )
    order_items_json = models.JSONField(
        "예배 순서",
        default=list,
        blank=True,
        help_text="[{order, category, title, assignee, notes}]",
    )
    hymns_json = models.JSONField(
        "찬양 목록",
        default=list,
        blank=True,
        help_text="[{title, hymn_number, copyright_note}]",
    )
    bulletin_notes = models.TextField("주보 광고/안내", blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="worship_services_created"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-service_date", "-id"]

    def __str__(self) -> str:
        return f"[{self.service_date}] {self.service_name}"


class Bulletin(models.Model):
    """v1.1 Hanabok Bulletin — 한글 기반 HTML 전자주보"""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "초안"
        REVIEW = "REVIEW", "검토중"
        APPROVED = "APPROVED", "발행승인"
        SCHEDULED = "SCHEDULED", "예약발행"
        PUBLISHED = "PUBLISHED", "발행됨"
        ARCHIVED = "ARCHIVED", "보관됨"

    class Mode(models.TextChoices):
        STRUCTURED = "STRUCTURED", "구조화 전자주보"
        LEGACY = "LEGACY", "한글 원본 변환"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="bulletins")
    service_date = models.DateField("예배 일자", db_index=True)
    service_type = models.CharField("예배 유형", max_length=60, default="주일예배")
    title = models.CharField("주보 제목", max_length=255)
    mode = models.CharField("변환 방식", max_length=20, choices=Mode.choices, default=Mode.STRUCTURED)
    status = models.CharField("발행 상태", max_length=20, choices=Status.choices, default=Status.DRAFT)
    is_public = models.BooleanField("비로그인 공개 여부", default=True)
    version = models.PositiveIntegerField("버전", default=1)

    sermon_title = models.CharField("설교 제목", max_length=255, blank=True, default="")
    preacher = models.CharField("설교자", max_length=120, blank=True, default="")
    scripture = models.CharField("성경 본문", max_length=255, blank=True, default="")
    prayer_leader = models.CharField("대표기도", max_length=120, blank=True, default="")
    offering_guide = models.TextField("봉헌 안내", blank=True, default="")
    worship_order_json = models.JSONField("예배 순서", default=list, blank=True)
    hymns_json = models.JSONField("찬양 목록", default=list, blank=True)
    announcements_json = models.JSONField("교회 소식/행사/교육", default=list, blank=True)
    meditation_text = models.TextField("묵상 자료", blank=True, default="")
    video_url = models.URLField("설교 영상 URL", max_length=500, blank=True, default="")
    public_html = models.TextField("생성된 공개 HTML (정제됨)", blank=True, default="")

    source_document = models.ForeignKey(
        OfficeDocument, null=True, blank=True, on_delete=models.SET_NULL, related_name="bulletins"
    )
    worship_service = models.ForeignKey(
        WorshipService, null=True, blank=True, on_delete=models.SET_NULL, related_name="bulletins"
    )
    approval_document = models.ForeignKey(
        "approvals.Document", null=True, blank=True, on_delete=models.SET_NULL, related_name="bulletins"
    )
    scheduled_at = models.DateTimeField("예약 발행 시각", null=True, blank=True)
    published_at = models.DateTimeField("발행 시각", null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="bulletins_created"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-service_date", "-version", "-id"]
        indexes = [
            models.Index(fields=["status", "is_public", "-service_date"]),
        ]

    def __str__(self) -> str:
        return f"[{self.service_date}] {self.title} ({self.status})"


class HomePageSection(models.Model):
    """v1.1 Hanabok Home — 경량 CMS 섹션"""

    class SectionType(models.TextChoices):
        HERO = "HERO", "대표 배너"
        INTRO = "INTRO", "교회 소개/비전"
        WORSHIP_TIMES = "WORSHIP_TIMES", "예배 시간 안내"
        LOCATION = "LOCATION", "오시는 길"
        NOTICE = "NOTICE", "교회 소식/공지"
        MINISTRY = "MINISTRY", "사역/선교 소개"
        NEW_FAMILY = "NEW_FAMILY", "새가족 안내"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="home_sections")
    section_type = models.CharField("섹션 유형", max_length=30, choices=SectionType.choices)
    title = models.CharField("제목", max_length=200)
    subtitle = models.CharField("부제목", max_length=300, blank=True, default="")
    body = models.TextField("본문", blank=True, default="")
    content_json = models.JSONField("구조화 설정", default=dict, blank=True)
    display_order = models.PositiveIntegerField("표시 순서", default=1)
    is_published = models.BooleanField("공개 여부", default=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["display_order", "id"]

    def __str__(self) -> str:
        return f"[{self.section_type}] {self.title}"


class SocialAccount(models.Model):
    """v1.1 Hanabok Social — 공식 SNS 채널 설정 (토큰 비노출)"""

    class Provider(models.TextChoices):
        YOUTUBE = "youtube", "YouTube"
        INSTAGRAM = "instagram", "Instagram"
        FACEBOOK = "facebook", "Facebook"
        THREADS = "threads", "Threads"
        NAVER_BLOG = "naver_blog", "네이버 블로그"
        KAKAO = "kakao", "카카오톡 채널"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="social_accounts")
    provider = models.CharField("SNS 서비스", max_length=30, choices=Provider.choices)
    channel_name = models.CharField("채널명", max_length=150)
    channel_url = models.URLField("공식 채널 URL", max_length=500)
    external_id = models.CharField("채널/계정 ID", max_length=200, blank=True, default="")
    is_active = models.BooleanField("활성 여부", default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["provider", "id"]

    def __str__(self) -> str:
        return f"{self.provider}: {self.channel_name}"


class SocialPostReference(models.Model):
    """v1.1 Hanabok Social — 공식 YouTube/Instagram 공개 콘텐츠 캐시 참조"""

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="social_posts")
    account = models.ForeignKey(
        SocialAccount, null=True, blank=True, on_delete=models.SET_NULL, related_name="posts"
    )
    provider = models.CharField("SNS 서비스", max_length=30, choices=SocialAccount.Provider.choices)
    title = models.CharField("제목/설명", max_length=255)
    external_url = models.URLField("원본 URL", max_length=500)
    embed_id = models.CharField("임베드 ID (YouTube Video ID 등)", max_length=120, blank=True, default="")
    thumbnail_url = models.URLField("썸네일 URL", max_length=500, blank=True, default="")
    published_at = models.DateTimeField("게시 시각", null=True, blank=True)
    is_featured = models.BooleanField("홈페이지 노출", default=True)
    sermon = models.ForeignKey(
        Sermon, null=True, blank=True, on_delete=models.SET_NULL, related_name="social_posts"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-published_at", "-created_at"]

    def __str__(self) -> str:
        return f"[{self.provider}] {self.title}"


class MeetingRoom(models.Model):
    """v1.1 Hanabok Meeting — 부서/개인 전용 화상회의실 (네이버 웨일온 등)"""

    class Provider(models.TextChoices):
        WHALEON = "whaleon", "네이버 웨일온"
        JITSI = "jitsi", "Jitsi Meet (향후)"
        GOOGLE_MEET = "google_meet", "Google Meet (향후)"
        ZOOM = "zoom", "Zoom (향후)"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="meeting_rooms")
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="meeting_rooms"
    )
    provider = models.CharField("회의 서비스", max_length=30, choices=Provider.choices, default=Provider.WHALEON)
    name = models.CharField("회의실명", max_length=150)
    join_url = models.URLField("공식 참여 링크", max_length=500)
    is_private = models.BooleanField("부서/권한자 전용 여부", default=True)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="meeting_rooms_owned"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name", "id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.provider})"


class Meeting(models.Model):
    """v1.1 Hanabok Meeting — 온라인 회의 일정·안건·자료·회의록 연동"""

    class MeetingType(models.TextChoices):
        PASTORAL = "PASTORAL", "교역자 회의"
        CHAIR = "CHAIR", "위원장 회의"
        COMMITTEE = "COMMITTEE", "위원회 회의"
        BIBLE_STUDY = "BIBLE_STUDY", "온라인 성경공부"
        PRAYER = "PRAYER", "온라인 기도모임"
        SMALL_GROUP = "SMALL_GROUP", "소그룹 모임"
        EDUCATION = "EDUCATION", "교육/새가족"
        MISSION = "MISSION", "선교사 온라인 만남"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="meetings")
    room = models.ForeignKey(
        MeetingRoom, null=True, blank=True, on_delete=models.SET_NULL, related_name="meetings"
    )
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="meetings"
    )
    title = models.CharField("회의명", max_length=255)
    meeting_type = models.CharField(
        "회의 유형", max_length=20, choices=MeetingType.choices, default=MeetingType.COMMITTEE
    )
    provider = models.CharField(
        "회의 서비스", max_length=30, choices=MeetingRoom.Provider.choices, default=MeetingRoom.Provider.WHALEON
    )
    join_url = models.URLField("회의 참여 링크", max_length=500)
    start_at = models.DateTimeField("시작 시각", db_index=True)
    end_at = models.DateTimeField("종료 시각", null=True, blank=True)
    recurrence_rule = models.CharField("반복 일정", max_length=120, blank=True, default="")
    agenda = models.TextField("회의 안건", blank=True, default="")
    material_document = models.ForeignKey(
        OfficeDocument, null=True, blank=True, on_delete=models.SET_NULL, related_name="meetings_material"
    )
    minutes_submission = models.ForeignKey(
        DocumentSubmission, null=True, blank=True, on_delete=models.SET_NULL, related_name="meetings_minutes"
    )
    approval_document = models.ForeignKey(
        "approvals.Document", null=True, blank=True, on_delete=models.SET_NULL, related_name="meetings"
    )
    host = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="meetings_hosted"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-start_at", "-id"]

    def __str__(self) -> str:
        return f"[{self.get_meeting_type_display()}] {self.title}"


class Notification(models.Model):
    """v1.1 통합 알림 시스템"""

    class Category(models.TextChoices):
        BULLETIN_PUBLISHED = "BULLETIN_PUBLISHED", "전자주보 발행"
        NOTICE = "NOTICE", "교회 공지"
        EVENT = "EVENT", "행사 안내"
        MEETING = "MEETING", "온라인 회의"
        APPROVAL = "APPROVAL", "전자결재"
        APPLICATION = "APPLICATION", "사역/교육 신청"

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="workspace_notifications"
    )
    category = models.CharField("알림 유형", max_length=30, choices=Category.choices)
    title = models.CharField("제목", max_length=200)
    message = models.TextField("내용", blank=True, default="")
    link_url = models.CharField("이동 경로", max_length=300, blank=True, default="")
    is_read = models.BooleanField("읽음 여부", default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"[{self.category}] {self.title} -> {self.recipient}"


class NotificationPreference(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notification_preference"
    )
    in_app_enabled = models.BooleanField("앱 내 알림", default=True)
    web_push_enabled = models.BooleanField("PWA 푸시 알림 동의", default=False)
    email_enabled = models.BooleanField("이메일 알림", default=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"NotificationPreference({self.user})"

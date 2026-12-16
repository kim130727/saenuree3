from django.conf import settings
from django.db import models

from workspace.models import Church, Department


class Member(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "재적"
        NEWCOMER = "NEWCOMER", "새가족"
        DORMANT = "DORMANT", "휴면"
        TRANSFERRED = "TRANSFERRED", "이명"
        DECEASED = "DECEASED", "소천"
        WITHDRAWN = "WITHDRAWN", "탈퇴"

    class Gender(models.TextChoices):
        UNSPECIFIED = "U", "미지정"
        MALE = "M", "남"
        FEMALE = "F", "여"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="chms_members")
    member_no = models.CharField("교적번호", max_length=40)
    # 로그인 User와 교적 Member는 별개이며 선택적으로만 연결한다.
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="church_member",
    )
    name = models.CharField("성명", max_length=80)
    phone = models.CharField("연락처", max_length=40, blank=True, default="")
    email = models.EmailField("이메일", blank=True, default="")
    birth_date = models.DateField("생년월일", null=True, blank=True)
    gender = models.CharField("성별", max_length=1, choices=Gender.choices, default=Gender.UNSPECIFIED)
    address = models.CharField("주소", max_length=255, blank=True, default="")
    position = models.CharField("직분", max_length=60, blank=True, default="성도")
    status = models.CharField("교적 상태", max_length=20, choices=Status.choices, default=Status.ACTIVE)
    is_minor = models.BooleanField("아동/미성년 여부", default=False)
    registered_at = models.DateField("등록일", null=True, blank=True)
    note = models.TextField("비고", blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("church", "member_no")]
        ordering = ["name", "id"]
        indexes = [
            models.Index(fields=["church", "status"]),
            models.Index(fields=["church", "name"]),
        ]

    def __str__(self) -> str:
        return f"[{self.member_no}] {self.name}"


class Household(models.Model):
    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="households")
    household_no = models.CharField("세대번호", max_length=40)
    display_name = models.CharField("가정명", max_length=120)
    address = models.CharField("주소", max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("church", "household_no")]
        ordering = ["display_name", "id"]

    def __str__(self) -> str:
        return f"{self.display_name} ({self.household_no})"


class HouseholdMembership(models.Model):
    class Relation(models.TextChoices):
        HEAD = "HEAD", "세대주"
        SPOUSE = "SPOUSE", "배우자"
        CHILD = "CHILD", "자녀"
        PARENT = "PARENT", "부모"
        GUARDIAN = "GUARDIAN", "보호자"
        OTHER = "OTHER", "기타"

    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="household_memberships")
    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name="memberships")
    relation = models.CharField("관계", max_length=20, choices=Relation.choices, default=Relation.OTHER)
    valid_from = models.DateField("시작일", null=True, blank=True)
    valid_to = models.DateField("종료일", null=True, blank=True)
    is_active = models.BooleanField("활성 여부", default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["household_id", "id"]


class MemberRelationship(models.Model):
    from_member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="relationships_from")
    to_member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="relationships_to")
    relation = models.CharField("관계", max_length=40)
    valid_from = models.DateField("시작일", null=True, blank=True)
    valid_to = models.DateField("종료일", null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]


class MembershipHistory(models.Model):
    class EventType(models.TextChoices):
        REGISTERED = "REGISTERED", "등록"
        BAPTIZED = "BAPTIZED", "세례/침례"
        CONFIRMED = "CONFIRMED", "입교"
        POSITION_CHANGED = "POSITION_CHANGED", "직분 변경"
        TRANSFERRED_IN = "TRANSFERRED_IN", "전입"
        TRANSFERRED_OUT = "TRANSFERRED_OUT", "이명"
        STATUS_CHANGED = "STATUS_CHANGED", "상태 변경"

    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="histories")
    event_type = models.CharField("이력 유형", max_length=30, choices=EventType.choices)
    event_date = models.DateField("일자")
    note = models.CharField("내용", max_length=300, blank=True, default="")
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="recorded_member_histories",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-event_date", "-id"]


class ChurchGroup(models.Model):
    class GroupType(models.TextChoices):
        CELL = "CELL", "목장/순"
        PARISH = "PARISH", "교구"
        TEAM = "TEAM", "사역팀"
        CLASS = "CLASS", "양육반"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="church_groups")
    name = models.CharField("그룹명", max_length=120)
    group_type = models.CharField("유형", max_length=20, choices=GroupType.choices, default=GroupType.CELL)
    department = models.ForeignKey(
        Department,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="church_groups",
    )
    is_active = models.BooleanField("활성 여부", default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("church", "name", "group_type")]
        ordering = ["group_type", "name", "id"]

    def __str__(self) -> str:
        return f"[{self.get_group_type_display()}] {self.name}"


class GroupMembership(models.Model):
    class Role(models.TextChoices):
        LEADER = "LEADER", "목자/리더"
        SUB_LEADER = "SUB_LEADER", "부리더"
        MEMBER = "MEMBER", "구성원"

    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="group_memberships")
    group = models.ForeignKey(ChurchGroup, on_delete=models.CASCADE, related_name="memberships")
    role = models.CharField("역할", max_length=20, choices=Role.choices, default=Role.MEMBER)
    valid_from = models.DateField("시작일", null=True, blank=True)
    valid_to = models.DateField("종료일", null=True, blank=True)
    is_active = models.BooleanField("활성 여부", default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["group_id", "id"]


class MemberDepartment(models.Model):
    """
    성도의 부서 소속 이력.
    로그인 계정의 업무 권한(workspace.DepartmentMembership)과 엄격히 구분한다.
    """

    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="member_departments")
    department = models.ForeignKey(Department, on_delete=models.CASCADE, related_name="chms_members")
    role = models.CharField("부서 직책", max_length=60, blank=True, default="부원")
    valid_from = models.DateField("시작일", null=True, blank=True)
    valid_to = models.DateField("종료일", null=True, blank=True)
    is_active = models.BooleanField("활성 여부", default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["department_id", "id"]


class MemberImportBatch(models.Model):
    class Status(models.TextChoices):
        STAGED = "STAGED", "검토 대기"
        APPLIED = "APPLIED", "반영 완료"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="member_import_batches")
    filename = models.CharField("파일명", max_length=255)
    file_sha256 = models.CharField("파일 해시", max_length=64, db_index=True)
    status = models.CharField("상태", max_length=20, choices=Status.choices, default=Status.STAGED)
    summary_json = models.JSONField("집계 요약", default=dict, blank=True)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="member_import_batches",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class MemberImportRow(models.Model):
    class Resolution(models.TextChoices):
        PENDING = "PENDING", "검토 대기"
        CREATE = "CREATE", "신규 등록"
        SKIP = "SKIP", "건너뜀"
        APPLIED = "APPLIED", "반영 완료"

    batch = models.ForeignKey(MemberImportBatch, on_delete=models.CASCADE, related_name="rows")
    row_number = models.PositiveIntegerField("행 번호")
    raw_data_json = models.JSONField("원본 행 데이터", default=dict, blank=True)
    duplicate_member = models.ForeignKey(
        Member,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="import_duplicate_rows",
    )
    validation_errors_json = models.JSONField("오류 목록", default=list, blank=True)
    resolution = models.CharField("처리 상태", max_length=20, choices=Resolution.choices, default=Resolution.PENDING)

    class Meta:
        ordering = ["row_number", "id"]


class NewcomerTrack(models.Model):
    class Stage(models.TextChoices):
        VISITED = "VISITED", "방문"
        EDUCATION = "EDUCATION", "새가족 교육"
        REGISTERED = "REGISTERED", "등록 완료"
        GROUP_ASSIGNED = "GROUP_ASSIGNED", "목장 배정"

    member = models.OneToOneField(Member, on_delete=models.CASCADE, related_name="newcomer_track")
    stage = models.CharField("진행 단계", max_length=20, choices=Stage.choices, default=Stage.VISITED)
    assigned_guide = models.ForeignKey(
        Member,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="guided_newcomers",
    )
    notes = models.TextField("안내 메모", blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


class AttendanceSession(models.Model):
    class SessionType(models.TextChoices):
        WORSHIP = "WORSHIP", "예배"
        CELL = "CELL", "목장"
        EDUCATION = "EDUCATION", "교육"

    church = models.ForeignKey(Church, on_delete=models.CASCADE, related_name="attendance_sessions")
    group = models.ForeignKey(
        ChurchGroup, null=True, blank=True, on_delete=models.SET_NULL, related_name="attendance_sessions"
    )
    department = models.ForeignKey(
        Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="attendance_sessions"
    )
    event_date = models.DateField("출석 일자")
    session_type = models.CharField("유형", max_length=20, choices=SessionType.choices, default=SessionType.WORSHIP)
    title = models.CharField("모임명", max_length=150)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_attendance_sessions",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-event_date", "-id"]


class AttendanceRecord(models.Model):
    class Status(models.TextChoices):
        PRESENT = "PRESENT", "출석"
        ABSENT = "ABSENT", "결석"
        LATE = "LATE", "지각"
        EXCUSED = "EXCUSED", "사유 결석"

    session = models.ForeignKey(AttendanceSession, on_delete=models.CASCADE, related_name="records")
    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="attendance_records")
    status = models.CharField("출석 상태", max_length=20, choices=Status.choices, default=Status.PRESENT)
    note = models.CharField("정정/비고", max_length=200, blank=True, default="")
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="updated_attendance_records",
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("session", "member")]
        ordering = ["member__name", "id"]


class PastoralCare(models.Model):
    class CareType(models.TextChoices):
        VISIT = "VISIT", "심방"
        COUNSELING = "COUNSELING", "상담"
        PRAYER = "PRAYER", "기도제목"

    class Visibility(models.TextChoices):
        PASTOR_ONLY = "PASTOR_ONLY", "담임/목회자 전용"
        ASSIGNED_ONLY = "ASSIGNED_ONLY", "담당 교역자 전용"
        MINISTRY_STAFF = "MINISTRY_STAFF", "사역자 공유"

    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="pastoral_cares")
    assigned_staff = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="assigned_pastoral_cares",
    )
    care_type = models.CharField("목양 유형", max_length=20, choices=CareType.choices, default=CareType.VISIT)
    visibility = models.CharField(
        "열람 제한", max_length=20, choices=Visibility.choices, default=Visibility.PASTOR_ONLY
    )
    event_date = models.DateField("일자")
    protected_note = models.TextField("민감 목양 기록")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-event_date", "-id"]


class EducationHistory(models.Model):
    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="education_histories")
    program_name = models.CharField("양육 과정명", max_length=150)
    completed_date = models.DateField("수료일", null=True, blank=True)
    status = models.CharField("상태", max_length=30, default="수료")

    class Meta:
        ordering = ["-completed_date", "-id"]


class VolunteerHistory(models.Model):
    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="volunteer_histories")
    service_name = models.CharField("봉사 영역", max_length=150)
    start_date = models.DateField("시작일", null=True, blank=True)
    end_date = models.DateField("종료일", null=True, blank=True)
    status = models.CharField("상태", max_length=30, default="봉사중")

    class Meta:
        ordering = ["-start_date", "-id"]

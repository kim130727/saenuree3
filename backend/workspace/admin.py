from django.contrib import admin

from .models import (
    AuditLog,
    Bulletin,
    Church,
    Department,
    DepartmentMembership,
    DocumentRevision,
    DocumentSubmission,
    DocumentTemplate,
    HomePageSection,
    Meeting,
    MeetingRoom,
    Notification,
    NotificationPreference,
    OfficeDocument,
    Sermon,
    SocialAccount,
    SocialPostReference,
    StorageConnection,
    StorageFolder,
    TemplateVersion,
    WorshipService,
)


@admin.register(Church)
class ChurchAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "slug", "created_at")


@admin.register(Department)
class DepartmentAdmin(admin.ModelAdmin):
    list_display = ("id", "church", "name", "code", "is_active")
    list_filter = ("church", "is_active")


@admin.register(DepartmentMembership)
class DepartmentMembershipAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "department", "role", "is_primary", "is_active")
    list_filter = ("role", "is_active", "department")


@admin.register(StorageConnection)
class StorageConnectionAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "provider", "ownership", "account_email", "status", "updated_at")
    list_filter = ("provider", "ownership", "status")


@admin.register(StorageFolder)
class StorageFolderAdmin(admin.ModelAdmin):
    list_display = ("id", "owner", "department", "purpose", "name", "is_default")
    list_filter = ("purpose", "is_default")


@admin.register(OfficeDocument)
class OfficeDocumentAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "doc_type", "visibility", "created_by", "department", "version", "sync_status")
    list_filter = ("doc_type", "visibility", "sync_status", "is_deleted")
    search_fields = ("title",)


@admin.register(DocumentRevision)
class DocumentRevisionAdmin(admin.ModelAdmin):
    list_display = ("id", "document", "version_number", "created_by", "is_approval_snapshot", "created_at")


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("id", "actor", "action", "target_type", "target_id", "created_at")
    list_filter = ("action", "target_type")


@admin.register(DocumentTemplate)
class DocumentTemplateAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "slug", "category", "doc_type", "requires_approval", "is_active")
    list_filter = ("category", "doc_type", "requires_approval", "is_active")


@admin.register(TemplateVersion)
class TemplateVersionAdmin(admin.ModelAdmin):
    list_display = ("id", "template", "version_number", "is_published", "created_at")


@admin.register(DocumentSubmission)
class DocumentSubmissionAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "template_version", "created_by", "status", "event_date", "amount_krw")
    list_filter = ("status", "department")


@admin.register(Sermon)
class SermonAdmin(admin.ModelAdmin):
    list_display = ("id", "sermon_date", "service_type", "title", "preacher", "scripture")
    search_fields = ("title", "preacher", "scripture", "series")


@admin.register(WorshipService)
class WorshipServiceAdmin(admin.ModelAdmin):
    list_display = ("id", "service_date", "service_name", "theme", "sermon")


@admin.register(Bulletin)
class BulletinAdmin(admin.ModelAdmin):
    list_display = ("id", "service_date", "title", "status", "is_public", "version", "published_at")
    list_filter = ("status", "is_public", "mode")


@admin.register(HomePageSection)
class HomePageSectionAdmin(admin.ModelAdmin):
    list_display = ("id", "section_type", "title", "display_order", "is_published")


@admin.register(SocialAccount)
class SocialAccountAdmin(admin.ModelAdmin):
    list_display = ("id", "provider", "channel_name", "is_active")


@admin.register(SocialPostReference)
class SocialPostReferenceAdmin(admin.ModelAdmin):
    list_display = ("id", "provider", "title", "is_featured", "published_at")


@admin.register(MeetingRoom)
class MeetingRoomAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "provider", "department", "is_private", "owner")


@admin.register(Meeting)
class MeetingAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "meeting_type", "department", "start_at", "host")


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ("id", "recipient", "category", "title", "is_read", "created_at")


@admin.register(NotificationPreference)
class NotificationPreferenceAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "in_app_enabled", "web_push_enabled", "email_enabled")

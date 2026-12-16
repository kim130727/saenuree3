from django.urls import path

from . import views

app_name = "members"

urlpatterns = [
    path("", views.api_members, name="api_members"),
    path("households/", views.api_households, name="api_households"),
    path("groups/", views.api_church_groups, name="api_church_groups"),
    path("imports/", views.api_member_imports, name="api_member_imports"),
    path("imports/<int:batch_id>/apply/", views.api_member_import_apply, name="api_member_import_apply"),
    path("attendance/", views.api_attendance, name="api_attendance"),
    path("pastoral-care/", views.api_pastoral_care, name="api_pastoral_care"),
    path("<int:member_id>/", views.api_member_detail, name="api_member_detail"),
    path("<int:member_id>/history/", views.api_member_history, name="api_member_history"),
    path("<int:member_id>/newcomer/", views.api_member_newcomer, name="api_member_newcomer"),
]

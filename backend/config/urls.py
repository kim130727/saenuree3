from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("accounts/", include("accounts.urls")),
    path("api/devstudio/", include("devstudio.urls")),
    path("api/v1/members/", include("members.urls")),
    path("api/v1/erp/", include("erp.urls")),
    path("api/v1/", include("workspace.urls")),
    path("", include("approvals.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

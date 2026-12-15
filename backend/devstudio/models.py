from django.conf import settings
from django.db import models


class DevTask(models.Model):
    title = models.CharField(max_length=120)
    objective = models.TextField()
    allowed_paths = models.TextField()
    acceptance = models.TextField()
    check_id = models.CharField(max_length=30)
    priority = models.PositiveSmallIntegerField(default=2)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    archived = models.BooleanField(default=False)
    revision = models.PositiveIntegerField(default=1)


class DevRun(models.Model):
    # A RESERVED run is also the lease. Keep past runs for attribution.
    task = models.ForeignKey(DevTask, on_delete=models.PROTECT)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    provider = models.CharField(max_length=20)
    base_sha = models.CharField(max_length=40)
    specification = models.JSONField()
    started_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    status = models.CharField(max_length=20, default="RESERVED")
    pr_url = models.URLField(blank=True)
    ended_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["task"], condition=models.Q(status__in=["RESERVED", "SUBMITTED"]),
                name="devstudio_one_active_task",
            ),
            models.UniqueConstraint(
                fields=["user"], condition=models.Q(status="RESERVED"),
                name="devstudio_one_lease_per_user",
            ),
        ]

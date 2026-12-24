from django.core.management.base import BaseCommand

from workspace.services import get_or_create_default_church
from workspace.social_sync import sync_all_social_feeds


class Command(BaseCommand):
    help = "YouTube RSS 및 Instagram Graph API에서 최신 영상·릴스를 자동 동기화합니다."

    def add_arguments(self, parser):
        parser.add_argument("--max-items", type=int, default=3)

    def handle(self, *args, **options):
        church = get_or_create_default_church()
        result = sync_all_social_feeds(church, max_items=max(1, min(10, options["max_items"])))
        self.stdout.write(self.style.SUCCESS(f"Social sync completed: {result}"))

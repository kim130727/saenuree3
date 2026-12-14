from pathlib import Path
from tempfile import TemporaryDirectory

from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase

from config.database import database_config


class DatabaseConfigTests(SimpleTestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name) / "backend"
        self.base.mkdir()
        self.root_env = self.base.parent / ".env"

    def test_sqlite_default(self):
        self.assertEqual(database_config(self.base, {})["NAME"], self.base / "db.sqlite3")

    def test_legacy_engine_overrides_root_file(self):
        self.root_env.write_text("DATABASE_URL=invalid")
        env = {"DB_ENGINE": "postgresql", "DB_NAME": "legacy", "DB_HOST": "localhost"}
        self.assertEqual(database_config(self.base, env)["NAME"], "legacy")
        self.assertEqual(database_config(self.base, {"DB_ENGINE": "sqlite3"})["ENGINE"],
                         "django.db.backends.sqlite3")

    def test_root_url_preserves_tls_and_escaped_password(self):
        self.root_env.write_text("DATABASE_URL=postgresql://u:a%40b@host/db"
                                 "?sslmode=require&channel_binding=require")
        db = database_config(self.base, {})
        self.assertEqual(db["PASSWORD"], "a@b")
        self.assertEqual(db["PORT"], "5432")
        self.assertEqual(db["OPTIONS"], {"sslmode": "require", "channel_binding": "require"})

    def test_render_url_has_priority(self):
        self.root_env.write_text("DATABASE_URL=invalid")
        db = database_config(self.base, {"DATABASE_URL": "postgres://u@host:5433/db",
                                         "DB_ENGINE": "sqlite3"})
        self.assertEqual((db["NAME"], db["PORT"]), ("db", "5433"))

    def test_invalid_url_fails_without_exposing_credentials(self):
        for url in ("invalid", "postgresql://u:private@host", "postgresql://u:private@host/db?bad=1"):
            with self.assertRaises(ImproperlyConfigured) as error:
                database_config(self.base, {"DATABASE_URL": url})
            self.assertNotIn("private", str(error.exception))

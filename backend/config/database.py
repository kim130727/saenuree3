from collections.abc import Mapping
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import dotenv_values


def postgres_config(url: str) -> dict:
    from psycopg import ProgrammingError
    from psycopg.conninfo import conninfo_to_dict

    if not url.startswith(("postgresql://", "postgres://")):
        raise ImproperlyConfigured("DATABASE_URL must be a PostgreSQL URL.")
    try:
        params = conninfo_to_dict(url)
    except ProgrammingError:
        raise ImproperlyConfigured("Invalid PostgreSQL DATABASE_URL.") from None

    if not all(params.get(key) for key in ("dbname", "host", "user")):
        raise ImproperlyConfigured("DATABASE_URL requires a host, user and database.")
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": params.pop("dbname"),
        "USER": params.pop("user"),
        "PASSWORD": params.pop("password", ""),
        "HOST": params.pop("host"),
        "PORT": params.pop("port", "5432"),
        "OPTIONS": params,
        # Transaction poolers do not guarantee the same session across queries.
        "DISABLE_SERVER_SIDE_CURSORS": True,
    }


def database_config(base_dir: Path, env: Mapping[str, str]) -> dict:
    url = env.get("DATABASE_URL")
    if url is None and "DB_ENGINE" not in env:
        url = dotenv_values(base_dir.parent / ".env", interpolate=False).get("DATABASE_URL")
    if url and url.strip():
        return postgres_config(url.strip())
    if env.get("DB_ENGINE") == "postgresql":
        return {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": env.get("DB_NAME"),
            "USER": env.get("DB_USER"),
            "PASSWORD": env.get("DB_PASSWORD"),
            "HOST": env.get("DB_HOST", ""),
            "PORT": env.get("DB_PORT", "5432"),
        }
    return {"ENGINE": "django.db.backends.sqlite3", "NAME": base_dir / "db.sqlite3"}

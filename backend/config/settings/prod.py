# config/prod.py
import os
from .base import *
from .base import _csv_env

SECRET_KEY = (os.getenv("SECRET_KEY") or "").strip()
if not SECRET_KEY or SECRET_KEY.startswith("django-insecure-"):
    raise RuntimeError("Production requires a secure SECRET_KEY environment variable.")

_render_host = (os.getenv("RENDER_EXTERNAL_HOSTNAME") or "").strip()
_prod_hosts = (
    _csv_env("ALLOWED_HOSTS")
    + _csv_env("EXTRA_ALLOWED_HOSTS")
    + ([_render_host] if _render_host else [])
)
ALLOWED_HOSTS = list(dict.fromkeys(_prod_hosts))
if not ALLOWED_HOSTS:
    raise RuntimeError("Production requires ALLOWED_HOSTS (or RENDER_EXTERNAL_HOSTNAME).")

DEBUG = False
# Serve only Django static assets, including admin files, on Render.
MIDDLEWARE = [*MIDDLEWARE[:1], "whitenoise.middleware.WhiteNoiseMiddleware", *MIDDLEWARE[1:]]
WHITENOISE_USE_FINDERS = True
_prod_origins = list(CSRF_TRUSTED_ORIGINS)
if _render_host:
    _prod_origins.append(f"https://{_render_host}")
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys(_prod_origins))
if DATABASES["default"]["ENGINE"] != "django.db.backends.postgresql":
    raise RuntimeError("Production requires PostgreSQL.")


SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
if os.getenv("CROSS_SITE_COOKIES", "false").lower() == "true":
    SESSION_COOKIE_SAMESITE = "None"
    CSRF_COOKIE_SAMESITE = "None"

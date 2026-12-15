# config/prod.py
import os
from .base import *

SECRET_KEY = os.getenv("SECRET_KEY", SECRET_KEY)

ALLOWED_HOSTS = [
    "saenuree3.onrender.com",
    "saenuree3.duckdns.org",
    "54.116.98.10",
    "localhost",
    "ec2-54-116-98-10.ap-northeast-2.compute.amazonaws.com",
] + [h.strip() for h in os.getenv("EXTRA_ALLOWED_HOSTS", "").split(",") if h.strip()]

DEBUG = False
# Serve only Django static assets, including admin files, on Render.
MIDDLEWARE = [*MIDDLEWARE[:1], "whitenoise.middleware.WhiteNoiseMiddleware", *MIDDLEWARE[1:]]
WHITENOISE_USE_FINDERS = True
CSRF_TRUSTED_ORIGINS = [*CSRF_TRUSTED_ORIGINS, "https://saenuree3.kim130727.workers.dev"]
if DATABASES["default"]["ENGINE"] != "django.db.backends.postgresql":
    raise RuntimeError("Production requires PostgreSQL.")


SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
if os.getenv("CROSS_SITE_COOKIES", "false").lower() == "true":
    SESSION_COOKIE_SAMESITE = "None"
    CSRF_COOKIE_SAMESITE = "None"

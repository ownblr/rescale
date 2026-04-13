"""
Production settings: DEBUG off, hosts from env.
"""

from decouple import Csv, config

from .base import *  # noqa: F403

DEBUG = False

ALLOWED_HOSTS = config("ALLOWED_HOSTS", cast=Csv())

# Enables /api/test/reset/ when True (E2E / docker-compose.test.yml)
TESTING = config(
    "TESTING",
    default="false",
    cast=lambda v: str(v).lower() in ("true", "1", "yes"),
)

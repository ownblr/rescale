#!/usr/bin/env python
"""Django's command-line utility for administrative tasks.

Default DJANGO_SETTINGS_MODULE is config.settings.development for local work.
Docker and production set DJANGO_SETTINGS_MODULE via the environment (e.g.
config.settings.production).
"""

import os
import sys


def main() -> None:
    """Run administrative tasks."""
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Couldn't import Django. Is it installed and available on your "
            "PYTHONPATH environment variable? Did you forget to activate a "
            "virtual environment?"
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()

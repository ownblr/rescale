import random

from django.core.management.base import BaseCommand

from jobs.models import JobCondition, JobLifecycleStatus
from jobs.services import (
    ConditionAlreadyActiveError,
    TerminalLifecycleConditionError,
    add_condition,
    create_job,
    transition_job,
)

NAMES = [
    "CFD Batch A",
    "ML Training Run",
    "Weather Simulation",
    "Mesh Generation",
    "Post-Processing",
    "Data Ingest",
    "HPC Sweep",
    "Nightly Build",
    "Research Cluster Job",
    "Stress Test",
]


class Command(BaseCommand):
    help = "Create sample jobs using the services layer."

    def add_arguments(self, parser):
        parser.add_argument(
            "--count",
            type=int,
            default=20,
            help="Number of jobs to create",
        )

    def handle(self, *args, **options):
        count = options["count"]
        session_key = "seed-cli"
        request_id = "seed-cli"
        for _ in range(count):
            name = random.choice(NAMES) + f" #{random.randint(1000, 9999)}"
            job = create_job(name, session_key, request_id)
            if random.random() < 0.65:
                job = transition_job(
                    str(job.id),
                    JobLifecycleStatus.RUNNING,
                    job.version,
                    session_key,
                    request_id,
                )
                terminal = random.choice(
                    [
                        JobLifecycleStatus.COMPLETED,
                        JobLifecycleStatus.FAILED,
                        JobLifecycleStatus.CANCELLED,
                    ]
                )
                if random.random() < 0.55:
                    job = transition_job(
                        str(job.id),
                        terminal,
                        job.version,
                        session_key,
                        request_id,
                    )
            if random.random() < 0.35:
                try:
                    job = add_condition(
                        str(job.id),
                        random.choice(
                            [
                                JobCondition.WARNING,
                                JobCondition.PAUSED,
                                JobCondition.RESOURCE_CONSTRAINED,
                            ]
                        ),
                        session_key,
                        request_id,
                    )
                except ConditionAlreadyActiveError:
                    continue
                except TerminalLifecycleConditionError:
                    pass
        self.stdout.write(self.style.SUCCESS(f"Created {count} jobs"))

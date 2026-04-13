import uuid

from django.test import TestCase
from rest_framework.test import APIClient

from jobs.models import AuditEventType, Job, JobAuditLog, JobLifecycleStatus
from jobs.services import create_job, transition_job


class ViewTestsBase(TestCase):
    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=False)
        r = self.client.get("/api/session/")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn("client_id", body)
        self.client_id = body["client_id"]


class TestSessionEndpoint(ViewTestsBase):
    def test_session_creates_session_on_first_call(self):
        c = APIClient(enforce_csrf_checks=False)
        r = c.get("/api/session/")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertIn("client_id", data)
        self.assertTrue(data["created"])

    def test_session_returns_existing_session_on_second_call(self):
        c = APIClient(enforce_csrf_checks=False)
        r1 = c.get("/api/session/")
        cid = r1.json()["client_id"]
        r2 = c.get("/api/session/")
        self.assertEqual(r2.status_code, 200)
        self.assertFalse(r2.json()["created"])
        self.assertEqual(r2.json()["client_id"], cid)


class TestJobListCreate(ViewTestsBase):
    def test_list_jobs_empty(self):
        r = self.client.get("/api/jobs/")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(data["data"], [])
        self.assertIn("pagination", data)
        self.assertIn("total_count", data["pagination"])
        self.assertEqual(data["pagination"]["total_count"], 0)

    def test_create_job_returns_201(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "Hello", "idempotency_key": "idem-1"},
            format="json",
        )
        self.assertEqual(r.status_code, 201)
        body = r.json()
        self.assertEqual(body["lifecycle_status"], JobLifecycleStatus.PENDING)
        self.assertEqual(body["name"], "Hello")
        self.assertEqual(body["version"], 1)

    def test_create_job_empty_name_returns_400(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "   ", "idempotency_key": "idem-x"},
            format="json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["error"]["code"], "VALIDATION_ERROR")

    def test_create_job_missing_idempotency_key_returns_400(self):
        r = self.client.post("/api/jobs/", {"name": "A"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_create_job_idempotency_same_key_returns_cached_response(self):
        payload = {"name": "Idem Job", "idempotency_key": "same-key-99"}
        r1 = self.client.post("/api/jobs/", payload, format="json")
        r2 = self.client.post("/api/jobs/", payload, format="json")
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r1.json()["id"], r2.json()["id"])

    def test_list_jobs_shows_created_job(self):
        self.client.post(
            "/api/jobs/",
            {"name": "Listed", "idempotency_key": "list-1"},
            format="json",
        )
        r = self.client.get("/api/jobs/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.json()["data"]), 1)
        self.assertEqual(r.json()["data"][0]["name"], "Listed")

    def test_list_jobs_total_count_reflects_lifecycle_filter(self):
        self.client.post(
            "/api/jobs/",
            {"name": "A", "idempotency_key": "tc-1"},
            format="json",
        )
        self.client.post(
            "/api/jobs/",
            {"name": "B", "idempotency_key": "tc-2"},
            format="json",
        )
        r_all = self.client.get("/api/jobs/")
        self.assertEqual(r_all.json()["pagination"]["total_count"], 2)
        r_run = self.client.get("/api/jobs/", {"lifecycle_status": "RUNNING"})
        self.assertEqual(r_run.json()["pagination"]["total_count"], 0)
        r_pending = self.client.get("/api/jobs/", {"lifecycle_status": "PENDING"})
        self.assertEqual(r_pending.json()["pagination"]["total_count"], 2)

    def test_list_jobs_total_count_empty_condition_filter(self):
        self.client.post(
            "/api/jobs/",
            {"name": "X", "idempotency_key": "tc-e-1"},
            format="json",
        )
        r = self.client.get("/api/jobs/", {"condition": "__empty__"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["pagination"]["total_count"], 0)

    def test_list_jobs_filter_condition_none_excludes_jobs_with_conditions(self):
        ra = self.client.post(
            "/api/jobs/",
            {"name": "NoCond", "idempotency_key": "lc-nc-1"},
            format="json",
        )
        id_plain = ra.json()["id"]
        rb = self.client.post(
            "/api/jobs/",
            {"name": "WithWarn", "idempotency_key": "lc-nc-2"},
            format="json",
        )
        id_warn = rb.json()["id"]
        self.client.post(
            f"/api/jobs/{id_warn}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        r = self.client.get("/api/jobs/", {"condition": "none"})
        self.assertEqual(r.status_code, 200)
        ids = {row["id"] for row in r.json()["data"]}
        self.assertIn(id_plain, ids)
        self.assertNotIn(id_warn, ids)

    def test_list_jobs_filter_condition_multi_or(self):
        r1 = self.client.post(
            "/api/jobs/",
            {"name": "W", "idempotency_key": "mo-1"},
            format="json",
        )
        r2 = self.client.post(
            "/api/jobs/",
            {"name": "P", "idempotency_key": "mo-2"},
            format="json",
        )
        r3 = self.client.post(
            "/api/jobs/",
            {"name": "Plain", "idempotency_key": "mo-3"},
            format="json",
        )
        id_w = r1.json()["id"]
        id_p = r2.json()["id"]
        id_plain = r3.json()["id"]
        self.client.post(
            f"/api/jobs/{id_w}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        self.client.post(
            f"/api/jobs/{id_p}/conditions/",
            {"condition": "PAUSED"},
            format="json",
        )
        r = self.client.get("/api/jobs/", {"condition": "WARNING,PAUSED"})
        self.assertEqual(r.status_code, 200)
        ids = {row["id"] for row in r.json()["data"]}
        self.assertIn(id_w, ids)
        self.assertIn(id_p, ids)
        self.assertNotIn(id_plain, ids)

    def test_list_jobs_filter_invalid_condition_returns_400(self):
        r = self.client.get("/api/jobs/", {"condition": "NOT_VALID"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["error"]["code"], "VALIDATION_ERROR")

    def test_list_jobs_filter_condition_empty_matches_no_jobs(self):
        self.client.post(
            "/api/jobs/",
            {"name": "Exists", "idempotency_key": "ecf-1"},
            format="json",
        )
        r = self.client.get("/api/jobs/", {"condition": "__empty__"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["data"], [])

    def test_list_jobs_filter_condition_none_or_warning_union(self):
        r_plain = self.client.post(
            "/api/jobs/",
            {"name": "Plain", "idempotency_key": "nu-1"},
            format="json",
        )
        r_warn = self.client.post(
            "/api/jobs/",
            {"name": "Warn", "idempotency_key": "nu-2"},
            format="json",
        )
        r_pause = self.client.post(
            "/api/jobs/",
            {"name": "Pause", "idempotency_key": "nu-3"},
            format="json",
        )
        id_plain = r_plain.json()["id"]
        id_warn = r_warn.json()["id"]
        id_pause = r_pause.json()["id"]
        self.client.post(
            f"/api/jobs/{id_warn}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        self.client.post(
            f"/api/jobs/{id_pause}/conditions/",
            {"condition": "PAUSED"},
            format="json",
        )
        r = self.client.get("/api/jobs/", {"condition": "none,WARNING"})
        self.assertEqual(r.status_code, 200)
        ids = {row["id"] for row in r.json()["data"]}
        self.assertIn(id_plain, ids)
        self.assertIn(id_warn, ids)
        self.assertNotIn(id_pause, ids)

    def test_list_pagination_cursor(self):
        for i in range(5):
            self.client.post(
                "/api/jobs/",
                {"name": f"Job{i}", "idempotency_key": f"pag-{i}"},
                format="json",
            )
        r1 = self.client.get("/api/jobs/", {"page_size": 3})
        self.assertEqual(r1.status_code, 200)
        p1 = r1.json()
        self.assertTrue(p1["pagination"]["has_next"])
        cur = p1["pagination"]["next_cursor"]
        self.assertIsNotNone(cur)
        r2 = self.client.get("/api/jobs/", {"page_size": 3, "cursor": cur})
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(len(r2.json()["data"]), 2)


class TestJobTransition(ViewTestsBase):
    def _create(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "T", "idempotency_key": f"tr-{uuid.uuid4()}"},
            format="json",
        )
        self.assertEqual(r.status_code, 201)
        return r.json()["id"]

    def test_transition_pending_to_running_returns_200(self):
        jid = self._create()
        r = self.client.patch(
            f"/api/jobs/{jid}/",
            {
                "to_status": JobLifecycleStatus.RUNNING,
                "version": 1,
                "idempotency_key": "t1",
            },
            format="json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["lifecycle_status"], JobLifecycleStatus.RUNNING)

    def test_transition_invalid_returns_400_with_error_envelope(self):
        jid = self._create()
        r = self.client.patch(
            f"/api/jobs/{jid}/",
            {
                "to_status": JobLifecycleStatus.COMPLETED,
                "version": 1,
                "idempotency_key": "t2",
            },
            format="json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["error"]["code"], "INVALID_TRANSITION")

    def test_transition_wrong_version_returns_409(self):
        jid = self._create()
        r = self.client.patch(
            f"/api/jobs/{jid}/",
            {
                "to_status": JobLifecycleStatus.RUNNING,
                "version": 99,
                "idempotency_key": "t3",
            },
            format="json",
        )
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.json()["error"]["code"], "OPTIMISTIC_LOCK_ERROR")

    def test_transition_nonexistent_job_returns_404(self):
        rid = uuid.uuid4()
        r = self.client.patch(
            f"/api/jobs/{rid}/",
            {
                "to_status": JobLifecycleStatus.RUNNING,
                "version": 1,
                "idempotency_key": "t4",
            },
            format="json",
        )
        self.assertEqual(r.status_code, 404)


class TestJobConditions(ViewTestsBase):
    def _create(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "C", "idempotency_key": f"co-{uuid.uuid4()}"},
            format="json",
        )
        return r.json()["id"]

    def test_add_condition_returns_200_with_active_conditions(self):
        jid = self._create()
        r = self.client.post(
            f"/api/jobs/{jid}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertIn("WARNING", r.json()["active_conditions"])

    def test_add_duplicate_condition_returns_409(self):
        jid = self._create()
        self.client.post(
            f"/api/jobs/{jid}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        r = self.client.post(
            f"/api/jobs/{jid}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.json()["error"]["code"], "CONDITION_ALREADY_ACTIVE")

    def test_add_condition_terminal_lifecycle_returns_400(self):
        jid = self._create()
        self.client.patch(
            f"/api/jobs/{jid}/",
            {
                "to_status": JobLifecycleStatus.RUNNING,
                "version": 1,
                "idempotency_key": "t-run",
            },
            format="json",
        )
        v = self.client.get(f"/api/jobs/{jid}/").json()["version"]
        self.client.patch(
            f"/api/jobs/{jid}/",
            {
                "to_status": JobLifecycleStatus.COMPLETED,
                "version": v,
                "idempotency_key": "t-done",
            },
            format="json",
        )
        r = self.client.post(
            f"/api/jobs/{jid}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["error"]["code"], "INVALID_CONDITION_OP")

    def test_remove_condition_returns_200(self):
        jid = self._create()
        self.client.post(
            f"/api/jobs/{jid}/conditions/",
            {"condition": "WARNING"},
            format="json",
        )
        r = self.client.post(
            f"/api/jobs/{jid}/conditions/remove/",
            {"condition": "WARNING"},
            format="json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["active_conditions"], [])

    def test_remove_inactive_condition_returns_409(self):
        jid = self._create()
        r = self.client.post(
            f"/api/jobs/{jid}/conditions/remove/",
            {"condition": "WARNING"},
            format="json",
        )
        self.assertEqual(r.status_code, 409)


class TestJobDelete(ViewTestsBase):
    def test_delete_job_returns_204(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "D", "idempotency_key": "del-1"},
            format="json",
        )
        jid = r.json()["id"]
        r2 = self.client.delete(f"/api/jobs/{jid}/")
        self.assertEqual(r2.status_code, 204)

    def test_delete_job_no_longer_in_list(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "D2", "idempotency_key": "del-2"},
            format="json",
        )
        jid = r.json()["id"]
        self.client.delete(f"/api/jobs/{jid}/")
        lst = self.client.get("/api/jobs/")
        ids = [row["id"] for row in lst.json()["data"]]
        self.assertNotIn(str(jid), ids)

    def test_delete_nonexistent_returns_404(self):
        r = self.client.delete(f"/api/jobs/{uuid.uuid4()}/")
        self.assertEqual(r.status_code, 404)


class TestBulkOperations(ViewTestsBase):
    def _job(self, name: str):
        return create_job(
            name=name,
            session_key="test",
            request_id="test",
        )

    def test_bulk_delete_removes_specified_jobs(self):
        j1 = self._job("Job 1")
        j2 = self._job("Job 2")
        j3 = self._job("Job 3")
        resp = self.client.post(
            "/api/jobs/bulk/delete/",
            {"job_ids": [str(j1.id), str(j2.id)]},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["deleted"], 2)
        self.assertEqual(resp.data["not_found"], 0)
        self.assertFalse(
            Job.objects.filter(id__in=[j1.id, j2.id]).exists()
        )
        self.assertTrue(Job.objects.filter(id=j3.id).exists())

    def test_bulk_delete_creates_audit_log_per_job(self):
        j1 = self._job("Audit Job 1")
        j2 = self._job("Audit Job 2")
        self.client.post(
            "/api/jobs/bulk/delete/",
            {"job_ids": [str(j1.id), str(j2.id)]},
            format="json",
        )
        self.assertEqual(
            JobAuditLog.objects.filter(
                job_id__in=[j1.id, j2.id],
                event_type=AuditEventType.JOB_DELETED,
            ).count(),
            2,
        )

    def test_bulk_delete_reports_not_found(self):
        resp = self.client.post(
            "/api/jobs/bulk/delete/",
            {"job_ids": [str(uuid.uuid4())]},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["not_found"], 1)
        self.assertEqual(resp.data["deleted"], 0)

    def test_bulk_delete_empty_list_returns_400(self):
        resp = self.client.post(
            "/api/jobs/bulk/delete/",
            {"job_ids": []},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)

    def test_bulk_transition_transitions_valid_jobs(self):
        j1 = self._job("Job A")
        j2 = self._job("Job B")
        resp = self.client.post(
            "/api/jobs/bulk/transition/",
            {
                "job_ids": [str(j1.id), str(j2.id)],
                "to_status": "RUNNING",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["transitioned"], 2)
        self.assertEqual(resp.data["skipped"], 0)
        j1.refresh_from_db()
        j2.refresh_from_db()
        self.assertEqual(j1.lifecycle_status, "RUNNING")
        self.assertEqual(j2.lifecycle_status, "RUNNING")

    def test_bulk_transition_skips_invalid_transitions(self):
        j1 = self._job("Pending job")
        j2 = self._job("Running job")
        transition_job(
            str(j2.id),
            "RUNNING",
            j2.version,
            "test",
            "test",
        )
        resp = self.client.post(
            "/api/jobs/bulk/transition/",
            {
                "job_ids": [str(j1.id), str(j2.id)],
                "to_status": "COMPLETED",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["transitioned"], 1)
        self.assertEqual(resp.data["skipped"], 1)
        j1.refresh_from_db()
        j2.refresh_from_db()
        self.assertEqual(j1.lifecycle_status, "PENDING")
        self.assertEqual(j2.lifecycle_status, "COMPLETED")

    def test_bulk_transition_creates_audit_log_per_job(self):
        j1 = self._job("T Job 1")
        j2 = self._job("T Job 2")
        self.client.post(
            "/api/jobs/bulk/transition/",
            {
                "job_ids": [str(j1.id), str(j2.id)],
                "to_status": "RUNNING",
            },
            format="json",
        )
        self.assertEqual(
            JobAuditLog.objects.filter(
                job_id__in=[j1.id, j2.id],
                event_type=AuditEventType.LIFECYCLE_TRANSITIONED,
            ).count(),
            2,
        )

    def test_bulk_transition_invalid_status_returns_400(self):
        j1 = self._job("Job X")
        resp = self.client.post(
            "/api/jobs/bulk/transition/",
            {"job_ids": [str(j1.id)], "to_status": "INVALID"},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)

    def test_bulk_transition_empty_list_returns_400(self):
        resp = self.client.post(
            "/api/jobs/bulk/transition/",
            {"job_ids": [], "to_status": "RUNNING"},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)


class TestJobHistory(ViewTestsBase):
    def test_history_returns_status_entries(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "H", "idempotency_key": "hist-1"},
            format="json",
        )
        jid = r.json()["id"]
        r2 = self.client.get(f"/api/jobs/{jid}/history/")
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(len(r2.json()["data"]) >= 1)


class TestJobAudit(ViewTestsBase):
    def test_audit_log_returns_events(self):
        r = self.client.post(
            "/api/jobs/",
            {"name": "A", "idempotency_key": "aud-1"},
            format="json",
        )
        jid = r.json()["id"]
        r2 = self.client.get(f"/api/jobs/{jid}/audit/")
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(len(r2.json()["data"]) >= 1)


class TestJobStreamView(TestCase):
    def setUp(self):
        self.client = APIClient()
        session = self.client.session
        session.save()

    def test_stream_endpoint_returns_event_stream_content_type(self):
        job = create_job(
            name="Stream Test",
            session_key="test-session",
            request_id="test-request",
        )
        response = self.client.get(
            f"/api/jobs/{job.id}/stream/",
            stream=True,
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/event-stream", response["Content-Type"])
        response.close()

    def test_stream_endpoint_returns_404_for_missing_job(self):
        response = self.client.get(
            f"/api/jobs/{uuid.uuid4()}/stream/",
            stream=True,
        )
        self.assertEqual(response.status_code, 404)
        response.close()


class TestHealthEndpoint(TestCase):
    def test_health_returns_200_with_database_connected(self):
        c = APIClient()
        r = c.get("/health/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["status"], "healthy")


class TestTestReset(TestCase):
    """Requires DJANGO_SETTINGS_MODULE=config.settings.test (TESTING=True, reset URL registered)."""

    def test_reset_clears_all_jobs(self):
        from jobs.services import create_job

        create_job("x", "s", "r")
        self.assertGreater(Job.all_objects.count(), 0)
        c = APIClient(enforce_csrf_checks=False)
        r = c.post("/api/test/reset/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Job.all_objects.count(), 0)

"""Regression tests covering all backend findings from the 2026-12-12 code review."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from annotate_tools import handle_get_job
from core.config import resolve_effective_config
from core.http_service import AnnotateHTTPController
from core.protocol import ProtocolError, build_agent_prompt, sanitize_target_url, validate_job_payload
from core.store import AnnotateStore, StoreError


class AstraBackendRegressionsTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.hermes_home = Path(self._tmp.name)
        self.store = AnnotateStore(hermes_home=self.hermes_home)
        self.site = self.store.create_site(
            name="Clinic Demo",
            environments=[
                {"id": "staging", "label": "Staging", "kind": "staging", "origin": "https://staging.clinic.test", "editPolicy": "allow"},
                {"id": "live", "label": "Live", "kind": "live", "origin": "https://live.clinic.test", "editPolicy": "confirm"},
            ],
        )

    def tearDown(self) -> None:
        self._tmp.cleanup()

    # ── Finding #1: Staging invite MUST NEVER silently escalate to Live ──────

    def test_1a_staging_invite_fails_closed_after_staging_deleted(self) -> None:
        inv1 = self.store.create_invite(site_id=self.site["id"], env_ids=["staging"], ttl_seconds=3600)
        inv2 = self.store.create_invite(site_id=self.site["id"], env_ids=["staging"], ttl_seconds=3600)

        # First invite redeems while Staging still exists -> only Staging granted
        paired = self.store.redeem_invite(inv1["token"], device_name="Browser-1")
        self.assertEqual(paired["allowedOrigins"], ["https://staging.clinic.test"])

        # Remove Staging, leaving only Live
        self.store.update_site(
            self.site["id"],
            environments=[
                {"id": "live", "label": "Live", "kind": "live", "origin": "https://live.clinic.test", "editPolicy": "confirm"},
            ],
        )

        # Second Staging-only invite MUST fail closed (409 invite_scope_invalid), NEVER grant Live!
        with self.assertRaises(StoreError) as ctx:
            self.store.redeem_invite(inv2["token"], device_name="Browser-2")
        self.assertEqual(ctx.exception.code, "invite_scope_invalid")
        self.assertEqual(ctx.exception.status_code, 409)

    def test_1b_invite_rejects_origin_change_on_same_env_id(self) -> None:
        inv = self.store.create_invite(site_id=self.site["id"], env_ids=["staging"], ttl_seconds=3600)

        # Mutate the "staging" env ID to point at a different origin
        self.store.update_site(
            self.site["id"],
            environments=[
                {"id": "staging", "label": "Staging", "kind": "staging", "origin": "https://evil-or-live.clinic.test", "editPolicy": "allow"},
                {"id": "live", "label": "Live", "kind": "live", "origin": "https://live.clinic.test", "editPolicy": "confirm"},
            ],
        )

        with self.assertRaises(StoreError) as ctx:
            self.store.redeem_invite(inv["token"], device_name="Browser-Changed")
        self.assertEqual(ctx.exception.code, "invite_scope_invalid")
        self.assertEqual(ctx.exception.status_code, 409)

    # ── Finding #2: Empty allowedOrigins & mixed Staging/Live rounds ─────────

    def test_2a_empty_allowed_origins_fails_closed_in_protocol_and_http(self) -> None:
        inv = self.store.create_invite(site_id=self.site["id"], env_ids=["staging"], ttl_seconds=3600)
        paired = self.store.redeem_invite(inv["token"], device_name="Browser-Stg")

        # Delete Staging -> existing device now has allowedOrigins == []
        self.store.update_site(
            self.site["id"],
            environments=[
                {"id": "live", "label": "Live", "kind": "live", "origin": "https://live.clinic.test", "editPolicy": "confirm"},
            ],
        )
        auth = self.store.authenticate_device(paired["deviceCredential"])
        self.assertEqual(auth["allowedOrigins"], [])
        self.assertEqual(auth["environments"], [])

        # Direct protocol validation with empty allowed_origins MUST reject (403)
        with self.assertRaises(ProtocolError) as pctx:
            validate_job_payload(
                {
                    "jobId": "job_empty_scope",
                    "siteId": self.site["id"],
                    "deviceId": paired["deviceId"],
                    "annotations": [
                        {"annotationId": "a1", "instruction": "Edit", "target": {"url": "https://live.clinic.test/"}}
                    ],
                },
                expected_site_id=self.site["id"],
                expected_device_id=paired["deviceId"],
                allowed_origins=[],
            )
        self.assertEqual(pctx.exception.code, "origin_not_allowed")
        self.assertEqual(pctx.exception.status_code, 403)

        # HTTP controller MUST also reject with 403
        ctrl = AnnotateHTTPController(
            store=self.store,
            config_provider=lambda: resolve_effective_config(hermes_home=self.hermes_home),
        )
        status, body, _ = ctrl.handle(
            method="POST",
            raw_path="/v1/jobs",
            headers={"Host": "127.0.0.1", "Authorization": f"Bearer {paired['deviceCredential']}"},
            body=json.dumps(
                {
                    "jobId": "job_http_empty",
                    "siteId": self.site["id"],
                    "annotations": [
                        {"annotationId": "a1", "instruction": "Edit", "target": {"url": "https://live.clinic.test/"}}
                    ],
                }
            ).encode("utf-8"),
            remote_addr="127.0.0.1",
        )
        self.assertEqual(status, 403, body)
        self.assertEqual(body["error"]["code"], "origin_not_allowed")

    def test_2b_mixed_staging_and_live_round_rejected_in_both_orders(self) -> None:
        inv = self.store.create_invite(site_id=self.site["id"], ttl_seconds=3600)
        paired = self.store.redeem_invite(inv["token"], device_name="Browser-Both")

        for order in (
            ["https://staging.clinic.test/", "https://live.clinic.test/"],
            ["https://live.clinic.test/", "https://staging.clinic.test/"],
        ):
            with self.assertRaises(ProtocolError) as ctx:
                validate_job_payload(
                    {
                        "jobId": "job_mixed",
                        "siteId": self.site["id"],
                        "deviceId": paired["deviceId"],
                        "annotations": [
                            {"annotationId": "a1", "instruction": "First", "target": {"url": order[0]}},
                            {"annotationId": "a2", "instruction": "Second", "target": {"url": order[1]}},
                        ],
                    },
                    expected_site_id=self.site["id"],
                    expected_device_id=paired["deviceId"],
                    allowed_origins=paired["allowedOrigins"],
                )
            self.assertEqual(ctx.exception.code, "mixed_environments")
            self.assertEqual(ctx.exception.status_code, 400)

    def test_2c_missing_environment_fails_closed_to_readonly_in_tool_and_prompt(self) -> None:
        inv = self.store.create_invite(site_id=self.site["id"], env_ids=["staging"], ttl_seconds=3600)
        paired = self.store.redeem_invite(inv["token"])
        norm = validate_job_payload(
            {
                "jobId": "job_env_removed",
                "siteId": self.site["id"],
                "deviceId": paired["deviceId"],
                "annotations": [
                    {"annotationId": "a1", "instruction": "Edit", "target": {"url": "https://staging.clinic.test/"}}
                ],
            },
            expected_site_id=self.site["id"],
            expected_device_id=paired["deviceId"],
            allowed_origins=paired["allowedOrigins"],
        )
        self.store.admit_job(job=norm, env_label="Staging", env_kind="staging")

        # Delete Staging after admission
        self.store.update_site(
            self.site["id"],
            environments=[
                {"id": "live", "label": "Live", "kind": "live", "origin": "https://live.clinic.test", "editPolicy": "confirm"},
            ],
        )

        # Tool MUST NOT fall back to "allow"
        tool_resp = json.loads(handle_get_job({"job_id": "job_env_removed"}, store=self.store))
        self.assertEqual(tool_resp["environment"]["editPolicy"], "readonly")
        self.assertTrue(tool_resp["environment"].get("missing"))

        # Prompt builder with environment=None MUST default to readonly, NOT allow
        prompt = build_agent_prompt(job=norm, site=self.site, environment=None, attachment_records={})
        self.assertIn("`readonly`", prompt)
        self.assertIn("READ-ONLY POLICY", prompt)

    # ── Finding #3: Honest verification (0/2, 1/2, 2/2 reports) ──────────────

    def test_3_honest_completion_for_zero_partial_and_full_reports(self) -> None:
        inv = self.store.create_invite(site_id=self.site["id"], env_ids=["staging"], ttl_seconds=3600)
        paired = self.store.redeem_invite(inv["token"])

        def admit_two(job_id: str) -> None:
            norm = validate_job_payload(
                {
                    "jobId": job_id,
                    "siteId": self.site["id"],
                    "deviceId": paired["deviceId"],
                    "annotations": [
                        {"annotationId": "a1", "instruction": "One", "target": {"url": "https://staging.clinic.test/"}},
                        {"annotationId": "a2", "instruction": "Two", "target": {"url": "https://staging.clinic.test/"}},
                    ],
                },
                expected_site_id=self.site["id"],
                expected_device_id=paired["deviceId"],
                allowed_origins=paired["allowedOrigins"],
            )
            self.store.admit_job(job=norm, env_label="Staging", env_kind="staging")

        # 0/2 reported (e.g. plain-text fallback without tool calls) -> MUST be error, NEVER verified passed!
        admit_two("job_0_of_2")
        res0 = self.store.complete_job(job_id="job_0_of_2", summary="I looked at it.")
        self.assertEqual(res0["status"], "error")
        self.assertEqual(res0["result"]["error"]["code"], "unreported_results")
        self.assertNotIn("verification", res0["result"])
        self.assertEqual([r["status"] for r in res0["result"]["annotationResults"]], ["unknown", "unknown"])

        # 1/2 reported -> item 1 done, item 2 explicitly unknown (NOT implicitly passed)
        admit_two("job_1_of_2")
        self.store.report_annotation_result(job_id="job_1_of_2", annotation_id="a1", status="done", summary="Updated 1", verified=True)
        res1 = self.store.complete_job(job_id="job_1_of_2", summary="Partial")
        self.assertEqual(res1["status"], "done")
        self.assertEqual(res1["result"]["annotationResults"][0]["status"], "done")
        self.assertEqual(res1["result"]["annotationResults"][1]["status"], "unknown")

        # 2/2 reported -> both done & verified
        admit_two("job_2_of_2")
        self.store.report_annotation_result(job_id="job_2_of_2", annotation_id="a1", status="done", summary="Updated 1", verified=True)
        self.store.report_annotation_result(job_id="job_2_of_2", annotation_id="a2", status="done", summary="Updated 2", verified=True)
        res2 = self.store.complete_job(job_id="job_2_of_2", summary="All verified")
        self.assertEqual(res2["status"], "done")
        self.assertEqual([r["status"] for r in res2["result"]["annotationResults"]], ["done", "done"])

    # ── Finding #8: Server-side sensitive URL query redaction ────────────────

    def test_8_sensitive_url_params_redacted_before_storage(self) -> None:
        clean = sanitize_target_url("https://staging.clinic.test/book?token=SECRET123&page=2&api_key=XYZ&session_id=SESS9")
        self.assertNotIn("SECRET123", clean)
        self.assertNotIn("XYZ", clean)
        self.assertNotIn("SESS9", clean)
        self.assertIn("page=2", clean)


if __name__ == "__main__":
    unittest.main()

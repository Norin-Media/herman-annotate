"""Unit tests for core.store (SQLite WAL, sites, invites, devices, attachments, jobs)."""

from __future__ import annotations

import datetime as dt
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.attachments import save_attachment_bytes
from core.protocol import validate_job_payload
from core.store import AnnotateStore, StoreError

TINY_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24


class StoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.store = AnnotateStore(Path(self._tmp.name) / "data.db")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def _create_demo_site(self):
        return self.store.create_site(
            name="Café Nord",
            description="Clinic website",
            instructions_md="Edit staging via SSHFS, publish via scripts/publish-live.sh.",
            linked_skills=["herman-demo-stack"],
            environments=[
                {"label": "Staging", "kind": "staging", "origin": "https://staging.example.com", "editPolicy": "allow"},
                {"label": "Live", "kind": "live", "origin": "https://www.example.com", "editPolicy": "confirm"},
            ],
        )

    def test_multi_site_and_environments_crud(self) -> None:
        s1 = self._create_demo_site()
        s2 = self.store.create_site(
            name="Kampanjsida Vår",
            environments=[{"label": "Live", "kind": "live", "origin": "https://kampanj.example.com", "editPolicy": "allow"}],
        )
        sites = self.store.list_sites()
        self.assertEqual(len(sites), 2)
        self.assertEqual(len(s1["environments"]), 2)
        self.assertEqual(s1["linkedSkills"], ["herman-demo-stack"])

        updated = self.store.update_site(s2["id"], instructions_md="Use WordPress REST API.")
        self.assertEqual(updated["instructionsMd"], "Use WordPress REST API.")

    def test_invite_single_use_expiry_revocation_and_device_auth(self) -> None:
        site = self._create_demo_site()
        staging_id = site["environments"][0]["id"]

        inv = self.store.create_invite(site_id=site["id"], ttl_seconds=7200, env_ids=[staging_id], encrypted=True)
        paired = self.store.redeem_invite(inv["token"], device_name="Claes Chrome")
        self.assertEqual(paired["siteId"], site["id"])
        self.assertEqual(paired["allowedOrigins"], ["https://staging.example.com"])
        self.assertTrue(paired["deviceCredential"].startswith("ha_dev_"))

        # Second redeem must fail 409
        with self.assertRaises(StoreError) as ctx:
            self.store.redeem_invite(inv["token"])
        self.assertEqual(ctx.exception.code, "invite_already_used")
        self.assertEqual(ctx.exception.status_code, 409)

        # Auth succeeds
        authed = self.store.authenticate_device(paired["deviceCredential"])
        self.assertEqual(authed["deviceId"], paired["deviceId"])

        # Multiple devices list cleanly (verifies no SQLite deadlock)
        inv2 = self.store.create_invite(site_id=site["id"], ttl_seconds=7200)
        self.store.redeem_invite(inv2["token"], device_name="Laptop Chrome")
        devices = self.store.list_devices(site["id"])
        self.assertEqual(len(devices), 2)

        # Revoke first device -> immediate 401
        self.store.revoke_device(paired["deviceId"])
        with self.assertRaises(StoreError) as ctx2:
            self.store.authenticate_device(paired["deviceCredential"])
        self.assertEqual(ctx2.exception.code, "device_revoked")
        self.assertEqual(ctx2.exception.status_code, 401)

        # Revoke unused invite -> 410
        inv3 = self.store.create_invite(site_id=site["id"], ttl_seconds=7200)
        self.store.revoke_invite(inv3["inviteId"])
        with self.assertRaises(StoreError) as ctx3:
            self.store.redeem_invite(inv3["token"])
        self.assertEqual(ctx3.exception.code, "invite_revoked")
        self.assertEqual(ctx3.exception.status_code, 410)

        # Expired invite -> 410
        inv4 = self.store.create_invite(site_id=site["id"], ttl_seconds=7200)
        past = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
        with self.store._write() as conn:
            conn.execute("UPDATE invites SET expires_at = ? WHERE id = ?", (past, inv4["inviteId"]))
        with self.assertRaises(StoreError) as ctx4:
            self.store.redeem_invite(inv4["token"])
        self.assertEqual(ctx4.exception.code, "invite_expired")
        self.assertEqual(ctx4.exception.status_code, 410)

    def test_job_lifecycle_attachments_dedup_and_terminal_safety(self) -> None:
        site = self._create_demo_site()
        inv = self.store.create_invite(site_id=site["id"], ttl_seconds=7200)
        paired = self.store.redeem_invite(inv["token"])

        saved = save_attachment_bytes(
            attachments_root=self.store.attachments_dir,
            site_id=site["id"],
            raw_bytes=TINY_PNG,
            original_filename="banner.png",
        )
        att_meta = self.store.register_attachment(
            site_id=site["id"],
            device_id=paired["deviceId"],
            saved=saved,
        )

        job_in = validate_job_payload(
            {
                "jobId": "job_abc",
                "siteId": site["id"],
                "deviceId": paired["deviceId"],
                "createdAt": "2026-12-12T10:00:00Z",
                "annotations": [
                    {
                        "annotationId": "ann_1",
                        "instruction": "Replace banner",
                        "target": {"url": "https://staging.example.com/"},
                        "attachments": [
                            {
                                "attachmentId": att_meta["attachmentId"],
                                "sha256": att_meta["sha256"],
                                "role": "publish",
                            }
                        ],
                    },
                    {
                        "annotationId": "ann_2",
                        "instruction": "Fix typo",
                        "target": {"url": "https://staging.example.com/"},
                    },
                ],
            },
            expected_site_id=site["id"],
            expected_device_id=paired["deviceId"],
            allowed_origins=paired["allowedOrigins"],
        )

        rec, is_new = self.store.admit_job(job=job_in, env_label="Staging", env_kind="staging")
        self.assertTrue(is_new)
        self.assertEqual(rec["status"], "accepted")

        # Exact retry is idempotent
        rec2, is_new2 = self.store.admit_job(job=job_in, env_label="Staging", env_kind="staging")
        self.assertFalse(is_new2)
        self.assertEqual(rec2["jobId"], "job_abc")

        # Cannot delete site while job is running
        with self.assertRaises(StoreError) as del_ctx:
            self.store.delete_site(site["id"])
        self.assertEqual(del_ctx.exception.code, "active_jobs_exist")

        # Activity + per-item reports + completion
        self.store.update_job_activity("job_abc", kind="using_tools", session_id="sess_99")
        self.store.report_annotation_result(
            job_id="job_abc",
            annotation_id="ann_1",
            status="done",
            summary="Banner updated and verified.",
            verified=True,
        )
        self.store.report_annotation_result(
            job_id="job_abc",
            annotation_id="ann_2",
            status="error",
            summary="Target text not found.",
            error_code="target_not_found",
        )
        done = self.store.complete_job(job_id="job_abc", summary="1 done, 1 failed.")
        self.assertEqual(done["status"], "done")
        wire = self.store.job_wire_result(done)
        self.assertEqual(len(wire["annotationResults"]), 2)
        self.assertEqual(wire["annotationResults"][0]["verification"]["status"], "passed")
        self.assertEqual(wire["annotationResults"][1]["status"], "error")

        # Late activity MUST NOT overwrite terminal done state
        after_late = self.store.update_job_activity("job_abc", kind="working")
        self.assertEqual(after_late["status"], "done")

        # All-failed items finalize overall job as status="error"
        norm_fail = validate_job_payload(
            {
                "jobId": "job_all_fail",
                "siteId": site["id"],
                "deviceId": paired["deviceId"],
                "annotations": [
                    {
                        "annotationId": "ann_blocked",
                        "instruction": "Edit live without confirmation",
                        "target": {"url": "https://staging.example.com/"},
                    }
                ],
            },
            expected_site_id=site["id"],
            expected_device_id=paired["deviceId"],
            allowed_origins=paired["allowedOrigins"],
        )
        self.store.admit_job(job=norm_fail)
        self.store.report_annotation_result(
            job_id="job_all_fail",
            annotation_id="ann_blocked",
            status="error",
            summary="Blocked by confirm policy.",
            error_code="policy_confirm",
        )
        failed_job = self.store.complete_job(job_id="job_all_fail", summary="0 of 1 applied.")
        self.assertEqual(failed_job["status"], "error")
        self.assertEqual(failed_job["result"]["error"]["code"], "policy_confirm")
        self.assertEqual(len(failed_job["result"]["annotationResults"]), 1)

        # Now site deletion succeeds and revokes device
        deleted = self.store.delete_site(site["id"])
        self.assertTrue(deleted["deleted"])
        self.assertEqual(deleted["revokedDevices"], 1)


if __name__ == "__main__":
    unittest.main()

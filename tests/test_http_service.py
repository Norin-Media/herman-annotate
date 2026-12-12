"""End-to-end HTTP tests for core.http_service (real ephemeral localhost socket)."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.config import resolve_effective_config
from core.http_service import AnnotateHTTPController, AnnotateHTTPServer
from core.store import AnnotateStore
from annotate_tools import handle_complete_job, handle_get_job, handle_report_item

TINY_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24


def _http_req(
    url: str,
    *,
    method: str = "GET",
    body: bytes | None = None,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict]:
    req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {"raw": raw}
        return err.code, parsed


class HTTPServiceE2ETest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.store = AnnotateStore(Path(self._tmp.name) / "data.db")
        self.dispatched: list[dict] = []
        self.controller = AnnotateHTTPController(
            store=self.store,
            config_provider=lambda: resolve_effective_config(db_settings=self.store.get_settings()),
            on_job_admitted=lambda rec: self.dispatched.append(rec),
        )
        self.server = AnnotateHTTPServer(self.controller, "127.0.0.1", 0)
        self.server.start()
        self.base = f"http://127.0.0.1:{self.server.bound_port}"

    def tearDown(self) -> None:
        self.server.stop()
        self._tmp.cleanup()

    def test_full_pair_upload_submit_tool_report_and_poll_lifecycle(self) -> None:
        # 1. Health check
        st, body = _http_req(f"{self.base}/healthz")
        self.assertEqual(st, 200)
        self.assertTrue(body["ok"])

        # 2. Create site & invite
        site = self.store.create_site(
            name="Café Nord",
            instructions_md="Edit staging via SSHFS.",
            environments=[
                {"label": "Staging", "kind": "staging", "origin": "https://staging.example.com", "editPolicy": "allow"}
            ],
        )
        inv = self.store.create_invite(site_id=site["id"], ttl_seconds=7200)

        # 3. Pair Chrome device
        st, paired = _http_req(
            f"{self.base}/v1/pair",
            method="POST",
            body=json.dumps({"invite": inv["token"], "deviceName": "Test Chrome"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st, 200)
        token = paired["deviceCredential"]
        auth_hdr = {"Authorization": f"Bearer {token}"}

        # Second redeem rejected with 409
        st2, err2 = _http_req(
            f"{self.base}/v1/pair",
            method="POST",
            body=json.dumps({"invite": inv["token"]}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(st2, 409)
        self.assertEqual(err2["error"]["code"], "invite_already_used")

        # 4. Ping verifies auth & returns environments
        st, ping = _http_req(f"{self.base}/v1/ping", headers=auth_hdr)
        self.assertEqual(st, 200)
        self.assertEqual(ping["siteId"], site["id"])
        self.assertEqual(len(ping["environments"]), 1)

        # 5. Multipart image upload
        boundary = "----HermanBoundary123"
        mp_body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="clinic.png"\r\n'
            f"Content-Type: image/png\r\n\r\n"
        ).encode("utf-8") + TINY_PNG + f"\r\n--{boundary}--\r\n".encode("utf-8")
        st, att = _http_req(
            f"{self.base}/v1/attachments",
            method="POST",
            body=mp_body,
            headers={**auth_hdr, "Content-Type": f"multipart/form-data; boundary={boundary}"},
        )
        self.assertEqual(st, 201)
        self.assertEqual(att["contentType"], "image/png")

        # Fake image upload rejected with 415
        st_bad, _ = _http_req(
            f"{self.base}/v1/attachments",
            method="POST",
            body=b"<html>not an image</html>",
            headers={**auth_hdr, "Content-Type": "application/octet-stream", "X-Filename": "evil.png"},
        )
        self.assertEqual(st_bad, 415)

        # 6. Submit Protocol V1 job envelope with reference attachment
        envelope = {
            "schemaVersion": "1",
            "messageType": "job",
            "id": "env_1",
            "timestamp": "2026-12-12T10:00:00Z",
            "payload": {
                "jobId": "job_http_1",
                "siteId": site["id"],
                "deviceId": paired["deviceId"],
                "createdAt": "2026-12-12T10:00:00Z",
                "annotations": [
                    {
                        "annotationId": "ann_1",
                        "instruction": "Verify headline matches mockup",
                        "target": {"url": "https://staging.example.com/", "visibleText": "Välkommen"},
                        "attachments": [
                            {"attachmentId": att["attachmentId"], "sha256": att["sha256"], "role": "reference"}
                        ],
                    }
                ],
            },
        }
        st, admitted = _http_req(
            f"{self.base}/v1/jobs",
            method="POST",
            body=json.dumps(envelope).encode("utf-8"),
            headers={**auth_hdr, "Content-Type": "application/json"},
        )
        self.assertEqual(st, 202)
        self.assertEqual(admitted["status"], "accepted")
        self.assertEqual(len(self.dispatched), 1)

        # Unauthorized target origin rejected with 403
        bad_job = json.loads(json.dumps(envelope))
        bad_job["payload"]["jobId"] = "job_bad_origin"
        bad_job["payload"]["annotations"][0]["target"]["url"] = "https://evil.example.com/"
        bad_job["payload"]["annotations"][0].pop("attachments")
        st_origin, err_origin = _http_req(
            f"{self.base}/v1/jobs",
            method="POST",
            body=json.dumps(bad_job).encode("utf-8"),
            headers={**auth_hdr, "Content-Type": "application/json"},
        )
        self.assertEqual(st_origin, 403)
        self.assertEqual(err_origin["error"]["code"], "origin_not_allowed")

        # 7. Simulate Hermes calling agent tools to inspect & complete job
        job_detail = json.loads(handle_get_job({"job_id": "job_http_1"}, store=self.store))
        self.assertTrue(job_detail["ok"])
        self.assertEqual(job_detail["site"]["instructionsMd"], "Edit staging via SSHFS.")
        self.assertIn(att["attachmentId"], job_detail["attachments"])

        rep = json.loads(
            handle_report_item(
                {
                    "job_id": "job_http_1",
                    "annotation_id": "ann_1",
                    "status": "done",
                    "summary": "Verified headline matches mockup.",
                    "verified": True,
                },
                store=self.store,
            )
        )
        self.assertTrue(rep["ok"])

        comp = json.loads(
            handle_complete_job({"job_id": "job_http_1", "summary": "All items verified."}, store=self.store)
        )
        self.assertTrue(comp["ok"])

        # 8. Chrome polls GET /v1/jobs/job_http_1 -> done with verified annotationResults
        st, polled = _http_req(f"{self.base}/v1/jobs/job_http_1", headers=auth_hdr)
        self.assertEqual(st, 200)
        self.assertEqual(polled["status"], "done")
        self.assertEqual(len(polled["annotationResults"]), 1)
        self.assertEqual(polled["annotationResults"][0]["verification"]["status"], "passed")

        # 9. Revoke device -> immediate 401 on ping
        self.store.revoke_device(paired["deviceId"])
        st_rev, _ = _http_req(f"{self.base}/v1/ping", headers=auth_hdr)
        self.assertEqual(st_rev, 401)


if __name__ == "__main__":
    unittest.main()

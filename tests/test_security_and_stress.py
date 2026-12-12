"""Sprint Step 1: Security, multi-site isolation, concurrency race & adversarial fuzzing tests."""

from __future__ import annotations

import base64
import concurrent.futures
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
from core.pairing import (
    PairingError,
    build_plain_herman_payload,
    decrypt_herman_envelope,
    encrypt_herman_payload,
)
from core.store import AnnotateStore

PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
)


def _req(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
) -> tuple[int, dict[str, str], dict]:
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read()
            return resp.status, dict(resp.headers.items()), json.loads(raw.decode("utf-8")) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        hdrs = dict(exc.headers.items()) if exc.headers else {}
        try:
            parsed = json.loads(raw.decode("utf-8")) if raw else {}
        except Exception:
            parsed = {"raw": raw.decode("utf-8", errors="replace")}
        return exc.code, hdrs, parsed


def _multipart_file(filename: str, content_type: str, data: bytes) -> tuple[bytes, str]:
    boundary = "----HermanStressBoundary987654"
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n"
    ).encode("utf-8") + data + f"\r\n--{boundary}--\r\n".encode("utf-8")
    return body, f"multipart/form-data; boundary={boundary}"


class SecurityAndStressTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.hermes_home = Path(self._tmp.name)
        self.store = AnnotateStore(hermes_home=self.hermes_home)
        self.store.update_settings({"public_url": "https://annotate.example.test", "max_attachment_mb": 1, "trust_proxy": True})

        self.site_a = self.store.create_site(
            name="Clinic Alpha",
            environments=[
                {"label": "Staging", "kind": "staging", "origin": "https://staging-a.example.test", "editPolicy": "allow"},
                {"label": "Live", "kind": "live", "origin": "https://a.example.test", "editPolicy": "confirm"},
            ],
        )
        self.site_b = self.store.create_site(
            name="Shop Beta",
            environments=[
                {"label": "Staging", "kind": "staging", "origin": "https://staging-b.example.test", "editPolicy": "allow"},
            ],
        )

        self.dispatched: list[str] = []
        self.controller = AnnotateHTTPController(
            store=self.store,
            config_provider=lambda: resolve_effective_config(
                hermes_home=self.hermes_home,
                db_settings=self.store.get_settings(),
            ),
            on_job_admitted=lambda job_rec: self.dispatched.append(job_rec["jobId"]),
        )
        self.server = AnnotateHTTPServer(self.controller, host="127.0.0.1", port=0)
        self.server.start()
        self.base = f"http://127.0.0.1:{self.server.bound_port}"

    def tearDown(self) -> None:
        self.server.stop()
        self._tmp.cleanup()

    def _pair_device(self, site_id: str, name: str = "Chrome") -> dict:
        inv = self.store.create_invite(site_id=site_id, ttl_seconds=7200)
        status, _, body = _req(
            f"{self.base}/v1/pair",
            method="POST",
            headers={"Content-Type": "application/json"},
            body=json.dumps({"invite": inv["token"], "deviceName": name}).encode("utf-8"),
        )
        self.assertEqual(status, 200, body)
        return body

    def test_01_concurrent_invite_redemption_race_allows_exactly_one_winner(self) -> None:
        # Part A: 5 simultaneous HTTP threads (within IP rate-limit burst) -> exactly 1x 200, 4x 409
        inv_http = self.store.create_invite(site_id=self.site_a["id"], ttl_seconds=7200)

        def attempt_http(i: int) -> int:
            status, _, _ = _req(
                f"{self.base}/v1/pair",
                method="POST",
                headers={"Content-Type": "application/json"},
                body=json.dumps({"invite": inv_http["token"], "deviceName": f"RaceHTTP-{i}"}).encode("utf-8"),
            )
            return status

        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            codes = list(pool.map(attempt_http, range(5)))

        self.assertEqual(codes.count(200), 1, f"Expected exactly 1 HTTP winner, got {codes}")
        self.assertEqual(codes.count(409), 4, f"Expected 4 HTTP conflicts, got {codes}")

        # Part B: 16 simultaneous SQLite BEGIN IMMEDIATE threads -> exactly 1 winner, 15 conflicts
        inv_db = self.store.create_invite(site_id=self.site_a["id"], ttl_seconds=7200)

        def attempt_db(i: int) -> str:
            try:
                self.store.redeem_invite(inv_db["token"], device_name=f"RaceDB-{i}")
                return "ok"
            except Exception as exc:
                return getattr(exc, "code", type(exc).__name__)

        with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
            outcomes = list(pool.map(attempt_db, range(16)))

        self.assertEqual(outcomes.count("ok"), 1, f"Expected exactly 1 DB winner, got {outcomes}")
        self.assertEqual(outcomes.count("invite_already_used"), 15, f"Expected 15 DB conflicts, got {outcomes}")

    def test_02_multi_site_strict_isolation_across_jobs_attachments_and_agents(self) -> None:
        dev_a = self._pair_device(self.site_a["id"], "Alpha-Browser")
        dev_b = self._pair_device(self.site_b["id"], "Beta-Browser")
        hdr_a = {"Authorization": f"Bearer {dev_a['deviceCredential']}"}
        hdr_b = {"Authorization": f"Bearer {dev_b['deviceCredential']}"}

        # Device B uploads an attachment and submits a valid job
        mp_body, mp_ct = _multipart_file("beta.png", "image/png", PNG_1X1)
        st, _, att_b = _req(
            f"{self.base}/v1/attachments",
            method="POST",
            headers={**hdr_b, "Content-Type": mp_ct},
            body=mp_body,
        )
        self.assertEqual(st, 201, att_b)

        job_b_payload = {
            "jobId": "job_beta_secret",
            "siteId": self.site_b["id"],
            "deviceId": dev_b["deviceId"],
            "annotations": [
                {
                    "annotationId": "ann_b1",
                    "instruction": "Update beta heading",
                    "target": {"url": "https://staging-b.example.test/"},
                    "attachments": [{"attachmentId": att_b["attachmentId"], "sha256": att_b["sha256"], "role": "publish"}],
                }
            ],
        }
        st, _, _ = _req(
            f"{self.base}/v1/jobs",
            method="POST",
            headers={**hdr_b, "Content-Type": "application/json"},
            body=json.dumps(job_b_payload).encode("utf-8"),
        )
        self.assertEqual(st, 202)

        # Device A MUST NOT read Site B's agents
        st, _, body = _req(f"{self.base}/v1/sites/{self.site_b['id']}/agents", headers=hdr_a)
        self.assertEqual(st, 403, body)

        # Device A MUST NOT read Site B's job
        st, _, body = _req(f"{self.base}/v1/jobs/job_beta_secret", headers=hdr_a)
        self.assertIn(st, (403, 404), body)

        # Device A MUST NOT delete Site B's attachment
        st, _, body = _req(f"{self.base}/v1/attachments/{att_b['attachmentId']}", method="DELETE", headers=hdr_a)
        self.assertIn(st, (403, 404), body)

        # Device A MUST NOT submit job targeting Site B's origin
        cross_origin_job = {
            "jobId": "job_cross_origin",
            "siteId": self.site_a["id"],
            "deviceId": dev_a["deviceId"],
            "annotations": [
                {
                    "annotationId": "ann_x1",
                    "instruction": "Cross-site edit",
                    "target": {"url": "https://staging-b.example.test/"},
                }
            ],
        }
        st, _, body = _req(
            f"{self.base}/v1/jobs",
            method="POST",
            headers={**hdr_a, "Content-Type": "application/json"},
            body=json.dumps(cross_origin_job).encode("utf-8"),
        )
        self.assertEqual(st, 403, body)
        self.assertEqual(body["error"]["code"], "origin_not_allowed")

        # Device A MUST NOT reference Site B's attachment inside a Site A job
        stolen_att_job = {
            "jobId": "job_stolen_att",
            "siteId": self.site_a["id"],
            "deviceId": dev_a["deviceId"],
            "annotations": [
                {
                    "annotationId": "ann_x2",
                    "instruction": "Steal beta attachment",
                    "target": {"url": "https://staging-a.example.test/"},
                    "attachments": [{"attachmentId": att_b["attachmentId"], "sha256": att_b["sha256"], "role": "reference"}],
                }
            ],
        }
        st, _, body = _req(
            f"{self.base}/v1/jobs",
            method="POST",
            headers={**hdr_a, "Content-Type": "application/json"},
            body=json.dumps(stolen_att_job).encode("utf-8"),
        )
        self.assertEqual(st, 403, body)
        self.assertEqual(body["error"]["code"], "attachment_forbidden")

    def test_03_adversarial_uploads_payload_limits_and_host_rebinding(self) -> None:
        dev = self._pair_device(self.site_a["id"])
        hdr = {"Authorization": f"Bearer {dev['deviceCredential']}"}

        # DNS-rebinding Host header blocked; configured publicUrl Host allowed
        st, _, body = _req(f"{self.base}/healthz", headers={"Host": "evil.attacker.invalid"})
        self.assertEqual(st, 400, body)
        self.assertEqual(body["error"]["code"], "invalid_host")

        st, _, body = _req(f"{self.base}/healthz", headers={"Host": "annotate.example.test"})
        self.assertEqual(st, 200, body)

        # Spoofed MIME types (SVG, PDF, ZIP, HTML disguised as image/jpeg)
        spoofs = [
            ("xss.svg", "image/svg+xml", b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"),
            ("doc.png", "image/png", b"%PDF-1.7\n1 0 obj\n"),
            ("arc.jpg", "image/jpeg", b"PK\x03\x04fakezip"),
            ("phish.jpg", "image/jpeg", b"<!doctype html><html><script>alert(1)</script></html>"),
        ]
        for fname, mime, payload in spoofs:
            mp_body, mp_ct = _multipart_file(fname, mime, payload)
            st, _, body = _req(
                f"{self.base}/v1/attachments",
                method="POST",
                headers={**hdr, "Content-Type": mp_ct},
                body=mp_body,
            )
            self.assertEqual(st, 415, f"Spoof {fname} should return 415, got {st}: {body}")

        # Oversized attachment (> 1 MB configured in setUp)
        huge = PNG_1X1 + (b"\x00" * (1_100_000))
        mp_body, mp_ct = _multipart_file("huge.png", "image/png", huge)
        st, _, body = _req(
            f"{self.base}/v1/attachments",
            method="POST",
            headers={**hdr, "Content-Type": mp_ct},
            body=mp_body,
        )
        self.assertEqual(st, 413, body)

        # Oversized JSON job (> 1 MiB)
        st, _, body = _req(
            f"{self.base}/v1/jobs",
            method="POST",
            headers={**hdr, "Content-Type": "application/json"},
            body=b'{"x":"' + (b"a" * (1_050_000)) + b'"}',
        )
        self.assertEqual(st, 413, body)

        # Too many annotations (9 > 8)
        nine_anns = [
            {
                "annotationId": f"ann_{i}",
                "instruction": f"Edit {i}",
                "target": {"url": "https://staging-a.example.test/"},
            }
            for i in range(9)
        ]
        st, _, body = _req(
            f"{self.base}/v1/jobs",
            method="POST",
            headers={**hdr, "Content-Type": "application/json"},
            body=json.dumps({"jobId": "job_nine", "siteId": self.site_a["id"], "annotations": nine_anns}).encode("utf-8"),
        )
        self.assertEqual(st, 400, body)

        # Attachment SHA-256 mismatch & double-use rejection
        mp_body, mp_ct = _multipart_file("good.png", "image/png", PNG_1X1)
        st, _, att = _req(
            f"{self.base}/v1/attachments",
            method="POST",
            headers={**hdr, "Content-Type": mp_ct},
            body=mp_body,
        )
        self.assertEqual(st, 201)

        bad_sha_job = {
            "jobId": "job_bad_sha",
            "siteId": self.site_a["id"],
            "annotations": [
                {
                    "annotationId": "ann_sha",
                    "instruction": "Use image",
                    "target": {"url": "https://staging-a.example.test/"},
                    "attachments": [{"attachmentId": att["attachmentId"], "sha256": "0" * 64, "role": "publish"}],
                }
            ],
        }
        st, _, body = _req(
            f"{self.base}/v1/jobs",
            method="POST",
            headers={**hdr, "Content-Type": "application/json"},
            body=json.dumps(bad_sha_job).encode("utf-8"),
        )
        self.assertEqual(st, 400, body)
        self.assertEqual(body["error"]["code"], "attachment_mismatch")

    def test_04_concurrent_item_reporting_idempotent_dedup_and_job_conflict(self) -> None:
        dev = self._pair_device(self.site_a["id"])
        hdr = {"Authorization": f"Bearer {dev['deviceCredential']}", "Content-Type": "application/json"}

        anns = [
            {
                "annotationId": f"ann_{i}",
                "instruction": f"Update item {i}",
                "target": {"url": "https://staging-a.example.test/"},
            }
            for i in range(1, 9)
        ]
        job_body = json.dumps({"jobId": "job_eight", "siteId": self.site_a["id"], "annotations": anns}).encode("utf-8")

        # Submit twice with identical payload -> both 202, dispatched ONCE
        st1, _, _ = _req(f"{self.base}/v1/jobs", method="POST", headers=hdr, body=job_body)
        st2, _, _ = _req(f"{self.base}/v1/jobs", method="POST", headers=hdr, body=job_body)
        self.assertEqual((st1, st2), (202, 202))
        self.assertEqual(self.dispatched.count("job_eight"), 1)

        # Submit same jobId with DIFFERENT payload -> 409 conflict
        mutated = json.dumps(
            {
                "jobId": "job_eight",
                "siteId": self.site_a["id"],
                "annotations": [
                    {
                        "annotationId": "ann_different",
                        "instruction": "Different instruction",
                        "target": {"url": "https://staging-a.example.test/"},
                    }
                ],
            }
        ).encode("utf-8")
        st3, _, body3 = _req(f"{self.base}/v1/jobs", method="POST", headers=hdr, body=mutated)
        self.assertEqual(st3, 409, body3)

        # 8 concurrent threads reporting results for ann_1..ann_8
        def report_one(i: int) -> None:
            self.store.report_annotation_result(
                job_id="job_eight",
                annotation_id=f"ann_{i}",
                status="done",
                summary=f"Item {i} verified",
                verified=True,
            )

        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(report_one, range(1, 9)))

        done = self.store.complete_job(job_id="job_eight", summary="All 8 items done.")
        self.assertEqual(done["status"], "done")
        self.assertEqual(len(done["result"]["annotationResults"]), 8)

    def test_05_crypto_tamper_detection_and_revoked_invite(self) -> None:
        plain = build_plain_herman_payload(
            endpoint_url="https://annotate.example.test",
            invite_token="ha_inv_secret_token_123456",
            site_name="Clinic Alpha",
            environments=self.site_a["environments"],
            expires_at="2026-12-13T12:00:00Z",
        )
        env, passcode = encrypt_herman_payload(plain)

        # Tamper ciphertext
        bad_ct = json.loads(json.dumps(env))
        raw_ct = bytearray(base64.b64decode(bad_ct["cipher"]["ciphertext"]))
        raw_ct[0] ^= 0xFF
        bad_ct["cipher"]["ciphertext"] = base64.b64encode(bytes(raw_ct)).decode("ascii")
        with self.assertRaises(PairingError):
            decrypt_herman_envelope(bad_ct, passcode)

        # Tamper IV
        bad_iv = json.loads(json.dumps(env))
        raw_iv = bytearray(base64.b64decode(bad_iv["cipher"]["iv"]))
        raw_iv[0] ^= 0x01
        bad_iv["cipher"]["iv"] = base64.b64encode(bytes(raw_iv)).decode("ascii")
        with self.assertRaises(PairingError):
            decrypt_herman_envelope(bad_iv, passcode)

        # Weak PBKDF2 iterations rejected
        weak_kdf = json.loads(json.dumps(env))
        weak_kdf["kdf"]["iterations"] = 1000
        with self.assertRaises(PairingError):
            decrypt_herman_envelope(weak_kdf, passcode)

        # Revoked invite rejected with 409/410
        inv = self.store.create_invite(site_id=self.site_a["id"], ttl_seconds=3600)
        self.assertTrue(self.store.revoke_invite(inv["inviteId"]))
        st, _, body = _req(
            f"{self.base}/v1/pair",
            method="POST",
            headers={"Content-Type": "application/json"},
            body=json.dumps({"invite": inv["token"], "deviceName": "Late-Browser"}).encode("utf-8"),
        )
        self.assertIn(st, (409, 410), body)

    def test_06_rate_limiter_enforces_429_on_pair_brute_force(self) -> None:
        statuses: list[int] = []
        retry_after = None
        for i in range(15):
            st, hdrs, _ = _req(
                f"{self.base}/v1/pair",
                method="POST",
                headers={"Content-Type": "application/json"},
                body=json.dumps({"invite": f"ha_inv_guess_{i}", "deviceName": "Brute"}).encode("utf-8"),
            )
            statuses.append(st)
            if st == 429:
                retry_after = hdrs.get("Retry-After")
                break
        self.assertIn(429, statuses, f"Expected 429 rate limit during brute-force burst, got {statuses}")
        self.assertTrue(retry_after and int(retry_after) >= 1)


if __name__ == "__main__":
    unittest.main()

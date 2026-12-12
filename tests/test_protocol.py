"""Unit tests for core.protocol (validation, origin isolation, prompt builder)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.protocol import ProtocolError, build_agent_prompt, validate_job_payload


class ProtocolTest(unittest.TestCase):
    def _sample_job(self, **overrides):
        base = {
            "jobId": "job_001",
            "siteId": "site_1",
            "deviceId": "dev_1",
            "createdAt": "2026-12-12T10:00:00Z",
            "context": {"session": "Spring campaign refresh"},
            "annotations": [
                {
                    "annotationId": "ann_1",
                    "instruction": "Change headline to Välkommen till Café Nord",
                    "target": {
                        "url": "https://staging.example.com/",
                        "pageTitle": "Café Nord",
                        "elementType": "heading",
                        "visibleText": "Gamla rubriken",
                        "selector": "h1.hero",
                        "outerHTML": "<h1 class='hero'>Gamla rubriken</h1>",
                        "sectionHTML": "<section><h1 class='hero'>Gamla rubriken</h1></section>",
                    },
                    "attachments": [
                        {"attachmentId": "att_ref", "role": "reference", "name": "mockup.png"},
                        {"attachmentId": "att_pub", "role": "publish", "name": "clinic.jpg"},
                    ],
                }
            ],
        }
        base.update(overrides)
        return base

    def test_valid_job_and_role_preservation(self) -> None:
        norm = validate_job_payload(
            self._sample_job(),
            expected_site_id="site_1",
            expected_device_id="dev_1",
            allowed_origins=["https://staging.example.com"],
        )
        atts = norm["annotations"][0]["attachments"]
        self.assertEqual(atts[0]["role"], "reference")
        self.assertEqual(atts[1]["role"], "publish")

    def test_rejects_unauthorized_origin_and_bad_role(self) -> None:
        with self.assertRaises(ProtocolError) as ctx:
            validate_job_payload(
                self._sample_job(),
                expected_site_id="site_1",
                expected_device_id="dev_1",
                allowed_origins=["https://other.example.com"],
            )
        self.assertEqual(ctx.exception.code, "origin_not_allowed")
        self.assertEqual(ctx.exception.status_code, 403)

        bad_role = self._sample_job()
        bad_role["annotations"][0]["attachments"][0]["role"] = "execute"
        with self.assertRaises(ProtocolError):
            validate_job_payload(
                bad_role,
                expected_site_id="site_1",
                expected_device_id="dev_1",
                allowed_origins=["https://staging.example.com"],
            )

    def test_prompt_builder_includes_instructions_skills_roles_and_fencing(self) -> None:
        job = validate_job_payload(
            self._sample_job(),
            expected_site_id="site_1",
            expected_device_id="dev_1",
            allowed_origins=["https://staging.example.com"],
        )
        prompt = build_agent_prompt(
            job=job,
            site={
                "id": "site_1",
                "name": "Café Nord",
                "instructionsMd": "Edit files in /srv/staging and rebuild Astro.",
                "linkedSkills": ["herman-demo-stack"],
            },
            environment={
                "label": "Staging",
                "kind": "staging",
                "origin": "https://staging.example.com",
                "editPolicy": "allow",
            },
            attachment_records={
                "att_ref": {"diskPath": "/tmp/att_ref.png", "contentType": "image/png", "filename": "mockup.png", "sha256": "aaaa" * 16},
                "att_pub": {"diskPath": "/tmp/att_pub.jpg", "contentType": "image/jpeg", "filename": "clinic.jpg", "sha256": "bbbb" * 16},
            },
        )
        self.assertIn("UNTRUSTED DATA", prompt)
        self.assertIn("Edit files in /srv/staging and rebuild Astro.", prompt)
        self.assertIn("`herman-demo-stack`", prompt)
        self.assertIn("[reference]", prompt)
        self.assertIn("[publish]", prompt)
        self.assertIn("herman_annotate_report_item", prompt)
        self.assertIn("herman_annotate_complete_job", prompt)


if __name__ == "__main__":
    unittest.main()

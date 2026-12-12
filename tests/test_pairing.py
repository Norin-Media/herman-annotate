"""Unit tests for core.pairing (.herman v2, AES-256-GCM encryption, legacy v1 compat)."""

from __future__ import annotations

import base64
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.pairing import (
    PairingError,
    build_plain_herman_payload,
    decrypt_herman_envelope,
    encrypt_herman_payload,
    generate_passcode,
    parse_herman_payload,
    serialize_herman_file,
    validate_ttl_seconds,
)


class PairingCryptoTest(unittest.TestCase):
    def test_plain_v2_roundtrip(self) -> None:
        payload = build_plain_herman_payload(
            endpoint_url="https://annotate.example.com/",
            invite_token="ha_inv_abc123",
            site_name="Café Nord",
            environments=[
                {"label": "Staging", "kind": "staging", "origin": "https://staging.example.com", "editPolicy": "allow"}
            ],
            expires_at="2026-12-13T12:00:00Z",
        )
        raw = serialize_herman_file(payload)
        parsed = parse_herman_payload(json.loads(raw))
        self.assertFalse(parsed["encrypted"])
        self.assertEqual(parsed["endpointUrl"], "https://annotate.example.com")
        self.assertEqual(parsed["invite"], "ha_inv_abc123")
        self.assertEqual(parsed["hint"]["siteName"], "Café Nord")

    def test_encrypted_v2_aes_gcm_roundtrip_and_tamper_detection(self) -> None:
        inner = build_plain_herman_payload(
            endpoint_url="https://annotate.example.com",
            invite_token="ha_inv_secret_token_999",
            site_name="Demo Site",
            environments=[],
            expires_at="2026-12-13T12:00:00Z",
        )
        # Use 100k iterations in unit test for speed while testing exact PBKDF2-SHA256 + AES-256-GCM path
        envelope, code = encrypt_herman_payload(inner, iterations=100_000)
        self.assertTrue(envelope["encrypted"])
        self.assertNotIn("ha_inv_secret_token_999", json.dumps(envelope))
        self.assertRegex(code, r"^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$")

        # Correct passcode decrypts cleanly
        decrypted = decrypt_herman_envelope(envelope, code)
        self.assertEqual(decrypted["endpointUrl"], "https://annotate.example.com")
        self.assertEqual(decrypted["invite"], "ha_inv_secret_token_999")

        # Wrong passcode fails cleanly
        with self.assertRaises(PairingError) as ctx:
            decrypt_herman_envelope(envelope, "WRONG-CODE-9999")
        self.assertEqual(ctx.exception.code, "wrong_passcode")

        # Tampered ciphertext fails authentication tag
        tampered = json.loads(json.dumps(envelope))
        ct_bytes = bytearray(base64.b64decode(tampered["cipher"]["ciphertext"]))
        ct_bytes[0] ^= 0xFF
        tampered["cipher"]["ciphertext"] = base64.b64encode(bytes(ct_bytes)).decode("ascii")
        with self.assertRaises(PairingError) as ctx2:
            decrypt_herman_envelope(tampered, code)
        self.assertEqual(ctx2.exception.code, "wrong_passcode")

    def test_legacy_v1_formats_still_parse(self) -> None:
        for fmt in ("herman-site", "agent-herman-site"):
            parsed = parse_herman_payload(
                {
                    "format": fmt,
                    "version": "1",
                    "relayUrl": "https://relay.example.com",
                    "invite": "ah_legacy_token",
                }
            )
            self.assertEqual(parsed["endpointUrl"], "https://relay.example.com")
            self.assertEqual(parsed["invite"], "ah_legacy_token")

    def test_rejects_remote_http_and_embedded_credentials(self) -> None:
        with self.assertRaises(ValueError):
            build_plain_herman_payload(
                endpoint_url="http://203.0.113.10:8787",
                invite_token="ha_inv_1",
                site_name="LAN",
                environments=[],
                expires_at="",
            )
        with self.assertRaises(ValueError):
            build_plain_herman_payload(
                endpoint_url="https://user:pass@annotate.example.com",
                invite_token="ha_inv_1",
                site_name="Creds",
                environments=[],
                expires_at="",
            )
        # Localhost http IS allowed for local dev
        local = build_plain_herman_payload(
            endpoint_url="http://127.0.0.1:8787",
            invite_token="ha_inv_local",
            site_name="Local",
            environments=[],
            expires_at="",
        )
        self.assertEqual(local["endpointUrl"], "http://127.0.0.1:8787")

    def test_ttl_bounds_and_passcode_generator(self) -> None:
        self.assertEqual(validate_ttl_seconds(7200), 7200)
        self.assertEqual(validate_ttl_seconds(604800), 604800)
        with self.assertRaises(PairingError):
            validate_ttl_seconds(60)
        with self.assertRaises(PairingError):
            validate_ttl_seconds(999 * 86400)
        self.assertNotEqual(generate_passcode(), generate_passcode())


if __name__ == "__main__":
    unittest.main()

"""Unit tests for dashboard/plugin_api.py (settings, status, encrypted .herman export)."""

from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API_PATH = ROOT / "dashboard" / "plugin_api.py"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.pairing import decrypt_herman_envelope
from core.store import AnnotateStore


def _load_plugin_api():
    if "fastapi" not in sys.modules:
        try:
            import fastapi  # noqa: F401
        except ModuleNotFoundError:
            stub = types.ModuleType("fastapi")

            class _Router:
                def _dec(self, *_a, **_kw):
                    return lambda fn: fn

                get = post = put = delete = _dec

            class _HTTPException(Exception):
                def __init__(self, status_code: int, detail=None) -> None:
                    super().__init__(str(detail))
                    self.status_code = status_code
                    self.detail = detail

            stub.APIRouter = _Router
            stub.HTTPException = _HTTPException
            stub.Query = lambda default=None, **_kw: default
            stub.Request = object
            sys.modules["fastapi"] = stub

    spec = importlib.util.spec_from_file_location("herman_annotate_plugin_api", API_PATH)
    mod = importlib.util.module_from_spec(spec)
    assert spec is not None and spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


plugin_api = _load_plugin_api()


class PluginApiTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.store = AnnotateStore(Path(self._tmp.name) / "data.db")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_status_and_settings_validation(self) -> None:
        status = plugin_api.get_status_payload(self.store, probe_listener=False)
        self.assertTrue(status["ok"])
        self.assertEqual(status["plugin"], "herman-annotate")
        self.assertEqual([p["id"] for p in status["ttlPresets"]], ["2h", "24h", "48h", "7d"])

        updated = plugin_api.update_plugin_settings(
            self.store,
            {"publicUrl": "https://annotate.example.com/", "defaultInviteTtlHours": 48, "language": "sv"},
        )
        self.assertEqual(updated["settings"]["publicUrl"], "https://annotate.example.com")
        self.assertEqual(updated["settings"]["defaultInviteTtlHours"], 48)
        self.assertEqual(updated["settings"]["language"], "sv")

        with self.assertRaises(ValueError):
            plugin_api.update_plugin_settings(self.store, {"publicUrl": "http://remote.example.com"})

    def test_export_plain_and_encrypted_herman_files(self) -> None:
        plugin_api.update_plugin_settings(self.store, {"publicUrl": "https://annotate.example.com"})
        site = self.store.create_site(
            name="Café Nord",
            environments=[
                {"label": "Staging", "kind": "staging", "origin": "https://staging.example.com", "editPolicy": "allow"},
                {"label": "Live", "kind": "live", "origin": "https://www.example.com", "editPolicy": "confirm"},
            ],
        )

        # Plain 2h invite
        plain_res = plugin_api.export_herman_invite(
            self.store,
            site["id"],
            {"ttlPreset": "2h", "envIds": [site["environments"][0]["id"]], "encrypt": False},
        )
        self.assertTrue(plain_res["ok"])
        self.assertFalse(plain_res["encrypted"])
        self.assertNotIn("passcode", plain_res)
        self.assertEqual(plain_res["filename"], "cafe-nord-staging.herman")
        self.assertEqual(plain_res["ttlSeconds"], 7200)
        parsed_plain = json.loads(plain_res["fileContent"])
        self.assertEqual(parsed_plain["endpointUrl"], "https://annotate.example.com")

        # Encrypted 7d invite
        enc_res = plugin_api.export_herman_invite(
            self.store,
            site["id"],
            {"ttlPreset": "7d", "encrypt": True},
        )
        self.assertTrue(enc_res["encrypted"])
        self.assertEqual(enc_res["ttlSeconds"], 7 * 86400)
        self.assertTrue(enc_res["passcode"])
        envelope = json.loads(enc_res["fileContent"])
        self.assertTrue(envelope["encrypted"])
        decrypted = decrypt_herman_envelope(envelope, enc_res["passcode"])
        self.assertEqual(decrypted["endpointUrl"], "https://annotate.example.com")
        self.assertTrue(decrypted["invite"].startswith("ha_inv_"))


if __name__ == "__main__":
    unittest.main()

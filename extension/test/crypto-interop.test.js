"use strict";
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");

const cryptoMod = require("../src/crypto.js");
const pairMod = require("../src/pair.js");

const REPO_ROOT = path.resolve(__dirname, "..", "..");

test("Python AES-256-GCM encrypted .herman v2 decrypts byte-for-byte via Web Crypto API", async () => {
  const pyCode = `
import json, sys
sys.path.insert(0, ${JSON.stringify(REPO_ROOT)})
from core.pairing import build_plain_herman_payload, encrypt_herman_payload
plain = build_plain_herman_payload(
    endpoint_url="https://annotate.example.com",
    invite_token="ha_inv_cross_lang_interop_123456",
    site_name="Café Nord",
    environments=[
        {"label": "Staging", "kind": "staging", "origin": "https://staging.example.com", "editPolicy": "allow"},
        {"label": "Live", "kind": "live", "origin": "https://www.example.com", "editPolicy": "confirm"}
    ],
    expires_at="2026-12-13T12:00:00Z",
)
env, code = encrypt_herman_payload(plain, iterations=100000)
print(json.dumps({"envelope": env, "passcode": code}, ensure_ascii=False))
`;
  const rawOut = execFileSync("python3", ["-c", pyCode], { encoding: "utf8" });
  const { envelope, passcode } = JSON.parse(rawOut);

  const parsed = pairMod.parsePairingFile(JSON.stringify(envelope));
  assert.equal(parsed.encrypted, true);

  const decrypted = await pairMod.decryptPairingFile(parsed, passcode, cryptoMod);
  assert.equal(decrypted.encrypted, false);
  assert.equal(decrypted.endpointUrl, "https://annotate.example.com");
  assert.equal(decrypted.invite, "ha_inv_cross_lang_interop_123456");
  assert.equal(decrypted.hint.siteName, "Café Nord");
  assert.equal(decrypted.hint.environments.length, 2);

  // Wrong passcode must fail with wrong_passcode
  await assert.rejects(
    () => pairMod.decryptPairingFile(parsed, "ZZZZ-ZZZZ-ZZZZ", cryptoMod),
    (err) => err && err.code === "wrong_passcode"
  );
});

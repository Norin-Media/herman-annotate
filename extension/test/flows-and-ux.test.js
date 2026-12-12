const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const EXT_SRC = path.resolve(__dirname, "../src");
const REPO_ROOT = path.resolve(__dirname, "../..");

const cryptoMod = require(path.join(EXT_SRC, "crypto.js"));
const pairMod = require(path.join(EXT_SRC, "pair.js"));
const connsMod = require(path.join(EXT_SRC, "connections.js"));
const attMod = require(path.join(EXT_SRC, "attachments.js"));
const pickerMod = require(path.join(EXT_SRC, "picker.js"));
const monitorMod = require(path.join(EXT_SRC, "monitor.js"));

test("3-stage pairing flow: plain .herman v2 -> consent -> redeem -> multi-env resolution", async () => {
  const plainFile = JSON.stringify({
    format: "herman-annotate",
    version: "2",
    encrypted: false,
    endpointUrl: "https://annotate.clinic.test",
    invite: "ha_inv_plain_test_12345",
    hint: {
      siteName: "Nordic Clinic",
      expiresAt: "2026-12-15T12:00:00Z",
      environments: [
        { id: "staging", label: "Staging", kind: "staging", origin: "https://staging.clinic.test", editPolicy: "allow" },
        { id: "live", label: "Live", kind: "live", origin: "https://clinic.test", editPolicy: "confirm" },
      ],
    },
  });

  const parsed = pairMod.parsePairingFile(plainFile);
  assert.equal(parsed.encrypted, false);
  assert.equal(parsed.endpointUrl, "https://annotate.clinic.test");
  assert.equal(parsed.hint.siteName, "Nordic Clinic");
  assert.equal(parsed.hint.environments.length, 2);

  // Mock fetch for redeemInvite (step 3: "Connect to Hermes server?")
  let seenUrl = "";
  let seenInvite = "";
  const mockFetch = async (url, init) => {
    seenUrl = url;
    seenInvite = JSON.parse(init.body).invite;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        deviceId: "dev_abc",
        siteId: "site_clinic",
        siteName: "Nordic Clinic",
        deviceCredential: "ha_dev_secret_xyz",
        allowedOrigins: ["https://staging.clinic.test", "https://clinic.test"],
        environments: parsed.hint.environments,
      }),
    };
  };

  const paired = await pairMod.redeemInvite(parsed.endpointUrl, parsed.invite, { deviceName: "Test Chrome" }, mockFetch);
  assert.equal(seenUrl, "https://annotate.clinic.test/v1/pair");
  assert.equal(seenInvite, "ha_inv_plain_test_12345");
  assert.equal(paired.siteId, "site_clinic");

  // Save in multi-site connections store and resolve Staging vs Live
  let map = connsMod.upsert({}, {
    endpointUrl: parsed.endpointUrl,
    siteId: paired.siteId,
    deviceId: paired.deviceId,
    origin: paired.origin,
    allowedOrigins: paired.allowedOrigins,
    environments: paired.environments,
    displayName: paired.displayName,
    deviceCredential: paired.deviceCredential,
  });

  const stg = connsMod.resolveForOrigin(map, {}, "https://staging.clinic.test");
  assert.equal(stg.ambiguous, false);
  assert.equal(stg.environment.kind, "staging");
  assert.equal(stg.environment.editPolicy, "allow");

  const live = connsMod.resolveForOrigin(map, {}, "https://clinic.test");
  assert.equal(live.ambiguous, false);
  assert.equal(live.environment.kind, "live");
  assert.equal(live.environment.editPolicy, "confirm");

  const other = connsMod.resolveForOrigin(map, {}, "https://other.example.com");
  assert.equal(other.connection, null);
});

test("3-stage pairing flow: encrypted .herman v2 handles lowercase/spaces passcode and rejects wrong passcode", async () => {
  const pyOut = execFileSync(
    "python3",
    [
      "-c",
      `
import json, sys
sys.path.insert(0, ${JSON.stringify(REPO_ROOT)})
from core.pairing import build_plain_herman_payload, encrypt_herman_payload, serialize_herman_file
plain = build_plain_herman_payload(
    endpoint_url="https://annotate.clinic.test",
    invite_token="ha_inv_enc_xyz",
    site_name="Encrypted Clinic",
    environments=[{"id": "staging", "label": "Staging", "kind": "staging", "origin": "https://staging.clinic.test", "editPolicy": "allow"}],
    expires_at="2026-12-15T12:00:00Z",
)
env, code = encrypt_herman_payload(plain)
print(json.dumps({"fileContent": serialize_herman_file(env), "passcode": code}))
      `,
    ],
    { encoding: "utf8" }
  );
  const { fileContent, passcode } = JSON.parse(pyOut);
  const parsedEnc = pairMod.parsePairingFile(fileContent);
  assert.equal(parsedEnc.encrypted, true);

  await assert.rejects(
    () => pairMod.decryptPairingFile(parsedEnc, "WRONG-CODE-0000", cryptoMod),
    (err) => err.code === "wrong_passcode"
  );

  // Lowercase + spaces should normalize and decrypt cleanly
  const relaxedCode = "  " + passcode.toLowerCase().replace(/-/g, " ") + "  ";
  const decrypted = await pairMod.decryptPairingFile(parsedEnc, relaxedCode, cryptoMod);
  assert.equal(decrypted.encrypted, false);
  assert.equal(decrypted.invite, "ha_inv_enc_xyz");
  assert.equal(decrypted.endpointUrl, "https://annotate.clinic.test");
});

test("multi-site ambiguity resolution and safe single-site removal", () => {
  let map = {};
  map = connsMod.upsert(map, {
    endpointUrl: "https://hermes-1.test",
    siteId: "site_1",
    deviceId: "dev_1",
    allowedOrigins: ["https://shared.example.test", "https://only-one.example.test"],
    environments: [
      { id: "e1", label: "Staging", kind: "staging", origin: "https://shared.example.test", editPolicy: "allow" },
      { id: "e2", label: "Live", kind: "live", origin: "https://only-one.example.test", editPolicy: "confirm" },
    ],
    displayName: "Site One",
    deviceCredential: "ha_dev_1",
  });
  map = connsMod.upsert(map, {
    endpointUrl: "https://hermes-2.test",
    siteId: "site_2",
    deviceId: "dev_2",
    allowedOrigins: ["https://shared.example.test"],
    environments: [
      { id: "e3", label: "Staging", kind: "staging", origin: "https://shared.example.test", editPolicy: "allow" },
    ],
    displayName: "Site Two",
    deviceCredential: "ha_dev_2",
  });

  // Shared origin is ambiguous until user chooses one
  const amb = connsMod.resolveForOrigin(map, {}, "https://shared.example.test");
  assert.equal(amb.ambiguous, true);
  assert.equal(amb.connection, null);

  const ids = Object.keys(map);
  const active = connsMod.setActive({}, "https://shared.example.test", ids[1]);
  const chosen = connsMod.resolveForOrigin(map, active, "https://shared.example.test");
  assert.equal(chosen.ambiguous, false);
  assert.equal(chosen.connection.connectionId, ids[1]);

  // Removing site 2 clears ambiguity and keeps site 1 intact
  const after = connsMod.without(map, active, ids[1]);
  assert.equal(Object.keys(after.connections).length, 1);
  const resolved = connsMod.resolveForOrigin(after.connections, after.activeByOrigin, "https://shared.example.test");
  assert.equal(resolved.ambiguous, false);
  assert.equal(resolved.connection.siteId, "site_1");
});

test("picker elementTypeOf and default attachment role (img -> publish, text/heading -> reference)", () => {
  const fakeEl = (tag, role) => ({ tagName: tag.toUpperCase(), getAttribute: (k) => (k === "role" ? role || null : null) });
  assert.equal(attMod.defaultRoleFor(pickerMod.elementTypeOf(fakeEl("img"))), "publish");
  assert.equal(attMod.defaultRoleFor(pickerMod.elementTypeOf(fakeEl("picture"))), "publish");
  assert.equal(attMod.defaultRoleFor(pickerMod.elementTypeOf(fakeEl("svg"))), "publish");
  assert.equal(attMod.defaultRoleFor(pickerMod.elementTypeOf(fakeEl("h1"))), "reference");
  assert.equal(attMod.defaultRoleFor(pickerMod.elementTypeOf(fakeEl("p"))), "reference");
  assert.equal(attMod.defaultRoleFor(pickerMod.elementTypeOf(fakeEl("button"))), "reference");
});

test("monitor.pollOnce handles 401 revocation and offline transient errors cleanly", async () => {
  const res401 = await monitorMod.pollOnce(
    async () => ({ status: 401, ok: false, json: async () => ({ error: { code: "device_revoked" } }) }),
    "https://annotate.clinic.test",
    { Authorization: "Bearer dead" },
    "job_1"
  );
  assert.equal(res401.transient, false);
  assert.equal(res401.status, "error");
  assert.equal(res401.payload.error.code, "unauthorized");

  const resOffline = await monitorMod.pollOnce(
    async () => { throw new Error("ECONNREFUSED"); },
    "https://annotate.clinic.test",
    { Authorization: "Bearer live" },
    "job_1"
  );
  assert.equal(resOffline.transient, true);
  assert.equal(resOffline.code, "relay_unreachable");
});

test("security & UX static audit: zero innerHTML in extension UI, Escape onCancel, Enter decrypt, rollback on submit failure", () => {
  for (const fname of ["popup.js", "panel.js", "picker.js", "markers.js", "content.js", "background.js"]) {
    const src = fs.readFileSync(path.join(EXT_SRC, fname), "utf8");
    assert.equal(/\.innerHTML\s*=/.test(src), false, `${fname} must never assign innerHTML`);
  }
  assert.match(fs.readFileSync(path.join(EXT_SRC, "picker.js"), "utf8"), /opts\.onCancel/);
  assert.match(fs.readFileSync(path.join(EXT_SRC, "popup.js"), "utf8"), /passcode-input.*keydown/s);
  assert.match(fs.readFileSync(path.join(EXT_SRC, "content.js"), "utf8"), /prevAnnotations/);
});

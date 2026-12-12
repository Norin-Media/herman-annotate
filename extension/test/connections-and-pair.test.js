"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");

const pair = require("../src/pair.js");
const conns = require("../src/connections.js");
const monitor = require("../src/monitor.js");

test("pair enforces https for remote servers and allows localhost http for local dev", () => {
  assert.equal(pair.normalizeEndpointUrl("https://annotate.example.com/"), "https://annotate.example.com");
  assert.equal(pair.normalizeEndpointUrl("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
  assert.equal(pair.normalizeEndpointUrl("http://localhost:8787"), "http://localhost:8787");

  assert.throws(() => pair.normalizeEndpointUrl("http://203.0.113.10:8787"), (e) => e.code === "insecure_endpoint");
  assert.throws(() => pair.normalizeEndpointUrl("http://remote.example.com"), (e) => e.code === "insecure_endpoint");
  assert.throws(() => pair.normalizeEndpointUrl("https://user:pass@annotate.example.com"), (e) => e.code === "invalid_endpoint_url");
});

test("pair parses .herman v2 plain and legacy v1 formats", () => {
  const v2 = pair.parsePairingFile(JSON.stringify({
    format: "herman-annotate",
    version: "2",
    encrypted: false,
    endpointUrl: "https://annotate.example.com",
    invite: "ha_inv_123",
    hint: { siteName: "Demo" },
  }));
  assert.equal(v2.encrypted, false);
  assert.equal(v2.endpointUrl, "https://annotate.example.com");

  const v1 = pair.parsePairingFile(JSON.stringify({
    format: "agent-herman-site",
    version: "1",
    relayUrl: "https://relay.example.com",
    invite: "ah_old_123",
  }));
  assert.equal(v1.endpointUrl, "https://relay.example.com");
});

test("connections resolves multi-environment Staging & Live origins cleanly", () => {
  let map = {};
  map = conns.upsert(map, {
    endpointUrl: "https://annotate.example.com",
    siteId: "site_clinic",
    deviceId: "dev_1",
    displayName: "Café Nord",
    deviceCredential: "ha_dev_secret",
    allowedOrigins: ["https://staging.example.com", "https://www.example.com"],
    environments: [
      { id: "e1", label: "Staging", kind: "staging", origin: "https://staging.example.com", editPolicy: "allow" },
      { id: "e2", label: "Live", kind: "live", origin: "https://www.example.com", editPolicy: "confirm" },
    ],
  });

  const staging = conns.resolveForOrigin(map, {}, "https://staging.example.com");
  assert.equal(staging.connection.siteId, "site_clinic");
  assert.equal(staging.environment.kind, "staging");
  assert.equal(staging.environment.editPolicy, "allow");

  const live = conns.resolveForOrigin(map, {}, "https://www.example.com");
  assert.equal(live.connection.siteId, "site_clinic");
  assert.equal(live.environment.kind, "live");
  assert.equal(live.environment.editPolicy, "confirm");

  const other = conns.resolveForOrigin(map, {}, "https://unrelated.example.com");
  assert.equal(other.connection, null);
});

test("monitor.pollOnce supports both raw Result and wrapped { payload } responses", async () => {
  const rawFetch = async () => ({
    status: 200,
    json: async () => ({ jobId: "j1", status: "done", summary: "OK" }),
  });
  const r1 = await monitor.pollOnce(rawFetch, "https://annotate.example.com", {}, "j1");
  assert.equal(r1.transient, false);
  assert.equal(r1.status, "done");
  assert.equal(r1.payload.summary, "OK");

  const wrappedFetch = async () => ({
    status: 200,
    json: async () => ({ payload: { jobId: "j2", status: "working", activity: { kind: "using_tools" } } }),
  });
  const r2 = await monitor.pollOnce(wrappedFetch, "https://annotate.example.com", {}, "j2");
  assert.equal(r2.status, "working");
  assert.equal(r2.payload.activity.kind, "using_tools");
});

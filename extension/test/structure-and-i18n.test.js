"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const i18n = require("../src/i18n.js");
const EXT_DIR = path.resolve(__dirname, "..");

test("manifest.json is universal (zero hardcoded customer origins or LAN IPs)", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "Herman Annotate");
  assert.equal(manifest.host_permissions, undefined);
  assert.ok(Array.isArray(manifest.optional_host_permissions));
  assert.ok(manifest.optional_host_permissions.includes("https://*/*"));
  assert.ok(!JSON.stringify(manifest).includes("192.168."));
});

test("popup.html has unique IDs and panel.js uses Shadow DOM isolation", () => {
  const html = fs.readFileSync(path.join(EXT_DIR, "src", "popup.html"), "utf8");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, new Set(ids).size, "Duplicate IDs found in popup.html");

  const panel = fs.readFileSync(path.join(EXT_DIR, "src", "panel.js"), "utf8");
  assert.ok(panel.includes("attachShadow"), "Panel must isolate styles with Shadow DOM");

  const content = fs.readFileSync(path.join(EXT_DIR, "src", "content.js"), "utf8");
  assert.ok(!content.includes("__joomlaInjected"), "Legacy Joomla marker must be removed");
});

test("i18n en and sv dictionaries have identical key coverage", () => {
  const enKeys = Object.keys(i18n.STRINGS.en).sort();
  const svKeys = Object.keys(i18n.STRINGS.sv).sort();
  assert.deepEqual(svKeys, enKeys);
});

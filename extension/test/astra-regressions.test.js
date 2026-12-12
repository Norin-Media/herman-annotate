const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const EXT_SRC = path.resolve(__dirname, "../src");
const EXT_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(__dirname, "../..");

const queueMod = require(path.join(EXT_SRC, "queue.js"));
const monitorMod = require(path.join(EXT_SRC, "monitor.js"));
const pickerMod = require(path.join(EXT_SRC, "picker.js"));

test("Finding #4: popup.css hides [hidden] elements with !important and popup.js clears passcode", () => {
  const css = fs.readFileSync(path.join(EXT_SRC, "popup.css"), "utf8");
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);

  const popupJs = fs.readFileSync(path.join(EXT_SRC, "popup.js"), "utf8");
  const clearMatches = popupJs.match(/\$\("passcode-input"\)\.value\s*=\s*""/g) || [];
  assert.ok(clearMatches.length >= 4, `Expected passcode-input to be cleared on open, decrypt, and cancel (found ${clearMatches.length})`);
});

test("Finding #3: queue.applyResults keeps unreported items processing while inProgress and marks unknown when terminal", () => {
  const initial = queueMod.markProcessing([
    { annotationId: "a1", instruction: "One", target: { url: "https://s.test/" } },
    { annotationId: "a2", instruction: "Two", target: { url: "https://s.test/" } },
  ]);

  const mid = queueMod.applyResults(
    initial,
    [{ annotationId: "a1", status: "done", summary: "Done 1", verification: { status: "passed" } }],
    { inProgress: true }
  );
  assert.equal(mid[0].result.status, "done");
  assert.equal(mid[1].result.status, "processing");

  const final = queueMod.applyResults(mid, [
    { annotationId: "a1", status: "done", summary: "Done 1", verification: { status: "passed" } },
    { annotationId: "a2", status: "unknown", summary: "Not reported by agent." },
  ]);
  assert.equal(final[0].result.status, "done");
  assert.equal(final[1].result.status, "unknown");
  assert.equal(final[1].result.summary, "Not reported by agent.");
});

test("Finding #7: monitor.pollOnce handles 404, 429 Retry-After, 503, and invalid JSON cleanly", async () => {
  const r404 = await monitorMod.pollOnce(
    async () => ({ status: 404, ok: false, headers: new Headers(), json: async () => ({ error: { code: "job_not_found" } }) }),
    "https://h.test",
    {},
    "job_missing"
  );
  assert.equal(r404.transient, false);
  assert.equal(r404.status, "error");
  assert.equal(r404.payload.error.code, "job_not_found");

  const r429 = await monitorMod.pollOnce(
    async () => ({ status: 429, ok: false, headers: new Headers({ "Retry-After": "12" }), json: async () => ({}) }),
    "https://h.test",
    {},
    "job_rl"
  );
  assert.equal(r429.transient, true);
  assert.equal(r429.retryAfterMs, 12000);

  const r503 = await monitorMod.pollOnce(
    async () => ({ status: 503, ok: false, headers: new Headers(), json: async () => ({}) }),
    "https://h.test",
    {},
    "job_503"
  );
  assert.equal(r503.transient, true);
  assert.equal(r503.code, "server_unavailable");

  const rBadJson = await monitorMod.pollOnce(
    async () => ({ status: 200, ok: true, headers: new Headers(), json: async () => { throw new Error("bad json"); } }),
    "https://h.test",
    {},
    "job_badjson"
  );
  assert.equal(rBadJson.transient, true);
  assert.equal(rBadJson.code, "invalid_json");

  const rEmptyStatus = await monitorMod.pollOnce(
    async () => ({ status: 200, ok: true, headers: new Headers(), json: async () => ({}) }),
    "https://h.test",
    {},
    "job_nostatus"
  );
  assert.equal(rEmptyStatus.transient, true);
  assert.equal(rEmptyStatus.code, "invalid_response");
});

test("Finding #8: picker sanitizes form values, hidden/password inputs, scripts, and sensitive URL query params", () => {
  const cleanUrl = pickerMod.sanitizeUrl(
    "https://user:pass@clinic.test/book?token=SECRET_TOK&lang=sv&session_id=SESS_42&auth=BEARER"
  );
  assert.ok(!cleanUrl.includes("SECRET_TOK"));
  assert.ok(!cleanUrl.includes("SESS_42"));
  assert.ok(!cleanUrl.includes("BEARER"));
  assert.ok(!cleanUrl.includes("user:pass"));
  assert.ok(cleanUrl.includes("lang=sv"));

  const rawHtml =
    '<form><input type="hidden" name="csrf" value="CSRF_SECRET_999"><input type="password" value="MY_PW">' +
    '<input type="text" name="email" value="patient@example.com"><textarea>Private medical note</textarea>' +
    "<script>window.token='LEAK'</script><button>Book</button></form>";
  const scrubbed = pickerMod.sanitizeHtmlString(rawHtml, 2000);
  assert.ok(!scrubbed.includes("CSRF_SECRET_999"));
  assert.ok(!scrubbed.includes("MY_PW"));
  assert.ok(!scrubbed.includes("patient@example.com"));
  assert.ok(!scrubbed.includes("Private medical note"));
  assert.ok(!scrubbed.includes("LEAK"));
  assert.ok(scrubbed.includes("<button>Book</button>"));
});

test("Findings #2, #5, #6, #7, #9 + Norin logo & Agent Herman About footer wired cleanly", () => {
  const bg = fs.readFileSync(path.join(EXT_SRC, "background.js"), "utf8");
  assert.match(bg, /PENDING_SUBMITS_KEY/);
  assert.match(bg, /dismissMonitoring/);
  assert.match(bg, /if \(Array\.isArray\(body\.environments\)\)/);

  const content = fs.readFileSync(path.join(EXT_SRC, "content.js"), "utf8");
  assert.match(content, /pendingDrops/);
  assert.match(content, /dropUnreferencedAttachments/);
  assert.match(content, /onDismissMonitoring/);

  const ps1 = fs.readFileSync(path.join(REPO_ROOT, "scripts/install-windows.ps1"), "utf8");
  assert.match(ps1, /hermes-agent\\\.venv\\Scripts\\python\.exe/);
  assert.match(ps1, /hermes-agent\\venv\\Scripts\\python\.exe/);
  assert.match(ps1, /LASTEXITCODE/);

  const popupHtml = fs.readFileSync(path.join(EXT_SRC, "popup.html"), "utf8");
  assert.match(popupHtml, /\.\.\/icons\/norin-logo\.png/);
  assert.match(popupHtml, /https:\/\/norin\.media\//);
  assert.match(popupHtml, /https:\/\/agent-herman\.se\//);
  assert.ok(fs.existsSync(path.join(EXT_ROOT, "icons/norin-logo.png")));
});

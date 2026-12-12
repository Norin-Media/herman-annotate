// Herman Annotate Extension — MV3 Service Worker.
// Sole owner of network access, device credentials, IndexedDB attachments,
// dynamic content script registration, serialized session writes, and job monitoring.
importScripts(
  "i18n.js",
  "lib.js",
  "crypto.js",
  "pair.js",
  "connections.js",
  "icons.js",
  "monitor.js",
  "session.js",
  "session-writer.js",
  "attachments.js",
  "files.js"
);

const lib = globalThis.Herman;
const pairMod = globalThis.HermanPair;
const connsMod = globalThis.HermanConnections;
const iconsMod = globalThis.HermanIcons;
const monitorMod = globalThis.HermanMonitor;
const sessionMod = globalThis.HermanSession;
const filesMod = globalThis.HermanFiles;

const JOBS_KEY = "ha.jobs";
const PENDING_SUBMITS_KEY = "ha.pendingSubmits";
const PREFS_KEY = "ha.prefs";
const CONTENT_SCRIPT_ID = "herman-annotate-cs";
const MONITOR_ALARM = "herman-annotate-monitor";

const CONTENT_SCRIPT_FILES = [
  "src/i18n.js",
  "src/lib.js",
  "src/queue.js",
  "src/session.js",
  "src/attachments.js",
  "src/picker.js",
  "src/markers.js",
  "src/panel.js",
  "src/content.js",
];

const CONTENT_CSS_FILES = ["src/page.css"];

const sessionWriter = globalThis.HermanSessionWriter.createWriter({
  session: sessionMod,
  read: async function (key) {
    const data = await chrome.storage.local.get(key);
    return data && data[key];
  },
  write: async function (key, session) {
    await chrome.storage.local.set({ [key]: session });
  },
});

// ── Toolbar icon management ──────────────────────────────────────────────────

let iconDataPromise = null;
function getIconData() {
  if (!iconDataPromise) {
    iconDataPromise = Promise.all([iconsMod.loadGrey(), iconsMod.loadActive()])
      .then(function (res) { return { grey: res[0], active: res[1] }; })
      .catch(function () { return null; });
  }
  return iconDataPromise;
}

async function setTabIcon(tabId, active) {
  const data = await getIconData();
  if (data) {
    try {
      await chrome.action.setIcon({ tabId: tabId, imageData: active ? data.active : data.grey });
      return;
    } catch (_) {}
  }
  try {
    await chrome.action.setIcon({
      tabId: tabId,
      path: active
        ? { 16: "icons/icon16-active.png", 32: "icons/icon32-active.png", 48: "icons/icon48-active.png", 128: "icons/icon128-active.png" }
        : { 16: "icons/icon16.png", 32: "icons/icon32.png", 48: "icons/icon48.png", 128: "icons/icon128.png" },
    });
  } catch (_) {}
}

function setBadge(status) {
  const text = monitorMod.badgeFor(status);
  chrome.action.setBadgeText({ text: text }).catch(function () {});
  if (text) chrome.action.setBadgeBackgroundColor({ color: status === "error" ? "#dc2626" : "#16a34a" }).catch(function () {});
  chrome.action.setTitle({ title: monitorMod.titleFor(status) }).catch(function () {});
}

// ── Connections storage ──────────────────────────────────────────────────────

async function loadConnectionsState() {
  const data = await chrome.storage.local.get([
    connsMod.STORE_KEY,
    connsMod.ACTIVE_KEY,
    connsMod.REMOVED_KEY,
    connsMod.LEGACY_SITE_KEY,
  ]);
  let connections = connsMod.normalizeMap(data[connsMod.STORE_KEY]);
  if (Object.keys(connections).length === 0 && data[connsMod.LEGACY_SITE_KEY]) {
    const legacy = connsMod.normalizeConnection(data[connsMod.LEGACY_SITE_KEY]);
    if (legacy) {
      connections = connsMod.upsert(connections, legacy);
      await chrome.storage.local.set({ [connsMod.STORE_KEY]: connections });
    }
  }
  const activeByOrigin = data[connsMod.ACTIVE_KEY] && typeof data[connsMod.ACTIVE_KEY] === "object"
    ? data[connsMod.ACTIVE_KEY]
    : {};
  return { connections: connections, activeByOrigin: activeByOrigin };
}

async function saveConnectionsState(connections, activeByOrigin) {
  await chrome.storage.local.set({
    [connsMod.STORE_KEY]: connections,
    [connsMod.ACTIVE_KEY]: activeByOrigin,
  });
}

// ── Dynamic content script registration ──────────────────────────────────────

async function syncContentScripts() {
  const state = await loadConnectionsState();
  const origins = connsMod.allOrigins(state.connections);
  const granted = [];
  for (const origin of origins) {
    try {
      const has = await chrome.permissions.contains({ origins: [origin + "/*"] });
      if (has) granted.push(origin + "/*");
    } catch (_) {}
  }

  try {
    await chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
  } catch (_) {}

  if (granted.length > 0) {
    try {
      await chrome.scripting.registerContentScripts([
        {
          id: CONTENT_SCRIPT_ID,
          matches: granted,
          js: CONTENT_SCRIPT_FILES,
          css: CONTENT_CSS_FILES,
          runAt: "document_idle",
        },
      ]);
    } catch (_) {}
  }
}

async function injectIntoTab(tabId) {
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tabId }, files: CONTENT_CSS_FILES });
  } catch (_) {}
  await chrome.scripting.executeScript({ target: { tabId: tabId }, files: CONTENT_SCRIPT_FILES });
}

// ── Hermes server HTTP calls ─────────────────────────────────────────────────

async function pingConnection(conn) {
  const base = String(conn.endpointUrl || conn.relayUrl || "").replace(/\/+$/, "");
  const headers = { Authorization: "Bearer " + conn.deviceCredential };
  try {
    const resp = await fetch(base + "/v1/ping", { headers: headers });
    const body = await resp.json().catch(function () { return {}; });
    if (!resp.ok) {
      const err = (body && body.error) || {};
      return { ok: false, error: { code: err.code || (resp.status === 401 ? "invalid_credential" : "relay_error"), message: err.message || "Error" } };
    }
    // Sync updated environments from Hermes UI automatically (including when empty [])
    if (Array.isArray(body.environments)) {
      const state = await loadConnectionsState();
      const existing = state.connections[conn.connectionId];
      if (existing) {
        const nextOrigins = Array.isArray(body.allowedOrigins)
          ? body.allowedOrigins
          : body.environments.map(function (e) { return e.origin; }).filter(Boolean);
        const updated = connsMod.upsert(state.connections, Object.assign({}, existing, {
          displayName: body.siteName || existing.displayName,
          origin: nextOrigins[0] || "",
          allowedOrigins: nextOrigins,
          environments: body.environments,
        }));
        await saveConnectionsState(updated, state.activeByOrigin);
        await syncContentScripts();
      }
    }
    return { ok: true, data: body };
  } catch (_) {
    return { ok: false, error: { code: "relay_unreachable", message: "Server unreachable" } };
  }
}

async function uploadAttachment(conn, item) {
  const blob = await filesMod.getBlob(item.localId);
  if (!blob) throw new Error("Local attachment file missing — please re-attach the image.");
  const sha = await filesMod.sha256Hex(blob);
  const base = String(conn.endpointUrl || conn.relayUrl || "").replace(/\/+$/, "");
  const form = new FormData();
  form.append("file", blob, item.name || "image");
  const resp = await fetch(base + "/v1/attachments", {
    method: "POST",
    headers: { Authorization: "Bearer " + conn.deviceCredential },
    body: form,
  });
  const body = await resp.json().catch(function () { return {}; });
  if (!resp.ok) {
    const err = (body && body.error) || {};
    throw new Error(err.message || "Attachment upload failed (HTTP " + resp.status + ").");
  }
  return Object.assign({}, body, { sha256: body.sha256 || sha });
}

async function deleteAttachmentRemote(conn, attachmentId) {
  const base = String(conn.endpointUrl || conn.relayUrl || "").replace(/\/+$/, "");
  const resp = await fetch(base + "/v1/attachments/" + encodeURIComponent(attachmentId), {
    method: "DELETE",
    headers: { Authorization: "Bearer " + conn.deviceCredential },
  });
  return resp.ok || resp.status === 404;
}

// ── Persistent job monitoring (MV3-safe) ─────────────────────────────────────

const inFlight = new Set();
const dismissedJobs = new Set();

async function getPendingSubmits() {
  const data = await chrome.storage.local.get(PENDING_SUBMITS_KEY);
  return (data && data[PENDING_SUBMITS_KEY]) || {};
}

async function savePendingSubmit(key, entry) {
  const map = await getPendingSubmits();
  if (entry) map[key] = entry;
  else delete map[key];
  await chrome.storage.local.set({ [PENDING_SUBMITS_KEY]: map });
}

function submitFingerprint(msg) {
  return JSON.stringify({
    connectionId: msg.connectionId || "",
    sessionDescription: String(msg.sessionDescription || "").trim(),
    annotations: (msg.annotations || []).map(function (a) {
      return {
        annotationId: a.annotationId,
        instruction: a.instruction,
        url: a.target && a.target.url,
        selector: a.target && a.target.selector,
        attachments: (a.attachments || []).map(function (img) {
          return { localId: img.localId, role: img.role === "reference" ? "reference" : "publish" };
        }),
      };
    }),
  });
}

async function getJobs() {
  const data = await chrome.storage.local.get(JOBS_KEY);
  return (data && data[JOBS_KEY]) || {};
}

async function saveJobs(jobs) {
  await chrome.storage.local.set({ [JOBS_KEY]: jobs });
}

async function upsertJob(job) {
  const jobs = await getJobs();
  jobs[job.jobId] = Object.assign({}, jobs[job.jobId], job);
  await saveJobs(jobs);
}

async function removeJob(jobId) {
  const jobs = await getJobs();
  if (jobs[jobId]) {
    delete jobs[jobId];
    await saveJobs(jobs);
  }
  const remaining = await getJobs();
  if (Object.keys(remaining).length === 0) {
    await chrome.alarms.clear(MONITOR_ALARM).catch(function () {});
  }
}

async function ensureMonitorAlarm() {
  const existing = await chrome.alarms.get(MONITOR_ALARM);
  if (!existing) chrome.alarms.create(MONITOR_ALARM, { periodInMinutes: 1 });
}

function notifyTab(tabId, msg) {
  if (typeof tabId === "number") {
    chrome.tabs.sendMessage(tabId, msg).catch(function () {});
  }
}

async function persistJobOutcomeToSession(ctx, payload) {
  if (!ctx.sessionKey) return;
  try {
    const data = await chrome.storage.local.get(ctx.sessionKey);
    const cur = data && data[ctx.sessionKey];
    if (!cur) return;
    const terminal = monitorMod.isTerminal(payload.status);
    const nextAnns = Array.isArray(payload.annotationResults)
      ? cur.annotations.map(function (a) {
          const found = payload.annotationResults.find(function (r) { return r.annotationId === a.annotationId; });
          if (!found) {
            return terminal ? Object.assign({}, a, { result: { status: "unknown" } }) : a;
          }
          if (found.status === "done") {
            return Object.assign({}, a, {
              result: { status: "done", summary: found.summary, verification: found.verification },
            });
          }
          if (found.status === "unknown") {
            return Object.assign({}, a, {
              result: { status: "unknown", summary: found.summary || "" },
            });
          }
          return Object.assign({}, a, {
            result: { status: "error", error: found.error },
          });
        })
      : cur.annotations;
    const nextJob = Object.assign({}, cur.job || { jobId: ctx.jobId }, {
      status: payload.status || cur.job?.status || "working",
      summary: payload.summary || cur.job?.summary || "",
      lastChecked: Date.now(),
      finishedAt: terminal ? Date.now() : undefined,
    });
    const updated = Object.assign({}, cur, {
      annotations: nextAnns,
      job: nextJob,
      updatedAt: new Date().toISOString(),
    });
    await sessionWriter.submit(ctx.sessionKey, updated);
  } catch (_) {}
}

async function monitorJob(ctx) {
  if (inFlight.has(ctx.jobId)) return;
  dismissedJobs.delete(ctx.jobId);
  inFlight.add(ctx.jobId);
  await ensureMonitorAlarm();
  try {
    const authHeaders = { Authorization: "Bearer " + ctx.credential };
    let consecutiveTransient = 0;
    while (!dismissedJobs.has(ctx.jobId)) {
      const res = await monitorMod.pollOnce(fetch, ctx.endpointUrl, authHeaders, ctx.jobId);
      if (dismissedJobs.has(ctx.jobId)) return;
      if (res.transient) {
        consecutiveTransient++;
        setBadge("paused");
        notifyTab(ctx.tabId, { type: "haJobStatus", jobId: ctx.jobId, status: "paused", payload: {} });
        if (consecutiveTransient >= 12) return; // chrome.alarms will resume
        const expDelay = Math.min(30000, 2500 * Math.pow(2, Math.min(4, consecutiveTransient - 1)));
        const waitMs = Math.max(expDelay, res.retryAfterMs || 0);
        await new Promise(function (r) { setTimeout(r, waitMs); });
        continue;
      }
      consecutiveTransient = 0;
      const status = res.status || "working";
      setBadge(status);
      await upsertJob({ jobId: ctx.jobId, status: status, lastChecked: Date.now() });
      await persistJobOutcomeToSession(ctx, res.payload);
      notifyTab(ctx.tabId, { type: "haJobStatus", jobId: ctx.jobId, status: status, payload: res.payload });
      if (monitorMod.isTerminal(status)) {
        await removeJob(ctx.jobId);
        return;
      }
      await new Promise(function (r) { setTimeout(r, monitorMod.POLL_INTERVAL_MS); });
    }
  } finally {
    inFlight.delete(ctx.jobId);
  }
}

async function resumeAllJobs() {
  const jobs = await getJobs();
  for (const id of Object.keys(jobs)) {
    const j = jobs[id];
    if (j && !monitorMod.isTerminal(j.status) && j.endpointUrl && j.credential) {
      monitorJob(j);
    }
  }
}

chrome.alarms.onAlarm.addListener(function (alarm) {
  if (alarm && alarm.name === MONITOR_ALARM) resumeAllJobs();
});
chrome.runtime.onStartup.addListener(function () {
  syncContentScripts();
  resumeAllJobs();
});
chrome.runtime.onInstalled.addListener(function () {
  syncContentScripts();
  resumeAllJobs();
});

// ── Message router ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg !== "object") return false;

  if (msg.type === "haActive" && sender.tab && typeof sender.tab.id === "number") {
    setTabIcon(sender.tab.id, true);
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "getPageContext") {
    (async function () {
      const origin = msg.origin || (sender.tab && sender.tab.url ? new URL(sender.tab.url).origin : "");
      const state = await loadConnectionsState();
      const resolved = connsMod.resolveForOrigin(state.connections, state.activeByOrigin, origin);
      const prefsData = await chrome.storage.local.get(PREFS_KEY);
      const prefs = (prefsData && prefsData[PREFS_KEY]) || { diagnostics: false, language: "auto" };
      sendResponse({
        ok: true,
        origin: origin,
        connection: resolved.connection
          ? {
              connectionId: resolved.connection.connectionId,
              siteId: resolved.connection.siteId,
              deviceId: resolved.connection.deviceId,
              displayName: resolved.connection.displayName,
              endpointUrl: resolved.connection.endpointUrl,
              allowedOrigins: resolved.connection.allowedOrigins,
              environments: resolved.connection.environments,
            }
          : null,
        environment: resolved.environment,
        ambiguous: resolved.ambiguous,
        prefs: prefs,
      });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  if (msg.type === "listConnections") {
    (async function () {
      const state = await loadConnectionsState();
      const list = Object.keys(state.connections).map(function (id) {
        const c = state.connections[id];
        return {
          connectionId: c.connectionId,
          siteId: c.siteId,
          deviceId: c.deviceId,
          displayName: c.displayName,
          endpointUrl: c.endpointUrl,
          origin: c.origin,
          allowedOrigins: c.allowedOrigins,
          environments: c.environments,
        };
      });
      sendResponse({ ok: true, connections: list, activeByOrigin: state.activeByOrigin });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  if (msg.type === "probeConnection") {
    (async function () {
      const state = await loadConnectionsState();
      const conn = state.connections[msg.connectionId];
      if (!conn) return sendResponse({ ok: false, error: { code: "not_found" } });
      const res = await pingConnection(conn);
      sendResponse(res);
    })().catch(function (err) {
      sendResponse({ ok: false, error: { code: "relay_unreachable", message: err.message } });
    });
    return true;
  }

  if (msg.type === "pairWithInvite") {
    (async function () {
      const paired = await pairMod.redeemInvite(msg.endpointUrl, msg.invite, {
        deviceName: msg.deviceName || "Chrome Browser",
      });
      const state = await loadConnectionsState();
      const nextConns = connsMod.upsert(state.connections, {
        endpointUrl: msg.endpointUrl,
        siteId: paired.siteId,
        deviceId: paired.deviceId,
        origin: paired.origin,
        allowedOrigins: paired.allowedOrigins,
        environments: paired.environments,
        displayName: paired.displayName,
        deviceCredential: paired.deviceCredential,
        createdAt: new Date().toISOString(),
      });
      await saveConnectionsState(nextConns, state.activeByOrigin);
      await syncContentScripts();
      sendResponse({ ok: true, paired: { siteId: paired.siteId, displayName: paired.displayName, allowedOrigins: paired.allowedOrigins, environments: paired.environments } });
    })().catch(function (err) {
      sendResponse({ ok: false, code: err.code || "pair_failed", error: err.message });
    });
    return true;
  }

  if (msg.type === "disconnectConnection") {
    (async function () {
      const state = await loadConnectionsState();
      const next = connsMod.without(state.connections, state.activeByOrigin, msg.connectionId);
      await saveConnectionsState(next.connections, next.activeByOrigin);
      await syncContentScripts();
      sendResponse({ ok: true });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  if (msg.type === "setActiveConnection") {
    (async function () {
      const state = await loadConnectionsState();
      const nextActive = connsMod.setActive(state.activeByOrigin, msg.origin, msg.connectionId);
      await saveConnectionsState(state.connections, nextActive);
      sendResponse({ ok: true });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  if (msg.type === "activateTab") {
    (async function () {
      await syncContentScripts();
      await injectIntoTab(msg.tabId);
      setTabIcon(msg.tabId, true);
      chrome.tabs.sendMessage(msg.tabId, { type: "haToggle", forceOpen: true }).catch(function () {});
      sendResponse({ ok: true });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  if (msg.type === "writeSession") {
    sessionWriter
      .submit(msg.key, msg.session)
      .then(function (res) { sendResponse({ ok: true, session: res.session, write: res.write, reason: res.reason }); })
      .catch(function (err) { sendResponse({ ok: false, error: err.message }); });
    return true;
  }

  if (msg.type === "attachChunk") {
    filesMod
      .putChunk(msg.localId, msg.index, msg.total, msg.data, msg.mimeType || "")
      .then(function (res) { sendResponse({ ok: true, done: res.done, bytes: res.bytes || 0 }); })
      .catch(function (err) { sendResponse({ ok: false, error: err.message }); });
    return true;
  }

  if (msg.type === "attachDrop") {
    (async function () {
      await filesMod.drop(msg.localId).catch(function () {});
      if (msg.attachmentId && msg.connectionId) {
        const state = await loadConnectionsState();
        const conn = state.connections[msg.connectionId];
        if (conn) await deleteAttachmentRemote(conn, msg.attachmentId).catch(function () {});
      }
      sendResponse({ ok: true });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  if (msg.type === "dismissMonitoring") {
    (async function () {
      if (msg.jobId) {
        dismissedJobs.add(msg.jobId);
        await removeJob(msg.jobId);
      }
      setBadge("");
      sendResponse({ ok: true });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  if (msg.type === "submitRound") {
    (async function () {
      const state = await loadConnectionsState();
      const conn = state.connections[msg.connectionId];
      if (!conn) throw new Error("Website connection not found. Please re-import the .herman file.");

      const base = String(conn.endpointUrl || conn.relayUrl || "").replace(/\/+$/, "");
      const authHeader = { Authorization: "Bearer " + conn.deviceCredential };
      const pendingKey = msg.sessionKey || (conn.connectionId + ":default");
      const fp = submitFingerprint(msg);
      const pendingMap = await getPendingSubmits();
      const existingPending = pendingMap[pendingKey];

      let job = null;
      let envelope = null;

      // Reuse exact persisted jobId + attachments if retrying the same round after a lost response
      if (existingPending && existingPending.fingerprint === fp && existingPending.envelope && existingPending.jobId) {
        try {
          const probe = await fetch(base + "/v1/jobs/" + encodeURIComponent(existingPending.jobId), {
            headers: authHeader,
          });
          if (probe.ok) {
            const existingBody = await probe.json().catch(function () { return {}; });
            const existingPayload = (existingBody && existingBody.payload) || existingBody || {};
            await savePendingSubmit(pendingKey, null);
            const resumedRecord = {
              jobId: existingPending.jobId,
              status: existingPayload.status || "accepted",
              startedAt: existingPending.startedAt || Date.now(),
              lastChecked: Date.now(),
              tabId: sender.tab ? sender.tab.id : null,
              sessionKey: msg.sessionKey || "",
              siteId: conn.siteId,
              endpointUrl: base,
              credential: conn.deviceCredential,
            };
            await upsertJob(resumedRecord);
            setBadge(resumedRecord.status);
            monitorJob(resumedRecord);
            sendResponse({ ok: true, jobId: resumedRecord.jobId, status: resumedRecord.status, resumed: true });
            return;
          }
        } catch (_) {}
        envelope = existingPending.envelope;
        job = existingPending.envelope.payload;
      }

      if (!envelope) {
        const annotations = [];
        for (const item of msg.annotations || []) {
          const uploadedRefs = [];
          for (const img of item.attachments || []) {
            if (img.attachmentId) {
              uploadedRefs.push({
                attachmentId: img.attachmentId,
                sha256: img.sha256 || "",
                contentType: img.contentType || img.type || "",
                bytes: img.bytes || img.size || 0,
                name: img.name || "image",
                role: img.role === "reference" ? "reference" : "publish",
              });
            } else {
              const uploaded = await uploadAttachment(conn, img);
              uploadedRefs.push({
                attachmentId: uploaded.attachmentId,
                sha256: uploaded.sha256 || "",
                contentType: uploaded.contentType || img.type || "",
                bytes: uploaded.bytes || img.size || 0,
                name: uploaded.name || img.name || "image",
                role: img.role === "reference" ? "reference" : "publish",
              });
            }
          }
          const built = lib.buildAnnotation(item.instruction, item.target, item.annotationId);
          if (uploadedRefs.length > 0) built.attachments = uploadedRefs;
          annotations.push(built);
        }

        job = lib.buildJob(
          { siteId: conn.siteId, deviceId: conn.deviceId },
          annotations,
          { session: msg.sessionDescription || "" }
        );
        envelope = lib.buildEnvelope("job", job);
        // Persist complete job envelope BEFORE POST so lost-response retries are 100% idempotent
        await savePendingSubmit(pendingKey, {
          fingerprint: fp,
          jobId: job.jobId,
          startedAt: Date.now(),
          envelope: envelope,
        });
      }

      const resp = await fetch(base + "/v1/jobs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + conn.deviceCredential,
        },
        body: JSON.stringify(envelope),
      });
      const body = await resp.json().catch(function () { return {}; });
      if (!resp.ok) {
        // Clear pending entry on deterministic 4xx client errors (keep on 5xx/network for idempotent retry)
        if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) {
          await savePendingSubmit(pendingKey, null);
        }
        const err = (body && body.error) || {};
        throw new Error(err.message || "Failed to submit round (HTTP " + resp.status + ").");
      }

      await savePendingSubmit(pendingKey, null);

      const jobRecord = {
        jobId: job.jobId,
        status: body.status || "accepted",
        startedAt: Date.now(),
        lastChecked: Date.now(),
        tabId: sender.tab ? sender.tab.id : null,
        sessionKey: msg.sessionKey || "",
        siteId: conn.siteId,
        endpointUrl: base,
        credential: conn.deviceCredential,
      };
      await upsertJob(jobRecord);
      setBadge("accepted");
      monitorJob(jobRecord);
      sendResponse({ ok: true, jobId: job.jobId, status: jobRecord.status });
    })().catch(function (err) {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  return false;
});

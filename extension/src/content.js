// Herman Annotate Extension — modular content script orchestrator.
// Connects picker, page markers, Shadow DOM panel, serialized session writes, and SW messaging.
(function () {
  "use strict";
  if (globalThis.__hermanAnnotateLoaded) return;
  globalThis.__hermanAnnotateLoaded = true;

  const i18n = globalThis.HermanI18n;
  const lib = globalThis.Herman;
  const queueMod = globalThis.HermanQueue;
  const sessionMod = globalThis.HermanSession;
  const attMod = globalThis.HermanAttachments;
  const pickerMod = globalThis.HermanPicker;
  const markersMod = globalThis.HermanMarkers;
  const panelMod = globalThis.HermanPanel;

  const PREFS_KEY = "ha.prefs";
  const CHUNK_BYTES = 768 * 1024;

  let open = false;
  let picker = null;
  let markers = null;
  let panel = null;

  const state = {
    connection: null,
    environment: null,
    prefs: { diagnostics: false, language: "auto" },
    t: i18n.dict("auto"),
    sessionKey: "",
    session: null,
    annotations: [],
    sessionDescription: "",
    draft: null,
    picking: false,
    submitting: false,
    job: null,
    liveActivity: null,
    error: "",
  };

  function sendMsg(msg) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(msg, function (resp) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(resp || {});
      });
    });
  }

  function isOwnUi(el) {
    if (!el || !el.closest) return false;
    return !!(el.closest("[data-ha-ui]") || (panel && panel.host && (el === panel.host || panel.host.contains(el))));
  }

  function renderAll() {
    if (markers) markers.render(state.annotations);
    if (panel) panel.render(state);
  }

  function collectLocalIds(annotations) {
    const ids = new Set();
    (annotations || []).forEach(function (a) {
      (a.attachments || []).forEach(function (img) {
        if (img && img.localId) ids.add(img.localId);
      });
    });
    return ids;
  }

  function dropUnreferencedAttachments(candidates, keepAnnotations) {
    const keepIds = collectLocalIds(keepAnnotations);
    (candidates || []).forEach(function (item) {
      const localId = typeof item === "string" ? item : item && item.localId;
      const attachmentId = typeof item === "object" && item ? item.attachmentId || "" : "";
      if (!localId || keepIds.has(localId)) return;
      sendMsg({
        type: "attachDrop",
        localId: localId,
        attachmentId: attachmentId,
        connectionId: state.connection ? state.connection.connectionId : "",
      }).catch(function () {});
    });
  }

  async function saveSession(nextDoc) {
    if (!state.sessionKey) return;
    const res = await sendMsg({ type: "writeSession", key: state.sessionKey, session: nextDoc });
    if (res && res.ok && res.session) {
      state.session = res.session;
      state.annotations = res.session.annotations || [];
      state.sessionDescription = res.session.description || "";
      state.job = res.session.job || null;
    }
    renderAll();
  }

  async function storeFileInExtension(file) {
    const localId = attMod.newLocalId();
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const total = Math.max(1, Math.ceil(bytes.length / CHUNK_BYTES));
    for (let i = 0; i < total; i++) {
      const slice = bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
      let bin = "";
      for (let j = 0; j < slice.length; j++) bin += String.fromCharCode(slice[j]);
      const resp = await sendMsg(
        attMod.chunkMessage({
          localId: localId,
          index: i,
          total: total,
          mimeType: file.type || "",
          data: btoa(bin),
        })
      );
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || "Failed to store image.");
    }
    return localId;
  }

  async function loadPageContextAndSession() {
    const ctx = await sendMsg({ type: "getPageContext", origin: location.origin });
    if (!ctx || !ctx.ok || !ctx.connection) return false;
    state.connection = ctx.connection;
    state.environment = ctx.environment;
    state.prefs = ctx.prefs || { diagnostics: false, language: "auto" };
    state.t = i18n.dict(state.prefs.language);

    const safeHref = pickerMod.sanitizeUrl ? pickerMod.sanitizeUrl(location.href) : location.href;
    const pid = queueMod.pageId(safeHref);
    const meta = {
      siteId: ctx.connection.connectionId,
      siteName: ctx.connection.displayName,
      pageId: pid,
      pageUrl: safeHref,
    };
    state.sessionKey = sessionMod.storageKey(ctx.connection.connectionId, pid);
    const stored = await chrome.storage.local.get(state.sessionKey);
    const doc = stored && stored[state.sessionKey]
      ? sessionMod.normalize(stored[state.sessionKey], meta)
      : sessionMod.empty(meta);
    state.session = doc;
    state.annotations = doc.annotations || [];
    state.sessionDescription = doc.description || "";
    state.job = doc.job || null;
    return true;
  }

  async function enter() {
    if (open) return;
    const ready = await loadPageContextAndSession();
    if (!ready) return;
    open = true;

    picker = pickerMod.createPicker({
      isOwnUi: isOwnUi,
      onCancel: function () {
        state.picking = false;
        renderAll();
      },
      onPick: function (_el, target) {
        state.picking = false;
        state.error = "";
        state.draft = {
          editingId: null,
          target: target,
          instruction: "",
          attachments: [],
          addedLocalIds: [],
          pendingDrops: [],
        };
        renderAll();
      },
    });

    markers = markersMod.createMarkers({
      onSelect: function (annId) {
        const found = state.annotations.find(function (a) { return a.annotationId === annId; });
        if (!found) return;
        state.draft = {
          editingId: found.annotationId,
          target: found.target,
          instruction: found.instruction,
          attachments: (found.attachments || []).slice(),
          addedLocalIds: [],
          pendingDrops: [],
        };
        renderAll();
      },
    });

    panel = panelMod.createPanel({
      onClose: exit,
      onTogglePick: function () {
        if (state.picking) {
          picker.stop();
          state.picking = false;
        } else {
          state.draft = null;
          picker.start();
          state.picking = true;
        }
        renderAll();
      },
      onSessionDescription: function (desc) {
        state.sessionDescription = desc;
        const next = sessionMod.withDescription(state.session, desc);
        saveSession(next);
      },
      onDraftInstruction: function (val) {
        if (state.draft) state.draft.instruction = val;
      },
      onPickDraftFiles: async function (files) {
        if (!state.draft) return;
        state.error = "";
        const defaultRole = attMod.defaultRoleFor(state.draft.target && state.draft.target.elementType);
        for (const f of files) {
          const v = attMod.validate(f, state.draft.attachments.length);
          if (!v.ok) {
            state.error = "Unsupported or oversized image: " + (f.name || "");
            renderAll();
            continue;
          }
          try {
            const localId = await storeFileInExtension(f);
            const meta = attMod.metadata(f, localId, { role: defaultRole });
            state.draft.attachments = attMod.withFile(state.draft.attachments, meta);
            if (!Array.isArray(state.draft.addedLocalIds)) state.draft.addedLocalIds = [];
            state.draft.addedLocalIds.push(localId);
          } catch (err) {
            state.error = err.message;
          }
        }
        renderAll();
      },
      onToggleDraftRole: function (localId, nextRole) {
        if (!state.draft) return;
        state.draft.attachments = attMod.setRole(state.draft.attachments, localId, nextRole);
        renderAll();
      },
      onRemoveDraftAttachment: function (localId) {
        if (!state.draft) return;
        const removed = attMod.findByLocalId(state.draft.attachments, localId);
        state.draft.attachments = attMod.withoutFile(state.draft.attachments, localId);
        // Defer IndexedDB deletion until Save (so Cancel never destroys a saved attachment!)
        if (removed) {
          if (!Array.isArray(state.draft.pendingDrops)) state.draft.pendingDrops = [];
          state.draft.pendingDrops.push({ localId: localId, attachmentId: removed.attachmentId || "" });
        }
        renderAll();
      },
      onSaveDraft: function (instructionText) {
        if (!state.draft) return;
        const text = String(instructionText || "").trim();
        if (!text) return;
        const pendingDrops = (state.draft.pendingDrops || []).slice();
        let nextList;
        if (state.draft.editingId) {
          nextList = queueMod.updateInstruction(state.annotations, state.draft.editingId, text, state.draft.attachments);
        } else {
          const item = {
            annotationId: lib.newId("ann"),
            instruction: text,
            target: state.draft.target,
            attachments: state.draft.attachments,
          };
          nextList = queueMod.addToQueue(state.annotations, item) || state.annotations;
        }
        state.draft = null;
        state.error = "";
        const nextDoc = sessionMod.withAnnotations(state.session, queueMod.serialize(nextList));
        saveSession(nextDoc);
        dropUnreferencedAttachments(pendingDrops, nextList);
      },
      onCancelDraft: function () {
        if (state.draft) {
          // Drop only newly added blobs from this cancelled draft; keep all saved attachments intact
          dropUnreferencedAttachments(state.draft.addedLocalIds || [], state.annotations);
        }
        state.draft = null;
        renderAll();
      },
      onEditAnnotation: function (annId) {
        const found = state.annotations.find(function (a) { return a.annotationId === annId; });
        if (!found) return;
        state.draft = {
          editingId: found.annotationId,
          target: found.target,
          instruction: found.instruction,
          attachments: (found.attachments || []).slice(),
          addedLocalIds: [],
          pendingDrops: [],
        };
        renderAll();
      },
      onDeleteAnnotation: function (annId) {
        const removedAnn = state.annotations.find(function (a) { return a.annotationId === annId; });
        const nextDoc = sessionMod.removeAnnotation(state.session, annId);
        saveSession(nextDoc);
        if (removedAnn && removedAnn.attachments && removedAnn.attachments.length) {
          dropUnreferencedAttachments(removedAnn.attachments, nextDoc.annotations || []);
        }
      },
      onToggleSavedRole: function (annId, localId, nextRole) {
        const nextList = state.annotations.map(function (a) {
          if (a.annotationId !== annId) return a;
          return Object.assign({}, a, { attachments: attMod.setRole(a.attachments || [], localId, nextRole) });
        });
        const nextDoc = sessionMod.withAnnotations(state.session, queueMod.serialize(nextList));
        saveSession(nextDoc);
      },
      onClearSession: function () {
        const oldAtts = [];
        (state.annotations || []).forEach(function (a) {
          (a.attachments || []).forEach(function (img) { oldAtts.push(img); });
        });
        if (state.draft && Array.isArray(state.draft.addedLocalIds)) {
          state.draft.addedLocalIds.forEach(function (id) { oldAtts.push({ localId: id }); });
        }
        state.draft = null;
        state.error = "";
        const nextDoc = sessionMod.clear(state.session);
        saveSession(nextDoc);
        dropUnreferencedAttachments(oldAtts, []);
      },
      onDismissMonitoring: function () {
        const jid = state.job && state.job.jobId;
        if (jid) {
          sendMsg({ type: "dismissMonitoring", jobId: jid }).catch(function () {});
        }
        state.submitting = false;
        state.liveActivity = null;
        state.job = null;
        if (state.session) {
          saveSession(sessionMod.withJob(state.session, null));
        } else {
          renderAll();
        }
      },
      onSendAll: async function () {
        if (state.annotations.length === 0 || !state.connection) return;
        const prevAnnotations = state.annotations;
        state.submitting = true;
        state.error = "";
        state.liveActivity = { kind: "starting" };
        const marked = queueMod.markProcessing(state.annotations);
        state.annotations = marked;
        renderAll();
        try {
          const resp = await sendMsg({
            type: "submitRound",
            connectionId: state.connection.connectionId,
            sessionKey: state.sessionKey,
            sessionDescription: state.sessionDescription,
            annotations: queueMod.serialize(state.annotations),
          });
          if (!resp || !resp.ok) {
            throw new Error((resp && resp.error) || "Submission failed.");
          }
          state.job = { jobId: resp.jobId, status: resp.status || "accepted", startedAt: Date.now() };
          const nextDoc = sessionMod.withJob(
            sessionMod.withAnnotations(state.session, queueMod.serialize(state.annotations)),
            state.job
          );
          await saveSession(nextDoc);
        } catch (err) {
          state.annotations = prevAnnotations;
          state.liveActivity = null;
          state.error = err.message;
        } finally {
          state.submitting = false;
          renderAll();
        }
      },
    });

    renderAll();
  }

  function exit() {
    if (!open) return;
    open = false;
    state.picking = false;
    state.draft = null;
    if (picker) picker.destroy();
    if (markers) markers.destroy();
    if (panel) panel.destroy();
    picker = markers = panel = null;
  }

  // Always receive job status updates even if panel is currently closed (fixes legacy drop bug)
  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || typeof msg !== "object") return false;
    if (msg.type === "haToggle") {
      if (msg.forceOpen) enter();
      else if (open) exit();
      else enter();
      sendResponse({ ok: true, open: open });
      return false;
    }
    if (msg.type === "haJobStatus") {
      const isTerm = msg.status === "done" || msg.status === "error";
      state.job = Object.assign({}, state.job || {}, { jobId: msg.jobId, status: msg.status });
      if (msg.payload && msg.payload.activity) state.liveActivity = msg.payload.activity;
      if (msg.payload && Array.isArray(msg.payload.annotationResults)) {
        state.annotations = queueMod.applyResults(state.annotations, msg.payload.annotationResults, {
          inProgress: !isTerm,
        });
      }
      if (isTerm) {
        state.submitting = false;
        state.liveActivity = null;
        if (msg.status === "error" && msg.payload && msg.payload.error) {
          state.error = msg.payload.error.message || "Annotation round failed.";
        }
      }
      renderAll();
      return false;
    }
    return false;
  });

  // Live convergence for cross-tab session updates AND live ha.prefs updates (fixes legacy prefs bug)
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local") return;
    if (changes[PREFS_KEY] && changes[PREFS_KEY].newValue) {
      state.prefs = changes[PREFS_KEY].newValue;
      state.t = i18n.dict(state.prefs.language);
      renderAll();
    }
    if (state.sessionKey && changes[state.sessionKey] && changes[state.sessionKey].newValue) {
      const incoming = changes[state.sessionKey].newValue;
      state.session = incoming;
      state.annotations = incoming.annotations || [];
      state.sessionDescription = incoming.description || "";
      state.job = incoming.job || null;
      renderAll();
    }
  });

  // Signal active icon when page belongs to a connected website
  sendMsg({ type: "getPageContext", origin: location.origin })
    .then(function (ctx) {
      if (ctx && ctx.ok && ctx.connection) {
        sendMsg({ type: "haActive" }).catch(function () {});
      }
    })
    .catch(function () {});
})();

// Herman Annotate Extension — Shadow DOM-isolated side panel UI.
// All untrusted text is rendered via textContent (never innerHTML with user data).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanPanel = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SHADOW_CSS = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; }
    * { box-sizing: border-box; }
    .panel {
      position: fixed; top: 14px; right: 14px; bottom: 14px; width: 370px; max-width: calc(100vw - 28px);
      z-index: 2147483645; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 14px;
      box-shadow: 0 20px 50px rgba(15, 23, 42, 0.24); display: flex; flex-direction: column; overflow: hidden;
      font-size: 13px; line-height: 1.45;
    }
    .head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 12px 14px; background: #0f172a; color: #f8fafc;
    }
    .head-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .brand { font-weight: 700; font-size: 14px; display: flex; align-items: center; gap: 6px; }
    .site-sub { font-size: 11px; color: #cbd5e1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .env-badge {
      display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 999px;
      font-size: 10px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
    }
    .env-staging { background: #fef3c7; color: #92400e; }
    .env-live { background: #fee2e2; color: #991b1b; }
    .env-custom { background: #e0f2fe; color: #075985; }
    .banner { padding: 8px 12px; font-size: 11.5px; border-bottom: 1px solid #e5e7eb; }
    .banner-live { background: #fef2f2; color: #991b1b; }
    .banner-readonly { background: #eff6ff; color: #1e40af; }
    .banner-activity { background: #fffbeb; color: #92400e; display: flex; justify-content: space-between; align-items: center; }
    .body { flex: 1; overflow-y: auto; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
    .foot { padding: 10px 14px; border-top: 1px solid #e5e7eb; display: flex; gap: 8px; align-items: center; justify-content: space-between; background: #f9fafb; }
    button {
      font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid #d1d5db;
      background: #ffffff; color: #111827; padding: 6px 10px; font-size: 12px; font-weight: 600;
    }
    button:hover:not(:disabled) { background: #f3f4f6; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary { background: #2563eb; border-color: #2563eb; color: #ffffff; }
    .btn-primary:hover:not(:disabled) { background: #1d4ed8; }
    .btn-danger { background: #dc2626; border-color: #dc2626; color: #ffffff; }
    .btn-ghost { background: transparent; border-color: transparent; color: #cbd5e1; padding: 4px 8px; }
    .btn-ghost:hover { background: rgba(255,255,255,0.12); color: #ffffff; }
    .btn-xs { padding: 3px 7px; font-size: 11px; }
    textarea, input[type="text"] {
      width: 100%; font: inherit; font-size: 12.5px; border: 1px solid #d1d5db; border-radius: 8px;
      padding: 7px 9px; resize: vertical; background: #ffffff; color: #111827;
    }
    textarea:focus, input[type="text"]:focus { outline: 2px solid #93c5fd; border-color: #2563eb; }
    .card {
      border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px; background: #ffffff;
      display: flex; flex-direction: column; gap: 6px;
    }
    .card-draft { border-color: #93c5fd; background: #f8fafc; }
    .card-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .num {
      display: inline-flex; width: 20px; height: 20px; border-radius: 999px; background: #2563eb;
      color: #ffffff; font-size: 11px; font-weight: 700; align-items: center; justify-content: center; flex-shrink: 0;
    }
    .num-done { background: #16a34a; }
    .num-error { background: #dc2626; }
    .target-preview { font-size: 11px; color: #6b7280; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .instr { font-size: 12.5px; color: #111827; white-space: pre-wrap; word-break: break-word; }
    .result-box { font-size: 11.5px; padding: 6px 8px; border-radius: 6px; background: #f3f4f6; color: #374151; }
    .result-done { background: #f0fdf4; color: #166534; }
    .result-neutral { background: #f8fafc; border: 1px solid #e2e8f0; color: #475569; }
    .result-error { background: #fef2f2; color: #991b1b; }
    .att-list { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; }
    .att-row {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 4px 7px; font-size: 11px;
    }
    .att-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
    .role-btn { font-size: 10.5px; padding: 2px 6px; border-radius: 5px; }
    .role-publish { background: #dbeafe; border-color: #93c5fd; color: #1e40af; }
    .role-reference { background: #f3f4f6; border-color: #d1d5db; color: #374151; }
    .error-msg { font-size: 11.5px; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 7px 9px; }
    .diag { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; color: #6b7280; word-break: break-all; }
    .row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `;

  function createPanel(callbacks) {
    const host = document.createElement("div");
    host.setAttribute("data-ha-ui", "panel");
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = SHADOW_CSS;
    shadow.appendChild(style);

    const container = document.createElement("div");
    container.className = "panel";
    shadow.appendChild(container);
    document.documentElement.appendChild(host);

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.multiple = true;
    fileInput.accept = globalThis.HermanAttachments ? globalThis.HermanAttachments.ACCEPT : "image/*";
    fileInput.className = "visually-hidden";
    shadow.appendChild(fileInput);

    let pendingAttachHandler = null;
    fileInput.addEventListener("change", function () {
      const files = Array.from(fileInput.files || []);
      fileInput.value = "";
      if (files.length && pendingAttachHandler) pendingAttachHandler(files);
    });

    function openFilePicker(handler) {
      pendingAttachHandler = handler;
      fileInput.click();
    }

    function render(state) {
      const t = state.t;
      const env = state.environment || { label: "Site", kind: "custom", editPolicy: "allow" };
      const isBusy = state.submitting || (state.job && (state.job.status === "accepted" || state.job.status === "working" || state.job.status === "paused"));
      container.textContent = "";

      // Header
      const head = document.createElement("div");
      head.className = "head";
      const headTitle = document.createElement("div");
      headTitle.className = "head-title";
      const brandRow = document.createElement("div");
      brandRow.className = "brand";
      const brandText = document.createElement("span");
      brandText.textContent = t.brand;
      brandRow.appendChild(brandText);

      const envBadge = document.createElement("span");
      envBadge.className = "env-badge " + (env.kind === "staging" ? "env-staging" : env.kind === "live" ? "env-live" : "env-custom");
      envBadge.textContent = env.label || (env.kind === "staging" ? t.envStaging : env.kind === "live" ? t.envLive : "SITE");
      brandRow.appendChild(envBadge);
      headTitle.appendChild(brandRow);

      const sub = document.createElement("div");
      sub.className = "site-sub";
      sub.textContent = (state.connection && state.connection.displayName) || location.host;
      headTitle.appendChild(sub);
      head.appendChild(headTitle);

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn-ghost";
      closeBtn.textContent = "✕";
      closeBtn.title = t.close;
      closeBtn.addEventListener("click", callbacks.onClose);
      head.appendChild(closeBtn);
      container.appendChild(head);

      // Environment policy warnings
      if (env.editPolicy === "readonly") {
        const b = document.createElement("div");
        b.className = "banner banner-readonly";
        b.textContent = t.readonlyWarning;
        container.appendChild(b);
      } else if (env.kind === "live" || env.editPolicy === "confirm") {
        const b = document.createElement("div");
        b.className = "banner banner-live";
        b.textContent = t.liveWarning;
        container.appendChild(b);
      }

      // Live Hermes activity bar
      if (isBusy) {
        const actBar = document.createElement("div");
        actBar.className = "banner banner-activity";
        const actLeft = document.createElement("div");
        actLeft.className = "row";
        const actText = document.createElement("span");
        const actKind = state.liveActivity && state.liveActivity.kind;
        const label = globalThis.Herman && actKind ? globalThis.Herman.activityLabel(actKind) : null;
        actText.textContent = label ? "Hermes: " + label + "…" : t.working;
        actLeft.appendChild(actText);
        if (state.prefs && state.prefs.diagnostics && state.job && state.job.jobId) {
          const jid = document.createElement("span");
          jid.className = "diag";
          jid.textContent = state.job.jobId;
          actLeft.appendChild(jid);
        }
        actBar.appendChild(actLeft);
        if (callbacks.onDismissMonitoring) {
          const stopBtn = document.createElement("button");
          stopBtn.type = "button";
          stopBtn.className = "btn-xs";
          stopBtn.textContent = t.leaveMonitoring || "Stop watching";
          stopBtn.addEventListener("click", callbacks.onDismissMonitoring);
          actBar.appendChild(stopBtn);
        }
        container.appendChild(actBar);
      }

      // Body
      const body = document.createElement("div");
      body.className = "body";

      if (state.error) {
        const errBox = document.createElement("div");
        errBox.className = "error-msg";
        errBox.textContent = state.error;
        body.appendChild(errBox);
      }

      // Pick button + count
      const topControls = document.createElement("div");
      topControls.className = "row";
      const pickBtn = document.createElement("button");
      pickBtn.type = "button";
      pickBtn.className = state.picking ? "btn-primary" : "";
      pickBtn.disabled = isBusy || state.annotations.length >= 8;
      pickBtn.textContent = state.picking ? "◉ " + t.pickHint.slice(0, 26) + "…" : "+ " + t.addPoint + " (" + state.annotations.length + "/8)";
      pickBtn.addEventListener("click", callbacks.onTogglePick);
      topControls.appendChild(pickBtn);
      body.appendChild(topControls);

      // Optional session description
      const sessInput = document.createElement("input");
      sessInput.type = "text";
      sessInput.placeholder = t.sessionDescPh;
      sessInput.value = state.sessionDescription || "";
      sessInput.disabled = isBusy;
      sessInput.addEventListener("change", function () {
        callbacks.onSessionDescription(sessInput.value);
      });
      body.appendChild(sessInput);

      // Active draft card (new or editing existing)
      if (state.draft) {
        const draftCard = document.createElement("div");
        draftCard.className = "card card-draft";

        const dh = document.createElement("div");
        dh.className = "card-head";
        const dt = document.createElement("div");
        dt.className = "target-preview";
        dt.textContent =
          (state.draft.target.elementType || "element") +
          (state.draft.target.visibleText ? " · " + state.draft.target.visibleText.slice(0, 60) : " · " + (state.draft.target.selector || ""));
        dh.appendChild(dt);
        draftCard.appendChild(dh);

        const ta = document.createElement("textarea");
        ta.rows = 3;
        ta.placeholder = t.instructionPh;
        ta.value = state.draft.instruction || "";
        ta.addEventListener("input", function () {
          callbacks.onDraftInstruction(ta.value);
        });
        draftCard.appendChild(ta);

        // Draft attachments with role toggle
        const attList = document.createElement("div");
        attList.className = "att-list";
        (state.draft.attachments || []).forEach(function (img) {
          const row = document.createElement("div");
          row.className = "att-row";
          const nm = document.createElement("span");
          nm.className = "att-name";
          nm.textContent = img.name + (globalThis.HermanAttachments ? " (" + globalThis.HermanAttachments.humanSize(img.size) + ")" : "");
          row.appendChild(nm);

          const role = img.role === "reference" ? "reference" : "publish";
          const roleBtn = document.createElement("button");
          roleBtn.type = "button";
          roleBtn.className = "role-btn " + (role === "publish" ? "role-publish" : "role-reference");
          roleBtn.textContent = role === "publish" ? t.rolePublish : t.roleReference;
          roleBtn.addEventListener("click", function () {
            callbacks.onToggleDraftRole(img.localId, role === "publish" ? "reference" : "publish");
          });
          row.appendChild(roleBtn);

          const rmBtn = document.createElement("button");
          rmBtn.type = "button";
          rmBtn.className = "btn-xs";
          rmBtn.textContent = "×";
          rmBtn.addEventListener("click", function () {
            callbacks.onRemoveDraftAttachment(img.localId);
          });
          row.appendChild(rmBtn);
          attList.appendChild(row);
        });
        draftCard.appendChild(attList);

        const draftActions = document.createElement("div");
        draftActions.className = "row";
        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn-primary btn-xs";
        saveBtn.textContent = state.draft.editingId ? t.updatePoint : t.addPoint;
        saveBtn.addEventListener("click", function () {
          callbacks.onSaveDraft(ta.value);
        });
        draftActions.appendChild(saveBtn);

        const attBtn = document.createElement("button");
        attBtn.type = "button";
        attBtn.className = "btn-xs";
        attBtn.textContent = "📎 " + t.attachImages;
        attBtn.addEventListener("click", function () {
          openFilePicker(callbacks.onPickDraftFiles);
        });
        draftActions.appendChild(attBtn);

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn-xs";
        cancelBtn.textContent = t.cancel;
        cancelBtn.addEventListener("click", callbacks.onCancelDraft);
        draftActions.appendChild(cancelBtn);

        draftCard.appendChild(draftActions);
        body.appendChild(draftCard);
      }

      // Queue cards
      (state.annotations || []).forEach(function (ann, idx) {
        const card = document.createElement("div");
        card.className = "card";
        const ch = document.createElement("div");
        ch.className = "card-head";

        const left = document.createElement("div");
        left.className = "row";
        const num = document.createElement("span");
        const st = ann.result && ann.result.status;
        num.className = "num" + (st === "done" ? " num-done" : st === "error" ? " num-error" : "");
        num.textContent = String(idx + 1);
        left.appendChild(num);
        const tgt = document.createElement("span");
        tgt.className = "target-preview";
        tgt.style.maxWidth = "200px";
        tgt.textContent = (ann.target && (ann.target.visibleText || ann.target.selector || ann.target.elementType)) || "";
        left.appendChild(tgt);
        ch.appendChild(left);

        if (!isBusy) {
          const right = document.createElement("div");
          right.className = "row";
          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "btn-xs";
          editBtn.textContent = "✎";
          editBtn.addEventListener("click", function () { callbacks.onEditAnnotation(ann.annotationId); });
          right.appendChild(editBtn);

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "btn-xs";
          delBtn.textContent = "×";
          delBtn.addEventListener("click", function () { callbacks.onDeleteAnnotation(ann.annotationId); });
          right.appendChild(delBtn);
          ch.appendChild(right);
        }
        card.appendChild(ch);

        const instr = document.createElement("div");
        instr.className = "instr";
        instr.textContent = ann.instruction;
        card.appendChild(instr);

        if (ann.attachments && ann.attachments.length) {
          const attList = document.createElement("div");
          attList.className = "att-list";
          ann.attachments.forEach(function (img) {
            const r = document.createElement("div");
            r.className = "att-row";
            const nm = document.createElement("span");
            nm.className = "att-name";
            nm.textContent = img.name;
            r.appendChild(nm);
            const role = img.role === "reference" ? "reference" : "publish";
            const rb = document.createElement("button");
            rb.type = "button";
            rb.className = "role-btn " + (role === "publish" ? "role-publish" : "role-reference");
            rb.disabled = isBusy;
            rb.textContent = role === "publish" ? t.rolePublish : t.roleReference;
            rb.addEventListener("click", function () {
              callbacks.onToggleSavedRole(ann.annotationId, img.localId, role === "publish" ? "reference" : "publish");
            });
            r.appendChild(rb);
            attList.appendChild(r);
          });
          card.appendChild(attList);
        }

        if (ann.result && ann.result.status && ann.result.status !== "processing") {
          const rb = document.createElement("div");
          const st = ann.result.status;
          const ok = st === "done";
          const isUnknown = st === "unknown";
          const verified = ok && ann.result.verification && ann.result.verification.status === "passed";
          rb.className = "result-box " + (ok ? (verified ? "result-done" : "result-neutral") : isUnknown ? "result-neutral" : "result-error");
          const prefix = ok
            ? (verified ? "✓ " + t.doneLabel : "? " + t.appliedLabel)
            : isUnknown
              ? "? " + (t.unreportedLabel || t.uncertainLabel)
              : "✗ " + t.failedLabel;
          const detail = (ok || isUnknown ? ann.result.summary : ann.result.error && ann.result.error.message) || "";
          rb.textContent = detail ? prefix + " — " + detail : prefix;
          card.appendChild(rb);
        }

        if (state.prefs && state.prefs.diagnostics) {
          const dg = document.createElement("div");
          dg.className = "diag";
          dg.textContent = ann.annotationId + (ann.attachments && ann.attachments[0] && ann.attachments[0].sha256 ? " · sha256:" + ann.attachments[0].sha256.slice(0, 12) : "");
          card.appendChild(dg);
        }
        body.appendChild(card);
      });

      container.appendChild(body);

      // Footer
      const foot = document.createElement("div");
      foot.className = "foot";
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.disabled = isBusy || (state.annotations.length === 0 && !state.sessionDescription);
      clearBtn.textContent = t.clearSession;
      clearBtn.addEventListener("click", callbacks.onClearSession);
      foot.appendChild(clearBtn);

      const sendBtn = document.createElement("button");
      sendBtn.type = "button";
      sendBtn.className = env.kind === "live" ? "btn-danger" : "btn-primary";
      sendBtn.disabled = isBusy || state.annotations.length === 0;
      sendBtn.textContent = isBusy ? t.sending : t.sendAll + " (" + state.annotations.length + ")";
      sendBtn.addEventListener("click", function () {
        if (env.kind === "live" && !window.confirm(t.confirmLiveSend)) return;
        callbacks.onSendAll();
      });
      foot.appendChild(sendBtn);
      container.appendChild(foot);
    }

    function destroy() {
      if (host.parentNode) host.parentNode.removeChild(host);
    }

    return { render: render, destroy: destroy, host: host };
  }

  return { createPanel: createPanel };
});

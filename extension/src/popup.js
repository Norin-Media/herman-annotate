// Herman Annotate Extension — Popup controller (multi-site, AES-256-GCM .herman import, consent, en/sv).
(function () {
  "use strict";

  const i18n = globalThis.HermanI18n;
  const pairMod = globalThis.HermanPair;
  const connsMod = globalThis.HermanConnections;
  const PREFS_KEY = "ha.prefs";

  const $ = function (id) { return document.getElementById(id); };

  let prefs = { diagnostics: false, language: "auto" };
  let t = i18n.dict("auto");
  let settingsOpen = false;
  let activeTab = null;
  let pendingEncrypted = null;
  let pendingPlain = null;

  function sendMsg(msg) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(msg, function (resp) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(resp || {});
      });
    });
  }

  function showError(msg) {
    const el = $("error");
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.textContent = msg;
    el.hidden = false;
  }

  function applyCopy() {
    t = i18n.dict(prefs.language);
    $("brand-label").textContent = t.brand;
    $("toggle-settings").textContent = settingsOpen ? t.back : t.settings;
    $("choice-label").textContent = t.ambiguousPage;
    $("grant-access").textContent = t.grantAccess;
    $("start-editing").textContent = t.startEditing;
    $("quick-import").textContent = t.addSite;
    $("passcode-title").textContent = t.passcodeTitle;
    $("passcode-desc").textContent = t.passcodeDesc;
    $("passcode-input").placeholder = t.passcodePh;
    $("decrypt-btn").textContent = t.decryptAndContinue;
    $("decrypt-cancel").textContent = t.cancel;
    $("consent-title").textContent = t.consentTitle;
    $("consent-server-lbl").textContent = t.consentServer;
    $("consent-site-lbl").textContent = t.consentSite;
    $("consent-note").textContent = t.consentNote;
    $("consent-confirm").textContent = t.confirmConnect;
    $("consent-cancel").textContent = t.cancel;
    $("conns-heading").textContent = t.connections;
    $("import-btn").textContent = t.addSite;
    $("prefs-heading").textContent = t.panelPrefs;
    $("diag-label").textContent = t.showDiagnostics;
    $("lang-label").textContent = t.language;
    if ($("about-prefix")) $("about-prefix").textContent = t.aboutOpenSource;
  }

  function showView(mode) {
    $("page-section").hidden = mode !== "page";
    $("passcode-section").hidden = mode !== "passcode";
    $("consent-section").hidden = mode !== "consent";
    $("settings-section").hidden = mode !== "settings";
    settingsOpen = mode === "settings";
    $("toggle-settings").textContent = settingsOpen ? t.back : t.settings;
  }

  async function refreshCurrentPage() {
    showError("");
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tabs && tabs[0] ? tabs[0] : null;
    let origin = "";
    try {
      if (activeTab && activeTab.url) origin = new URL(activeTab.url).origin;
    } catch (_) {}

    const badge = $("page-env-badge");
    const hint = $("page-hint");
    const grantBtn = $("grant-access");
    const startBtn = $("start-editing");
    const quickImport = $("quick-import");
    const choiceWrap = $("page-choice");

    badge.hidden = true;
    hint.hidden = true;
    grantBtn.hidden = true;
    startBtn.hidden = true;
    quickImport.hidden = true;
    choiceWrap.hidden = true;

    if (!origin || (!origin.startsWith("https://") && !origin.startsWith("http://"))) {
      $("page-site").textContent = t.notPaired;
      hint.textContent = t.notPairedHint;
      hint.hidden = false;
      quickImport.hidden = false;
      return;
    }

    const ctx = await sendMsg({ type: "getPageContext", origin: origin });
    if (!ctx || !ctx.ok || (!ctx.connection && !ctx.ambiguous)) {
      $("page-site").textContent = t.notPaired;
      hint.textContent = t.notPairedHint;
      hint.hidden = false;
      quickImport.hidden = false;
      return;
    }

    if (ctx.ambiguous) {
      const listResp = await sendMsg({ type: "listConnections" });
      const sel = $("connection-choice");
      sel.textContent = "";
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.disabled = true;
      placeholder.selected = true;
      placeholder.textContent = "—";
      sel.appendChild(placeholder);
      (listResp.connections || []).filter(function (c) {
        return connsMod.matchesOrigin(c, origin);
      }).forEach(function (c) {
        const opt = document.createElement("option");
        opt.value = c.connectionId;
        opt.textContent = c.displayName + " (" + c.endpointUrl + ")";
        sel.appendChild(opt);
      });
      $("page-site").textContent = origin;
      choiceWrap.hidden = false;
      return;
    }

    const conn = ctx.connection;
    const env = ctx.environment;
    $("page-site").textContent = conn.displayName;
    if (env) {
      badge.textContent = env.label || env.kind;
      badge.className = "ha-badge " + (env.kind === "staging" ? "ha-badge-staging" : env.kind === "live" ? "ha-badge-live" : "ha-badge-custom");
      badge.hidden = false;
    }
    hint.textContent = origin + " · " + conn.endpointUrl;
    hint.hidden = false;

    const hasPerm = await chrome.permissions.contains({ origins: [origin + "/*"] }).catch(function () { return false; });
    if (!hasPerm) {
      grantBtn.hidden = false;
    } else {
      startBtn.hidden = false;
    }
  }

  async function renderSettings() {
    const resp = await sendMsg({ type: "listConnections" });
    const list = $("connection-list");
    list.textContent = "";
    const conns = (resp && resp.connections) || [];

    if (conns.length === 0) {
      const empty = document.createElement("p");
      empty.className = "ha-muted";
      empty.textContent = t.noConnections;
      list.appendChild(empty);
      return;
    }

    conns.forEach(function (c) {
      const card = document.createElement("div");
      card.className = "ha-conn";

      const top = document.createElement("div");
      top.className = "ha-conn-top";
      const nm = document.createElement("span");
      nm.className = "ha-conn-name";
      nm.textContent = c.displayName;
      top.appendChild(nm);

      const disc = document.createElement("button");
      disc.type = "button";
      disc.className = "ha-btn";
      disc.style.padding = "3px 8px";
      disc.textContent = t.disconnect;
      disc.addEventListener("click", async function () {
        await sendMsg({ type: "disconnectConnection", connectionId: c.connectionId });
        await renderSettings();
        await refreshCurrentPage();
      });
      top.appendChild(disc);
      card.appendChild(top);

      const originsEl = document.createElement("div");
      originsEl.className = "ha-mono ha-muted";
      originsEl.textContent = (c.allowedOrigins || [c.origin]).join(", ");
      card.appendChild(originsEl);

      const stEl = document.createElement("div");
      stEl.className = "ha-conn-status";
      stEl.textContent = t.statusUnknown;
      card.appendChild(stEl);

      list.appendChild(card);

      sendMsg({ type: "probeConnection", connectionId: c.connectionId }).then(function (probe) {
        const st = connsMod.statusFromProbe(probe);
        stEl.className = "ha-conn-status " + st;
        stEl.textContent =
          st === "online" ? t.statusOnline
          : st === "unauthorized" ? t.statusUnauthorized
          : st === "unavailable" ? t.statusUnavailable
          : t.statusUnknown;
      });
    });
  }

  function openConsentStep(plainParsed) {
    pendingPlain = plainParsed;
    pendingEncrypted = null;
    $("passcode-input").value = "";
    $("consent-server").textContent = plainParsed.endpointUrl;
    const siteName = (plainParsed.hint && plainParsed.hint.siteName) || "Hermes Website";
    const envLabels = (plainParsed.hint && Array.isArray(plainParsed.hint.environments))
      ? plainParsed.hint.environments.map(function (e) { return e.label + " (" + e.origin + ")"; }).join(", ")
      : "";
    $("consent-site").textContent = envLabels ? siteName + " — " + envLabels : siteName;
    showError("");
    showView("consent");
  }

  async function handleFileSelected(file) {
    showError("");
    try {
      const text = await file.text();
      const parsed = pairMod.parsePairingFile(text);
      if (parsed.encrypted) {
        pendingEncrypted = parsed;
        $("passcode-input").value = "";
        showView("passcode");
        $("passcode-input").focus();
      } else {
        openConsentStep(parsed);
      }
    } catch (err) {
      showError(err.message || "Invalid .herman file.");
    }
  }

  async function init() {
    const stored = await chrome.storage.local.get(PREFS_KEY);
    if (stored && stored[PREFS_KEY]) {
      prefs = Object.assign({ diagnostics: false, language: "auto" }, stored[PREFS_KEY]);
    }
    $("show-diagnostics").checked = !!prefs.diagnostics;
    $("lang-select").value = prefs.language || "auto";
    applyCopy();

    $("toggle-settings").addEventListener("click", async function () {
      if (settingsOpen) {
        showView("page");
        await refreshCurrentPage();
      } else {
        showView("settings");
        await renderSettings();
      }
    });

    const triggerImport = function () { $("file-input").click(); };
    $("import-btn").addEventListener("click", triggerImport);
    $("quick-import").addEventListener("click", triggerImport);

    $("file-input").addEventListener("change", function () {
      const f = $("file-input").files && $("file-input").files[0];
      $("file-input").value = "";
      if (f) handleFileSelected(f);
    });

    $("passcode-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        $("decrypt-btn").click();
      }
    });

    $("decrypt-btn").addEventListener("click", async function () {
      if (!pendingEncrypted) return;
      showError("");
      $("decrypt-btn").disabled = true;
      try {
        const decrypted = await pairMod.decryptPairingFile(pendingEncrypted, $("passcode-input").value);
        openConsentStep(decrypted);
      } catch (err) {
        showError(err.message || "Decryption failed.");
      } finally {
        $("decrypt-btn").disabled = false;
      }
    });

    $("decrypt-cancel").addEventListener("click", function () {
      pendingEncrypted = null;
      $("passcode-input").value = "";
      showError("");
      showView("page");
    });

    $("consent-cancel").addEventListener("click", function () {
      pendingPlain = null;
      $("passcode-input").value = "";
      showError("");
      showView("page");
    });

    $("consent-confirm").addEventListener("click", async function () {
      if (!pendingPlain) return;
      showError("");
      $("consent-confirm").disabled = true;
      try {
        const endpointOrigin = new URL(pendingPlain.endpointUrl).origin;
        const reqOrigins = [endpointOrigin + "/*"];
        if (pendingPlain.hint && Array.isArray(pendingPlain.hint.environments)) {
          pendingPlain.hint.environments.forEach(function (e) {
            try {
              const o = new URL(e.origin).origin + "/*";
              if (reqOrigins.indexOf(o) === -1) reqOrigins.push(o);
            } catch (_) {}
          });
        }
        const granted = await chrome.permissions.request({ origins: reqOrigins });
        if (!granted) {
          throw new Error("Permission was denied — cannot connect without host access.");
        }
        const res = await sendMsg({
          type: "pairWithInvite",
          endpointUrl: pendingPlain.endpointUrl,
          invite: pendingPlain.invite,
        });
        if (!res || !res.ok) throw new Error((res && res.error) || "Pairing failed.");

        // Also request site origins returned authoritatively by server if not already granted
        const authOrigins = (res.paired && res.paired.allowedOrigins || []).map(function (o) {
          return new URL(o).origin + "/*";
        });
        if (authOrigins.length > 0) {
          await chrome.permissions.request({ origins: authOrigins }).catch(function () {});
        }
        pendingPlain = null;
        showView("settings");
        await renderSettings();
        await refreshCurrentPage();
      } catch (err) {
        showError(err.message || "Could not complete pairing.");
      } finally {
        $("consent-confirm").disabled = false;
      }
    });

    $("grant-access").addEventListener("click", async function () {
      if (!activeTab || !activeTab.url) return;
      const origin = new URL(activeTab.url).origin;
      const ok = await chrome.permissions.request({ origins: [origin + "/*"] });
      if (ok) await refreshCurrentPage();
    });

    $("start-editing").addEventListener("click", async function () {
      if (!activeTab) return;
      const res = await sendMsg({ type: "activateTab", tabId: activeTab.id });
      if (!res || !res.ok) {
        showError((res && res.error) || "Could not start annotating on this tab.");
        return;
      }
      window.close();
    });

    $("connection-choice").addEventListener("change", async function () {
      if (!activeTab || !activeTab.url || !$("connection-choice").value) return;
      const origin = new URL(activeTab.url).origin;
      await sendMsg({ type: "setActiveConnection", origin: origin, connectionId: $("connection-choice").value });
      await refreshCurrentPage();
    });

    $("show-diagnostics").addEventListener("change", async function () {
      prefs.diagnostics = $("show-diagnostics").checked;
      await chrome.storage.local.set({ [PREFS_KEY]: prefs });
    });

    $("lang-select").addEventListener("change", async function () {
      prefs.language = $("lang-select").value;
      await chrome.storage.local.set({ [PREFS_KEY]: prefs });
      applyCopy();
      await refreshCurrentPage();
      if (settingsOpen) await renderSettings();
    });

    showView("page");
    await refreshCurrentPage();
  }

  init();
})();

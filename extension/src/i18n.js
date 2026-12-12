// Herman Annotate Extension — bilingual i18n (en / sv), zero dependencies.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanI18n = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STRINGS = {
    en: {
      brand: "Herman Annotate",
      settings: "Settings",
      back: "Back",
      checking: "Checking page…",
      notPaired: "This page is not connected to Herman Annotate.",
      notPairedHint: "Import a .herman file exported from Hermes → Herman Annotate to connect this website.",
      ambiguousPage: "Multiple connections match this page — pick one:",
      grantAccess: "Grant page access",
      startEditing: "Start annotating",
      stopEditing: "Stop annotating",
      connections: "Connected websites",
      noConnections: "No websites connected yet.",
      addSite: "Import .herman file",
      disconnect: "Disconnect",
      statusOnline: "Connected",
      statusUnavailable: "Hermes unreachable",
      statusUnauthorized: "Revoked / unauthorized — import a fresh .herman file",
      statusUnknown: "Checking…",
      passcodeTitle: "Encrypted .herman file",
      passcodeDesc: "Enter the one-time passcode shown in Hermes to decrypt this pairing file:",
      passcodePh: "XXXX-XXXX-XXXX",
      decryptAndContinue: "Decrypt",
      consentTitle: "Connect to Hermes server?",
      consentServer: "Hermes endpoint",
      consentSite: "Website",
      consentEnvs: "Environments",
      consentNote: "Chrome will ask for permission to access this Hermes server and the website origins.",
      confirmConnect: "Approve & connect",
      cancel: "Cancel",
      panelPrefs: "Preferences",
      showDiagnostics: "Show diagnostics in panel (job IDs, SHA-256)",
      language: "Language",
      langAuto: "Auto",
      langEn: "English",
      langSv: "Svenska",
      envStaging: "STAGING",
      envLive: "LIVE",
      envReadonly: "READ-ONLY",
      liveWarning: "You are on the LIVE site. Changes will be sent directly against production.",
      readonlyWarning: "Read-only policy: Hermes will inspect and report without editing the site.",
      pickHint: "Click any element on the page to annotate (max 8 per round).",
      sessionDescPh: "Optional context for this whole round (e.g. Spring campaign refresh)…",
      instructionPh: "Describe what Hermes should change on this element…",
      addPoint: "Add annotation",
      updatePoint: "Save change",
      attachImages: "Attach image",
      rolePublish: "On the page",
      roleReference: "Reference",
      sendAll: "Send to Hermes",
      sending: "Sending…",
      working: "Hermes is working…",
      clearSession: "Clear session",
      confirmLiveSend: "Send annotations for the LIVE site to Hermes?",
      doneLabel: "Verified",
      appliedLabel: "Applied (unverified)",
      failedLabel: "Failed",
      unreportedLabel: "Not reported",
      uncertainLabel: "Check page",
      leaveMonitoring: "Stop watching",
      aboutOpenSource: "Open source",
      close: "Close"
    },
    sv: {
      brand: "Herman Annotate",
      settings: "Inställningar",
      back: "Tillbaka",
      checking: "Kontrollerar sidan…",
      notPaired: "Den här webbsidan är inte kopplad till Herman Annotate.",
      notPairedHint: "Importera en .herman-fil exporterad från Hermes → Herman Annotate för att ansluta sidan.",
      ambiguousPage: "Flera kopplingar matchar sidan — välj en:",
      grantAccess: "Ge sidbehörighet",
      startEditing: "Börja markera",
      stopEditing: "Avsluta markering",
      connections: "Anslutna webbsidor",
      noConnections: "Inga webbsidor anslutna ännu.",
      addSite: "Importera .herman-fil",
      disconnect: "Koppla från",
      statusOnline: "Ansluten",
      statusUnavailable: "Hermes går inte att nå",
      statusUnauthorized: "Återkallad / obehörig — importera en ny .herman-fil",
      statusUnknown: "Kontrollerar…",
      passcodeTitle: "Krypterad .herman-fil",
      passcodeDesc: "Ange engångskoden som visades i Hermes för att dekryptera synkfilen:",
      passcodePh: "XXXX-XXXX-XXXX",
      decryptAndContinue: "Dekryptera",
      consentTitle: "Ansluta till Hermes-servern?",
      consentServer: "Hermes-adress",
      consentSite: "Webbsida",
      consentEnvs: "Miljöer",
      consentNote: "Chrome ber om behörighet för denna Hermes-server och webbsidans adresser.",
      confirmConnect: "Godkänn & anslut",
      cancel: "Avbryt",
      panelPrefs: "Inställningar",
      showDiagnostics: "Visa diagnostik i panelen (jobb-id, SHA-256)",
      language: "Språk",
      langAuto: "Automatisk",
      langEn: "English",
      langSv: "Svenska",
      envStaging: "STAGING",
      envLive: "LIVE",
      envReadonly: "GRANSKNING",
      liveWarning: "Du är på LIVE-sidan. Ändringar skickas mot produktionsmiljön.",
      readonlyWarning: "Endast granskning: Hermes undersöker och rapporterar utan att ändra sidan.",
      pickHint: "Klicka på ett element på sidan för att lägga till en markering (max 8 per runda).",
      sessionDescPh: "Valfri beskrivning för hela rundan (t.ex. Vårkampanj)…",
      instructionPh: "Beskriv vad Hermes ska ändra på det valda elementet…",
      addPoint: "Lägg till punkt",
      updatePoint: "Spara ändring",
      attachImages: "Bifoga bild",
      rolePublish: "På sidan",
      roleReference: "Referens",
      sendAll: "Skicka till Hermes",
      sending: "Skickar…",
      working: "Hermes arbetar…",
      clearSession: "Rensa session",
      confirmLiveSend: "Skicka markeringar för LIVE-sidan till Hermes?",
      doneLabel: "Verifierad",
      appliedLabel: "Utförd (ej verifierad)",
      failedLabel: "Misslyckades",
      unreportedLabel: "Ej rapporterad",
      uncertainLabel: "Kontrollera sidan",
      leaveMonitoring: "Sluta bevaka",
      aboutOpenSource: "Öppen källkod",
      close: "Stäng"
    }
  };

  function resolveLang(pref) {
    const p = String(pref || "auto").trim().toLowerCase();
    if (p === "sv" || p === "en") return p;
    try {
      if (typeof chrome !== "undefined" && chrome.i18n && typeof chrome.i18n.getUILanguage === "function") {
        if (String(chrome.i18n.getUILanguage()).toLowerCase().startsWith("sv")) return "sv";
      }
    } catch (_) {}
    try {
      if (typeof navigator !== "undefined" && String(navigator.language || "").toLowerCase().startsWith("sv")) {
        return "sv";
      }
    } catch (_) {}
    return "en";
  }

  function dict(pref) {
    return STRINGS[resolveLang(pref)] || STRINGS.en;
  }

  return { STRINGS: STRINGS, resolveLang: resolveLang, dict: dict };
});

// Herman Annotate Extension — .herman v2 (and legacy v1) pairing & HTTPS policy.
// Pure, dependency-free UMD module shared between popup, service worker, and Node tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanPair = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const FORMAT_V2 = "herman-annotate";
  const LEGACY_FORMATS = ["herman-site", "agent-herman-site"];
  const MAX_FILE_BYTES = 16384;
  const MAX_URL_LEN = 2048;
  const MAX_INVITE_LEN = 4096;

  function fail(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  function isLoopbackHost(hostname) {
    const h = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
    return h === "localhost" || h.endsWith(".localhost") || h === "127.0.0.1" || h === "::1";
  }

  // Validates endpointUrl: HTTPS required for any remote host; HTTP allowed only for localhost/127.0.0.1.
  function normalizeEndpointUrl(raw) {
    if (typeof raw !== "string" || !raw.trim() || raw.length > MAX_URL_LEN) {
      throw fail("invalid_endpoint_url", "Invalid Hermes endpoint URL.");
    }
    let u;
    try {
      u = new URL(raw.trim());
    } catch (_) {
      throw fail("invalid_endpoint_url", "Invalid Hermes endpoint URL.");
    }
    if (u.username || u.password) {
      throw fail("invalid_endpoint_url", "Endpoint URL must not contain credentials.");
    }
    if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopbackHost(u.hostname))) {
      throw fail("insecure_endpoint", "Remote Hermes endpoints must use https:// (http:// is allowed only for localhost).");
    }
    if (u.search || u.hash) {
      throw fail("invalid_endpoint_url", "Endpoint URL must not contain query or fragment.");
    }
    const cleanPath = (u.pathname || "").replace(/\/+$/, "");
    return u.origin + cleanPath;
  }

  function validateDecodedObject(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw fail("invalid_file", "Pairing file must be a JSON object.");
    }

    const fmt = data.format;
    const ver = String(data.version || "");

    if (fmt === FORMAT_V2 && ver === "2") {
      if (data.encrypted === true) {
        return {
          encrypted: true,
          envelope: data,
          hint: data.hint && typeof data.hint === "object" ? data.hint : {},
        };
      }
      const endpointUrl = normalizeEndpointUrl(data.endpointUrl);
      const invite = typeof data.invite === "string" ? data.invite.trim() : "";
      if (!invite || invite.length > MAX_INVITE_LEN) {
        throw fail("invalid_invite", "Missing or invalid invite token.");
      }
      return {
        encrypted: false,
        endpointUrl: endpointUrl,
        relayUrl: endpointUrl, // back-compat alias
        invite: invite,
        hint: data.hint && typeof data.hint === "object" ? data.hint : {},
      };
    }

    if (LEGACY_FORMATS.indexOf(fmt) !== -1 && ver === "1") {
      const endpointUrl = normalizeEndpointUrl(data.relayUrl);
      const invite = typeof data.invite === "string" ? data.invite.trim() : "";
      if (!invite || invite.length > MAX_INVITE_LEN) {
        throw fail("invalid_invite", "Missing or invalid invite token.");
      }
      return {
        encrypted: false,
        endpointUrl: endpointUrl,
        relayUrl: endpointUrl,
        invite: invite,
        hint: {},
      };
    }

    throw fail("invalid_format", "Unknown or unsupported .herman file format.");
  }

  function parsePairingFile(text) {
    if (typeof text !== "string") throw fail("invalid_file", "File is not text.");
    if (text.length > MAX_FILE_BYTES) throw fail("invalid_file", "File is too large.");
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw fail("invalid_file", "File is not valid JSON.");
    }
    return validateDecodedObject(data);
  }

  async function decryptPairingFile(parsedEncrypted, passcode, cryptoMod) {
    const c = cryptoMod || (typeof globalThis !== "undefined" ? globalThis.HermanCrypto : null);
    if (!c || typeof c.decryptEnvelope !== "function") {
      throw fail("crypto_unavailable", "Crypto module unavailable.");
    }
    const inner = await c.decryptEnvelope(parsedEncrypted.envelope || parsedEncrypted, passcode);
    return validateDecodedObject(inner);
  }

  async function redeemInvite(endpointUrl, invite, opts, fetchImpl) {
    const options = opts && typeof opts === "object" ? opts : {};
    const f = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!f) throw fail("relay_unreachable", "No fetch available.");
    const base = normalizeEndpointUrl(endpointUrl);
    let resp;
    try {
      resp = await f(base + "/v1/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invite: invite,
          deviceName: options.deviceName || "Chrome Browser",
        }),
      });
    } catch (_) {
      throw fail("relay_unreachable", "Could not reach the Hermes Annotate server.");
    }
    let body = {};
    try {
      body = await resp.json();
    } catch (_) {
      body = {};
    }
    if (!resp.ok) {
      const err = (body && body.error) || {};
      throw fail(err.code || "relay_error", err.message || "The server rejected the pairing invite.");
    }
    for (const k of ["deviceId", "siteId", "deviceCredential"]) {
      if (typeof body[k] !== "string" || body[k] === "") {
        throw fail("invalid_pair_response", "The server returned an invalid pairing configuration.");
      }
    }
    const allowedOrigins = Array.isArray(body.allowedOrigins) && body.allowedOrigins.length > 0
      ? body.allowedOrigins.filter(function (o) { return typeof o === "string" && o; })
      : (typeof body.origin === "string" && body.origin ? [body.origin] : []);
    if (allowedOrigins.length === 0) {
      throw fail("invalid_pair_response", "The server returned no authorized website origin.");
    }
    const environments = Array.isArray(body.environments) && body.environments.length > 0
      ? body.environments
      : allowedOrigins.map(function (o) {
          return { id: o, label: "Site", kind: "custom", origin: o, editPolicy: "allow" };
        });

    return {
      deviceId: body.deviceId,
      siteId: body.siteId,
      origin: allowedOrigins[0],
      allowedOrigins: allowedOrigins,
      environments: environments,
      displayName: body.displayName || allowedOrigins[0],
      deviceCredential: body.deviceCredential,
    };
  }

  return {
    FORMAT_V2: FORMAT_V2,
    LEGACY_FORMATS: LEGACY_FORMATS,
    isLoopbackHost: isLoopbackHost,
    normalizeEndpointUrl: normalizeEndpointUrl,
    parsePairingFile: parsePairingFile,
    decryptPairingFile: decryptPairingFile,
    redeemInvite: redeemInvite,
  };
});

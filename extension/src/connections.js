// Herman Annotate Extension — multi-site & multi-environment (Staging/Live) connections.
// Pure UMD module (no DOM, no chrome.*).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanConnections = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORE_KEY = "connections";
  const ACTIVE_KEY = "activeByOrigin";
  const REMOVED_KEY = "removedConnections";
  const LEGACY_SITE_KEY = "site";
  const MIGRATED_KEY = "ha.migrated.connections";

  function str(v) {
    return typeof v === "string" ? v : "";
  }

  function endpointOrigin(url) {
    try {
      return new URL(String(url)).origin;
    } catch (_) {
      return String(url || "").replace(/\/+$/, "");
    }
  }

  function connectionId(endpointUrl, siteId) {
    return endpointOrigin(endpointUrl) + "|" + str(siteId);
  }

  function sameOrigin(a, b) {
    try {
      const x = new URL(String(a));
      const y = new URL(String(b));
      return x.protocol === y.protocol && x.host === y.host;
    } catch (_) {
      return false;
    }
  }

  function normalizeEnvironments(rawEnvs, fallbackOrigins) {
    const out = [];
    const seen = new Set();
    if (Array.isArray(rawEnvs)) {
      for (const e of rawEnvs) {
        if (!e || typeof e !== "object" || !str(e.origin)) continue;
        const orig = endpointOrigin(e.origin);
        if (seen.has(orig)) continue;
        seen.add(orig);
        out.push({
          id: str(e.id) || orig,
          label: str(e.label) || (e.kind === "staging" ? "Staging" : e.kind === "live" ? "Live" : "Site"),
          kind: str(e.kind) || "custom",
          origin: orig,
          editPolicy: str(e.editPolicy) || "allow",
        });
      }
    }
    for (const o of fallbackOrigins || []) {
      const orig = endpointOrigin(o);
      if (orig && !seen.has(orig)) {
        seen.add(orig);
        out.push({ id: orig, label: "Site", kind: "custom", origin: orig, editPolicy: "allow" });
      }
    }
    return out;
  }

  function normalizeConnection(raw) {
    if (!raw || typeof raw !== "object") return null;
    const siteId = str(raw.siteId);
    const endpointUrl = str(raw.endpointUrl || raw.relayUrl);
    const rawOrigins = Array.isArray(raw.allowedOrigins) && raw.allowedOrigins.length
      ? raw.allowedOrigins.map(str).filter(Boolean)
      : (str(raw.origin) ? [str(raw.origin)] : []);
    if (!siteId || !endpointUrl || rawOrigins.length === 0) return null;

    const environments = normalizeEnvironments(raw.environments, rawOrigins);
    const allowedOrigins = environments.map(function (e) { return e.origin; });

    return {
      connectionId: str(raw.connectionId) || connectionId(endpointUrl, siteId),
      endpointUrl: endpointUrl,
      relayUrl: endpointUrl, // compat alias
      relayOrigin: endpointOrigin(endpointUrl),
      siteId: siteId,
      deviceId: str(raw.deviceId),
      origin: allowedOrigins[0],
      allowedOrigins: allowedOrigins,
      environments: environments,
      displayName: str(raw.displayName) || allowedOrigins[0],
      deviceCredential: str(raw.deviceCredential),
      createdAt: str(raw.createdAt),
      updatedAt: str(raw.updatedAt),
    };
  }

  function normalizeMap(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const key of Object.keys(raw)) {
      const c = normalizeConnection(raw[key]);
      if (c) out[c.connectionId] = c;
    }
    return out;
  }

  function matchesOrigin(conn, pageOrigin) {
    if (!conn || !pageOrigin) return false;
    const list = Array.isArray(conn.allowedOrigins) && conn.allowedOrigins.length
      ? conn.allowedOrigins
      : [conn.origin];
    return list.some(function (o) { return sameOrigin(o, pageOrigin); });
  }

  function environmentForOrigin(conn, pageOrigin) {
    if (!conn || !pageOrigin) return null;
    for (const env of conn.environments || []) {
      if (sameOrigin(env.origin, pageOrigin)) return env;
    }
    return { id: pageOrigin, label: "Site", kind: "custom", origin: endpointOrigin(pageOrigin), editPolicy: "allow" };
  }

  function resolveForOrigin(connections, activeByOrigin, pageOrigin) {
    const map = connections || {};
    const matches = Object.keys(map)
      .filter(function (id) { return matchesOrigin(map[id], pageOrigin); })
      .sort();
    if (matches.length === 0) {
      return { connection: null, environment: null, candidates: [], ambiguous: false, chosenBy: null };
    }
    if (matches.length === 1) {
      const c = map[matches[0]];
      return {
        connection: c,
        environment: environmentForOrigin(c, pageOrigin),
        candidates: matches,
        ambiguous: false,
        chosenBy: "only",
      };
    }
    const normOrigin = endpointOrigin(pageOrigin);
    const chosen = activeByOrigin && (activeByOrigin[normOrigin] || activeByOrigin[pageOrigin]);
    if (chosen && matches.indexOf(chosen) !== -1) {
      const c = map[chosen];
      return {
        connection: c,
        environment: environmentForOrigin(c, pageOrigin),
        candidates: matches,
        ambiguous: false,
        chosenBy: "explicit",
      };
    }
    return { connection: null, environment: null, candidates: matches, ambiguous: true, chosenBy: null };
  }

  function allOrigins(connections) {
    const seen = new Set();
    const out = [];
    for (const id of Object.keys(connections || {})) {
      const c = connections[id];
      for (const o of c.allowedOrigins || [c.origin]) {
        const norm = endpointOrigin(o);
        if (norm && !seen.has(norm)) {
          seen.add(norm);
          out.push(norm);
        }
      }
    }
    return out;
  }

  function upsert(connections, connection) {
    const c = normalizeConnection(connection);
    const out = Object.assign({}, connections || {});
    if (!c) return out;
    const prev = out[c.connectionId] || {};
    out[c.connectionId] = Object.assign({}, prev, c, {
      createdAt: prev.createdAt || c.createdAt,
      updatedAt: c.updatedAt || new Date().toISOString(),
    });
    return out;
  }

  function without(connections, activeByOrigin, id) {
    const conns = Object.assign({}, connections || {});
    delete conns[id];
    const active = {};
    for (const orig of Object.keys(activeByOrigin || {})) {
      if (activeByOrigin[orig] !== id) active[orig] = activeByOrigin[orig];
    }
    return { connections: conns, activeByOrigin: active };
  }

  function setActive(activeByOrigin, origin, id) {
    const active = Object.assign({}, activeByOrigin || {});
    const norm = endpointOrigin(origin);
    if (id) active[norm] = id;
    else delete active[norm];
    return active;
  }

  function statusFromProbe(probe) {
    if (!probe) return "unknown";
    if (probe.ok) return "online";
    const code = probe.error && probe.error.code;
    switch (code) {
      case "relay_unreachable":
      case "timeout":
        return "unavailable";
      case "invalid_credential":
      case "device_revoked":
      case "credential_expired":
      case "device_out_of_scope":
      case "site_disabled":
      case "site_not_found":
        return "unauthorized";
      default:
        return "unknown";
    }
  }

  return {
    STORE_KEY: STORE_KEY,
    ACTIVE_KEY: ACTIVE_KEY,
    REMOVED_KEY: REMOVED_KEY,
    LEGACY_SITE_KEY: LEGACY_SITE_KEY,
    MIGRATED_KEY: MIGRATED_KEY,
    endpointOrigin: endpointOrigin,
    connectionId: connectionId,
    sameOrigin: sameOrigin,
    normalizeConnection: normalizeConnection,
    normalizeMap: normalizeMap,
    matchesOrigin: matchesOrigin,
    environmentForOrigin: environmentForOrigin,
    resolveForOrigin: resolveForOrigin,
    allOrigins: allOrigins,
    upsert: upsert,
    without: without,
    setActive: setActive,
    statusFromProbe: statusFromProbe,
  };
});

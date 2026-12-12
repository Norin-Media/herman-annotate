// Herman Annotate Extension — job-monitoring helpers (pure, no chrome.*).
// Supports both Hermes 1.0 raw Result responses and legacy V1 { payload } wrappers.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanMonitor = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const POLL_INTERVAL_MS = 1000;
  const HEARTBEAT_INTERVAL_MS = 5000;

  function isTerminal(status) {
    return status === "done" || status === "error";
  }

  function isUncertain(status) {
    return status === "uncertain";
  }

  function badgeFor(status) {
    switch (status) {
      case "accepted":
      case "working":
      case "paused":
        return "…";
      case "done":
        return "✓";
      case "error":
        return "!";
      case "uncertain":
        return "?";
      default:
        return "";
    }
  }

  function titleFor(status) {
    switch (status) {
      case "accepted": return "Herman Annotate: queued for Hermes…";
      case "working": return "Herman Annotate: Hermes is working…";
      case "paused": return "Herman Annotate: monitoring paused (will resume)";
      case "done": return "Herman Annotate: round completed";
      case "error": return "Herman Annotate: round failed";
      case "uncertain": return "Herman Annotate: check page result";
      default: return "Herman Annotate";
    }
  }

  function parseRetryAfterMs(headers) {
    if (!headers || typeof headers.get !== "function") return 0;
    const raw = headers.get("Retry-After") || headers.get("retry-after");
    if (!raw) return 0;
    const trimmed = String(raw).trim();
    if (/^\d+$/.test(trimmed)) {
      return Math.max(1000, Math.min(60000, Number(trimmed) * 1000));
    }
    const ts = Date.parse(trimmed);
    if (!Number.isNaN(ts)) {
      return Math.max(1000, Math.min(60000, ts - Date.now()));
    }
    return 0;
  }

  function pollOnce(fetchFn, endpointUrl, authHeaders, jobId) {
    const base = String(endpointUrl || "").replace(/\/+$/, "");
    return fetchFn(base + "/v1/jobs/" + encodeURIComponent(jobId), { headers: authHeaders }).then(
      function (resp) {
        if (resp.status === 401 || resp.status === 403) {
          return {
            transient: false,
            status: "error",
            payload: { status: "error", error: { code: "unauthorized", message: "Browser authorization was revoked." } },
          };
        }
        if (resp.status === 404) {
          return {
            transient: false,
            status: "error",
            payload: { status: "error", error: { code: "job_not_found", message: "Annotation job was not found on the server." } },
          };
        }
        if (resp.status === 429 || resp.status >= 500) {
          return {
            transient: true,
            code: resp.status === 429 ? "rate_limited" : "server_unavailable",
            retryAfterMs: parseRetryAfterMs(resp.headers),
          };
        }
        const isOk = typeof resp.ok === "boolean" ? resp.ok : (resp.status >= 200 && resp.status < 300);
        if (!isOk) {
          return resp.json().then(
            function (body) {
              const err = (body && body.error) || {};
              return {
                transient: false,
                status: "error",
                payload: {
                  status: "error",
                  error: { code: err.code || "http_error", message: err.message || "HTTP " + resp.status },
                },
              };
            },
            function () {
              return {
                transient: false,
                status: "error",
                payload: { status: "error", error: { code: "http_error", message: "HTTP " + resp.status } },
              };
            }
          );
        }
        return resp.json().then(
          function (body) {
            const payload = (body && body.payload && typeof body.payload === "object") ? body.payload : (body || {});
            const st = typeof payload.status === "string" && payload.status ? payload.status : null;
            if (!st) {
              return { transient: true, code: "invalid_response", retryAfterMs: 0 };
            }
            return { transient: false, status: st, payload: payload };
          },
          function () {
            return { transient: true, code: "invalid_json", retryAfterMs: 0 };
          }
        );
      },
      function () {
        return { transient: true, code: "relay_unreachable", retryAfterMs: 0 };
      }
    );
  }

  return {
    POLL_INTERVAL_MS: POLL_INTERVAL_MS,
    HEARTBEAT_INTERVAL_MS: HEARTBEAT_INTERVAL_MS,
    isTerminal: isTerminal,
    isUncertain: isUncertain,
    badgeFor: badgeFor,
    titleFor: titleFor,
    parseRetryAfterMs: parseRetryAfterMs,
    pollOnce: pollOnce,
  };
});

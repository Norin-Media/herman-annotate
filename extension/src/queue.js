// Herman Annotate Extension — queue helpers (pure, no DOM).
// Fixed: preserves attachment `role` ("publish" | "reference") on serialize & updateInstruction.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanQueue = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX = 8;
  const TRACKING = /^(utm_|fbclid|gclid|mc_cid|mc_eid|_ga$|_gl$)/;

  function pageId(url) {
    try {
      const u = new URL(url);
      let id = u.origin + u.pathname;
      if (/^#!?\//.test(u.hash)) id += u.hash;
      const q = cleanSearch(u.search);
      if (q) id += "?" + q;
      return id;
    } catch (_) {
      return "";
    }
  }

  function cleanSearch(search) {
    if (!search) return "";
    const params = new URLSearchParams(search);
    for (const k of Array.from(params.keys())) {
      if (TRACKING.test(k)) params.delete(k);
    }
    return params.toString();
  }

  function serialize(queue) {
    return (queue || []).map(function (a) {
      const o = { annotationId: a.annotationId, instruction: a.instruction, target: a.target };
      if (a.result) o.result = a.result;
      if (a.attachments && a.attachments.length) {
        o.attachments = a.attachments.map(function (img) {
          const keep = { localId: img.localId, name: img.name, size: img.size };
          ["type", "format", "sha256", "attachmentId", "contentType", "bytes", "role"].forEach(function (k) {
            if (img[k] !== undefined && img[k] !== null && img[k] !== "") keep[k] = img[k];
          });
          return keep;
        });
      }
      return o;
    });
  }

  function addToQueue(queue, annotation) {
    if (queue.length >= MAX) return null;
    return queue.concat([annotation]);
  }

  function removeFromQueue(queue, annotationId) {
    return queue.filter(function (a) {
      return a.annotationId !== annotationId;
    });
  }

  function updateInstruction(queue, annotationId, instruction, attachments) {
    return queue.map(function (a) {
      if (a.annotationId !== annotationId) return a;
      const next = Object.assign({}, a, { instruction: instruction });
      if (attachments !== undefined) next.attachments = attachments;
      return next;
    });
  }

  function markProcessing(queue) {
    return queue.map(function (a) {
      return Object.assign({}, a, { result: { status: "processing" } });
    });
  }

  function markUncertain(queue) {
    return queue.map(function (a) {
      return Object.assign({}, a, { result: { status: "unknown" } });
    });
  }

  function applyResults(queue, annotationResults, opts) {
    const inProgress = !!(opts && opts.inProgress);
    const byId = {};
    for (const r of annotationResults || []) {
      if (r && r.annotationId) byId[r.annotationId] = r;
    }
    return queue.map(function (a) {
      const r = byId[a.annotationId];
      if (!r) {
        if (inProgress) return a;
        return Object.assign({}, a, { result: { status: "unknown" } });
      }
      if (r.status === "done") {
        return Object.assign({}, a, {
          result: { status: "done", summary: r.summary, verification: r.verification },
        });
      }
      if (r.status === "unknown") {
        return Object.assign({}, a, {
          result: { status: "unknown", summary: r.summary || "" },
        });
      }
      return Object.assign({}, a, { result: { status: "error", error: r.error } });
    });
  }

  return {
    MAX: MAX,
    pageId: pageId,
    serialize: serialize,
    addToQueue: addToQueue,
    removeFromQueue: removeFromQueue,
    updateInstruction: updateInstruction,
    markProcessing: markProcessing,
    markUncertain: markUncertain,
    applyResults: applyResults,
  };
});

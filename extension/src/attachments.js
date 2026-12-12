// Agent Herman Extension — attachments (pure, no DOM, no storage).
//
// Everything here is about one thing: an annotation may carry images. The files
// themselves live in the extension's own binary storage (see files.js) — never as
// base64 in chrome.storage.local, whose quota is a few megabytes. What the queue
// document keeps is a reference per image: a local id, the original name, the
// format, the size and, once it has been uploaded, the Relay's attachmentId.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanAttachments = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // The Relay's limits, mirrored so the panel can say no before it wastes a
  // minute of the user's time. The Relay is still the one that decides.
  const MAX_FILES = 20;
  const MAX_BYTES = 25 * 1024 * 1024;

  // Formats sprint 1 accepts. A browser's File.type is empty for .jxl, and can
  // be wrong for a renamed file, so the extension decides by the name first and
  // falls back to the MIME type. The Relay decides from the bytes.
  const FORMATS = [
    { key: "jpeg", label: "JPEG", mime: "image/jpeg", exts: ["jpg", "jpeg"] },
    { key: "png", label: "PNG", mime: "image/png", exts: ["png"] },
    { key: "webp", label: "WebP", mime: "image/webp", exts: ["webp"] },
    { key: "avif", label: "AVIF", mime: "image/avif", exts: ["avif"] },
    { key: "jxl", label: "JPEG XL", mime: "image/jxl", exts: ["jxl"] },
    { key: "gif", label: "GIF", mime: "image/gif", exts: ["gif"] },
  ];

  const ACCEPT = FORMATS.map(function (f) {
    return f.exts.map(function (e) {
      return "." + e;
    }).join(",");
  }).join(",") + "," + FORMATS.map(function (f) {
    return f.mime;
  }).join(",");

  function extOf(name) {
    const m = /\.([A-Za-z0-9]+)$/.exec(String(name || "").trim());
    return m ? m[1].toLowerCase() : "";
  }

  // formatOf names the format of a picked file, or returns null when it is not
  // one the channel accepts. Name first (a .jxl has no reliable type), then MIME.
  function formatOf(name, type) {
    const ext = extOf(name);
    for (const f of FORMATS) {
      if (f.exts.indexOf(ext) >= 0) return f;
    }
    const t = String(type || "").toLowerCase();
    for (const f of FORMATS) {
      if (f.mime === t) return f;
    }
    return null;
  }

  function humanSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + " kB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
  }

  function newLocalId() {
    let hex;
    try {
      hex = globalThis.crypto.randomUUID().replace(/-/g, "");
    } catch (_) {
      hex = Math.random().toString(16).slice(2) + Date.now().toString(16);
    }
    return "img_" + hex.slice(0, 16);
  }

  // The role decides what the agent may do with the image. "publish" puts it on
  // the page at the point the user picked and is verified there; "reference" is
  // context the agent may look at — a screenshot of what the page should look
  // like — and is never required to appear on the page.
  const ROLE_PUBLISH = "publish";
  const ROLE_REFERENCE = "reference";

  // A click on an image defaults to publish: replacing it is what the user
  // usually means. Anywhere else an attachment is context for the instruction,
  // so a screenshot does not turn a text change into an image requirement.
  function defaultRoleFor(elementType) {
    return String(elementType || "").toLowerCase() === "img" ? ROLE_PUBLISH : ROLE_REFERENCE;
  }

  function roleOf(item) {
    return item && item.role === ROLE_REFERENCE ? ROLE_REFERENCE : ROLE_PUBLISH;
  }

  function setRole(list, localId, role) {
    return (list || []).map(function (a) {
      if (a.localId !== localId) return a;
      return Object.assign({}, a, { role: role === ROLE_REFERENCE ? ROLE_REFERENCE : ROLE_PUBLISH });
    });
  }

  // validate answers "may this file be added to a point that already has count
  // images?" — the same rule the Relay enforces, counted over the images the
  // point holds now.
  function validate(file, count) {
    if (!file) return { ok: false, error: "no_file" };
    const fmt = formatOf(file.name, file.type);
    if (!fmt) return { ok: false, error: "unsupported_format", name: file.name };
    if (Number(file.size) > MAX_BYTES) return { ok: false, error: "too_large", name: file.name };
    if (Number(count) >= MAX_FILES) return { ok: false, error: "too_many", name: file.name };
    return { ok: true, format: fmt };
  }

  // metadata is what the queue document keeps for one image.
  function metadata(file, localId, extra) {
    const fmt = formatOf(file && file.name, file && file.type);
    const base = {
      localId: localId || newLocalId(),
      name: (file && file.name) || "image",
      type: (file && file.type) || (fmt ? fmt.mime : ""),
      format: fmt ? fmt.label : "",
      size: Number((file && file.size) || 0),
    };
    return Object.assign(base, extra || {});
  }

  // refs turns a point's images into the job's attachment references. Only
  // uploaded images have an attachmentId; a round is never sent with an image
  // that has none.
  function refs(list) {
    return (list || [])
      .filter(function (a) {
        return a && a.attachmentId;
      })
      .map(function (a) {
        const ref = {
          attachmentId: a.attachmentId,
          name: a.name,
          contentType: a.contentType || a.type || "",
          bytes: a.bytes || a.size || 0,
          role: roleOf(a),
        };
        if (a.sha256) ref.sha256 = a.sha256;
        return ref;
      });
  }

  // pending lists the images that still need an upload (never uploaded, or
  // uploaded with different bytes than the ones stored now).
  function pending(list) {
    return (list || []).filter(function (a) {
      return a && !a.attachmentId;
    });
  }

  function allUploaded(list) {
    return pending(list).length === 0;
  }

  function withFile(list, item) {
    const out = (list || []).filter(function (a) {
      return a.localId !== item.localId;
    });
    out.push(item);
    return out;
  }

  function withoutFile(list, localId) {
    return (list || []).filter(function (a) {
      return a.localId !== localId;
    });
  }

  function findByLocalId(list, localId) {
    for (const a of list || []) {
      if (a.localId === localId) return a;
    }
    return null;
  }

  function describe(list) {
    const n = (list || []).length;
    if (n === 0) return "";
    let bytes = 0;
    for (const a of list) bytes += Number(a.size || 0);
    return n + (n === 1 ? " image" : " images") + " · " + humanSize(bytes);
  }

  // The panel and the service worker agree on these messages. The message kind
  // lives in `type`; the file's MIME type must therefore have its own field. A
  // second `type` key in the same literal silently overwrote the message kind,
  // the worker did not recognise the message, and the image disappeared without
  // an error anywhere. These builders make that mistake impossible.
  function chunkMessage(item) {
    return {
      type: "attachChunk",
      localId: item.localId,
      index: item.index,
      total: item.total,
      mimeType: item.mimeType || "",
      data: item.data,
    };
  }

  function finishMessage(localId) {
    return { type: "attachFinish", localId: localId };
  }

  function uploadItem(annotationId, img) {
    return {
      annotationId: annotationId,
      localId: img.localId,
      name: img.name,
      mimeType: img.type || "",
      size: img.size,
    };
  }

  function totalCount(queue) {
    let n = 0;
    for (const a of queue || []) n += (a.attachments || []).length;
    return n;
  }

  return {
    MAX_FILES: MAX_FILES,
    MAX_BYTES: MAX_BYTES,
    FORMATS: FORMATS,
    ACCEPT: ACCEPT,
    extOf: extOf,
    formatOf: formatOf,
    humanSize: humanSize,
    newLocalId: newLocalId,
    ROLE_PUBLISH: ROLE_PUBLISH,
    ROLE_REFERENCE: ROLE_REFERENCE,
    defaultRoleFor: defaultRoleFor,
    roleOf: roleOf,
    setRole: setRole,
    validate: validate,
    metadata: metadata,
    refs: refs,
    pending: pending,
    allUploaded: allUploaded,
    withFile: withFile,
    withoutFile: withoutFile,
    findByLocalId: findByLocalId,
    describe: describe,
    totalCount: totalCount,
    chunkMessage: chunkMessage,
    finishMessage: finishMessage,
    uploadItem: uploadItem,
  };
});

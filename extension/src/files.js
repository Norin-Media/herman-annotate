// Agent Herman Extension — the extension's own binary storage.
//
// Images picked on a page must not live in chrome.storage.local (a few MB of
// quota, and JSON only) and must not live in the page's own IndexedDB either:
// a content script shares storage with the site, so the site could read the
// user's files. They go here instead — an IndexedDB database owned by the
// extension, written only by the service worker.
//
// Chunks arrive as base64 in separate messages, so a worker that is stopped
// between two chunks loses nothing: each chunk is written before the next one is
// asked for.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanFiles = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DB_NAME = "herman-files";
  const DB_VERSION = 1;
  const STORE = "blobs";

  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error);
      };
    });
    return dbPromise;
  }

  function tx(mode) {
    return open().then(function (db) {
      return db.transaction(STORE, mode).objectStore(STORE);
    });
  }

  function put(key, value) {
    return tx("readwrite").then(function (store) {
      return new Promise(function (resolve, reject) {
        const req = store.put(value, key);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function get(key) {
    return tx("readonly").then(function (store) {
      return new Promise(function (resolve, reject) {
        const req = store.get(key);
        req.onsuccess = function () {
          resolve(req.result == null ? null : req.result);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function del(key) {
    return tx("readwrite").then(function (store) {
      return new Promise(function (resolve, reject) {
        const req = store.delete(key);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function keys() {
    return tx("readonly").then(function (store) {
      return new Promise(function (resolve, reject) {
        const req = store.getAllKeys();
        req.onsuccess = function () {
          resolve(Array.from(req.result || []));
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function chunkKey(localId, index) {
    return "chunk:" + localId + ":" + index;
  }

  function blobKey(localId) {
    return "blob:" + localId;
  }

  function bytesOf(base64) {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // putChunk writes one part of a file. The last chunk replaces whatever parts
  // were there with the assembled Blob, so a completed upload costs one record
  // and a retried file transfer simply overwrites the old parts.
  function putChunk(localId, index, total, base64, type) {
    return put(chunkKey(localId, index), { data: base64, type: type || "" }).then(function () {
      if (index + 1 < total) return { done: false };
      const parts = [];
      for (let i = 0; i < total; i++) parts.push(chunkKey(localId, i));
      return Promise.all(parts.map(get)).then(function (chunks) {
        const buffers = chunks.map(function (c) {
          return bytesOf((c && c.data) || "");
        });
        const blob = new Blob(buffers, { type: type || "application/octet-stream" });
        return put(blobKey(localId), blob).then(function () {
          return Promise.all(parts.map(del)).then(function () {
            return { done: true, bytes: blob.size };
          });
        });
      });
    });
  }

  function getBlob(localId) {
    return get(blobKey(localId));
  }

  function drop(localId) {
    return del(blobKey(localId));
  }

  function sha256Hex(blob) {
    return blob.arrayBuffer().then(function (buf) {
      return crypto.subtle.digest("SHA-256", buf);
    }).then(function (digest) {
      return Array.from(new Uint8Array(digest)).map(function (b) {
        return b.toString(16).padStart(2, "0");
      }).join("");
    });
  }

  return {
    putChunk: putChunk,
    getBlob: getBlob,
    drop: drop,
    keys: keys,
    sha256Hex: sha256Hex,
    _dbName: DB_NAME,
  };
});

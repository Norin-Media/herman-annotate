// Herman Annotate Extension — Web Crypto AES-256-GCM + PBKDF2-SHA256 decryption
// for encrypted .herman v2 files. Zero external dependencies; matches core/pairing.py.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanCrypto = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const AAD_TEXT = "herman-annotate:v2";
  const MIN_ITERATIONS = 100000;
  const MAX_ITERATIONS = 2000000;

  function fail(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  function b64ToBytes(b64) {
    if (typeof b64 !== "string" || !b64) throw fail("invalid_file", "Invalid base64 field.");
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function getSubtle() {
    if (globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto.subtle;
    throw fail("crypto_unavailable", "Web Crypto API is unavailable.");
  }

  async function decryptEnvelope(envelope, passcode) {
    if (!envelope || typeof envelope !== "object" || envelope.encrypted !== true) {
      throw fail("not_encrypted", "Pairing file is not encrypted.");
    }
    const kdf = envelope.kdf;
    const cipher = envelope.cipher;
    if (!kdf || !cipher || kdf.alg !== "PBKDF2-SHA256" || cipher.alg !== "AES-256-GCM") {
      throw fail("unsupported_cipher", "Unsupported encryption algorithm.");
    }
    const iterations = Number(kdf.iterations);
    if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
      throw fail("invalid_kdf", "Invalid PBKDF2 iteration count.");
    }

    const code = String(passcode || "").trim();
    if (!code) throw fail("passcode_required", "Please enter the passcode.");

    const salt = b64ToBytes(kdf.salt);
    const iv = b64ToBytes(cipher.iv);
    const ciphertext = b64ToBytes(cipher.ciphertext);
    if (salt.length < 16 || iv.length !== 12 || ciphertext.length < 17) {
      throw fail("invalid_file", "Invalid encryption metadata.");
    }

    const subtle = getSubtle();
    const enc = new TextEncoder();

    async function tryDecrypt(candidate) {
      const keyMaterial = await subtle.importKey("raw", enc.encode(candidate), "PBKDF2", false, ["deriveKey"]);
      const aesKey = await subtle.deriveKey(
        { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
      );
      return subtle.decrypt(
        { name: "AES-GCM", iv: iv, additionalData: enc.encode(AAD_TEXT) },
        aesKey,
        ciphertext
      );
    }

    let plainBuf;
    try {
      plainBuf = await tryDecrypt(code);
    } catch (_) {
      // Friendly fallback for auto-generated XXXX-XXXX-XXXX codes typed in lowercase or with spaces
      const m = /^([a-z0-9]{4})[\s-]?([a-z0-9]{4})[\s-]?([a-z0-9]{4})$/i.exec(code);
      const canonical = m ? (m[1] + "-" + m[2] + "-" + m[3]).toUpperCase() : "";
      if (canonical && canonical !== code) {
        try {
          plainBuf = await tryDecrypt(canonical);
        } catch (__) {
          throw fail("wrong_passcode", "Incorrect passcode or corrupted pairing file.");
        }
      } else {
        throw fail("wrong_passcode", "Incorrect passcode or corrupted pairing file.");
      }
    }

    let decoded;
    try {
      decoded = JSON.parse(new TextDecoder().decode(plainBuf));
    } catch (_) {
      throw fail("invalid_file", "Decrypted payload is not valid JSON.");
    }
    return decoded;
  }

  return { decryptEnvelope: decryptEnvelope, AAD_TEXT: AAD_TEXT };
});

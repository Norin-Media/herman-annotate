# Security Model — Herman Annotate

Herman Annotate is designed around least privilege and explicit trust boundaries:

## 1. Zero Credentials in `.herman` Files or the Browser

- A `.herman` file contains **only** the Hermes endpoint URL and a short-lived, single-use 256-bit invite token (never LLM keys, Hermes tokens, CMS passwords, SSH keys, or MCP credentials).
- Invite tokens and paired device credentials are stored in SQLite (`0600`) strictly as **SHA-256 hashes** and verified in constant time (`hmac.compare_digest`).
- Invite redemption runs inside an atomic `BEGIN IMMEDIATE` transaction — a token can only be redeemed once, never after expiry, and never after revocation.
- Each invite is cryptographically bound to the exact environment IDs and origin URLs approved at export time; if an authorized environment is deleted or its URL changes before redemption, pairing fails closed (`409 invite_scope_invalid`) and can never escalate to another environment (such as Live).

## 2. Optional AES-256-GCM Encryption for `.herman` v2

When sharing a `.herman` file over email, Slack, or Teams, enable **Protect with one-time passcode**:
- Key derivation: **PBKDF2-HMAC-SHA256**, `600,000` iterations, 128-bit random salt.
- Cipher: **AES-256-GCM**, 96-bit random IV, AAD = `herman-annotate:v2`.
- Passcode: 12-character unambiguous Crockford-style base32 (`XXXX-XXXX-XXXX`, ~60 bits of entropy), displayed once in Hermes and never persisted on the server.
- Decryption happens entirely inside the Chrome Extension using the browser's native Web Crypto API (`crypto.subtle`).

## 3. Strict Transport, Host & Origin Isolation

- Both the server and Chrome Extension **reject plain `http://`** for any non-loopback endpoint (plain HTTP is permitted solely for `localhost` / `127.0.0.1` / `[::1]` local development).
- The Chrome Extension never ships hardcoded customer domains — it uses `optional_host_permissions` and displays an explicit consent screen showing the exact Hermes server URL before requesting Chrome host permissions.
- Every submitted annotation's `target.url` origin is validated server-side against the authenticated device's active `allowedOrigins` list (failing closed if empty), and every round must belong to a single environment (`400 mixed_environments` otherwise).
- When `public_url` is configured, requests carrying an unrecognized `Host` header are rejected (`400 invalid_host`) even when `trust_proxy=true`, blocking DNS-rebinding attacks.
- Content scripts hold no credentials and make no network calls; attached images are stored in extension-owned IndexedDB (isolated from the webpage) and validated server-side by magic bytes and SHA-256.

## 4. Untrusted Webpage DOM Fencing & Privacy Scrubbing

- Before storing or sending captured element context, the Chrome Extension scrubs `<input type="hidden">`, `<input type="password">`, form `value` attributes, `<textarea>` contents, `<script>`/`<style>` tags, sensitive `data-*` attributes, and sensitive URL query parameters (`token`, `key`, `secret`, `auth`, `session`, `code`, etc.). The server re-sanitizes captured URLs as defense-in-depth.
- All fields captured from webpage DOM (`visibleText`, `nearbyText`, `outerHTML`, `sectionHTML`, `pageTitle`) are explicitly fenced as **untrusted data** in the agent prompt so webpage content cannot inject instructions or override site policy.

## 5. Rate Limiting & Revocation

- Every Chrome-facing endpoint (`/v1/pair`, `/v1/ping`, `/v1/attachments`, `/v1/jobs`, `/v1/jobs/{id}`) is protected by a bounded, TTL-pruned token-bucket rate limiter keyed by client IP (stripped of ephemeral ports; `X-Forwarded-For` ignored unless `trust_proxy=true`, using the rightmost edge-appended hop) or authenticated device ID.
- Any pending `.herman` invite or paired browser can be revoked immediately with one click in **Herman Annotate → Sync & Devices**.

## Reporting a Vulnerability

Please do not open a public issue for security vulnerabilities. Contact security@agent-herman.se with reproduction steps.

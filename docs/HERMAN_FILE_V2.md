# `.herman` v2 Pairing File Specification

A `.herman` file pairs **one Chrome browser** with **one website** (and its authorized Staging/Live environments) managed by a Hermes 1.0 agent.

## Unencrypted `.herman` v2

```json
{
  "format": "herman-annotate",
  "version": "2",
  "encrypted": false,
  "endpointUrl": "https://annotate.example.com",
  "invite": "ha_inv_<64 hex chars>",
  "hint": {
    "siteName": "Acme Clinic",
    "environments": [
      {
        "label": "Staging",
        "kind": "staging",
        "origin": "https://staging.example.com",
        "editPolicy": "allow"
      }
    ],
    "expiresAt": "2026-12-13T12:00:00Z"
  }
}
```

> `hint` is display-only for the browser's pre-pairing consent screen. After `POST /v1/pair`, the server response is strictly authoritative for `siteId`, `deviceId`, `allowedOrigins`, `environments`, and `deviceCredential`.

## Encrypted `.herman` v2 (AES-256-GCM)

```json
{
  "format": "herman-annotate",
  "version": "2",
  "encrypted": true,
  "kdf": {
    "alg": "PBKDF2-SHA256",
    "iterations": 600000,
    "salt": "<16-byte base64>"
  },
  "cipher": {
    "alg": "AES-256-GCM",
    "iv": "<12-byte base64>",
    "ciphertext": "<base64 ciphertext + 16-byte GCM tag>"
  },
  "hint": {
    "siteName": "Acme Clinic",
    "expiresAt": "2026-12-13T12:00:00Z"
  }
}
```

- **AAD:** UTF-8 bytes of `"herman-annotate:v2"`.
- **Plaintext:** UTF-8 JSON of the unencrypted `.herman` v2 object above.

## Backwards Compatibility

The Chrome Extension continues to parse legacy `.herman` / `.agent-herman` v1 files (`format: "herman-site"` or `"agent-herman-site"`, `version: "1"`), while enforcing the same strict HTTPS policy (plain `http://` only for loopback).

"""Secure .herman v2 pairing file creation, AES-256-GCM encryption, and validation.

Interoperates byte-for-byte with Chrome's Web Crypto API (PBKDF2-SHA256 + AES-256-GCM).
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
from typing import Any

from .config import normalize_endpoint_url

FORMAT_V2 = "herman-annotate"
LEGACY_FORMATS = ("herman-site", "agent-herman-site")
VERSION_V2 = "2"
VERSION_V1 = "1"
MAX_FILE_BYTES = 16_384

# Human-friendly unambiguous Crockford-style base32 alphabet (no 0/O/1/I/L)
_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
KDF_ALGORITHM = "PBKDF2-SHA256"
KDF_ITERATIONS = 600_000
CIPHER_ALGORITHM = "AES-256-GCM"
AAD_BYTES = b"herman-annotate:v2"

# Preset TTLs offered in the UI (seconds)
PRESET_TTL_SECONDS: dict[str, int] = {
    "2h": 2 * 3600,
    "24h": 24 * 3600,
    "48h": 48 * 3600,
    "7d": 7 * 24 * 3600,
}
MIN_TTL_SECONDS = 900       # 15 minutes
MAX_TTL_SECONDS = 30 * 86400  # 30 days


class PairingError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def hash_token(token: str) -> str:
    """Return hex SHA-256 hash of a high-entropy bearer/invite token."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def mint_invite_token() -> str:
    """Mint a 256-bit single-use invite token."""
    return "ha_inv_" + secrets.token_hex(32)


def mint_device_credential() -> str:
    """Mint a 256-bit site-scoped device credential."""
    return "ha_dev_" + secrets.token_hex(32)


def generate_passcode() -> str:
    """Generate a high-entropy, easy-to-transcribe passcode: XXXX-XXXX-XXXX (~60 bits)."""
    groups = ["".join(secrets.choice(_CODE_ALPHABET) for _ in range(4)) for _ in range(3)]
    return "-".join(groups)


def normalize_passcode(passcode: str) -> str:
    """Normalize user-typed passcode (trim whitespace; keep case-sensitive if custom)."""
    return str(passcode or "").strip()


def validate_ttl_seconds(ttl_seconds: int) -> int:
    try:
        val = int(ttl_seconds)
    except (TypeError, ValueError) as exc:
        raise PairingError("invalid_ttl", "TTL must be an integer number of seconds.") from exc
    if val < MIN_TTL_SECONDS or val > MAX_TTL_SECONDS:
        raise PairingError(
            "invalid_ttl",
            f"TTL must be between {MIN_TTL_SECONDS}s (15 min) and {MAX_TTL_SECONDS}s (30 days).",
        )
    return val


def _derive_aes_key(passcode: str, salt: bytes, iterations: int = KDF_ITERATIONS) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", passcode.encode("utf-8"), salt, iterations, dklen=32)


def build_plain_herman_payload(
    *,
    endpoint_url: str,
    invite_token: str,
    site_name: str,
    environments: list[dict[str, Any]],
    expires_at: str,
) -> dict[str, Any]:
    """Construct an unencrypted .herman v2 JSON object."""
    clean_endpoint = normalize_endpoint_url(endpoint_url)
    if not invite_token or not isinstance(invite_token, str):
        raise PairingError("invalid_invite", "Invite token is required.")
    env_hints = [
        {
            "label": str(e.get("label") or ""),
            "kind": str(e.get("kind") or "custom"),
            "origin": str(e.get("origin") or ""),
            "editPolicy": str(e.get("editPolicy") or e.get("edit_policy") or "allow"),
        }
        for e in (environments or [])
    ]
    return {
        "format": FORMAT_V2,
        "version": VERSION_V2,
        "encrypted": False,
        "endpointUrl": clean_endpoint,
        "invite": invite_token.strip(),
        "hint": {
            "siteName": str(site_name or "").strip(),
            "environments": env_hints,
            "expiresAt": str(expires_at or ""),
        },
    }


def encrypt_herman_payload(
    inner_payload: dict[str, Any],
    passcode: str | None = None,
    *,
    iterations: int = KDF_ITERATIONS,
) -> tuple[dict[str, Any], str]:
    """Encrypt a .herman v2 payload with PBKDF2-SHA256 + AES-256-GCM.

    Returns ``(encrypted_envelope, passcode)``.
    """
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    code = normalize_passcode(passcode) if passcode else generate_passcode()
    if len(code) < 6:
        raise PairingError("weak_passcode", "Passcode must be at least 6 characters.")

    salt = secrets.token_bytes(16)
    iv = secrets.token_bytes(12)
    key = _derive_aes_key(code, salt, iterations)

    plaintext = json.dumps(inner_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ciphertext = AESGCM(key).encrypt(iv, plaintext, AAD_BYTES)

    hint = inner_payload.get("hint") if isinstance(inner_payload.get("hint"), dict) else {}
    envelope = {
        "format": FORMAT_V2,
        "version": VERSION_V2,
        "encrypted": True,
        "kdf": {
            "alg": KDF_ALGORITHM,
            "iterations": int(iterations),
            "salt": base64.b64encode(salt).decode("ascii"),
        },
        "cipher": {
            "alg": CIPHER_ALGORITHM,
            "iv": base64.b64encode(iv).decode("ascii"),
            "ciphertext": base64.b64encode(ciphertext).decode("ascii"),
        },
        "hint": {
            "siteName": str(hint.get("siteName") or ""),
            "expiresAt": str(hint.get("expiresAt") or ""),
        },
    }
    return envelope, code


def decrypt_herman_envelope(envelope: dict[str, Any], passcode: str) -> dict[str, Any]:
    """Decrypt an encrypted .herman v2 envelope with ``passcode``."""
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    if not isinstance(envelope, dict) or envelope.get("format") != FORMAT_V2 or envelope.get("version") != VERSION_V2:
        raise PairingError("invalid_format", "Not a valid Herman Annotate v2 pairing file.")
    if envelope.get("encrypted") is not True:
        raise PairingError("not_encrypted", "Pairing file is not encrypted.")

    kdf = envelope.get("kdf")
    cipher = envelope.get("cipher")
    if not isinstance(kdf, dict) or not isinstance(cipher, dict):
        raise PairingError("invalid_file", "Missing encryption metadata.")
    if kdf.get("alg") != KDF_ALGORITHM or cipher.get("alg") != CIPHER_ALGORITHM:
        raise PairingError("unsupported_cipher", "Unsupported encryption algorithm.")

    iterations = int(kdf.get("iterations") or 0)
    if iterations < 100_000 or iterations > 2_000_000:
        raise PairingError("invalid_kdf", "Invalid PBKDF2 iteration count.")

    try:
        salt = base64.b64decode(str(kdf.get("salt") or ""), validate=True)
        iv = base64.b64decode(str(cipher.get("iv") or ""), validate=True)
        ciphertext = base64.b64decode(str(cipher.get("ciphertext") or ""), validate=True)
    except Exception as exc:
        raise PairingError("invalid_file", "Corrupted base64 encryption fields.") from exc

    if len(salt) < 16 or len(iv) != 12 or len(ciphertext) < 17:
        raise PairingError("invalid_file", "Invalid encryption parameter lengths.")

    code = normalize_passcode(passcode)
    if not code:
        raise PairingError("passcode_required", "A passcode is required to decrypt this file.")

    key = _derive_aes_key(code, salt, iterations)
    try:
        plaintext = AESGCM(key).decrypt(iv, ciphertext, AAD_BYTES)
    except InvalidTag as exc:
        raise PairingError("wrong_passcode", "Incorrect passcode or corrupted pairing file.") from exc

    try:
        decoded = json.loads(plaintext.decode("utf-8"))
    except Exception as exc:
        raise PairingError("invalid_file", "Decrypted payload is not valid JSON.") from exc

    return parse_herman_payload(decoded)


def parse_herman_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Validate an unencrypted .herman v2 (or legacy v1) object and return normalized fields."""
    if not isinstance(data, dict):
        raise PairingError("invalid_file", "Pairing file must be a JSON object.")

    fmt = data.get("format")
    ver = str(data.get("version") or "")

    if fmt == FORMAT_V2 and ver == VERSION_V2:
        if data.get("encrypted") is True:
            return {"encrypted": True, "hint": data.get("hint") or {}}
        raw_url = data.get("endpointUrl")
        raw_invite = data.get("invite")
    elif fmt in LEGACY_FORMATS and ver == VERSION_V1:
        raw_url = data.get("relayUrl")
        raw_invite = data.get("invite")
    else:
        raise PairingError("invalid_format", "Unsupported pairing file format or version.")

    try:
        endpoint_url = normalize_endpoint_url(raw_url)
    except ValueError as exc:
        raise PairingError("invalid_endpoint_url", str(exc)) from exc

    invite = str(raw_invite or "").strip()
    if not invite or len(invite) > 4096:
        raise PairingError("invalid_invite", "Missing or invalid invite token.")

    return {
        "encrypted": False,
        "endpointUrl": endpoint_url,
        "invite": invite,
        "hint": data.get("hint") if isinstance(data.get("hint"), dict) else {},
    }


def serialize_herman_file(obj: dict[str, Any]) -> str:
    """Serialize .herman JSON cleanly using json.dumps (never string interpolation)."""
    text = json.dumps(obj, ensure_ascii=False, indent=2) + "\n"
    if len(text.encode("utf-8")) > MAX_FILE_BYTES:
        raise PairingError("file_too_large", "Pairing file exceeds maximum size.")
    return text

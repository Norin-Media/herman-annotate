"""Safe, magic-byte-verified image attachment storage for Herman Annotate."""

from __future__ import annotations

import hashlib
import os
import re
import secrets
from dataclasses import dataclass
from pathlib import Path

DEFAULT_MAX_BYTES = 25 * 1024 * 1024
MAX_ATTACHMENTS_PER_ANNOTATION = 20
MAX_TOTAL_JOB_BYTES = 100 * 1024 * 1024

ALLOWED_ROLES = ("publish", "reference")

_MIME_TO_EXT: dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/avif": ".avif",
    "image/jxl": ".jxl",
}

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


class AttachmentError(ValueError):
    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def sniff_image_mime(data: bytes) -> str | None:
    """Detect supported image format strictly from magic bytes (ignores client Content-Type)."""
    if not data or len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    # ISO BMFF AVIF: bytes 4..8 == 'ftyp' and brand contains avif/avis
    if data[4:8] == b"ftyp" and any(b in data[8:32] for b in (b"avif", b"avis")):
        return "image/avif"
    # JPEG XL: codestream (FF 0A) or ISOBMFF container
    if data[:2] == b"\xff\x0a" or data[:12] == b"\x00\x00\x00\x0cJXL \x0d\x0a\x87\x0a":
        return "image/jxl"
    return None


def sanitize_filename(raw: str | None, fallback_ext: str = ".bin") -> str:
    """Produce a safe single-segment display filename with no path separators."""
    base = Path(str(raw or "")).name.strip()
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    if not cleaned:
        return f"image{fallback_ext}"
    return cleaned[:120]


@dataclass(frozen=True)
class SavedAttachment:
    attachment_id: str
    sha256: str
    content_type: str
    byte_size: int
    filename: str
    disk_path: Path


def save_attachment_bytes(
    *,
    attachments_root: Path,
    site_id: str,
    raw_bytes: bytes,
    original_filename: str | None = None,
    max_bytes: int = DEFAULT_MAX_BYTES,
) -> SavedAttachment:
    """Validate magic bytes & size, hash with SHA-256, and write atomically (0600)."""
    if not raw_bytes:
        raise AttachmentError("empty_attachment", "Attachment file is empty.")
    if len(raw_bytes) > max_bytes:
        raise AttachmentError(
            "attachment_too_large",
            f"Attachment exceeds maximum size of {max_bytes // (1024 * 1024)} MiB.",
            status_code=413,
        )

    mime = sniff_image_mime(raw_bytes)
    if mime is None:
        raise AttachmentError(
            "unsupported_media_type",
            "Only JPEG, PNG, WebP, GIF, AVIF, and JXL images are supported.",
            status_code=415,
        )

    ext = _MIME_TO_EXT[mime]
    safe_site = re.sub(r"[^A-Za-z0-9_-]", "", site_id)[:64] or "site"
    att_id = "att_" + secrets.token_hex(16)
    digest = hashlib.sha256(raw_bytes).hexdigest()
    safe_name = sanitize_filename(original_filename, fallback_ext=ext)

    site_dir = attachments_root / safe_site
    site_dir.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(attachments_root, 0o700)
        os.chmod(site_dir, 0o700)
    except OSError:
        pass

    final_path = site_dir / f"{att_id}{ext}"
    tmp_path = site_dir / f".{att_id}.tmp.{secrets.token_hex(4)}"
    try:
        with open(tmp_path, "wb") as fh:
            fh.write(raw_bytes)
            fh.flush()
            os.fsync(fh.fileno())
        try:
            os.chmod(tmp_path, 0o600)
        except OSError:
            pass
        os.replace(tmp_path, final_path)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise

    return SavedAttachment(
        attachment_id=att_id,
        sha256=digest,
        content_type=mime,
        byte_size=len(raw_bytes),
        filename=safe_name,
        disk_path=final_path,
    )


def remove_attachment_file(disk_path: str | Path) -> bool:
    """Safely remove an attachment file from disk if it exists."""
    try:
        p = Path(disk_path)
        if p.is_file():
            p.unlink()
            return True
    except OSError:
        pass
    return False

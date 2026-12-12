"""Unit tests for core.attachments (magic-byte sniffing, traversal protection, limits)."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.attachments import (
    AttachmentError,
    remove_attachment_file,
    sanitize_filename,
    save_attachment_bytes,
    sniff_image_mime,
)

TINY_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24
TINY_JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 24
TINY_WEBP = b"RIFF\x24\x00\x00\x00WEBP" + b"\x00" * 16
TINY_GIF = b"GIF89a" + b"\x00" * 16
TINY_AVIF = b"\x00\x00\x00\x1cftypavif" + b"\x00" * 16


class AttachmentsTest(unittest.TestCase):
    def test_magic_byte_detection(self) -> None:
        self.assertEqual(sniff_image_mime(TINY_PNG), "image/png")
        self.assertEqual(sniff_image_mime(TINY_JPEG), "image/jpeg")
        self.assertEqual(sniff_image_mime(TINY_WEBP), "image/webp")
        self.assertEqual(sniff_image_mime(TINY_GIF), "image/gif")
        self.assertEqual(sniff_image_mime(TINY_AVIF), "image/avif")
        self.assertIsNone(sniff_image_mime(b"<html><script>alert(1)</script></html>"))
        self.assertIsNone(sniff_image_mime(b"%PDF-1.7\n1 0 obj"))

    def test_filename_sanitization_blocks_traversal(self) -> None:
        self.assertEqual(sanitize_filename("../../etc/passwd"), "passwd")
        self.assertEqual(sanitize_filename("   "), "image.bin")
        self.assertEqual(sanitize_filename("hero photo (2).png"), "hero_photo_2_.png")

    def test_save_validate_and_remove(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "attachments"
            saved = save_attachment_bytes(
                attachments_root=root,
                site_id="site_123",
                raw_bytes=TINY_PNG,
                original_filename="../evil/hero.png",
            )
            self.assertEqual(saved.content_type, "image/png")
            self.assertEqual(saved.filename, "hero.png")
            self.assertTrue(saved.disk_path.is_file())
            self.assertTrue(remove_attachment_file(saved.disk_path))
            self.assertFalse(saved.disk_path.exists())

            # Fake image rejected with 415
            with self.assertRaises(AttachmentError) as ctx:
                save_attachment_bytes(
                    attachments_root=root,
                    site_id="site_123",
                    raw_bytes=b"<svg onload=alert(1)>not a png</svg>",
                    original_filename="fake.png",
                )
            self.assertEqual(ctx.exception.status_code, 415)

            # Oversize rejected with 413
            with self.assertRaises(AttachmentError) as ctx2:
                save_attachment_bytes(
                    attachments_root=root,
                    site_id="site_123",
                    raw_bytes=TINY_PNG + b"\x00" * 2048,
                    max_bytes=1024,
                )
            self.assertEqual(ctx2.exception.status_code, 413)


if __name__ == "__main__":
    unittest.main()

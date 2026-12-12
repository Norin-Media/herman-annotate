"""Unit tests for core.ratelimit (port stripping, proxy spoof safety, pruning)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.ratelimit import RateLimiter, extract_client_ip


class RateLimitTest(unittest.TestCase):
    def test_extract_client_ip_strips_ephemeral_port(self) -> None:
        self.assertEqual(extract_client_ip("198.51.100.42:54321"), "198.51.100.42")
        self.assertEqual(extract_client_ip("[::1]:61000"), "::1")

    def test_ignores_forwarded_headers_unless_trust_proxy(self) -> None:
        hdrs = {"X-Forwarded-For": "1.2.3.4, 5.6.7.8", "CF-Connecting-IP": "9.9.9.9"}
        self.assertEqual(extract_client_ip("127.0.0.1:4444", hdrs, trust_proxy=False), "127.0.0.1")
        self.assertEqual(extract_client_ip("127.0.0.1:4444", hdrs, trust_proxy=True), "9.9.9.9")
        # Without CF-Connecting-IP, uses rightmost XFF hop (edge-appended, not client-spoofed leftmost)
        self.assertEqual(
            extract_client_ip("127.0.0.1:4444", {"X-Forwarded-For": "1.1.1.1, 203.0.113.42"}, trust_proxy=True),
            "203.0.113.42",
        )

    def test_bucket_refills_and_prunes_stale_entries(self) -> None:
        now = [1000.0]
        limiter = RateLimiter(rate_per_minute=60.0, burst=2.0, idle_ttl_seconds=30.0, clock=lambda: now[0])

        ok1, _ = limiter.allow("ip:1")
        ok2, _ = limiter.allow("ip:1")
        ok3, retry = limiter.allow("ip:1")
        self.assertTrue(ok1)
        self.assertTrue(ok2)
        self.assertFalse(ok3)
        self.assertGreaterEqual(retry, 1.0)

        # Advance 2 seconds -> refilled
        now[0] += 2.0
        ok4, _ = limiter.allow("ip:1")
        self.assertTrue(ok4)

        # Create extra keys then advance past idle TTL -> pruned cleanly
        for i in range(5):
            limiter.allow(f"ephemeral:{i}")
        self.assertEqual(limiter.bucket_count(), 6)
        now[0] += 60.0
        limiter.allow("fresh:1")
        self.assertEqual(limiter.bucket_count(), 1)


if __name__ == "__main__":
    unittest.main()

"""Thread-safe token-bucket rate limiter with idle bucket pruning and safe proxy IP extraction."""

from __future__ import annotations

import ipaddress
import threading
import time
from collections.abc import Mapping


def _clean_ip(raw: str | None) -> str:
    """Strip port or IPv6 brackets from an address string; return normalized IP or raw host."""
    value = str(raw or "").strip()
    if not value:
        return "unknown"
    # [::1]:54321 -> ::1
    if value.startswith("["):
        end = value.find("]")
        if end != -1:
            value = value[1:end]
    elif value.count(":") == 1:
        # 127.0.0.1:54321 -> 127.0.0.1
        host, maybe_port = value.rsplit(":", 1)
        if maybe_port.isdigit():
            value = host
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return value.lower()[:128]


def extract_client_ip(
    remote_addr: str | None,
    headers: Mapping[str, str] | None = None,
    *,
    trust_proxy: bool = False,
) -> str:
    """Extract client IP safely (never includes ephemeral TCP port).

    When ``trust_proxy=False``, ignores all forwarding headers and uses only the
    TCP peer IP. When ``trust_proxy=True``, prefers ``CF-Connecting-IP`` or the
    rightmost address in ``X-Forwarded-For`` (the hop appended by the trusted
    edge proxy, never the client-spoofable leftmost entry).
    """
    peer = _clean_ip(remote_addr)
    if not trust_proxy or not headers:
        return peer

    lower_headers = {str(k).lower(): str(v) for k, v in headers.items()}
    cf_ip = lower_headers.get("cf-connecting-ip", "").strip()
    if cf_ip:
        return _clean_ip(cf_ip)

    xff = lower_headers.get("x-forwarded-for", "").strip()
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            # Rightmost entry is appended by the trusted proxy facing the internet.
            return _clean_ip(parts[-1])

    real_ip = lower_headers.get("x-real-ip", "").strip()
    if real_ip:
        return _clean_ip(real_ip)

    return peer


class RateLimiter:
    """Per-key token-bucket limiter with bounded size and idle eviction."""

    def __init__(
        self,
        *,
        rate_per_minute: float,
        burst: float | None = None,
        idle_ttl_seconds: float = 600.0,
        max_keys: int = 10_000,
        clock=time.monotonic,
    ) -> None:
        if rate_per_minute <= 0:
            raise ValueError("rate_per_minute must be positive")
        self._rate_per_sec = float(rate_per_minute) / 60.0
        self._capacity = float(burst if burst is not None else max(1.0, rate_per_minute))
        self._idle_ttl = float(idle_ttl_seconds)
        self._max_keys = int(max_keys)
        self._clock = clock
        self._lock = threading.Lock()
        # key -> (tokens, last_ts)
        self._buckets: dict[str, tuple[float, float]] = {}
        self._last_prune = float(clock())

    def allow(self, key: str, cost: float = 1.0) -> tuple[bool, float]:
        """Consume ``cost`` tokens for ``key``.

        Returns ``(allowed, retry_after_seconds)``.
        """
        norm_key = str(key or "unknown")[:160]
        now = float(self._clock())
        with self._lock:
            if (now - self._last_prune >= min(60.0, self._idle_ttl)) or len(self._buckets) >= self._max_keys:
                self._prune_locked(now)

            tokens, last_ts = self._buckets.get(norm_key, (self._capacity, now))
            elapsed = max(0.0, now - last_ts)
            tokens = min(self._capacity, tokens + elapsed * self._rate_per_sec)

            if tokens >= cost:
                self._buckets[norm_key] = (tokens - cost, now)
                return True, 0.0

            self._buckets[norm_key] = (tokens, now)
            needed = cost - tokens
            retry_after = max(1.0, needed / self._rate_per_sec)
            return False, retry_after

    def _prune_locked(self, now: float) -> None:
        cutoff = now - self._idle_ttl
        stale = [k for k, (_, ts) in self._buckets.items() if ts < cutoff]
        for k in stale:
            del self._buckets[k]
        # Hard cap: drop oldest entries if still over max_keys
        if len(self._buckets) >= self._max_keys:
            by_age = sorted(self._buckets.items(), key=lambda kv: kv[1][1])
            drop_count = max(1, len(self._buckets) - self._max_keys + (self._max_keys // 10))
            for k, _ in by_age[:drop_count]:
                del self._buckets[k]
        self._last_prune = now

    def bucket_count(self) -> int:
        with self._lock:
            return len(self._buckets)

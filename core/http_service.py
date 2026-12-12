"""Built-in lightweight HTTP server for Chrome Extension <-> Herman Annotate communication.

Pure Python stdlib (ThreadingHTTPServer + email.parser for multipart) — zero extra
binaries, zero external web framework needed for the inbound listener.
"""

from __future__ import annotations

import contextlib
import email.parser
import email.policy
import json
import logging
import socket
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

from .attachments import AttachmentError, save_attachment_bytes
from .config import AnnotateConfig, is_loopback_host, normalize_origin
from .protocol import MAX_JOB_BYTES, ProtocolError, validate_job_payload
from .ratelimit import RateLimiter, extract_client_ip
from .store import AnnotateStore, StoreError

logger = logging.getLogger(__name__)

MAX_PAIR_BYTES = 8 * 1024
PRUNE_INTERVAL_SECONDS = 600.0


class _ThreadingHTTPServerV6(ThreadingHTTPServer):
    address_family = socket.AF_INET6

    def server_bind(self) -> None:
        with contextlib.suppress(OSError, AttributeError):
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()


def _parse_multipart_file(content_type: str, body: bytes) -> tuple[bytes, str]:
    """Extract first uploaded file bytes and filename from multipart/form-data using stdlib."""
    raw_msg = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + body
    msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(raw_msg)
    if not msg.is_multipart():
        raise AttachmentError("invalid_multipart", "Expected multipart/form-data upload.")
    for part in msg.iter_parts():
        disp = part.get_content_disposition()
        fname = part.get_filename()
        name = part.get_param("name", header="content-disposition")
        if disp == "form-data" and (fname is not None or name in ("file", "image", "attachment")):
            payload = part.get_payload(decode=True) or b""
            return payload, str(fname or "image")
    raise AttachmentError("missing_file", "No file part found in multipart upload.")


class AnnotateHTTPController:
    """Testable HTTP request controller shared by ThreadingHTTPServer and unit tests."""

    def __init__(
        self,
        store: AnnotateStore,
        config_provider: Callable[[], AnnotateConfig],
        on_job_admitted: Callable[[dict[str, Any]], None] | None = None,
    ) -> None:
        self.store = store
        self.config_provider = config_provider
        self.on_job_admitted = on_job_admitted
        self.pair_limiter = RateLimiter(rate_per_minute=10.0, burst=5.0)
        self.auth_limiter = RateLimiter(rate_per_minute=120.0, burst=40.0)
        self.job_limiter = RateLimiter(rate_per_minute=60.0, burst=15.0)
        self.upload_limiter = RateLimiter(rate_per_minute=30.0, burst=10.0)
        self._last_prune = 0.0
        self._prune_lock = threading.Lock()

    def _maybe_prune(self) -> None:
        now = time.monotonic()
        with self._prune_lock:
            if now - self._last_prune < PRUNE_INTERVAL_SECONDS:
                return
            self._last_prune = now
        try:
            self.store.prune_expired_attachments()
        except Exception:
            logger.debug("herman-annotate: attachment prune failed", exc_info=True)

    def _check_host_header(self, headers: dict[str, str], cfg: AnnotateConfig) -> bool:
        """Prevent DNS rebinding when bound to loopback without a public URL."""
        raw_host = headers.get("host", "").strip()
        if not raw_host:
            return True
        # Strip port
        host = raw_host
        if host.startswith("["):
            end = host.find("]")
            host = host[1:end] if end != -1 else host
        elif ":" in host:
            host = host.rsplit(":", 1)[0]
        host = host.lower()
        if is_loopback_host(host):
            return True
        if cfg.public_url:
            pub_host = (urllib.parse.urlsplit(cfg.public_url).hostname or "").lower()
            return bool(pub_host and host == pub_host)
        # When no explicit public_url is configured, allow behind a trusted reverse proxy or explicit non-loopback bind
        return cfg.trust_proxy or not is_loopback_host(cfg.bind_host)

    @staticmethod
    def _extract_bearer(headers: dict[str, str]) -> str:
        auth = headers.get("authorization", "").strip()
        if len(auth) >= 7 and auth[:7].lower() == "bearer ":
            return auth[7:].strip()
        return ""

    @staticmethod
    def _err(status: int, code: str, message: str, extra_headers: dict[str, str] | None = None) -> tuple[int, dict[str, Any], dict[str, str]]:
        return status, {"error": {"code": code, "message": message}}, extra_headers or {}

    def handle(
        self,
        *,
        method: str,
        raw_path: str,
        headers: dict[str, str],
        body: bytes,
        remote_addr: str,
    ) -> tuple[int, dict[str, Any], dict[str, str]]:
        """Dispatch an HTTP request and return ``(status_code, json_dict, extra_headers)``."""
        self._maybe_prune()
        cfg = self.config_provider()
        norm_headers = {str(k).lower(): str(v) for k, v in headers.items()}

        if not self._check_host_header(norm_headers, cfg):
            return self._err(400, "invalid_host", "Rejected untrusted Host header.")

        parsed = urllib.parse.urlsplit(raw_path)
        path = parsed.path.rstrip("/") or "/"
        client_ip = extract_client_ip(remote_addr, norm_headers, trust_proxy=cfg.trust_proxy)

        # Public health endpoint
        if method == "GET" and path == "/healthz":
            return 200, {"ok": True, "service": "herman-annotate", "version": "1.0.0"}, {}

        # Pairing endpoint (single-use invite token -> device credential)
        if method == "POST" and path == "/v1/pair":
            allowed, retry = self.pair_limiter.allow(f"ip:{client_ip}")
            if not allowed:
                return self._err(429, "rate_limited", "Too many pairing attempts. Try again shortly.", {"Retry-After": str(int(retry))})
            if len(body) > MAX_PAIR_BYTES:
                return self._err(413, "payload_too_large", "Pairing request is too large.")
            try:
                data = json.loads(body.decode("utf-8")) if body else {}
            except Exception:
                return self._err(400, "invalid_json", "Request body must be valid JSON.")
            if not isinstance(data, dict):
                return self._err(400, "invalid_request", "Request body must be a JSON object.")
            invite = str(data.get("invite") or "").strip()
            device_name = str(data.get("deviceName") or "").strip()
            try:
                paired = self.store.redeem_invite(invite, device_name=device_name)
            except StoreError as exc:
                return self._err(exc.status_code, exc.code, exc.message)
            return 200, paired, {}

        # All other /v1/* routes require an authenticated paired device credential
        if not path.startswith("/v1/"):
            return self._err(404, "not_found", "Endpoint not found.")

        bearer = self._extract_bearer(norm_headers)
        try:
            auth = self.store.authenticate_device(bearer)
        except StoreError as exc:
            # Rate limit failed auth probes by IP
            self.pair_limiter.allow(f"unauth:{client_ip}")
            return self._err(exc.status_code, exc.code, exc.message)

        dev_key = f"dev:{auth['deviceId']}"

        # GET /v1/ping — verify auth & refresh live site environments
        if method == "GET" and path == "/v1/ping":
            allowed, retry = self.auth_limiter.allow(dev_key)
            if not allowed:
                return self._err(429, "rate_limited", "Rate limit exceeded.", {"Retry-After": str(int(retry))})
            return (
                200,
                {
                    "ok": True,
                    "deviceId": auth["deviceId"],
                    "siteId": auth["siteId"],
                    "siteName": auth["siteName"],
                    "allowedOrigins": auth["allowedOrigins"],
                    "environments": auth["environments"],
                },
                {},
            )

        # GET /v1/sites/{siteId}/agents — compat probe + single native Hermes agent info
        if method == "GET" and path.startswith("/v1/sites/") and path.endswith("/agents"):
            allowed, retry = self.auth_limiter.allow(dev_key)
            if not allowed:
                return self._err(429, "rate_limited", "Rate limit exceeded.", {"Retry-After": str(int(retry))})
            site_id = path[len("/v1/sites/") : -len("/agents")].strip("/")
            if site_id != auth["siteId"]:
                return self._err(403, "device_out_of_scope", "Device is not authorized for this site.")
            return (
                200,
                {
                    "agents": [{"agentId": "hermes", "name": "Hermes", "connected": True}],
                    "environments": auth["environments"],
                },
                {},
            )

        # POST /v1/attachments — upload image attachment
        if method == "POST" and path == "/v1/attachments":
            allowed, retry = self.upload_limiter.allow(dev_key)
            if not allowed:
                return self._err(429, "rate_limited", "Upload rate limit exceeded.", {"Retry-After": str(int(retry))})
            ctype = norm_headers.get("content-type", "")
            max_bytes = cfg.max_attachment_bytes
            # Allow slight multipart overhead over max_bytes
            if len(body) > max_bytes + 512 * 1024:
                return self._err(413, "attachment_too_large", f"Upload exceeds {cfg.max_attachment_mb} MiB limit.")
            try:
                if ctype.lower().startswith("multipart/form-data"):
                    raw_file, fname = _parse_multipart_file(ctype, body)
                else:
                    raw_file = body
                    fname = norm_headers.get("x-filename", "image")
                saved = save_attachment_bytes(
                    attachments_root=self.store.attachments_dir,
                    site_id=auth["siteId"],
                    raw_bytes=raw_file,
                    original_filename=fname,
                    max_bytes=max_bytes,
                )
                meta = self.store.register_attachment(
                    site_id=auth["siteId"],
                    device_id=auth["deviceId"],
                    saved=saved,
                )
            except AttachmentError as exc:
                return self._err(exc.status_code, exc.code, exc.message)
            except StoreError as exc:
                return self._err(exc.status_code, exc.code, exc.message)
            return 201, meta, {}

        # DELETE /v1/attachments/{attachmentId}
        if method == "DELETE" and path.startswith("/v1/attachments/"):
            allowed, retry = self.auth_limiter.allow(dev_key)
            if not allowed:
                return self._err(429, "rate_limited", "Rate limit exceeded.", {"Retry-After": str(int(retry))})
            att_id = urllib.parse.unquote(path[len("/v1/attachments/") :]).strip("/")
            if not att_id:
                return self._err(400, "invalid_request", "Missing attachmentId.")
            try:
                deleted = self.store.delete_attachment(
                    att_id, site_id=auth["siteId"], device_id=auth["deviceId"]
                )
            except StoreError as exc:
                return self._err(exc.status_code, exc.code, exc.message)
            if not deleted:
                return self._err(404, "attachment_not_found", "Attachment not found.")
            return 200, {"deleted": True, "attachmentId": att_id}, {}

        # POST /v1/jobs — submit annotation round
        if method == "POST" and path == "/v1/jobs":
            allowed, retry = self.job_limiter.allow(dev_key)
            if not allowed:
                return self._err(429, "rate_limited", "Job submission rate limit exceeded.", {"Retry-After": str(int(retry))})
            if len(body) > MAX_JOB_BYTES:
                return self._err(413, "payload_too_large", "Job payload exceeds 1 MiB limit.")
            try:
                raw_json = json.loads(body.decode("utf-8"))
            except Exception:
                return self._err(400, "invalid_json", "Job body must be valid JSON.")

            # Accept either raw Job or Protocol V1 Envelope {schemaVersion, messageType, payload}
            if isinstance(raw_json, dict) and raw_json.get("messageType") == "job" and isinstance(raw_json.get("payload"), dict):
                raw_job = raw_json["payload"]
            else:
                raw_job = raw_json

            try:
                norm_job = validate_job_payload(
                    raw_job,
                    expected_site_id=auth["siteId"],
                    expected_device_id=auth["deviceId"],
                    allowed_origins=auth["allowedOrigins"],
                )
            except ProtocolError as exc:
                return self._err(exc.status_code, exc.code, exc.message)

            # Match active authorized environment metadata (all annotations share one origin after validation)
            first_origin = norm_job["annotations"][0]["target"]["origin"]
            matched_env = next(
                (e for e in auth["environments"] if normalize_origin(e["origin"], allow_http_remote=True) == first_origin),
                None,
            )
            if matched_env is None:
                return self._err(
                    403,
                    "origin_not_allowed",
                    f"Target origin '{first_origin}' does not match any active environment for this device.",
                )
            try:
                rec, is_new = self.store.admit_job(
                    job=norm_job,
                    env_label=matched_env.get("label", ""),
                    env_kind=matched_env.get("kind", "custom"),
                )
            except StoreError as exc:
                return self._err(exc.status_code, exc.code, exc.message)

            if is_new and self.on_job_admitted is not None:
                try:
                    self.on_job_admitted(rec)
                except Exception:
                    logger.exception("herman-annotate: failed to dispatch job %s", rec["jobId"])
                    self.store.complete_job(
                        job_id=rec["jobId"],
                        error_code="dispatch_failed",
                        error_message="Failed to dispatch annotation round to Hermes.",
                    )
                    return self._err(503, "dispatch_failed", "Hermes could not start processing this job.")

            return 202, self.store.job_wire_result(rec), {}

        # GET /v1/jobs/{jobId} — poll job progress/result
        if method == "GET" and path.startswith("/v1/jobs/"):
            allowed, retry = self.auth_limiter.allow(dev_key)
            if not allowed:
                return self._err(429, "rate_limited", "Rate limit exceeded.", {"Retry-After": str(int(retry))})
            job_id = urllib.parse.unquote(path[len("/v1/jobs/") :]).strip("/")
            rec = self.store.get_job(job_id)
            if rec is None:
                return self._err(404, "job_not_found", "Job not found.")
            if rec["siteId"] != auth["siteId"] or rec["deviceId"] != auth["deviceId"]:
                return self._err(403, "forbidden", "Job belongs to another device.")
            return 200, self.store.job_wire_result(rec), {}

        return self._err(404, "not_found", "Endpoint not found.")


class _AnnotateRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        logger.debug("herman-annotate HTTP: " + fmt, *args)

    def _dispatch(self, method: str) -> None:
        controller: AnnotateHTTPController = self.server.controller  # type: ignore[attr-defined]
        content_len = 0
        raw_cl = self.headers.get("Content-Length")
        if raw_cl:
            try:
                content_len = max(0, int(raw_cl))
            except ValueError:
                self._send_json(400, {"error": {"code": "invalid_request", "message": "Invalid Content-Length."}}, {})
                return

        cfg = controller.config_provider()
        hard_limit = max(MAX_JOB_BYTES, cfg.max_attachment_bytes + 512 * 1024)
        if content_len > hard_limit:
            self._send_json(413, {"error": {"code": "payload_too_large", "message": "Request body too large."}}, {})
            return

        body = self.rfile.read(content_len) if content_len > 0 else b""
        hdrs = {k: v for k, v in self.headers.items()}
        remote = f"{self.client_address[0]}:{self.client_address[1]}" if self.client_address else "unknown"

        status, payload, extra = controller.handle(
            method=method,
            raw_path=self.path,
            headers=hdrs,
            body=body,
            remote_addr=remote,
        )
        self._send_json(status, payload, extra)

    def _send_json(self, status: int, payload: dict[str, Any], extra: dict[str, str]) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in extra.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.send_header("Allow", "GET, POST, DELETE, OPTIONS")
        self.end_headers()


class AnnotateHTTPServer:
    """Lifecycle wrapper running ThreadingHTTPServer in a daemon thread."""

    def __init__(self, controller: AnnotateHTTPController, host: str, port: int) -> None:
        self.controller = controller
        self.host = host
        self.port = port
        self._httpd: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None

    @property
    def bound_port(self) -> int:
        if self._httpd is None:
            return self.port
        return int(self._httpd.server_address[1])

    def start(self) -> None:
        if self._httpd is not None:
            return
        srv_cls = _ThreadingHTTPServerV6 if ":" in self.host else ThreadingHTTPServer
        httpd = srv_cls((self.host, self.port), _AnnotateRequestHandler)
        httpd.daemon_threads = True
        httpd.controller = self.controller  # type: ignore[attr-defined]
        self._httpd = httpd
        self._thread = threading.Thread(
            target=httpd.serve_forever,
            name=f"herman-annotate-http-{self.bound_port}",
            daemon=True,
        )
        self._thread.start()
        logger.info("herman-annotate: HTTP listener active on %s:%s", self.host, self.bound_port)

    def stop(self) -> None:
        httpd = self._httpd
        self._httpd = None
        if httpd is not None:
            with contextlib.suppress(Exception):
                httpd.shutdown()
            with contextlib.suppress(Exception):
                httpd.server_close()
        if self._thread is not None:
            self._thread.join(timeout=3.0)
            self._thread = None

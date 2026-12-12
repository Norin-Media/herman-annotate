"""Hermes 1.0 Platform Adapter for Herman Annotate.

Runs the built-in lightweight HTTP listener (same architecture as Hermes's
official A2A platform plugin) and dispatches incoming Chrome annotation rounds
directly into live Hermes 1.0 agent sessions via ``handle_message(event)``.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, Optional

from gateway.config import Platform, PlatformConfig
from gateway.platforms.base import BasePlatformAdapter, SendResult
from gateway.platforms.event import MessageEvent, MessageType, ProcessingOutcome

from .core.config import PLUGIN_ID, normalize_origin, resolve_effective_config
from .core.http_service import AnnotateHTTPController, AnnotateHTTPServer
from .core.protocol import build_agent_prompt
from .core.store import AnnotateStore

logger = logging.getLogger(__name__)


def _broadcast_event(event: str, payload: dict[str, Any]) -> None:
    try:
        from hermes_cli.plugin_events import broadcast_plugin_event

        broadcast_plugin_event(PLUGIN_ID, event, payload)
    except Exception:
        pass


def _redact(text: str) -> str:
    try:
        from agent.redact import redact_sensitive_text

        return redact_sensitive_text(text, force=True, file_read=True, secret_file=True, redact_url_credentials=True)
    except Exception:
        return text


class HermanAnnotateAdapter(BasePlatformAdapter):
    """Gateway platform adapter bridging Chrome Extension annotation rounds to Hermes 1.0."""

    def __init__(self, config: PlatformConfig, *, store: AnnotateStore | None = None) -> None:
        super().__init__(config, Platform("herman_annotate"))
        self.store = store or AnnotateStore()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._http_server: AnnotateHTTPServer | None = None
        self._chat_to_job: dict[str, str] = {}

    def _effective_config(self):
        return resolve_effective_config(db_settings=self.store.get_settings())

    async def connect(self, *, is_reconnect: bool = False) -> bool:
        self._loop = asyncio.get_running_loop()
        cfg = self._effective_config()
        controller = AnnotateHTTPController(
            store=self.store,
            config_provider=self._effective_config,
            on_job_admitted=self._on_job_admitted,
        )
        server = AnnotateHTTPServer(controller, cfg.bind_host, cfg.bind_port)
        server.start()
        self._http_server = server
        self._mark_connected()
        return True

    async def disconnect(self) -> None:
        if self._http_server is not None:
            self._http_server.stop()
            self._http_server = None
        self._mark_disconnected()

    def _on_job_admitted(self, job_record: dict[str, Any]) -> None:
        """Build the platform-agnostic prompt and dispatch into Hermes's live gateway loop."""
        job_id = job_record["jobId"]
        site_id = job_record["siteId"]
        device_id = job_record["deviceId"]
        site = self.store.get_site(site_id) or {"id": site_id, "name": site_id, "environments": []}
        attachments = self.store.get_attachments_for_job(job_id)

        first_origin = ""
        try:
            first_origin = normalize_origin(job_record["pageUrl"], allow_http_remote=True)
        except ValueError:
            pass
        matched_env = next(
            (e for e in site.get("environments", []) if normalize_origin(e["origin"], allow_http_remote=True) == first_origin),
            None,
        )
        if matched_env is None:
            logger.warning(
                "herman-annotate: aborting job %s because target environment '%s' is no longer active",
                job_id,
                first_origin,
            )
            self.store.complete_job(
                job_id=job_id,
                error_code="environment_missing",
                error_message="The target website environment was removed or changed before execution. No edits were performed.",
            )
            _broadcast_event("job.updated", {"jobId": job_id, "status": "error"})
            return

        prompt = build_agent_prompt(
            job=job_record["payload"],
            site=site,
            environment=matched_env,
            attachment_records=attachments,
        )

        chat_id = f"annotate:{site_id}:{job_id}"
        self._chat_to_job[chat_id] = job_id
        self.store.update_job_activity(job_id, kind="working", session_id=chat_id)
        _broadcast_event("job.admitted", {"jobId": job_id, "siteId": site_id, "status": "working"})

        event = MessageEvent(
            text=prompt,
            message_type=MessageType.TEXT,
            message_id=job_id,
            source=self.build_source(
                chat_id=chat_id,
                chat_name=f"Annotate: {site.get('name', site_id)}",
                chat_type="dm",
                user_id=device_id,
                user_name=f"Chrome ({site.get('name', site_id)})",
            ),
        )

        if self._loop is not None and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(self.handle_message(event), self._loop)
        else:
            logger.warning("herman-annotate: event loop not running; job %s queued in SQLite", job_id)

    async def send(
        self,
        chat_id: str,
        content: str,
        reply_to: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
    ) -> SendResult:
        """Fallback completion when Hermes replies directly without calling complete_job."""
        job_id = self._chat_to_job.get(chat_id)
        if job_id and (metadata or {}).get("notify"):
            rec = self.store.get_job(job_id)
            if rec is not None and rec["status"] not in ("done", "error"):
                clean_reply = _redact(str(content or "").strip())[:2000]
                done = self.store.complete_job(job_id=job_id, summary=clean_reply or "Completed by Hermes.")
                _broadcast_event("job.updated", {"jobId": job_id, "status": done["status"]})
        return SendResult(success=True, message_id=str(int(time.time() * 1000)))

    async def send_typing(self, chat_id: str, metadata: Optional[dict[str, Any]] = None) -> None:
        job_id = self._chat_to_job.get(chat_id)
        if job_id:
            self.store.update_job_activity(job_id, kind="working")

    async def get_chat_info(self, chat_id: str) -> dict[str, Any]:
        return {"name": chat_id, "type": "dm"}

    async def on_processing_complete(self, event: MessageEvent, outcome: ProcessingOutcome) -> None:
        """Ensure a Chrome round never stays stuck in 'working' after the Hermes turn finishes."""
        job_id = str(getattr(event, "message_id", "") or "")
        if not job_id:
            return
        rec = self.store.get_job(job_id)
        if rec is None or rec["status"] in ("done", "error"):
            return

        if outcome == ProcessingOutcome.FAILURE:
            self.store.complete_job(
                job_id=job_id,
                error_code="agent_failed",
                error_message="Hermes encountered an error while processing this annotation round.",
            )
            _broadcast_event("job.updated", {"jobId": job_id, "status": "error"})
        elif outcome == ProcessingOutcome.CANCELLED:
            self.store.complete_job(
                job_id=job_id,
                error_code="agent_cancelled",
                error_message="Annotation round was cancelled in Hermes.",
            )
            _broadcast_event("job.updated", {"jobId": job_id, "status": "error"})
        else:
            streamed = getattr(event, "_streamed_final_response", "")
            summary = _redact(streamed.strip() if isinstance(streamed, str) else "")[:2000]
            done = self.store.complete_job(job_id=job_id, summary=summary or "Completed by Hermes.")
            _broadcast_event("job.updated", {"jobId": job_id, "status": done["status"]})

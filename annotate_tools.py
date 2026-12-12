"""Structured Hermes 1.0 agent tools for Herman Annotate (loaded via provides_tools)."""

from __future__ import annotations

import json
import logging
import sys
from pathlib import Path
from typing import Any

if __package__:
    from .core.config import PLUGIN_ID, normalize_origin
    from .core.store import AnnotateStore, StoreError
else:
    _ROOT = str(Path(__file__).resolve().parent)
    if _ROOT not in sys.path:
        sys.path.insert(0, _ROOT)
    from core.config import PLUGIN_ID, normalize_origin
    from core.store import AnnotateStore, StoreError

logger = logging.getLogger(__name__)

TOOLSET = "herman_annotate"

GET_JOB_SCHEMA = {
    "name": "herman_annotate_get_job",
    "description": (
        "Retrieve full details of a Herman Annotate visual edit job: site instructions, "
        "environment policy (staging/live), annotations with target DOM evidence, and "
        "local file paths of attached images with their publish/reference roles."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "job_id": {"type": "string", "description": "The annotation job ID."}
        },
        "required": ["job_id"],
    },
}

REPORT_ITEM_SCHEMA = {
    "name": "herman_annotate_report_item",
    "description": (
        "Report the verified outcome for one annotation item in a Herman Annotate job. "
        "Call this once per annotation_id after applying and verifying the edit."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "job_id": {"type": "string", "description": "The annotation job ID."},
            "annotation_id": {"type": "string", "description": "The annotation ID within the job."},
            "status": {
                "type": "string",
                "enum": ["done", "error"],
                "description": "'done' if applied, or 'error' if not found / failed / blocked by policy.",
            },
            "summary": {
                "type": "string",
                "description": "Concise summary in the user's language explaining what changed or why it failed.",
            },
            "verified": {
                "type": "boolean",
                "description": "True ONLY if you independently verified the edit landed on the target.",
            },
            "error_code": {
                "type": "string",
                "description": "Optional error code when status is 'error' (e.g. target_not_found, policy_readonly).",
            },
        },
        "required": ["job_id", "annotation_id", "status", "summary"],
    },
}

COMPLETE_JOB_SCHEMA = {
    "name": "herman_annotate_complete_job",
    "description": (
        "Finalize a Herman Annotate job after reporting every annotation item via herman_annotate_report_item."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "job_id": {"type": "string", "description": "The annotation job ID."},
            "summary": {
                "type": "string",
                "description": "Concise overall summary of the completed annotation round.",
            },
        },
        "required": ["job_id", "summary"],
    },
}


def _broadcast_event(event: str, payload: dict[str, Any]) -> None:
    try:
        from hermes_cli.plugin_events import broadcast_plugin_event

        broadcast_plugin_event(PLUGIN_ID, event, payload)
    except Exception:
        pass


def _open_store(store: AnnotateStore | None = None) -> AnnotateStore:
    return store if store is not None else AnnotateStore()


def handle_get_job(args: dict[str, Any], *, store: AnnotateStore | None = None) -> str:
    job_id = str((args or {}).get("job_id") or "").strip()
    if not job_id:
        return json.dumps({"ok": False, "error": "job_id is required"})

    st = _open_store(store)
    job = st.get_job(job_id)
    if job is None:
        return json.dumps({"ok": False, "error": f"Job '{job_id}' not found"})

    st.update_job_activity(job_id, kind="using_tools")
    site = st.get_site(job["siteId"]) or {"id": job["siteId"], "name": job["siteId"], "environments": []}
    attachments = st.get_attachments_for_job(job_id)

    first_url = job.get("pageUrl") or ""
    matched_env = None
    if first_url:
        try:
            origin = normalize_origin(first_url, allow_http_remote=True)
            matched_env = next(
                (e for e in site.get("environments", []) if normalize_origin(e["origin"], allow_http_remote=True) == origin),
                None,
            )
        except ValueError:
            pass

    return json.dumps(
        {
            "ok": True,
            "jobId": job["jobId"],
            "status": job["status"],
            "site": {
                "id": site["id"],
                "name": site["name"],
                "description": site.get("description", ""),
                "instructionsMd": site.get("instructionsMd", ""),
                "linkedSkills": site.get("linkedSkills", []),
            },
            "environment": matched_env
            or {
                "label": job["envLabel"] or "Unknown",
                "kind": job["envKind"] or "custom",
                "editPolicy": "readonly",
                "missing": True,
            },
            "payload": job["payload"],
            "attachments": attachments,
            "itemResults": job["itemResults"],
        },
        ensure_ascii=False,
    )


def handle_report_item(args: dict[str, Any], *, store: AnnotateStore | None = None) -> str:
    data = args or {}
    job_id = str(data.get("job_id") or "").strip()
    ann_id = str(data.get("annotation_id") or "").strip()
    status = str(data.get("status") or "").strip().lower()
    summary = str(data.get("summary") or "").strip()
    verified = bool(data.get("verified", False))
    error_code = str(data.get("error_code") or "").strip()

    st = _open_store(store)
    try:
        st.update_job_activity(job_id, kind="verifying")
        updated = st.report_annotation_result(
            job_id=job_id,
            annotation_id=ann_id,
            status=status,
            summary=summary,
            verified=verified,
            error_code=error_code,
        )
    except StoreError as exc:
        return json.dumps({"ok": False, "error": exc.code, "message": exc.message}, ensure_ascii=False)

    _broadcast_event("job.updated", {"jobId": job_id, "status": updated["status"], "annotationId": ann_id})
    return json.dumps(
        {
            "ok": True,
            "jobId": job_id,
            "annotationId": ann_id,
            "status": status,
            "verified": verified,
            "reportedCount": len(updated["itemResults"]),
            "totalCount": updated["annotationCount"],
        },
        ensure_ascii=False,
    )


def handle_complete_job(args: dict[str, Any], *, store: AnnotateStore | None = None) -> str:
    data = args or {}
    job_id = str(data.get("job_id") or "").strip()
    summary = str(data.get("summary") or "").strip()

    st = _open_store(store)
    try:
        done = st.complete_job(job_id=job_id, summary=summary)
    except StoreError as exc:
        return json.dumps({"ok": False, "error": exc.code, "message": exc.message}, ensure_ascii=False)

    _broadcast_event("job.updated", {"jobId": job_id, "status": done["status"]})
    return json.dumps(
        {
            "ok": True,
            "jobId": job_id,
            "status": done["status"],
            "summary": done["summary"],
            "reportedCount": len(done["itemResults"]),
        },
        ensure_ascii=False,
    )


def register_tools(ctx) -> None:
    """Register Herman Annotate tools on the Hermes PluginContext."""
    ctx.register_tool(
        name="herman_annotate_get_job",
        toolset=TOOLSET,
        schema=GET_JOB_SCHEMA,
        handler=lambda args, **_kw: handle_get_job(args),
    )
    ctx.register_tool(
        name="herman_annotate_report_item",
        toolset=TOOLSET,
        schema=REPORT_ITEM_SCHEMA,
        handler=lambda args, **_kw: handle_report_item(args),
    )
    ctx.register_tool(
        name="herman_annotate_complete_job",
        toolset=TOOLSET,
        schema=COMPLETE_JOB_SCHEMA,
        handler=lambda args, **_kw: handle_complete_job(args),
    )

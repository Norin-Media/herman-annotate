"""Hermes 1.0 Dashboard & Desktop backend API for Herman Annotate.

Mounted by Hermes gateway under ``/api/plugins/herman-annotate/``.

Security model:
- Authenticated by Hermes's own dashboard/desktop session gate (never unauthenticated).
- Never exposes raw stored token hashes or secrets; invite tokens and passcodes are
  returned exactly once at creation time when exporting a ``.herman`` file.
- All website URLs and endpoint URLs are strictly validated (HTTPS required except loopback).
"""

from __future__ import annotations

import importlib.util
import logging
import re
import socket
import sys
import unicodedata
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request

logger = logging.getLogger(__name__)

router = APIRouter()

PLUGIN_ID = "herman-annotate"
PLUGIN_VERSION = "1.0.0"

# Hermes imports dashboard/plugin_api.py standalone (not as a package). Load sibling core/
# under a private namespace so we NEVER mutate sys.path or shadow Hermes core packages.
_PLUGIN_ROOT = Path(__file__).resolve().parent.parent
_CORE_PKG = "_herman_annotate_core"
if _CORE_PKG not in sys.modules:
    _core_spec = importlib.util.spec_from_file_location(
        _CORE_PKG,
        _PLUGIN_ROOT / "core" / "__init__.py",
        submodule_search_locations=[str(_PLUGIN_ROOT / "core")],
    )
    if _core_spec is None or _core_spec.loader is None:
        raise ImportError(f"Could not locate Herman Annotate core package under {_PLUGIN_ROOT}")
    _core_mod = importlib.util.module_from_spec(_core_spec)
    sys.modules[_CORE_PKG] = _core_mod
    _core_spec.loader.exec_module(_core_mod)

from _herman_annotate_core.config import (  # noqa: E402
    ALLOWED_LANGUAGES,
    MAX_ATTACHMENT_MB,
    MIN_ATTACHMENT_MB,
    normalize_endpoint_url,
    resolve_effective_config,
    resolve_hermes_home,
)
from _herman_annotate_core.pairing import (  # noqa: E402
    PRESET_TTL_SECONDS,
    PairingError,
    build_plain_herman_payload,
    encrypt_herman_payload,
    serialize_herman_file,
    validate_ttl_seconds,
)
from _herman_annotate_core.store import AnnotateStore, StoreError  # noqa: E402

_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slugify(value: str) -> str:
    folded = unicodedata.normalize("NFKD", str(value or "").strip()).encode("ascii", "ignore").decode("ascii")
    slug = _SLUG_RE.sub("-", folded.lower()).strip("-")
    return slug[:48] or "site"


def _get_store(hermes_home: Path | None = None) -> AnnotateStore:
    return AnnotateStore(hermes_home=hermes_home or resolve_hermes_home())


def _broadcast(event: str, payload: dict[str, Any] | None = None) -> None:
    try:
        from hermes_cli.plugin_events import broadcast_plugin_event

        broadcast_plugin_event(PLUGIN_ID, event, payload or {})
    except Exception:
        pass


def _discover_available_skills() -> list[dict[str, str]]:
    """Read the agent's visible Hermes skills via Hermes 1.0 public skills_tool API."""
    try:
        from tools.skills_tool import find_all_skills, sort_skills

        raw = sort_skills(find_all_skills(skip_disabled=True))
        out: list[dict[str, str]] = []
        for s in raw:
            if isinstance(s, dict) and s.get("name"):
                out.append(
                    {
                        "name": str(s["name"]),
                        "description": str(s.get("description") or "")[:200],
                        "category": str(s.get("category") or ""),
                    }
                )
        return out
    except Exception:
        return []


def _probe_listener(host: str, port: int) -> bool:
    """Fast non-blocking TCP check to see whether the built-in HTTP listener is accepting connections."""
    probe_host = "127.0.0.1" if host in ("0.0.0.0", "", "::") else host
    try:
        with socket.create_connection((probe_host, int(port)), timeout=0.4):
            return True
    except OSError:
        return False


def _raise_http(exc: Exception) -> None:
    if isinstance(exc, StoreError) or (
        type(exc).__name__ == "StoreError" and hasattr(exc, "status_code") and hasattr(exc, "code")
    ):
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from None
    if isinstance(exc, PairingError) or (type(exc).__name__ == "PairingError" and hasattr(exc, "code")):
        raise HTTPException(status_code=400, detail={"code": exc.code, "message": exc.message}) from None
    if isinstance(exc, ValueError):
        raise HTTPException(status_code=400, detail={"code": "invalid_request", "message": str(exc)}) from None
    raise exc


async def _read_json_body(request: Request) -> dict[str, Any]:
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail={"code": "invalid_json", "message": "Body must be valid JSON."}) from None
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail={"code": "invalid_request", "message": "Body must be a JSON object."})
    return data


# ── Pure service functions (called by FastAPI routes AND unit tests) ─────────


def get_status_payload(store: AnnotateStore | None = None, *, probe_listener: bool = True) -> dict[str, Any]:
    st = store or _get_store()
    cfg = resolve_effective_config(db_settings=st.get_settings())
    sites = st.list_sites()
    devices = st.list_devices()
    jobs = st.list_jobs(limit=10)
    active_devices = sum(1 for d in devices if d["status"] == "active")
    running_jobs = sum(1 for j in jobs if j["status"] in ("accepted", "working"))
    listener_up = _probe_listener(cfg.bind_host, cfg.bind_port) if probe_listener else False

    return {
        "ok": True,
        "plugin": PLUGIN_ID,
        "version": PLUGIN_VERSION,
        "listener": {
            "host": cfg.bind_host,
            "port": cfg.bind_port,
            "reachable": listener_up,
            "effectiveEndpointUrl": cfg.effective_endpoint_url,
            "isPublicHttps": cfg.effective_endpoint_url.startswith("https://"),
        },
        "counts": {
            "sites": len(sites),
            "activeDevices": active_devices,
            "runningJobs": running_jobs,
            "recentJobs": len(jobs),
        },
        "settings": cfg.to_public_dict(),
        "ttlPresets": [
            {"id": "2h", "seconds": PRESET_TTL_SECONDS["2h"]},
            {"id": "24h", "seconds": PRESET_TTL_SECONDS["24h"]},
            {"id": "48h", "seconds": PRESET_TTL_SECONDS["48h"]},
            {"id": "7d", "seconds": PRESET_TTL_SECONDS["7d"]},
        ],
        "availableSkills": _discover_available_skills(),
    }


def export_herman_invite(
    store: AnnotateStore,
    site_id: str,
    body: dict[str, Any],
) -> dict[str, Any]:
    cfg = resolve_effective_config(db_settings=store.get_settings())

    ttl_preset = str(body.get("ttlPreset") or "").strip().lower()
    if ttl_preset and ttl_preset in PRESET_TTL_SECONDS:
        ttl_seconds = PRESET_TTL_SECONDS[ttl_preset]
    elif body.get("ttlSeconds") is not None:
        ttl_seconds = validate_ttl_seconds(int(body["ttlSeconds"]))
    else:
        ttl_seconds = cfg.default_invite_ttl_hours * 3600

    env_ids = body.get("envIds") if isinstance(body.get("envIds"), list) else None
    encrypt = bool(body.get("encrypt", False))
    custom_passcode = str(body.get("passcode") or "").strip() or None
    label = str(body.get("label") or "").strip()

    # Allow optional per-export endpoint override (validated strictly!)
    raw_override = str(body.get("endpointUrl") or "").strip()
    endpoint_url = normalize_endpoint_url(raw_override) if raw_override else cfg.effective_endpoint_url

    invite_rec = store.create_invite(
        site_id=site_id,
        ttl_seconds=ttl_seconds,
        env_ids=env_ids,
        encrypted=encrypt,
        label=label,
    )

    plain_payload = build_plain_herman_payload(
        endpoint_url=endpoint_url,
        invite_token=invite_rec["token"],
        site_name=invite_rec["siteName"],
        environments=invite_rec["environments"],
        expires_at=invite_rec["expiresAt"],
    )

    passcode = ""
    if encrypt:
        file_obj, passcode = encrypt_herman_payload(plain_payload, passcode=custom_passcode)
    else:
        file_obj = plain_payload

    file_content = serialize_herman_file(file_obj)
    env_suffix = (
        _slugify(invite_rec["environments"][0]["label"])
        if len(invite_rec["environments"]) == 1
        else "all-envs"
    )
    filename = f"{_slugify(invite_rec['siteName'])}-{env_suffix}.herman"

    _broadcast("state.changed", {"kind": "invite_created", "siteId": site_id})

    result: dict[str, Any] = {
        "ok": True,
        "inviteId": invite_rec["inviteId"],
        "siteId": site_id,
        "siteName": invite_rec["siteName"],
        "filename": filename,
        "endpointUrl": endpoint_url,
        "ttlSeconds": invite_rec["ttlSeconds"],
        "expiresAt": invite_rec["expiresAt"],
        "encrypted": encrypt,
        "environments": invite_rec["environments"],
        "fileContent": file_content,
    }
    if encrypt:
        result["passcode"] = passcode
    return result


def update_plugin_settings(store: AnnotateStore, body: dict[str, Any]) -> dict[str, Any]:
    patch: dict[str, Any] = {}
    if "publicUrl" in body:
        raw = str(body.get("publicUrl") or "").strip()
        patch["public_url"] = normalize_endpoint_url(raw) if raw else ""
    if "bindHost" in body:
        host = str(body.get("bindHost") or "").strip()
        if not host or len(host) > 128 or any(ch.isspace() for ch in host):
            raise ValueError("Invalid bindHost.")
        patch["bind_host"] = host
    if "bindPort" in body:
        try:
            port = int(body["bindPort"])
        except (TypeError, ValueError) as exc:
            raise ValueError("bindPort must be an integer.") from exc
        if not (1 <= port <= 65535):
            raise ValueError("bindPort must be between 1 and 65535.")
        patch["bind_port"] = port
    if "defaultInviteTtlHours" in body:
        try:
            hrs = int(body["defaultInviteTtlHours"])
        except (TypeError, ValueError) as exc:
            raise ValueError("defaultInviteTtlHours must be an integer.") from exc
        if not (1 <= hrs <= 720):
            raise ValueError("defaultInviteTtlHours must be between 1 and 720.")
        patch["default_invite_ttl_hours"] = hrs
    if "trustProxy" in body:
        patch["trust_proxy"] = bool(body["trustProxy"])
    if "maxAttachmentMb" in body:
        try:
            mb = int(body["maxAttachmentMb"])
        except (TypeError, ValueError) as exc:
            raise ValueError("maxAttachmentMb must be an integer.") from exc
        if not (MIN_ATTACHMENT_MB <= mb <= MAX_ATTACHMENT_MB):
            raise ValueError(f"maxAttachmentMb must be between {MIN_ATTACHMENT_MB} and {MAX_ATTACHMENT_MB}.")
        patch["max_attachment_mb"] = mb
    if "language" in body:
        lang = str(body.get("language") or "auto").strip().lower()
        if lang not in ALLOWED_LANGUAGES:
            raise ValueError(f"language must be one of {', '.join(ALLOWED_LANGUAGES)}.")
        patch["language"] = lang

    if patch:
        store.update_settings(patch)
        _broadcast("state.changed", {"kind": "settings_updated"})
    cfg = resolve_effective_config(db_settings=store.get_settings())
    return {"ok": True, "settings": cfg.to_public_dict()}


# ── FastAPI routes ───────────────────────────────────────────────────────────


@router.get("/status")
async def api_status():
    return get_status_payload()


@router.get("/sites")
async def api_list_sites():
    st = _get_store()
    return {"ok": True, "sites": st.list_sites()}


@router.post("/sites")
async def api_create_site(request: Request):
    body = await _read_json_body(request)
    st = _get_store()
    try:
        site = st.create_site(
            name=body.get("name", ""),
            description=body.get("description", ""),
            instructions_md=body.get("instructionsMd", ""),
            linked_skills=body.get("linkedSkills") if isinstance(body.get("linkedSkills"), list) else [],
            environments=body.get("environments") or [],
        )
    except Exception as exc:
        _raise_http(exc)
    _broadcast("state.changed", {"kind": "site_created", "siteId": site["id"]})
    return {"ok": True, "site": site}


@router.put("/sites/{site_id}")
async def api_update_site(site_id: str, request: Request):
    body = await _read_json_body(request)
    st = _get_store()
    try:
        site = st.update_site(
            site_id,
            name=body.get("name") if "name" in body else None,
            description=body.get("description") if "description" in body else None,
            instructions_md=body.get("instructionsMd") if "instructionsMd" in body else None,
            linked_skills=body.get("linkedSkills") if "linkedSkills" in body else None,
            environments=body.get("environments") if "environments" in body else None,
        )
    except Exception as exc:
        _raise_http(exc)
    _broadcast("state.changed", {"kind": "site_updated", "siteId": site_id})
    return {"ok": True, "site": site}


@router.delete("/sites/{site_id}")
async def api_delete_site(site_id: str, force: bool = Query(default=False)):
    st = _get_store()
    try:
        res = st.delete_site(site_id, force=force)
    except Exception as exc:
        _raise_http(exc)
    _broadcast("state.changed", {"kind": "site_deleted", "siteId": site_id})
    return {"ok": True, **res}


@router.get("/sites/{site_id}/invites")
async def api_list_site_invites(site_id: str):
    st = _get_store()
    return {"ok": True, "invites": st.list_invites(site_id=site_id)}


@router.get("/invites")
async def api_list_all_invites():
    st = _get_store()
    return {"ok": True, "invites": st.list_invites()}


@router.post("/sites/{site_id}/invites")
async def api_create_invite(site_id: str, request: Request):
    body = await _read_json_body(request)
    st = _get_store()
    try:
        return export_herman_invite(st, site_id, body)
    except Exception as exc:
        _raise_http(exc)


@router.delete("/invites/{invite_id}")
async def api_revoke_invite(invite_id: str):
    st = _get_store()
    try:
        res = st.revoke_invite(invite_id)
    except Exception as exc:
        _raise_http(exc)
    _broadcast("state.changed", {"kind": "invite_revoked", "inviteId": invite_id})
    return {"ok": True, **res}


@router.get("/sites/{site_id}/devices")
async def api_list_site_devices(site_id: str):
    st = _get_store()
    return {"ok": True, "devices": st.list_devices(site_id=site_id)}


@router.get("/devices")
async def api_list_all_devices():
    st = _get_store()
    return {"ok": True, "devices": st.list_devices()}


@router.delete("/devices/{device_id}")
async def api_revoke_device(device_id: str):
    st = _get_store()
    try:
        res = st.revoke_device(device_id)
    except Exception as exc:
        _raise_http(exc)
    _broadcast("state.changed", {"kind": "device_revoked", "deviceId": device_id})
    return {"ok": True, **res}


@router.get("/jobs")
async def api_list_jobs(site_id: str | None = Query(default=None), limit: int = Query(default=30, ge=1, le=100)):
    st = _get_store()
    return {"ok": True, "jobs": st.list_jobs(site_id=site_id, limit=limit)}


@router.get("/jobs/{job_id}")
async def api_get_job(job_id: str):
    st = _get_store()
    job = st.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail={"code": "job_not_found", "message": "Job not found."})
    return {"ok": True, "job": job, "attachments": st.get_attachments_for_job(job_id)}


@router.get("/settings")
async def api_get_settings():
    st = _get_store()
    cfg = resolve_effective_config(db_settings=st.get_settings())
    return {"ok": True, "settings": cfg.to_public_dict()}


@router.put("/settings")
async def api_update_settings(request: Request):
    body = await _read_json_body(request)
    st = _get_store()
    try:
        return update_plugin_settings(st, body)
    except Exception as exc:
        _raise_http(exc)

"""Single-owner SQLite WAL persistence for Herman Annotate.

Stores sites, staging/live environments, single-use invites (hashed), paired
devices (hashed), annotation jobs, attachments, plugin settings, and audit logs.
All write operations execute inside explicit ``BEGIN IMMEDIATE`` transactions
without nested cursor reuse (preventing deadlocks).
"""

from __future__ import annotations

import datetime as dt
import hmac
import json
import os
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from .attachments import SavedAttachment, remove_attachment_file
from .config import normalize_origin, resolve_data_dir
from .pairing import (
    hash_token,
    mint_device_credential,
    mint_invite_token,
    validate_ttl_seconds,
)
from .protocol import (
    VALID_ACTIVITY_KINDS,
    VALID_EDIT_POLICIES,
    VALID_ENV_KINDS,
    canonical_payload_hash,
)

SCHEMA_VERSION = 1
ATTACHMENT_UNCLAIMED_TTL_SECONDS = 24 * 3600
ATTACHMENT_CLAIMED_TTL_SECONDS = 7 * 24 * 3600


class StoreError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def iso_utc(ts: dt.datetime | None = None) -> str:
    val = ts or utc_now()
    return val.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(raw: str | None) -> dt.datetime | None:
    if not raw:
        return None
    try:
        s = raw.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        parsed = dt.datetime.fromisoformat(s)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except ValueError:
        return None


_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sites (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    instructions_md TEXT NOT NULL DEFAULT '',
    linked_skills_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS site_environments (
    id TEXT PRIMARY KEY,
    site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'custom',
    origin TEXT NOT NULL,
    edit_policy TEXT NOT NULL DEFAULT 'allow',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(site_id, origin)
);
CREATE INDEX IF NOT EXISTS idx_site_envs_site ON site_environments(site_id);

CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    env_ids_json TEXT NOT NULL DEFAULT '[]',
    env_origins_json TEXT NOT NULL DEFAULT '{}',
    token_hash TEXT NOT NULL UNIQUE,
    ttl_seconds INTEGER NOT NULL,
    encrypted INTEGER NOT NULL DEFAULT 0,
    label TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    redeemed_at TEXT,
    redeemed_device_id TEXT,
    revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_invites_site ON invites(site_id);
CREATE INDEX IF NOT EXISTS idx_invites_token_hash ON invites(token_hash);

CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    credential_hash TEXT NOT NULL UNIQUE,
    allowed_origins_json TEXT NOT NULL DEFAULT '[]',
    environments_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    last_seen_at TEXT,
    expires_at TEXT,
    revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_site ON devices(site_id);
CREATE INDEX IF NOT EXISTS idx_devices_cred_hash ON devices(credential_hash);

CREATE TABLE IF NOT EXISTS jobs (
    job_id TEXT PRIMARY KEY,
    site_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    env_label TEXT NOT NULL DEFAULT '',
    env_kind TEXT NOT NULL DEFAULT '',
    page_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    activity_json TEXT,
    item_results_json TEXT NOT NULL DEFAULT '{}',
    result_json TEXT,
    session_id TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_site_created ON jobs(site_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

CREATE TABLE IF NOT EXISTS attachments (
    attachment_id TEXT PRIMARY KEY,
    site_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    job_id TEXT,
    sha256 TEXT NOT NULL,
    content_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    filename TEXT NOT NULL,
    disk_path TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'publish',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_attachments_site ON attachments(site_id);
CREATE INDEX IF NOT EXISTS idx_attachments_job ON attachments(job_id);
CREATE INDEX IF NOT EXISTS idx_attachments_expires ON attachments(expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    site_id TEXT,
    device_id TEXT,
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
"""


class AnnotateStore:
    """Thread-safe SQLite WAL store for Herman Annotate."""

    def __init__(self, db_path: Path | None = None, *, hermes_home: Path | None = None) -> None:
        if db_path is None:
            data_dir = resolve_data_dir(hermes_home)
            db_path = data_dir / "data.db"
        self.db_path = Path(db_path)
        self.data_dir = self.db_path.parent
        self.attachments_dir = self.data_dir / "attachments"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.attachments_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.data_dir, 0o700)
            os.chmod(self.attachments_dir, 0o700)
        except OSError:
            pass
        self._lock = threading.RLock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=5000")
        conn.execute("PRAGMA synchronous=NORMAL")
        return conn

    @contextmanager
    def _read(self):
        with self._lock:
            conn = self._connect()
            try:
                yield conn
            finally:
                conn.close()

    @contextmanager
    def _write(self):
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                yield conn
                conn.execute("COMMIT")
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except sqlite3.Error:
                    pass
                raise
            finally:
                conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.executescript(_SCHEMA_SQL)
            finally:
                conn.close()
        with self._write() as conn:
            inv_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(invites)").fetchall()
            }
            if "env_origins_json" not in inv_cols:
                conn.execute(
                    "ALTER TABLE invites ADD COLUMN env_origins_json TEXT NOT NULL DEFAULT '{}'"
                )
            conn.execute(
                "INSERT OR IGNORE INTO schema_meta(key, value) VALUES('schema_version', ?)",
                (str(SCHEMA_VERSION),),
            )
        try:
            if self.db_path.is_file():
                os.chmod(self.db_path, 0o600)
        except OSError:
            pass

    def _audit(
        self,
        conn: sqlite3.Connection,
        event: str,
        *,
        site_id: str | None = None,
        device_id: str | None = None,
        detail: dict[str, Any] | None = None,
    ) -> None:
        conn.execute(
            "INSERT INTO audit_log(event, site_id, device_id, detail_json, created_at) VALUES(?, ?, ?, ?, ?)",
            (event, site_id, device_id, json.dumps(detail or {}, ensure_ascii=False), iso_utc()),
        )

    # ── Settings ─────────────────────────────────────────────────────────────

    def get_settings(self) -> dict[str, Any]:
        with self._read() as conn:
            rows = conn.execute("SELECT key, value_json FROM settings").fetchall()
        out: dict[str, Any] = {}
        for row in rows:
            try:
                out[row["key"]] = json.loads(row["value_json"])
            except json.JSONDecodeError:
                pass
        return out

    def update_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        now = iso_utc()
        with self._write() as conn:
            for key, val in patch.items():
                conn.execute(
                    "INSERT INTO settings(key, value_json, updated_at) VALUES(?, ?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at",
                    (str(key), json.dumps(val, ensure_ascii=False), now),
                )
        return self.get_settings()

    # ── Sites & Environments ─────────────────────────────────────────────────

    def _validate_environments(self, environments: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not isinstance(environments, list) or len(environments) == 0:
            raise StoreError("invalid_environments", "At least one website environment (URL) is required.")
        if len(environments) > 12:
            raise StoreError("invalid_environments", "A website may have at most 12 environments.")

        seen_origins: set[str] = set()
        cleaned: list[dict[str, Any]] = []
        for idx, env in enumerate(environments):
            if not isinstance(env, dict):
                raise StoreError("invalid_environments", f"Environment #{idx + 1} must be an object.")
            label = str(env.get("label") or "").strip()[:80]
            kind = str(env.get("kind") or "custom").strip().lower()
            if kind not in VALID_ENV_KINDS:
                raise StoreError("invalid_environments", f"Invalid environment kind '{kind}'.")
            if not label:
                label = "Staging" if kind == "staging" else ("Live" if kind == "live" else f"Env {idx + 1}")
            raw_origin = env.get("origin") or env.get("url") or ""
            try:
                origin = normalize_origin(str(raw_origin), allow_http_remote=False)
            except ValueError as exc:
                raise StoreError("invalid_origin", f"Environment '{label}': {exc}") from exc
            if origin in seen_origins:
                raise StoreError("duplicate_origin", f"Duplicate origin '{origin}' within the same site.")
            seen_origins.add(origin)

            policy = str(env.get("editPolicy") or env.get("edit_policy") or "allow").strip().lower()
            if policy not in VALID_EDIT_POLICIES:
                raise StoreError("invalid_policy", f"Invalid editPolicy '{policy}'.")

            env_id = str(env.get("id") or "").strip()[:64] or ("env_" + secrets.token_hex(8))
            cleaned.append(
                {
                    "id": env_id,
                    "label": label,
                    "kind": kind,
                    "origin": origin,
                    "editPolicy": policy,
                    "sortOrder": idx,
                }
            )
        return cleaned

    def _hydrate_sites(self, conn: sqlite3.Connection, site_rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
        if not site_rows:
            return []
        site_ids = [r["id"] for r in site_rows]
        placeholders = ",".join("?" for _ in site_ids)

        env_rows = conn.execute(
            f"SELECT * FROM site_environments WHERE site_id IN ({placeholders}) ORDER BY sort_order ASC, created_at ASC",
            site_ids,
        ).fetchall()
        envs_by_site: dict[str, list[dict[str, Any]]] = {sid: [] for sid in site_ids}
        for er in env_rows:
            envs_by_site[er["site_id"]].append(
                {
                    "id": er["id"],
                    "label": er["label"],
                    "kind": er["kind"],
                    "origin": er["origin"],
                    "editPolicy": er["edit_policy"],
                    "sortOrder": er["sort_order"],
                }
            )

        now_iso = iso_utc()
        dev_counts: dict[str, int] = {sid: 0 for sid in site_ids}
        for dr in conn.execute(
            f"SELECT site_id, COUNT(*) AS cnt FROM devices "
            f"WHERE site_id IN ({placeholders}) AND revoked_at IS NULL "
            f"AND (expires_at IS NULL OR expires_at > ?) GROUP BY site_id",
            [*site_ids, now_iso],
        ).fetchall():
            dev_counts[dr["site_id"]] = int(dr["cnt"])

        inv_counts: dict[str, int] = {sid: 0 for sid in site_ids}
        for ir in conn.execute(
            f"SELECT site_id, COUNT(*) AS cnt FROM invites "
            f"WHERE site_id IN ({placeholders}) AND redeemed_at IS NULL AND revoked_at IS NULL "
            f"AND expires_at > ? GROUP BY site_id",
            [*site_ids, now_iso],
        ).fetchall():
            inv_counts[ir["site_id"]] = int(ir["cnt"])

        result: list[dict[str, Any]] = []
        for sr in site_rows:
            sid = sr["id"]
            try:
                linked = json.loads(sr["linked_skills_json"])
                if not isinstance(linked, list):
                    linked = []
            except json.JSONDecodeError:
                linked = []
            result.append(
                {
                    "id": sid,
                    "name": sr["name"],
                    "description": sr["description"],
                    "instructionsMd": sr["instructions_md"],
                    "linkedSkills": [str(s) for s in linked if str(s).strip()],
                    "environments": envs_by_site.get(sid, []),
                    "activeDeviceCount": dev_counts.get(sid, 0),
                    "pendingInviteCount": inv_counts.get(sid, 0),
                    "createdAt": sr["created_at"],
                    "updatedAt": sr["updated_at"],
                }
            )
        return result

    def list_sites(self) -> list[dict[str, Any]]:
        with self._read() as conn:
            rows = conn.execute(
                "SELECT * FROM sites WHERE deleted_at IS NULL ORDER BY created_at ASC"
            ).fetchall()
            return self._hydrate_sites(conn, rows)

    def get_site(self, site_id: str) -> dict[str, Any] | None:
        with self._read() as conn:
            row = conn.execute(
                "SELECT * FROM sites WHERE id = ? AND deleted_at IS NULL",
                (site_id,),
            ).fetchone()
            if row is None:
                return None
            return self._hydrate_sites(conn, [row])[0]

    def create_site(
        self,
        *,
        name: str,
        environments: list[dict[str, Any]],
        description: str = "",
        instructions_md: str = "",
        linked_skills: list[str] | None = None,
    ) -> dict[str, Any]:
        clean_name = str(name or "").strip()[:120]
        if not clean_name:
            raise StoreError("invalid_name", "Website name is required.")
        clean_desc = str(description or "").strip()[:500]
        clean_instr = str(instructions_md or "")[:32_000]
        clean_skills = sorted({str(s).strip()[:120] for s in (linked_skills or []) if str(s).strip()})
        clean_envs = self._validate_environments(environments)

        site_id = "site_" + secrets.token_hex(8)
        now = iso_utc()
        with self._write() as conn:
            conn.execute(
                "INSERT INTO sites(id, name, description, instructions_md, linked_skills_json, created_at, updated_at) "
                "VALUES(?, ?, ?, ?, ?, ?, ?)",
                (site_id, clean_name, clean_desc, clean_instr, json.dumps(clean_skills), now, now),
            )
            for env in clean_envs:
                conn.execute(
                    "INSERT INTO site_environments(id, site_id, label, kind, origin, edit_policy, sort_order, created_at) "
                    "VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        env["id"],
                        site_id,
                        env["label"],
                        env["kind"],
                        env["origin"],
                        env["editPolicy"],
                        env["sortOrder"],
                        now,
                    ),
                )
            self._audit(conn, "site_created", site_id=site_id, detail={"name": clean_name})
            row = conn.execute("SELECT * FROM sites WHERE id = ?", (site_id,)).fetchone()
            return self._hydrate_sites(conn, [row])[0]

    def update_site(
        self,
        site_id: str,
        *,
        name: str | None = None,
        description: str | None = None,
        instructions_md: str | None = None,
        linked_skills: list[str] | None = None,
        environments: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        now = iso_utc()
        with self._write() as conn:
            existing = conn.execute(
                "SELECT * FROM sites WHERE id = ? AND deleted_at IS NULL", (site_id,)
            ).fetchone()
            if existing is None:
                raise StoreError("site_not_found", "Website not found.", status_code=404)

            new_name = existing["name"] if name is None else str(name).strip()[:120]
            if not new_name:
                raise StoreError("invalid_name", "Website name cannot be empty.")
            new_desc = existing["description"] if description is None else str(description).strip()[:500]
            new_instr = existing["instructions_md"] if instructions_md is None else str(instructions_md)[:32_000]
            new_skills_json = (
                existing["linked_skills_json"]
                if linked_skills is None
                else json.dumps(sorted({str(s).strip()[:120] for s in linked_skills if str(s).strip()}))
            )

            conn.execute(
                "UPDATE sites SET name=?, description=?, instructions_md=?, linked_skills_json=?, updated_at=? "
                "WHERE id=?",
                (new_name, new_desc, new_instr, new_skills_json, now, site_id),
            )

            if environments is not None:
                clean_envs = self._validate_environments(environments)
                conn.execute("DELETE FROM site_environments WHERE site_id = ?", (site_id,))
                for env in clean_envs:
                    conn.execute(
                        "INSERT INTO site_environments(id, site_id, label, kind, origin, edit_policy, sort_order, created_at) "
                        "VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                        (
                            env["id"],
                            site_id,
                            env["label"],
                            env["kind"],
                            env["origin"],
                            env["editPolicy"],
                            env["sortOrder"],
                            now,
                        ),
                    )
            self._audit(conn, "site_updated", site_id=site_id)
            row = conn.execute("SELECT * FROM sites WHERE id = ?", (site_id,)).fetchone()
            return self._hydrate_sites(conn, [row])[0]

    def delete_site(self, site_id: str, *, force: bool = False) -> dict[str, Any]:
        """Soft-delete a site, immediately revoking all devices and unused invites."""
        now = iso_utc()
        with self._write() as conn:
            existing = conn.execute(
                "SELECT id FROM sites WHERE id = ? AND deleted_at IS NULL", (site_id,)
            ).fetchone()
            if existing is None:
                raise StoreError("site_not_found", "Website not found.", status_code=404)

            if not force:
                active_jobs = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM jobs WHERE site_id = ? AND status IN ('accepted', 'working')",
                    (site_id,),
                ).fetchone()["cnt"]
                if active_jobs > 0:
                    raise StoreError(
                        "active_jobs_exist",
                        f"Cannot delete website while {active_jobs} annotation round(s) are still running.",
                        status_code=409,
                    )

            revoked_devices = conn.execute(
                "UPDATE devices SET revoked_at = ? WHERE site_id = ? AND revoked_at IS NULL",
                (now, site_id),
            ).rowcount
            revoked_invites = conn.execute(
                "UPDATE invites SET revoked_at = ? WHERE site_id = ? AND redeemed_at IS NULL AND revoked_at IS NULL",
                (now, site_id),
            ).rowcount
            conn.execute("UPDATE sites SET deleted_at = ?, updated_at = ? WHERE id = ?", (now, now, site_id))
            self._audit(
                conn,
                "site_deleted",
                site_id=site_id,
                detail={"revokedDevices": revoked_devices, "revokedInvites": revoked_invites},
            )
            return {
                "deleted": True,
                "siteId": site_id,
                "revokedDevices": revoked_devices,
                "revokedInvites": revoked_invites,
            }

    # ── Invites & Pairing ────────────────────────────────────────────────────

    def create_invite(
        self,
        *,
        site_id: str,
        ttl_seconds: int = 24 * 3600,
        env_ids: list[str] | None = None,
        encrypted: bool = False,
        label: str = "",
    ) -> dict[str, Any]:
        """Mint a single-use invite token; returns raw token ONCE alongside metadata."""
        ttl = validate_ttl_seconds(ttl_seconds)
        now_dt = utc_now()
        exp_dt = now_dt + dt.timedelta(seconds=ttl)
        now_iso = iso_utc(now_dt)
        exp_iso = iso_utc(exp_dt)

        raw_token = mint_invite_token()
        token_hash = hash_token(raw_token)
        invite_id = "inv_" + secrets.token_hex(8)

        with self._write() as conn:
            site_row = conn.execute(
                "SELECT * FROM sites WHERE id = ? AND deleted_at IS NULL", (site_id,)
            ).fetchone()
            if site_row is None:
                raise StoreError("site_not_found", "Website not found.", status_code=404)

            all_envs = conn.execute(
                "SELECT * FROM site_environments WHERE site_id = ? ORDER BY sort_order ASC",
                (site_id,),
            ).fetchall()
            if not all_envs:
                raise StoreError("no_environments", "Website has no configured environments.")

            if env_ids:
                requested = {str(e).strip() for e in env_ids if str(e).strip()}
                selected_envs = [e for e in all_envs if e["id"] in requested]
                if not selected_envs:
                    raise StoreError("invalid_environments", "None of the selected environments exist for this site.")
            else:
                selected_envs = list(all_envs)

            selected_ids = [e["id"] for e in selected_envs]
            approved_origins = {
                e["id"]: normalize_origin(e["origin"], allow_http_remote=True)
                for e in selected_envs
            }
            conn.execute(
                "INSERT INTO invites(id, site_id, env_ids_json, env_origins_json, token_hash, ttl_seconds, encrypted, label, created_at, expires_at) "
                "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    invite_id,
                    site_id,
                    json.dumps(selected_ids),
                    json.dumps(approved_origins),
                    token_hash,
                    ttl,
                    1 if encrypted else 0,
                    str(label or "").strip()[:120],
                    now_iso,
                    exp_iso,
                ),
            )
            self._audit(
                conn,
                "invite_created",
                site_id=site_id,
                detail={"inviteId": invite_id, "ttlSeconds": ttl, "encrypted": bool(encrypted)},
            )
            return {
                "inviteId": invite_id,
                "siteId": site_id,
                "siteName": site_row["name"],
                "token": raw_token,
                "ttlSeconds": ttl,
                "encrypted": bool(encrypted),
                "label": str(label or "").strip()[:120],
                "environments": [
                    {
                        "id": e["id"],
                        "label": e["label"],
                        "kind": e["kind"],
                        "origin": e["origin"],
                        "editPolicy": e["edit_policy"],
                    }
                    for e in selected_envs
                ],
                "createdAt": now_iso,
                "expiresAt": exp_iso,
            }

    def list_invites(self, site_id: str | None = None) -> list[dict[str, Any]]:
        now_dt = utc_now()
        with self._read() as conn:
            if site_id:
                rows = conn.execute(
                    "SELECT * FROM invites WHERE site_id = ? ORDER BY created_at DESC LIMIT 50",
                    (site_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM invites ORDER BY created_at DESC LIMIT 100"
                ).fetchall()

        items: list[dict[str, Any]] = []
        for r in rows:
            exp = parse_iso(r["expires_at"])
            if r["revoked_at"]:
                status = "revoked"
            elif r["redeemed_at"]:
                status = "redeemed"
            elif exp and exp <= now_dt:
                status = "expired"
            else:
                status = "pending"
            items.append(
                {
                    "id": r["id"],
                    "siteId": r["site_id"],
                    "envIds": json.loads(r["env_ids_json"] or "[]"),
                    "ttlSeconds": r["ttl_seconds"],
                    "encrypted": bool(r["encrypted"]),
                    "label": r["label"],
                    "status": status,
                    "createdAt": r["created_at"],
                    "expiresAt": r["expires_at"],
                    "redeemedAt": r["redeemed_at"],
                    "redeemedDeviceId": r["redeemed_device_id"],
                    "revokedAt": r["revoked_at"],
                }
            )
        return items

    def revoke_invite(self, invite_id: str) -> dict[str, Any]:
        now = iso_utc()
        with self._write() as conn:
            row = conn.execute("SELECT * FROM invites WHERE id = ?", (invite_id,)).fetchone()
            if row is None:
                raise StoreError("invite_not_found", "Invite not found.", status_code=404)
            if row["redeemed_at"]:
                raise StoreError("invite_already_used", "Invite has already been redeemed.", status_code=409)
            if not row["revoked_at"]:
                conn.execute("UPDATE invites SET revoked_at = ? WHERE id = ?", (now, invite_id))
                self._audit(conn, "invite_revoked", site_id=row["site_id"], detail={"inviteId": invite_id})
            return {"revoked": True, "inviteId": invite_id}

    def redeem_invite(self, raw_token: str, *, device_name: str = "") -> dict[str, Any]:
        """Atomically redeem a single-use invite token and mint a site-scoped device credential."""
        token = str(raw_token or "").strip()
        if not token or len(token) > 4096:
            raise StoreError("invite_not_found", "Invalid invite token.", status_code=404)

        presented_hash = hash_token(token)
        now_dt = utc_now()
        now_iso = iso_utc(now_dt)

        with self._write() as conn:
            inv = conn.execute(
                "SELECT * FROM invites WHERE token_hash = ?", (presented_hash,)
            ).fetchone()
            if inv is None or not hmac.compare_digest(inv["token_hash"], presented_hash):
                raise StoreError("invite_not_found", "Invite token not found.", status_code=404)
            if inv["revoked_at"]:
                raise StoreError("invite_revoked", "This invite was revoked.", status_code=410)
            if inv["redeemed_at"]:
                raise StoreError("invite_already_used", "This invite has already been used.", status_code=409)
            exp = parse_iso(inv["expires_at"])
            if exp is not None and exp <= now_dt:
                raise StoreError("invite_expired", "This invite has expired.", status_code=410)

            site = conn.execute(
                "SELECT * FROM sites WHERE id = ? AND deleted_at IS NULL", (inv["site_id"],)
            ).fetchone()
            if site is None:
                raise StoreError("site_not_found", "The target website no longer exists.", status_code=404)

            all_envs = conn.execute(
                "SELECT * FROM site_environments WHERE site_id = ? ORDER BY sort_order ASC",
                (site["id"],),
            ).fetchall()
            env_ids = set(json.loads(inv["env_ids_json"] or "[]"))
            approved_origins_raw = inv["env_origins_json"] if "env_origins_json" in inv.keys() else "{}"
            approved_origins: dict[str, str] = json.loads(approved_origins_raw or "{}")
            if not env_ids:
                raise StoreError(
                    "invite_scope_invalid",
                    "This invite has no authorized environments. Export a new .herman file.",
                    status_code=409,
                )

            # Strictly intersect with approved environment IDs AND exact origins approved at export time.
            # Never fall back to granting other environments (e.g. Live) if Staging was deleted or edited.
            chosen_envs = []
            for e in all_envs:
                if e["id"] not in env_ids:
                    continue
                cur_origin = normalize_origin(e["origin"], allow_http_remote=True)
                expected_origin = approved_origins.get(e["id"])
                if expected_origin is not None and cur_origin != expected_origin:
                    raise StoreError(
                        "invite_scope_invalid",
                        "An authorized environment URL changed after this .herman file was exported. Export a new .herman file.",
                        status_code=409,
                    )
                chosen_envs.append(e)

            if not chosen_envs:
                raise StoreError(
                    "invite_scope_invalid",
                    "The authorized environment(s) for this invite no longer exist. Export a new .herman file.",
                    status_code=409,
                )

            env_payload = [
                {
                    "id": e["id"],
                    "label": e["label"],
                    "kind": e["kind"],
                    "origin": e["origin"],
                    "editPolicy": e["edit_policy"],
                }
                for e in chosen_envs
            ]
            allowed_origins = [e["origin"] for e in env_payload]

            device_id = "dev_" + secrets.token_hex(8)
            raw_credential = mint_device_credential()
            cred_hash = hash_token(raw_credential)
            clean_dev_name = str(device_name or inv["label"] or "Chrome Browser").strip()[:120]

            conn.execute(
                "INSERT INTO devices(id, site_id, name, credential_hash, allowed_origins_json, environments_json, created_at, last_seen_at) "
                "VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    device_id,
                    site["id"],
                    clean_dev_name,
                    cred_hash,
                    json.dumps(allowed_origins),
                    json.dumps(env_payload),
                    now_iso,
                    now_iso,
                ),
            )
            conn.execute(
                "UPDATE invites SET redeemed_at = ?, redeemed_device_id = ? WHERE id = ?",
                (now_iso, device_id, inv["id"]),
            )
            self._audit(
                conn,
                "device_paired",
                site_id=site["id"],
                device_id=device_id,
                detail={"inviteId": inv["id"], "origins": allowed_origins},
            )
            return {
                "deviceId": device_id,
                "siteId": site["id"],
                "origin": allowed_origins[0],  # backwards-compatible primary origin
                "allowedOrigins": allowed_origins,
                "environments": env_payload,
                "displayName": site["name"],
                "deviceCredential": raw_credential,
            }

    # ── Devices ──────────────────────────────────────────────────────────────

    def authenticate_device(self, raw_credential: str) -> dict[str, Any]:
        """Authenticate a Chrome device credential (constant-time hash check) and refresh last_seen."""
        token = str(raw_credential or "").strip()
        if not token or len(token) > 512:
            raise StoreError("invalid_credential", "Missing or invalid device credential.", status_code=401)
        presented_hash = hash_token(token)
        now_dt = utc_now()
        now_iso = iso_utc(now_dt)

        with self._write() as conn:
            dev = conn.execute(
                "SELECT * FROM devices WHERE credential_hash = ?", (presented_hash,)
            ).fetchone()
            if dev is None or not hmac.compare_digest(dev["credential_hash"], presented_hash):
                raise StoreError("invalid_credential", "Invalid device credential.", status_code=401)
            if dev["revoked_at"]:
                raise StoreError("device_revoked", "This browser's access has been revoked.", status_code=401)
            exp = parse_iso(dev["expires_at"])
            if exp is not None and exp <= now_dt:
                raise StoreError("credential_expired", "Device credential has expired.", status_code=401)

            site = conn.execute(
                "SELECT id, name FROM sites WHERE id = ? AND deleted_at IS NULL", (dev["site_id"],)
            ).fetchone()
            if site is None:
                raise StoreError("site_disabled", "Website is no longer active.", status_code=403)

            # Live site environments remain authoritative, strictly intersected with the device's approved origins.
            # Fail closed when device_allowed is empty (never silently grant all site environments).
            device_allowed = set(json.loads(dev["allowed_origins_json"] or "[]"))
            site_envs = conn.execute(
                "SELECT * FROM site_environments WHERE site_id = ? ORDER BY sort_order ASC",
                (site["id"],),
            ).fetchall()
            effective_envs = [
                {
                    "id": e["id"],
                    "label": e["label"],
                    "kind": e["kind"],
                    "origin": e["origin"],
                    "editPolicy": e["edit_policy"],
                }
                for e in site_envs
                if e["origin"] in device_allowed
            ]
            effective_origins = [e["origin"] for e in effective_envs]

            conn.execute("UPDATE devices SET last_seen_at = ? WHERE id = ?", (now_iso, dev["id"]))
            return {
                "deviceId": dev["id"],
                "siteId": site["id"],
                "siteName": site["name"],
                "deviceName": dev["name"],
                "allowedOrigins": effective_origins,
                "environments": effective_envs,
            }

    def list_devices(self, site_id: str | None = None) -> list[dict[str, Any]]:
        """List devices without nested cursor queries (fixes legacy ListDevices deadlock)."""
        now_dt = utc_now()
        with self._read() as conn:
            if site_id:
                rows = conn.execute(
                    "SELECT * FROM devices WHERE site_id = ? ORDER BY created_at DESC",
                    (site_id,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM devices ORDER BY created_at DESC").fetchall()

        out: list[dict[str, Any]] = []
        for r in rows:
            exp = parse_iso(r["expires_at"])
            if r["revoked_at"]:
                status = "revoked"
            elif exp and exp <= now_dt:
                status = "expired"
            else:
                status = "active"
            out.append(
                {
                    "id": r["id"],
                    "siteId": r["site_id"],
                    "name": r["name"],
                    "allowedOrigins": json.loads(r["allowed_origins_json"] or "[]"),
                    "environments": json.loads(r["environments_json"] or "[]"),
                    "status": status,
                    "createdAt": r["created_at"],
                    "lastSeenAt": r["last_seen_at"],
                    "expiresAt": r["expires_at"],
                    "revokedAt": r["revoked_at"],
                }
            )
        return out

    def revoke_device(self, device_id: str) -> dict[str, Any]:
        now = iso_utc()
        with self._write() as conn:
            row = conn.execute("SELECT * FROM devices WHERE id = ?", (device_id,)).fetchone()
            if row is None:
                raise StoreError("device_not_found", "Device not found.", status_code=404)
            if not row["revoked_at"]:
                conn.execute("UPDATE devices SET revoked_at = ? WHERE id = ?", (now, device_id))
                self._audit(conn, "device_revoked", site_id=row["site_id"], device_id=device_id)
            return {"revoked": True, "deviceId": device_id}

    # ── Attachments ──────────────────────────────────────────────────────────

    def register_attachment(
        self,
        *,
        site_id: str,
        device_id: str,
        saved: SavedAttachment,
        role: str = "publish",
    ) -> dict[str, Any]:
        now_dt = utc_now()
        exp_iso = iso_utc(now_dt + dt.timedelta(seconds=ATTACHMENT_UNCLAIMED_TTL_SECONDS))
        now_iso = iso_utc(now_dt)
        with self._write() as conn:
            conn.execute(
                "INSERT INTO attachments(attachment_id, site_id, device_id, sha256, content_type, byte_size, filename, disk_path, role, created_at, expires_at) "
                "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    saved.attachment_id,
                    site_id,
                    device_id,
                    saved.sha256,
                    saved.content_type,
                    saved.byte_size,
                    saved.filename,
                    str(saved.disk_path),
                    role,
                    now_iso,
                    exp_iso,
                ),
            )
        return {
            "attachmentId": saved.attachment_id,
            "sha256": saved.sha256,
            "contentType": saved.content_type,
            "bytes": saved.byte_size,
            "name": saved.filename,
        }

    def delete_attachment(self, attachment_id: str, *, site_id: str, device_id: str) -> bool:
        now = iso_utc()
        disk_path: str | None = None
        with self._write() as conn:
            row = conn.execute(
                "SELECT * FROM attachments WHERE attachment_id = ? AND deleted_at IS NULL",
                (attachment_id,),
            ).fetchone()
            if row is None:
                return False
            if row["site_id"] != site_id or row["device_id"] != device_id:
                raise StoreError("forbidden", "Attachment belongs to another device.", status_code=403)
            if row["job_id"]:
                raise StoreError("attachment_in_use", "Attachment is already claimed by a job.", status_code=409)
            disk_path = row["disk_path"]
            conn.execute(
                "UPDATE attachments SET deleted_at = ? WHERE attachment_id = ?", (now, attachment_id)
            )
        if disk_path:
            remove_attachment_file(disk_path)
        return True

    def get_attachments_for_job(self, job_id: str) -> dict[str, dict[str, Any]]:
        with self._read() as conn:
            rows = conn.execute(
                "SELECT * FROM attachments WHERE job_id = ? AND deleted_at IS NULL",
                (job_id,),
            ).fetchall()
        return {
            r["attachment_id"]: {
                "attachmentId": r["attachment_id"],
                "sha256": r["sha256"],
                "contentType": r["content_type"],
                "bytes": r["byte_size"],
                "filename": r["filename"],
                "diskPath": r["disk_path"],
                "role": r["role"],
            }
            for r in rows
        }

    def prune_expired_attachments(self) -> int:
        now = iso_utc()
        to_delete: list[str] = []
        with self._write() as conn:
            rows = conn.execute(
                "SELECT attachment_id, disk_path FROM attachments WHERE deleted_at IS NULL AND expires_at <= ?",
                (now,),
            ).fetchall()
            for r in rows:
                to_delete.append(r["disk_path"])
                conn.execute(
                    "UPDATE attachments SET deleted_at = ? WHERE attachment_id = ?",
                    (now, r["attachment_id"]),
                )
        for path in to_delete:
            remove_attachment_file(path)
        return len(to_delete)

    # ── Jobs ─────────────────────────────────────────────────────────────────

    def admit_job(
        self,
        *,
        job: dict[str, Any],
        env_label: str = "",
        env_kind: str = "",
    ) -> tuple[dict[str, Any], bool]:
        """Atomically validate attachments, claim them, and admit a job (idempotent on exact retry).

        Returns ``(job_record, is_new)``.
        """
        job_id = job["jobId"]
        site_id = job["siteId"]
        device_id = job["deviceId"]
        payload_hash = canonical_payload_hash(job)
        payload_json = json.dumps(job, ensure_ascii=False)
        page_url = job["annotations"][0]["target"]["url"]
        now_dt = utc_now()
        now_iso = iso_utc(now_dt)
        claimed_exp = iso_utc(now_dt + dt.timedelta(seconds=ATTACHMENT_CLAIMED_TTL_SECONDS))

        # Collect all referenced attachment IDs + roles
        ref_atts: dict[str, dict[str, Any]] = {}
        for ann in job["annotations"]:
            for att in ann.get("attachments") or []:
                ref_atts[att["attachmentId"]] = att

        with self._write() as conn:
            existing = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            if existing is not None:
                if existing["site_id"] != site_id or existing["device_id"] != device_id:
                    raise StoreError("job_conflict", "Job ID belongs to another site or device.", status_code=409)
                if existing["payload_hash"] != payload_hash:
                    raise StoreError("job_conflict", "Job ID already exists with different payload.", status_code=409)
                return self._row_to_job(existing), False

            # Validate & claim attachments atomically
            for att_id, att_ref in ref_atts.items():
                ar = conn.execute(
                    "SELECT * FROM attachments WHERE attachment_id = ? AND deleted_at IS NULL",
                    (att_id,),
                ).fetchone()
                if ar is None:
                    raise StoreError("attachment_not_found", f"Attachment '{att_id}' not found.", status_code=400)
                if ar["site_id"] != site_id or ar["device_id"] != device_id:
                    raise StoreError("attachment_forbidden", f"Attachment '{att_id}' is not owned by this device.", status_code=403)
                if ar["job_id"] and ar["job_id"] != job_id:
                    raise StoreError("attachment_already_used", f"Attachment '{att_id}' already used by another job.", status_code=409)
                if att_ref.get("sha256") and not hmac.compare_digest(str(att_ref["sha256"]), str(ar["sha256"])):
                    raise StoreError("attachment_mismatch", f"Attachment '{att_id}' SHA-256 mismatch.", status_code=400)
                if not Path(ar["disk_path"]).is_file():
                    raise StoreError("attachment_missing", f"Attachment '{att_id}' file is missing on disk.", status_code=410)
                conn.execute(
                    "UPDATE attachments SET job_id = ?, role = ?, expires_at = ? WHERE attachment_id = ?",
                    (job_id, att_ref.get("role", "publish"), claimed_exp, att_id),
                )

            initial_activity = {"kind": "starting", "activityAt": now_iso, "checkedAt": now_iso}
            conn.execute(
                "INSERT INTO jobs(job_id, site_id, device_id, env_label, env_kind, page_url, status, payload_hash, payload_json, activity_json, item_results_json, created_at, updated_at) "
                "VALUES(?, ?, ?, ?, ?, ?, 'accepted', ?, ?, ?, '{}', ?, ?)",
                (
                    job_id,
                    site_id,
                    device_id,
                    env_label,
                    env_kind,
                    page_url,
                    payload_hash,
                    payload_json,
                    json.dumps(initial_activity),
                    now_iso,
                    now_iso,
                ),
            )
            self._audit(
                conn,
                "job_admitted",
                site_id=site_id,
                device_id=device_id,
                detail={"jobId": job_id, "count": len(job["annotations"])},
            )
            row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            return self._row_to_job(row), True

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self._read() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            return self._row_to_job(row) if row is not None else None

    def list_jobs(self, *, site_id: str | None = None, limit: int = 30) -> list[dict[str, Any]]:
        capped = max(1, min(100, int(limit)))
        with self._read() as conn:
            if site_id:
                rows = conn.execute(
                    "SELECT * FROM jobs WHERE site_id = ? ORDER BY created_at DESC LIMIT ?",
                    (site_id, capped),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?",
                    (capped,),
                ).fetchall()
        return [self._row_to_job(r) for r in rows]

    def update_job_activity(
        self,
        job_id: str,
        *,
        kind: str = "working",
        session_id: str | None = None,
    ) -> dict[str, Any] | None:
        """Record non-terminal progress; never overwrites a settled terminal job."""
        clean_kind = kind if kind in VALID_ACTIVITY_KINDS else "working"
        now = iso_utc()
        with self._write() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            if row is None or row["status"] in ("done", "error"):
                return self._row_to_job(row) if row is not None else None
            activity = {"kind": clean_kind, "activityAt": now, "checkedAt": now}
            next_session = session_id if session_id else row["session_id"]
            conn.execute(
                "UPDATE jobs SET status = 'working', activity_json = ?, session_id = ?, updated_at = ? WHERE job_id = ?",
                (json.dumps(activity), next_session, now, job_id),
            )
            updated = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            return self._row_to_job(updated)

    def report_annotation_result(
        self,
        *,
        job_id: str,
        annotation_id: str,
        status: str,
        summary: str,
        verified: bool = False,
        error_code: str = "",
    ) -> dict[str, Any]:
        """Record per-annotation outcome during execution (idempotent upsert per annotationId)."""
        if status not in ("done", "error"):
            raise StoreError("invalid_status", "status must be 'done' or 'error'.")
        now = iso_utc()
        with self._write() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            if row is None:
                raise StoreError("job_not_found", f"Job '{job_id}' not found.", status_code=404)

            payload = json.loads(row["payload_json"])
            valid_ids = {a["annotationId"] for a in payload.get("annotations") or []}
            if annotation_id not in valid_ids:
                raise StoreError(
                    "annotation_not_found",
                    f"Annotation '{annotation_id}' is not part of job '{job_id}'.",
                    status_code=404,
                )

            items: dict[str, Any] = json.loads(row["item_results_json"] or "{}")
            entry: dict[str, Any] = {
                "annotationId": annotation_id,
                "status": status,
                "summary": str(summary or "").strip()[:2000],
            }
            if status == "done":
                entry["verification"] = {
                    "status": "passed" if verified else "failed",
                    "summary": entry["summary"],
                }
            else:
                entry["error"] = {
                    "code": str(error_code or "annotation_failed")[:64],
                    "message": entry["summary"] or "Failed to apply annotation.",
                }

            items[annotation_id] = entry
            conn.execute(
                "UPDATE jobs SET item_results_json = ?, updated_at = ? WHERE job_id = ?",
                (json.dumps(items, ensure_ascii=False), now, job_id),
            )
            updated = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            return self._row_to_job(updated)

    def complete_job(
        self,
        *,
        job_id: str,
        summary: str = "",
        error_code: str = "",
        error_message: str = "",
    ) -> dict[str, Any]:
        """Finalize a job as 'done' or 'error' (never overwrites an already-terminal job)."""
        now = iso_utc()
        with self._write() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            if row is None:
                raise StoreError("job_not_found", f"Job '{job_id}' not found.", status_code=404)
            if row["status"] in ("done", "error"):
                return self._row_to_job(row)

            payload = json.loads(row["payload_json"])
            items: dict[str, Any] = json.loads(row["item_results_json"] or "{}")
            expected_annotations = payload.get("annotations") or []
            ordered_results: list[dict[str, Any]] = []
            reported_count = 0
            for ann in expected_annotations:
                aid = ann["annotationId"]
                if aid in items:
                    ordered_results.append(items[aid])
                    reported_count += 1
                else:
                    ordered_results.append(
                        {
                            "annotationId": aid,
                            "status": "unknown",
                            "summary": "Not reported by agent.",
                        }
                    )

            all_items_failed = bool(expected_annotations) and reported_count > 0 and all(
                item.get("status") == "error" for item in ordered_results
            )
            none_reported = bool(expected_annotations) and reported_count == 0

            if error_code or error_message or all_items_failed or none_reported:
                status = "error"
                first_item_err = next(
                    (item.get("error") for item in ordered_results if isinstance(item.get("error"), dict)),
                    {},
                )
                default_code = "unreported_results" if none_reported else "execution_failed"
                resolved_code = str(
                    error_code or first_item_err.get("code") or default_code
                )[:64]
                fallback_msg = (
                    "Agent finished without reporting per-annotation results."
                    if none_reported
                    else "Annotation job failed."
                )
                resolved_msg = str(
                    error_message or summary or first_item_err.get("message") or fallback_msg
                ).strip()[:2000]
                result_obj: dict[str, Any] = {
                    "jobId": job_id,
                    "status": "error",
                    "summary": resolved_msg,
                    "error": {
                        "code": resolved_code,
                        "message": resolved_msg,
                    },
                }
                if ordered_results:
                    result_obj["annotationResults"] = ordered_results
                final_summary = resolved_msg
            else:
                status = "done"
                final_summary = str(summary or "Completed.").strip()[:2000]
                result_obj = {
                    "jobId": job_id,
                    "status": "done",
                    "summary": final_summary,
                }
                if ordered_results:
                    result_obj["annotationResults"] = ordered_results

            conn.execute(
                "UPDATE jobs SET status = ?, result_json = ?, summary = ?, updated_at = ? WHERE job_id = ?",
                (status, json.dumps(result_obj, ensure_ascii=False), final_summary, now, job_id),
            )
            self._audit(
                conn,
                f"job_{status}",
                site_id=row["site_id"],
                device_id=row["device_id"],
                detail={"jobId": job_id, "itemsReported": len(ordered_results)},
            )
            updated = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            return self._row_to_job(updated)

    def _row_to_job(self, row: sqlite3.Row) -> dict[str, Any]:
        payload = json.loads(row["payload_json"])
        activity = json.loads(row["activity_json"]) if row["activity_json"] else None
        result = json.loads(row["result_json"]) if row["result_json"] else None
        item_results = json.loads(row["item_results_json"] or "{}")
        return {
            "jobId": row["job_id"],
            "siteId": row["site_id"],
            "deviceId": row["device_id"],
            "envLabel": row["env_label"],
            "envKind": row["env_kind"],
            "pageUrl": row["page_url"],
            "status": row["status"],
            "sessionId": row["session_id"],
            "summary": row["summary"],
            "annotationCount": len(payload.get("annotations") or []),
            "payload": payload,
            "activity": activity,
            "itemResults": item_results,
            "result": result,
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def job_wire_result(self, job_record: dict[str, Any]) -> dict[str, Any]:
        """Format a stored job into the Chrome Extension Protocol V1/V2 Result envelope."""
        if job_record.get("result"):
            return job_record["result"]
        out: dict[str, Any] = {
            "jobId": job_record["jobId"],
            "status": job_record["status"],
        }
        if job_record.get("activity"):
            out["activity"] = job_record["activity"]
        item_results = job_record.get("itemResults") or {}
        if item_results:
            ordered = [
                item_results[a["annotationId"]]
                for a in (job_record.get("payload", {}).get("annotations") or [])
                if a["annotationId"] in item_results
            ]
            if ordered:
                out["annotationResults"] = ordered
        return out

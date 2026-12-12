"""Configuration resolution and strict URL/origin normalization for Herman Annotate."""

from __future__ import annotations

import ipaddress
import os
import re
import urllib.parse
from dataclasses import dataclass
from pathlib import Path
from typing import Any

PLUGIN_ID = "herman-annotate"
DEFAULT_BIND_HOST = "127.0.0.1"
DEFAULT_BIND_PORT = 8787
DEFAULT_INVITE_TTL_HOURS = 24
DEFAULT_MAX_ATTACHMENT_MB = 25
MIN_ATTACHMENT_MB = 1
MAX_ATTACHMENT_MB = 50
ALLOWED_LANGUAGES = ("auto", "en", "sv")

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f\s]")


def resolve_hermes_home() -> Path:
    """Resolve the active Hermes home directory using Hermes public API when available."""
    try:
        from hermes_constants import get_hermes_home

        return Path(get_hermes_home())
    except Exception:
        env = os.environ.get("HERMES_HOME", "").strip()
        return Path(env).expanduser() if env else Path.home() / ".hermes"


def resolve_data_dir(hermes_home: Path | None = None) -> Path:
    """Return durable plugin data directory (<hermes_home>/plugin-data/herman-annotate)."""
    if hermes_home is not None:
        d = Path(hermes_home) / "plugin-data" / PLUGIN_ID
        d.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(d, 0o700)
        except OSError:
            pass
        return d
    try:
        from plugins.plugin_storage import plugin_data_dir

        d = Path(plugin_data_dir(PLUGIN_ID))
        try:
            os.chmod(d, 0o700)
        except OSError:
            pass
        return d
    except Exception:
        d = resolve_hermes_home() / "plugin-data" / PLUGIN_ID
        d.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(d, 0o700)
        except OSError:
            pass
        return d


def is_loopback_host(hostname: str | None) -> bool:
    """True only for localhost or literal loopback IPs (127.0.0.0/8, ::1)."""
    host = (hostname or "").strip().lower().strip("[]")
    if not host:
        return False
    if host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def normalize_origin(raw: str | None, *, allow_http_remote: bool = False) -> str:
    """Normalize a website URL/origin to strict ``scheme://host[:port]``.

    Rejects credentials (userinfo), control chars, non-http(s) schemes, and
    (unless ``allow_http_remote=True``) plain ``http://`` for non-loopback hosts.
    """
    value = str(raw or "").strip()
    if not value or _CONTROL_CHAR_RE.search(value):
        raise ValueError("Invalid URL: empty or contains whitespace/control characters.")
    parsed = urllib.parse.urlsplit(value)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        raise ValueError("URL must use https:// (or http:// for localhost).")
    if parsed.username or parsed.password:
        raise ValueError("URL must not contain embedded credentials.")
    hostname = parsed.hostname
    if not hostname:
        raise ValueError("URL must include a hostname.")
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("URL has an invalid port.") from exc
    if port is not None and not (1 <= port <= 65535):
        raise ValueError("URL port out of range.")
    if scheme == "http" and not allow_http_remote and not is_loopback_host(hostname):
        raise ValueError("Plain http:// is only allowed for localhost/127.0.0.1; use https://.")
    host_part = f"[{hostname}]" if ":" in hostname else hostname.lower()
    default_port = 443 if scheme == "https" else 80
    if port is not None and port != default_port:
        return f"{scheme}://{host_part}:{port}"
    return f"{scheme}://{host_part}"


def normalize_endpoint_url(raw: str | None) -> str:
    """Normalize an Annotate server base URL (preserving optional base path, no trailing slash).

    Enforces https:// for any non-loopback host.
    """
    value = str(raw or "").strip()
    if not value or _CONTROL_CHAR_RE.search(value):
        raise ValueError("Invalid endpoint URL.")
    parsed = urllib.parse.urlsplit(value)
    if parsed.query or parsed.fragment:
        raise ValueError("Endpoint URL must not contain query parameters or fragments.")
    origin = normalize_origin(value, allow_http_remote=False)
    path = (parsed.path or "").rstrip("/")
    if "/.." in path or path.endswith("/.."):
        raise ValueError("Endpoint URL path must not contain traversal segments.")
    return f"{origin}{path}" if path else origin


def load_yaml_dict(config_file: Path) -> dict[str, Any]:
    """Read YAML safely using Hermes public helper or PyYAML."""
    if not config_file.is_file():
        return {}
    raw_text = config_file.read_text(encoding="utf-8")
    try:
        from hermes_yaml import safe_load

        loaded = safe_load(raw_text)
    except Exception:
        try:
            from ruamel.yaml import YAML

            loaded = YAML(typ="safe").load(raw_text)
        except ModuleNotFoundError:
            import yaml

            loaded = yaml.safe_load(raw_text)
    return dict(loaded) if isinstance(loaded, dict) else {}


def read_config_yaml_settings(hermes_home: Path | None = None) -> dict[str, Any]:
    """Read ``plugins.entries.herman-annotate.settings`` from Hermes config.yaml."""
    home = hermes_home or resolve_hermes_home()
    data = load_yaml_dict(home / "config.yaml")
    plugins = data.get("plugins") if isinstance(data.get("plugins"), dict) else {}
    entries = plugins.get("entries") if isinstance(plugins.get("entries"), dict) else {}
    entry = entries.get(PLUGIN_ID) if isinstance(entries.get(PLUGIN_ID), dict) else {}
    settings = entry.get("settings") if isinstance(entry.get("settings"), dict) else {}
    return dict(settings)


def _as_bool(value: Any, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("1", "true", "yes", "on"):
            return True
        if low in ("0", "false", "no", "off"):
            return False
    return default


def _as_int(value: Any, default: int, lo: int, hi: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, n))


@dataclass(frozen=True)
class AnnotateConfig:
    public_url: str
    bind_host: str
    bind_port: int
    default_invite_ttl_hours: int
    trust_proxy: bool
    max_attachment_mb: int
    language: str

    @property
    def effective_endpoint_url(self) -> str:
        """The URL written into exported .herman files."""
        if self.public_url:
            return self.public_url
        host = "127.0.0.1" if self.bind_host in ("0.0.0.0", "::", "") else self.bind_host
        host_fmt = f"[{host}]" if ":" in host else host
        return f"http://{host_fmt}:{self.bind_port}"

    @property
    def max_attachment_bytes(self) -> int:
        return self.max_attachment_mb * 1024 * 1024

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "publicUrl": self.public_url,
            "effectiveEndpointUrl": self.effective_endpoint_url,
            "bindHost": self.bind_host,
            "bindPort": self.bind_port,
            "defaultInviteTtlHours": self.default_invite_ttl_hours,
            "trustProxy": self.trust_proxy,
            "maxAttachmentMb": self.max_attachment_mb,
            "language": self.language,
        }


def resolve_effective_config(
    *,
    db_settings: dict[str, Any] | None = None,
    hermes_home: Path | None = None,
    env: dict[str, str] | None = None,
) -> AnnotateConfig:
    """Merge env vars > DB UI settings > config.yaml > safe defaults."""
    environ = env if env is not None else os.environ
    yaml_cfg = read_config_yaml_settings(hermes_home)
    stored = db_settings or {}

    def pick(key: str, env_name: str | None = None, default: Any = None) -> Any:
        if env_name:
            ev = str(environ.get(env_name, "")).strip()
            if ev:
                return ev
        if key in stored and stored[key] not in (None, ""):
            return stored[key]
        if key in yaml_cfg and yaml_cfg[key] not in (None, ""):
            return yaml_cfg[key]
        return default

    raw_public = str(pick("public_url", "HERMAN_ANNOTATE_PUBLIC_URL", "") or "").strip()
    public_url = normalize_endpoint_url(raw_public) if raw_public else ""

    bind_host = str(pick("bind_host", "HERMAN_ANNOTATE_HOST", DEFAULT_BIND_HOST) or DEFAULT_BIND_HOST).strip()
    bind_port = _as_int(pick("bind_port", "HERMAN_ANNOTATE_PORT", DEFAULT_BIND_PORT), DEFAULT_BIND_PORT, 1, 65535)
    ttl_hours = _as_int(
        pick("default_invite_ttl_hours", None, DEFAULT_INVITE_TTL_HOURS),
        DEFAULT_INVITE_TTL_HOURS,
        1,
        720,
    )
    trust_proxy = _as_bool(pick("trust_proxy", "HERMAN_ANNOTATE_TRUST_PROXY", False), False)
    max_mb = _as_int(
        pick("max_attachment_mb", None, DEFAULT_MAX_ATTACHMENT_MB),
        DEFAULT_MAX_ATTACHMENT_MB,
        MIN_ATTACHMENT_MB,
        MAX_ATTACHMENT_MB,
    )
    lang = str(pick("language", None, "auto") or "auto").strip().lower()
    if lang not in ALLOWED_LANGUAGES:
        lang = "auto"

    return AnnotateConfig(
        public_url=public_url,
        bind_host=bind_host,
        bind_port=bind_port,
        default_invite_ttl_hours=ttl_hours,
        trust_proxy=trust_proxy,
        max_attachment_mb=max_mb,
        language=lang,
    )

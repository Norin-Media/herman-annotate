#!/usr/bin/env bash
# Installs Herman Annotate (unified Hermes 1.0 plugin: backend + platform + skill + Desktop/Web UI)
# on a Linux/Ubuntu server running Hermes >= 1.0.0.
#
# Examples:
#   ./scripts/install-server.sh
#   HERMES_HOME=/home/hermes/.hermes ./scripts/install-server.sh
set -euo pipefail

PLUGIN_ID="herman-annotate"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"

PLUGIN_DIR="$HERMES_HOME/plugins/$PLUGIN_ID"
DESKTOP_DIR="$HERMES_HOME/desktop-plugins/$PLUGIN_ID"

if [[ ! -f "$REPO_ROOT/desktop/plugin.js" ]]; then
  echo "Missing desktop/plugin.js — run 'node scripts/build-plugin.mjs' first." >&2
  exit 1
fi

mkdir -p "$PLUGIN_DIR/core" "$PLUGIN_DIR/dashboard" "$PLUGIN_DIR/desktop" "$PLUGIN_DIR/skills/visual-edit" "$DESKTOP_DIR"

install -m 0644 "$REPO_ROOT/plugin.yaml" "$PLUGIN_DIR/plugin.yaml"
install -m 0644 "$REPO_ROOT/__init__.py" "$PLUGIN_DIR/__init__.py"
install -m 0644 "$REPO_ROOT/adapter.py" "$PLUGIN_DIR/adapter.py"
install -m 0644 "$REPO_ROOT/annotate_tools.py" "$PLUGIN_DIR/annotate_tools.py"
rm -f "$PLUGIN_DIR/tools.py"
install -m 0644 "$REPO_ROOT/LICENSE" "$PLUGIN_DIR/LICENSE"

for f in "$REPO_ROOT"/core/*.py; do
  install -m 0644 "$f" "$PLUGIN_DIR/core/$(basename "$f")"
done

install -m 0644 "$REPO_ROOT/dashboard/manifest.json" "$PLUGIN_DIR/dashboard/manifest.json"
install -m 0644 "$REPO_ROOT/dashboard/plugin_api.py" "$PLUGIN_DIR/dashboard/plugin_api.py"
install -m 0644 "$REPO_ROOT/skills/visual-edit/SKILL.md" "$PLUGIN_DIR/skills/visual-edit/SKILL.md"
install -m 0644 "$REPO_ROOT/desktop/plugin.js" "$PLUGIN_DIR/desktop/plugin.js"
install -m 0644 "$REPO_ROOT/desktop/plugin.js" "$DESKTOP_DIR/plugin.js"

# Enable plugin + gateway platform in config.yaml without touching other settings.
CONFIG_FILE="$HERMES_HOME/config.yaml"
if [[ -f "$CONFIG_FILE" ]]; then
  python3 - "$CONFIG_FILE" "$PLUGIN_ID" <<'PY'
import sys
from pathlib import Path

cfg_path = Path(sys.argv[1])
plugin_id = sys.argv[2]

def _apply(data):
    plugins = data.setdefault("plugins", {})
    enabled = plugins.setdefault("enabled", [])
    if plugin_id not in enabled:
        enabled.append(plugin_id)
    disabled = plugins.get("disabled")
    if isinstance(disabled, list) and plugin_id in disabled:
        disabled.remove(plugin_id)
    platforms = data.setdefault("platforms", {})
    plat = platforms.setdefault("herman_annotate", {})
    if "enabled" not in plat:
        plat["enabled"] = True

try:
    from ruamel.yaml import YAML
    y = YAML()
    data = y.load(cfg_path.read_text(encoding="utf-8")) or {}
    _apply(data)
    with cfg_path.open("w", encoding="utf-8") as fh:
        y.dump(data, fh)
except ModuleNotFoundError:
    import yaml
    data = yaml.safe_load(cfg_path.read_text(encoding="utf-8")) or {}
    _apply(data)
    cfg_path.write_text(yaml.safe_dump(data, sort_keys=False, allow_unicode=True), encoding="utf-8")
print(f"Enabled '{plugin_id}' and platform 'herman_annotate' in {cfg_path}")
PY
else
  echo "Note: $CONFIG_FILE not found — add '$PLUGIN_ID' under plugins.enabled and platforms.herman_annotate.enabled: true."
fi

echo "Installed unified plugin to: $PLUGIN_DIR"
echo "Installed Web/Desktop UI to: $DESKTOP_DIR"
echo "Restart Hermes gateway to start the built-in Annotate listener (default 127.0.0.1:8787)."

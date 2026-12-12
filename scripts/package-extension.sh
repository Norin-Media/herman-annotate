#!/usr/bin/env bash
# Packages the universal open-source Herman Annotate Chrome Extension (MV3) into a
# verifiable Chrome Web Store / sideload ZIP and checks every referenced asset exists.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT_DIR="$REPO_ROOT/extension"
DIST_DIR="$REPO_ROOT/dist"

VERSION="$(python3 -c "import json; print(json.load(open('$EXT_DIR/manifest.json'))['version'])")"
OUT_ZIP="$DIST_DIR/herman-annotate-chrome-${VERSION}.zip"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT

mkdir -p "$DIST_DIR" "$STAGE_DIR/src" "$STAGE_DIR/icons"

cp "$EXT_DIR/manifest.json" "$STAGE_DIR/manifest.json"
cp "$EXT_DIR"/icons/*.png "$STAGE_DIR/icons/"
cp "$EXT_DIR"/src/* "$STAGE_DIR/src/"

# Verify every script/css referenced by manifest.json, popup.html, and background.js is present in stage.
python3 - "$STAGE_DIR" <<'PY'
import json, re, sys
from pathlib import Path

stage = Path(sys.argv[1])
manifest = json.loads((stage / "manifest.json").read_text(encoding="utf-8"))

required = [
    manifest["background"]["service_worker"],
    manifest["action"]["default_popup"],
    *manifest["action"]["default_icon"].values(),
    *manifest["icons"].values(),
]

bg = (stage / "src" / "background.js").read_text(encoding="utf-8")
for m in re.finditer(r'importScripts\(([\s\S]*?)\)', bg):
    for f in re.findall(r'"([^"]+\.js)"', m.group(1)):
        required.append(f"src/{f}")
for m in re.finditer(r'CONTENT_(?:SCRIPT|CSS)_FILES\s*=\s*\[([\s\S]*?)\]', bg):
    for f in re.findall(r'"([^"]+)"', m.group(1)):
        required.append(f)

popup = (stage / "src" / "popup.html").read_text(encoding="utf-8")
for f in re.findall(r'(?:src|href)="([^"]+)"', popup):
    if not f.startswith("http"):
        required.append(str((Path("src") / f).as_posix()))

missing = []
for rel in sorted(set(required)):
    norm = (stage / rel).resolve()
    if not norm.is_file():
        missing.append(rel)

# Ensure zero hardcoded LAN IPs or legacy relay placeholders leaked into the universal build
for path in stage.rglob("*"):
    if path.is_file() and path.suffix in (".js", ".json", ".html", ".css"):
        txt = path.read_text(encoding="utf-8", errors="ignore")
        if "__RELAY_ORIGIN__" in txt or "192.168." in txt:
            raise SystemExit(f"Forbidden hardcoded origin/IP found in {path.relative_to(stage)}")

if missing:
    raise SystemExit(f"Missing required extension files in package: {missing}")
print(f"Verified {len(set(required))} referenced extension assets cleanly.")
PY

python3 - "$STAGE_DIR" "$OUT_ZIP" <<'PY'
import hashlib, sys, zipfile
from pathlib import Path

stage = Path(sys.argv[1])
out_zip = Path(sys.argv[2])
with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for p in sorted(stage.rglob("*")):
        if p.is_file():
            zf.write(p, p.relative_to(stage).as_posix())
sha = hashlib.sha256(out_zip.read_bytes()).hexdigest()
print(f"Created {out_zip} ({out_zip.stat().st_size} bytes)")
print(f"SHA-256: {sha}")
PY

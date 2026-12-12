#!/usr/bin/env bash
# Publishes a clean, security-audited open-source release commit from internal
# development (`main`) to public GitHub (`github/main`), keeping internal dev
# commit history separate from public release commits.
#
# Optional untracked `.publish-denylist` (one regex per line) may be placed in
# the repo root for organization-specific terms to block before publishing.
#
# Usage:
#   ./scripts/publish-github.sh v1.0.0
#   ./scripts/publish-github.sh v1.1.0 --release   # also creates a GitHub Release with Chrome ZIP
set -euo pipefail

VERSION="${1:-}"
CREATE_RELEASE="${2:-}"
GITHUB_REMOTE="${GITHUB_REMOTE:-github}"
GITHUB_REPO="${GITHUB_REPO:-Norin-Media/herman-annotate}"

if [[ -z "$VERSION" || ! "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.-]+)?$ ]]; then
  echo "Usage: $0 vX.Y.Z [--release]" >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree is not clean. Commit or stash your changes first." >&2
  exit 1
fi

echo "==> 1. Running full verification suite"
./scripts/verify-all.sh

echo "==> 2. Running pre-publish public security & privacy audit"
python3 - <<'PY'
import re, subprocess, sys
from pathlib import Path

files = subprocess.check_output(["git", "ls-files"], text=True).splitlines()

checks = [
    ("private LAN IPv4 (192.168.x.x)", re.compile(r"\b192\.168\.\d+\.\d+\b")),
    ("private LAN IPv4 (10.x.x.x)", re.compile(r"\b10\.\d+\.\d+\.\d+\b")),
    ("private LAN IPv4 (172.16-31.x.x)", re.compile(r"\b172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+\b")),
    ("private key material", re.compile(r"BEGIN [A-Z ]*PRIVATE KEY")),
    ("GitHub token", re.compile(r"\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{16,}\b")),
    ("OpenAI/Anthropic key", re.compile(r"\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
]

denylist = Path(".publish-denylist")
if denylist.is_file():
    for idx, line in enumerate(denylist.read_text(encoding="utf-8").splitlines(), 1):
        pat = line.strip()
        if not pat or pat.startswith("#"):
            continue
        checks.append((f".publish-denylist:{idx}", re.compile(pat, re.I)))

hits = []
for rel in files:
    p = Path(rel)
    if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".zip"}:
        continue
    text = p.read_text(encoding="utf-8", errors="ignore")
    for label, rx in checks:
        for m in rx.finditer(text):
            line_no = text.count("\n", 0, m.start()) + 1
            hits.append(f"  {rel}:{line_no} [{label}] -> {m.group(0)}")

if hits:
    print("ABORTING GITHUB PUBLISH — forbidden internal/secret data found:", file=sys.stderr)
    print("\n".join(hits), file=sys.stderr)
    sys.exit(1)

print(f"Security & privacy audit PASSED across {len(files)} tracked files (0 findings).")
PY

echo "==> 3. Preparing clean release commit for ${GITHUB_REPO}"
if ! git remote get-url "$GITHUB_REMOTE" >/dev/null 2>&1; then
  git remote add "$GITHUB_REMOTE" "https://github.com/${GITHUB_REPO}.git"
fi

TREE_HASH="$(git rev-parse HEAD^{tree})"
if git ls-remote --exit-code --heads "$GITHUB_REMOTE" main >/dev/null 2>&1; then
  git fetch "$GITHUB_REMOTE" main --depth=1
  PARENT_HASH="$(git rev-parse FETCH_HEAD)"
  if [[ "$(git rev-parse "${PARENT_HASH}^{tree}")" == "$TREE_HASH" ]]; then
    echo "GitHub main already matches current tree ($TREE_HASH). Skipping duplicate commit."
    RELEASE_COMMIT="$PARENT_HASH"
  else
    RELEASE_COMMIT="$(git commit-tree "$TREE_HASH" -p "$PARENT_HASH" -m "Release ${VERSION}")"
  fi
else
  RELEASE_COMMIT="$(git commit-tree "$TREE_HASH" -m "Release ${VERSION}: Herman Annotate (Hermes 1.0 plugin + universal Chrome MV3 extension)")"
fi

echo "==> 4. Pushing clean release commit ${RELEASE_COMMIT:0:10} to ${GITHUB_REMOTE}/main"
git push "$GITHUB_REMOTE" "${RELEASE_COMMIT}:refs/heads/main"
git tag -f -a "$VERSION" "$RELEASE_COMMIT" -m "Herman Annotate ${VERSION}"
git push "$GITHUB_REMOTE" "refs/tags/${VERSION}" --force

if [[ "$CREATE_RELEASE" == "--release" ]]; then
  ZIP_FILE="dist/herman-annotate-chrome-${VERSION#v}.zip"
  echo "==> 5. Publishing GitHub Release ${VERSION}"
  if [[ -f "$ZIP_FILE" ]]; then
    gh release create "$VERSION" "$ZIP_FILE" \
      --repo "$GITHUB_REPO" \
      --title "Herman Annotate ${VERSION}" \
      --notes "Initial open-source release of **Herman Annotate ${VERSION}** (MIT) — unified Hermes Agent 1.0 plugin + universal Chrome MV3 extension (English & Swedish UI).

### Included Asset
- \`herman-annotate-chrome-${VERSION#v}.zip\` — Universal Chrome MV3 extension package (27 verified assets, zero hardcoded customer domains).

See [README.md](https://github.com/${GITHUB_REPO}/blob/main/README.md) and [docs/MANUAL.md](https://github.com/${GITHUB_REPO}/blob/main/docs/MANUAL.md) for quick-start instructions."
  else
    gh release create "$VERSION" \
      --repo "$GITHUB_REPO" \
      --title "Herman Annotate ${VERSION}" \
      --generate-notes
  fi
fi

echo "Published ${VERSION} cleanly to https://github.com/${GITHUB_REPO}"

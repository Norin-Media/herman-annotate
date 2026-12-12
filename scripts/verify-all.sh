#!/usr/bin/env bash
# Runs the complete verification suite for Herman Annotate 1.0:
#   1. Builds desktop/plugin.js and syntax-checks all JS
#   2. Runs all Python core, HTTP E2E, and plugin API tests
#   3. Runs all Node desktop plugin + Chrome Extension + Web Crypto interop tests
#   4. Packages and verifies the universal Chrome Web Store ZIP
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

NODE_BIN="${NODE_BIN:-$(command -v node || echo "$HOME/.local/node/bin/node")}"

echo "==> 1. Build desktop/plugin.js"
"$NODE_BIN" scripts/build-plugin.mjs
"$NODE_BIN" --check desktop/plugin.js
for f in extension/src/*.js; do
  "$NODE_BIN" --check "$f"
done

echo "==> 2. Python unit & HTTP E2E tests"
python3 -m unittest discover -s tests -v

echo "==> 3. Node desktop plugin & Chrome Extension tests (incl. Python<->WebCrypto interop)"
"$NODE_BIN" --test tests/plugin.test.mjs extension/test/*.test.js

echo "==> 4. Package universal Chrome Extension ZIP"
./scripts/package-extension.sh

echo ""
echo "ALL CHECKS PASSED."

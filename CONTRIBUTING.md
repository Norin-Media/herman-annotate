# Contributing to Herman Annotate

Contributions, bug reports, translations, and documentation improvements are very welcome!

## Prerequisites

- Python 3.11+ with `cryptography>=42` (for local core/API tests)
- Node.js 18+ (for building `desktop/plugin.js` and running Chrome Extension tests)
- Optional: Hermes Agent >= 1.0.0 for `hermes plugins validate .`

## Workflow

1. Never edit `desktop/plugin.js` directly — edit `src/plugin.src.js` and run `node scripts/build-plugin.mjs`.
2. Keep the Hermes UI strictly within `@hermes/plugin-sdk`, `react`, and `react/jsx-runtime` (no JSX syntax, no `window.hermesDesktop`, no app DOM selectors, no hardcoded colors).
3. Keep Herman Annotate **platform-agnostic** — never add CMS-specific code paths into core or the extension.
4. Run the full verification suite before opening a PR:
   ```bash
   ./scripts/verify-all.sh
   ```

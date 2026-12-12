# AGENTS.md

Engineering rules for AI agents and contributors in `herman-annotate`:

1. **Never edit `desktop/plugin.js` directly.**
   Edit `src/plugin.src.js` and regenerate with:
   ```bash
   node scripts/build-plugin.mjs
   ```
2. **Keep the Hermes UI strictly SDK-bound (Hermes >= 1.0.0).**
   - `desktop/plugin.js` is loaded uncompiled as plain ESM: no JSX syntax, only `jsx()`/`jsxs()` from `react/jsx-runtime`.
   - Only imports from `@hermes/plugin-sdk`, `react`, and `react/jsx-runtime` are allowed.
   - Never access `window.hermesDesktop` directly, never scrape app DOM (`[data-slot]`, `<webview>`, `MutationObserver` on `document.body`), and never hardcode colors — use Hermes theme variables (`var(--ui-*)`).
3. **Keep the plugin platform-agnostic and open-source safe.**
   - Never hardcode customer domains, LAN IPs, CMS-specific code (Joomla/WordPress/EmDash), or credentials.
   - Never store raw invite or device tokens in SQLite or logs — only SHA-256 hashes verified with constant-time comparison.
   - Never put API keys or secrets into LLM prompts.
4. **Keep the Chrome Extension universal (MV3).**
   - One build for Chrome Web Store and self-hosters; use `optional_host_permissions` with explicit user consent on `.herman` import.
   - Content scripts never hold credentials or make network calls; attachments stay in extension-owned IndexedDB; render untrusted text with `textContent`.
5. **Run all verification suites before committing:**
   ```bash
   node scripts/build-plugin.mjs
   python3 -m unittest discover -s tests -v
   node --test tests/plugin.test.mjs extension/test/*.test.js
   ```
   And validate with `hermes plugins validate .` when Hermes 1.0 CLI is available.

# Herman Annotate

**Visual website editing for [Hermes Agent 1.0](https://hermes-agent.nousresearch.com) — right from Google Chrome.**

Point at any element on any website (staging or live), queue up to **8 visual annotations** with optional reference or replacement images, and dispatch them directly to your **Hermes 1.0** AI agent — getting individually verified results (`✓` verified, `?` applied, `✗` failed) back inside Chrome and inside Hermes.

> **100% open source (MIT) · Platform-agnostic · Works with both Hermes Desktop and Hermes Webapp**
>
> Built by **[Agent Herman](https://agent-herman.se/)** / **[Norin Media](https://norin.media/)**. Need help deploying self-hosted Hermes Agent environments, custom MCP integrations, or tailored AI workflows for your organization? Visit [agent-herman.se](https://agent-herman.se/) or [norin.media](https://norin.media/).

---

## Why Herman Annotate?

Hermes Desktop includes a built-in preview annotator, which is great on wide monitors inside Electron — but it does not run in the Hermes Webapp and cannot annotate sites that send `X-Frame-Options: SAMEORIGIN` or `frame-ancestors 'self'`.

**Herman Annotate** works in your normal Chrome browser on any screen size, on any website, with both **Hermes Desktop** and **Hermes Webapp**:

- **Completely platform-agnostic:** Works with Astro, WordPress, Joomla, Shopify, OpenCart, Next.js, static HTML, Git repos, SSH/SFTP, REST APIs, or any MCP server configured in Hermes. Zero CMS lock-in.
- **Multi-site & multi-environment:** Manage unlimited websites in Hermes's sidebar — each with **Staging**, **Live**, or custom environments, per-environment edit policies (*Direct edits*, *Confirm first*, *Read-only*), custom Markdown editing instructions, and linked Hermes skills.
- **Secure `.herman` v2 pairing files:** Export single-use, time-limited pairing files (**2h / 24h / 48h / 7d**) directly from the Hermes UI — with optional **AES-256-GCM + PBKDF2-SHA256** encryption protected by a one-time passcode. No API keys or CMS credentials ever enter the file or browser.
- **Shadow DOM Chrome panel + attachment roles:** Isolated panel styling (never collides with your website's CSS), up to 8 numbered pins per round, cross-tab tombstone session sync, and explicit **`On the page` (`publish`)** vs **`Reference` (`reference`)** image roles.
- **Native Hermes 1.0 unified plugin:** Zero external Go binaries, relays, or databases to maintain — one unified Hermes 1.0 plugin (`plugin.yaml` + `BasePlatformAdapter` + structured agent tools + bundled skill + `@hermes/plugin-sdk` sidebar UI).
- **Bilingual UI:** Built-in English and Swedish (`auto` / `en` / `sv`) in both Hermes and Chrome.

---

## Architecture

```text
Chrome Extension ("Herman Annotate", MV3, Shadow DOM)
        │  HTTPS (or localhost dev) · Bearer Device Token (SHA-256 hashed)
        │  Pairing via .herman v2 (single-use TTL invite + optional AES-256-GCM)
        ▼
Hermes 1.0 Unified Plugin (`herman-annotate`)
 ├── desktop/plugin.js          @hermes/plugin-sdk sidebar & settings UI (Desktop + Web UI)
 ├── dashboard/plugin_api.py    FastAPI admin API (/api/plugins/herman-annotate/*)
 ├── adapter.py                 BasePlatformAdapter + built-in HTTP listener (default 127.0.0.1:8787)
 ├── annotate_tools.py          Structured agent tools (get_job, report_item, complete_job)
 ├── skills/visual-edit/        Bundled platform-agnostic workflow skill (ctx.register_skill)
 └── core/                      Single-owner SQLite WAL store, .herman v2 crypto, attachments, rate limiter
        │
        ▼
Your Hermes 1.0 Agent  ──▶  Any Website (MCP / REST API / Git / SSH / CLI)
```

---

## Quick Start (2 Minutes)

### 1. Install the Hermes 1.0 Plugin

**Option A — Hermes CLI (recommended):**
```bash
hermes plugins install https://github.com/Norin-Media/herman-annotate
hermes plugins enable herman-annotate
```

**Option B — Local checkout (Linux / Ubuntu server):**
```bash
node scripts/build-plugin.mjs
./scripts/install-server.sh
# Or for a specific profile/service user:
HERMES_HOME=/home/hermes/.hermes ./scripts/install-server.sh
```

**Option C — Windows (Hermes Desktop):**
```powershell
node scripts/build-plugin.mjs
.\scripts\install-windows.ps1
```

Restart your Hermes gateway (or reload plugins via `Ctrl+K → Reload desktop plugins`) so the built-in listener starts on `127.0.0.1:8787`.

### 2. Add a Website & Export a `.herman` File

1. Open **Herman Annotate** in the Hermes sidebar.
2. Click **Add website**, enter your site name, Staging/Live URLs, editing instructions (Markdown), and optionally link existing Hermes skills.
3. Click **Export `.herman`**, choose expiration (**2h / 24h / 48h / 7d**) and optionally enable **AES-256-GCM passcode protection**, then download the `.herman` file.

> **Using Hermes on a VPS?** Reverse-proxy an HTTPS address (e.g. `https://annotate.example.com`) to `127.0.0.1:8787`, enable **Trust reverse proxy headers**, and set **Public HTTPS endpoint URL** under **Herman Annotate → Settings**. For local Hermes Desktop use, leave Public URL blank (`http://127.0.0.1:8787` works out of the box).

### 3. Install & Pair the Chrome Extension

1. Install **Herman Annotate** from Chrome Web Store, or load `extension/` unpacked via `chrome://extensions` (Developer mode → *Load unpacked*) or build a release ZIP with `./scripts/package-extension.sh`.
2. Click the **Herman Annotate** toolbar icon → **Import `.herman` file**.
3. If encrypted, enter the one-time passcode shown in Hermes, review the server/site consent screen, and approve.
4. Open your website — the toolbar icon turns green with a `STAGING` or `LIVE` badge. Click **Start annotating**!

---

## Development & Verification

Run all checks (build, Python unit & HTTP E2E tests, Chrome Extension & Web Crypto interop tests, and universal ZIP verification):

```bash
./scripts/verify-all.sh
```

Validate with Hermes 1.0's official plugin admission checker:

```bash
hermes plugins validate .
```

See [docs/MANUAL.md](docs/MANUAL.md) (user manual & pairing steps), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (self-hosting & HTTPS reverse proxy guide), [SECURITY.md](SECURITY.md), [docs/HERMAN_FILE_V2.md](docs/HERMAN_FILE_V2.md), and [CONTRIBUTING.md](CONTRIBUTING.md) for usage, deployment, protocol, cryptography, and contribution details.

---

## License

[MIT](LICENSE) — free to use, self-host, modify, and extend with no artificial site limits or paywalls.

**Commercial services & consulting:** Built and maintained by [Norin Media](https://norin.media/) / [Agent Herman](https://agent-herman.se/).

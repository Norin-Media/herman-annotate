# Self-Hosting & Deployment Guide

Herman Annotate runs directly inside your **Hermes Agent 1.0** gateway process — no external Go relay, Node adapter, or separate database is required.

---

## 1. Local Hermes Desktop (Windows / macOS / Linux)

When using Hermes Desktop locally, no reverse proxy or public domain is required:

1. Install the plugin:
   - **Windows:** `.\scripts\install-windows.ps1`
   - **Linux / macOS:** `./scripts/install-server.sh`
2. Reload plugins (`Ctrl+K → Reload desktop plugins`) or restart Hermes.
3. The built-in HTTP listener binds strictly to `127.0.0.1:8787`.
4. Leave **Public HTTPS endpoint URL** blank in **Herman Annotate → Settings** — Chrome allows `http://127.0.0.1:8787` for loopback development.

---

## 2. Self-Hosted Hermes Server / VPS (HTTPS)

For remote teams or a self-hosted Hermes Webapp, put an HTTPS reverse proxy or tunnel in front of `127.0.0.1:8787`:

### Install on Linux

```bash
git clone https://github.com/Norin-Media/herman-annotate.git
cd herman-annotate
HERMES_HOME=/home/hermes/.hermes ./scripts/install-server.sh
```

Validate with Hermes 1.0's built-in plugin validator:

```bash
hermes plugins validate /home/hermes/.hermes/plugins/herman-annotate
```

Restart your Hermes gateway service (for example `sudo systemctl restart hermes-gateway.service`) and confirm the local listener responds:

```bash
curl -sS http://127.0.0.1:8787/healthz
# {"ok": true, "service": "herman-annotate", "version": "1.0.0"}
```

### Expose via HTTPS Reverse Proxy

Choose any HTTPS edge you prefer:

**Cloudflare Tunnel (`config.yml`):**
```yaml
ingress:
  - hostname: annotate.example.com
    service: http://127.0.0.1:8787
```

**Caddy (`Caddyfile`):**
```caddyfile
annotate.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

**Nginx:**
```nginx
server {
    listen 443 ssl http2;
    server_name annotate.example.com;

    client_max_body_size 26m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Configure Public URL in Hermes UI

1. Open **Herman Annotate → Settings** in Hermes Desktop or Hermes Webapp.
2. Set **Public HTTPS endpoint URL** to `https://annotate.example.com`.
3. Enable **Trust reverse proxy headers** (so rate limiting uses `CF-Connecting-IP` or the rightmost `X-Forwarded-For` edge hop).
4. Verify publicly:
   ```bash
   curl -sS https://annotate.example.com/healthz
   # {"ok": true, "service": "herman-annotate", "version": "1.0.0"}
   ```

> **Host-header protection:** Once `Public HTTPS endpoint URL` is set, the listener only accepts requests whose `Host` header matches that hostname (or loopback), blocking DNS-rebinding attacks even behind a reverse proxy.

---

## 3. Data Storage & Backups

All plugin state lives in a single SQLite WAL database with owner-only permissions (`0700` directory, `0600` files):

```text
<HERMES_HOME>/plugin-data/herman-annotate/
├── data.db
└── attachments/
```

Include `<HERMES_HOME>/plugin-data/herman-annotate/data.db` in your standard Hermes backup routine (using `sqlite3 data.db ".backup ..."` for WAL-safe snapshots).

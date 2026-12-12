# User Manual — Herman Annotate 1.0

A short guide to connecting websites in **Hermes Agent 1.0** and sending visual edit requests directly from Google Chrome.

---

## Get Started in 4 Steps

1. **Add a website in Hermes:** Open **Herman Annotate** in the Hermes sidebar (Desktop or Webapp) → click **Add website**. Enter a site name, one or more environments (for example **Staging** with *Direct edits* and **Live** with *Confirm first*), platform-agnostic Markdown editing instructions, and any linked Hermes skills.
2. **Export a `.herman` pairing file:** Click **Export `.herman`** on the website, choose an expiration time (**2h**, **24h**, **48h**, or **7d**), and optionally enable **AES-256-GCM passcode protection**.
3. **Pair Chrome:** Open the **Herman Annotate** Chrome extension popup, click **Import `.herman` file**, and follow the pairing steps below.
4. **Annotate & send:** Open your website (e.g. Staging), click **Start annotating**, point at up to **8 elements**, attach optional images, and click **Send to Hermes**.

---

## Understanding the 3 Steps in the Chrome Popup

When connecting Chrome to Hermes, you walk through up to three screens. They are sequential steps in the same secure pairing flow:

| Screen in Chrome | What it does | When it appears |
|---|---|---|
| **1. Import `.herman` file** | Reads the single-use `.herman` file exported from Hermes. The file carries *only* your Hermes endpoint URL and a short-lived invite token — never API keys, SSH keys, or CMS passwords. | **Always**, whenever connecting a website to Chrome. |
| **2. Encrypted `.herman` file** | Decrypts the file locally inside Chrome using the one-time passcode (`XXXX-XXXX-XXXX`, PBKDF2-SHA256 + AES-256-GCM via Web Crypto API). Nothing is sent over the network until unlocked. | **Only** if you enabled passcode protection at export (recommended whenever sharing `.herman` files over email or chat — send the passcode via a separate channel such as SMS). |
| **3. Connect to Hermes server?** | Explicit security consent screen showing the exact Hermes server URL and website environments before pairing. Only after clicking **Approve & connect** does Chrome request host permission and redeem the single-use invite for a browser-scoped device credential. | **Always** — prevents a tampered `.herman` file from silently connecting your browser to an untrusted server. |

> **Summary:** Unencrypted `.herman` = steps **1 → 3** (fastest on your own machine). Encrypted `.herman` = steps **1 → 2 → 3** (safest when sharing over email/chat). The single-use invite is burned immediately at step 3 and cannot be reused.

---

## Environments & Edit Policies (Staging vs. Live)

Each website can define multiple environments (Staging, Live, Preview, Campaign, etc.), each displayed with a clear badge inside Chrome:

| Policy | Recommended for | Behavior |
|---|---|---|
| **Direct edits (`allow`)** | Staging / Preview | Hermes edits the target directly and verifies the result. |
| **Confirm first (`confirm`)** | Live / Production | Hermes does **not** modify production automatically without explicit confirmation; reports what would change instead. |
| **Read-only (`readonly`)** | Review / Audit | Hermes inspects and reports findings without editing files or CMS records. |

---

## Image Attachments: On the Page vs. Reference

You can attach images (JPEG, PNG, WebP, GIF, AVIF, JPEG XL) to any annotation point:

- **`On the page` (`publish`):** Default when clicking an image (`<img>`, `<picture>`, `<svg>`). Hermes publishes or replaces the image on the page and verifies it.
- **`Reference` (`reference`):** Default when clicking text, headings, or buttons. Visual mockup or guidance only — Hermes inspects it as context and **never** publishes it to your site.

You can toggle the role on each attachment chip before sending the round.

---

## Revoking a Browser

If a laptop is lost or someone leaves a project, open **Herman Annotate → Sync & Devices** in Hermes and click **Revoke**. The browser's credential is rejected immediately (`401 device_revoked`).

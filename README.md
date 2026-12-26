# `hmon-me-site` — Static Link Domain for `https://hmon.me`

Static, zero-tracker, zero-dependency files served on **Cloudflare Workers (Static Assets) / Pages** for `https://hmon.me` (`wrangler.jsonc` + `.assetsignore` included for direct `npx wrangler deploy`; `_headers` is intentionally kept public-active).

## Security & Scope Rules
- **Allowed paths (6 + root):** `/`, `/contact`, `/pay`, `/sync`, `/cell`, `/recovery-req`, `/recovery-reply`.
- **Intentionally excluded:** `/kit` (wallet master key!), `/peer` (local RFC1918 LAN), `/card` (stays `.hmcard` + QR).
- **Encoding:**
  - `/recovery-reply#<data_b64>` — direct unpadded `base64url` encrypted package (no double base64).
  - `/contact`, `/pay`, `/sync`, `/cell`, `/recovery-req` — unpadded `base64url(utf8_query)` after `#`.
- **Browser history scrubbing:** `app.js` immediately calls `history.replaceState(null, '', location.pathname)` after reading `#...`.
- **No secrets in this directory:** Only public static files and public `.well-known/*` metadata (release SHA-256 fingerprint, Apple Team ID). Never place Cloudflare tokens, `.env`, keystores, or private keys here. If connecting Git auto-deploy, protect the main branch and keep GitHub 2FA enabled.

## Verification
```bash
node tests/verify-app-js.mjs
```

## Release Updates
- Fill `/.well-known/assetlinks.json` with `human.money.app` and the Android release keystore SHA-256 (later also Play App Signing).
- Fill `/.well-known/apple-app-site-association` with `<TEAM_ID>.human.money.app` once iOS/macOS signing is configured.
- Verify HTTP/2 200 without redirects on `/`, all 6 routes, and both `/.well-known/*` files; verify `/kit` returns `404`; verify `Cache-Control` is not duplicated.

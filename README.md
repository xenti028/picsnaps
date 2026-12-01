# PicSnaps

Thermal photobooth with QR digital copies.

- **`picsnaps/`** - the local photobooth app (camera, layouts, thermal printing, receipt). Runs on the tablet, works without Cloudflare for everything except the QR digital copy.
- **`public/`** + **`functions/`** - the Cloudflare Pages site: customer gallery at `/p/{token}` and the API (Pages Functions) that stores photos in a private R2 bucket and session info in KV.
- **`docs/CLOUDFLARE_SETUP.md`** - step by step Cloudflare setup.

## How it works
1. Booth creates a session (`POST /api/sessions`) and gets an unguessable 16-character token.
2. It uploads `photo-strip.jpg` and `photo-N.jpg` (`POST /api/sessions/{token}/upload?name=...`).
3. `POST /api/sessions/{token}/complete` verifies every file in R2. Only then is the QR code (`https://<site>/p/{token}`) shown.
4. Customer scans, sees previews, downloads photos / a ZIP. Links expire after 30 days.

| Route | Who | Purpose |
|---|---|---|
| `GET /api/health` | public / booth key | liveness; with key also tests R2 + KV |
| `POST /api/sessions` | booth | create session (idempotent via `clientId`) |
| `POST /api/sessions/{token}/upload?name=` | booth | upload one file |
| `POST /api/sessions/{token}/complete` | booth | verify + finish |
| `GET /api/sessions/{token}` | public | gallery data |
| `GET /api/sessions/{token}/files/{file}` | public | stream file (`?download=1` to save) |

## Local development
```bash
cp .dev.vars.example .dev.vars   # local-only secrets
npm run dev                      # site + API on http://localhost:8788 (simulated R2/KV)
npm run booth                    # booth app on http://localhost:8000
```
For the booth, copy `picsnaps/picsnaps.config.example.js` to `picsnaps/picsnaps.config.js` (git-ignored).

## Security notes
- R2 bucket stays private; photos are only served through the API after the token is validated.
- `BOOTH_API_KEY` is a Cloudflare secret; the booth key lives only in the git-ignored config file on the tablet.
- Never commit `.dev.vars` or `picsnaps/picsnaps.config.js`.

## Status
Phase 1 (cloud infrastructure) and Phase 2 (QR digital copy) are implemented. Offline upload queue (Phase 3) and Admin Settings (Phase 4) are not built yet.

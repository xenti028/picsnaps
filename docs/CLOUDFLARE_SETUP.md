# Cloudflare setup (Phase 1)

Everything here is done in the Cloudflare dashboard. No paid service is needed.

## 1. Push this repo to GitHub
Create an empty GitHub repository (e.g. `picsnaps`) and push this folder to it.

## 2. Create the Pages project
1. Dashboard -> **Workers & Pages** -> **Create application** -> **Pages** tab -> **Import an existing Git repository**.
2. Authorize GitHub and select the repository.
3. Project name: `picsnaps` (this becomes `picsnaps.pages.dev`; if the name is taken, Cloudflare tells you - use the address it gives you).
4. Production branch: `main`.
5. Build settings:
   - Framework preset: **None**
   - Build command: `exit 0`
   - Build output directory: `public`
   - Root directory: leave empty
6. **Save and Deploy**. The `functions/` folder is detected automatically.

## 3. Bind R2 and KV
Pages project -> **Settings** -> **Bindings** -> **Add**:

| Type | Variable name (exact) | Resource |
|---|---|---|
| R2 bucket | `PHOTOS` | `picsnaps-photos` |
| KV namespace | `SESSIONS` | `PICSNAPS_SESSIONS` |

(Create the KV namespace first under Workers & Pages -> KV if it does not exist yet.)

## 4. Add the secrets
Pages project -> **Settings** -> **Variables and Secrets** -> **Add**:

| Name | Type | Value |
|---|---|---|
| `BOOTH_API_KEY` | **Secret** | a long random string (see below) |
| `RETENTION_DAYS` | Plaintext (optional) | `30` |

Generate the key: `openssl rand -hex 32` (or any password generator, 32+ characters).
Keep a copy - you need the same value on the booth tablet.

## 5. Redeploy
Bindings and variables only apply to a NEW deployment: **Deployments** -> latest deployment -> **Retry deployment** (or push any commit).

## 6. R2 lifecycle rule (30-day auto-delete)
R2 -> `picsnaps-photos` -> **Settings** -> **Object lifecycle rules** -> add rule: prefix `sessions/`, delete objects after **30 days**.
Keep the bucket **private** (do not enable public access / r2.dev).

## 7. Test (Phase 1)
```bash
curl https://picsnaps.pages.dev/api/health
# -> {"ok":true,"service":"picsnaps"}

curl https://picsnaps.pages.dev/api/health -H "Authorization: Bearer YOUR_BOOTH_API_KEY"
# -> {"ok":true,...,"checks":{"auth":"ok","r2":"ok","kv":"ok"}}
```
`r2: ok` means a file was written to and read back from your private bucket; `kv: ok` the same for KV.
If a check says `binding ... is missing`, redo step 3 and redeploy.

## 8. Connect the booth
On the tablet, in `picsnaps/`, copy `picsnaps.config.example.js` to `picsnaps.config.js`, set `apiBase` and `boothKey`. Never commit that file (it is git-ignored).

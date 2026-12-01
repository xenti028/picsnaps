// Shared helpers for the PicSnaps Pages Functions.
// Bindings expected (set in Cloudflare dashboard -> Pages project -> Settings -> Bindings):
//   PHOTOS         R2 bucket  (picsnaps-photos)
//   SESSIONS       KV namespace (PICSNAPS_SESSIONS)
//   BOOTH_API_KEY  secret (long random string, shared with the booth tablet only)
//   RETENTION_DAYS optional plain variable, default 30

export class HttpError extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra || {};
  }
}

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
  });

/* ---------- configuration ---------- */
export const GRACE_MS = 7 * 24 * 3600 * 1000; // keep an "expired" record a week so QR links can say "expired"

export function needBindings(env) {
  const missing = ['PHOTOS', 'SESSIONS'].filter((k) => !env[k]);
  if (missing.length) throw new HttpError(503, 'server_not_configured', { missing });
}

export function defaultRetentionDays(env) {
  const n = parseInt(env.RETENTION_DAYS, 10);
  return Number.isFinite(n) && n >= 1 ? n : 30;
}

// The booth may ask for a SHORTER retention, never longer than the server default
// (the R2 lifecycle rule deletes files after the default number of days).
export function retentionDays(env, requested) {
  const max = defaultRetentionDays(env);
  const n = Math.floor(Number(requested));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : max;
}

export const ttlFor = (expiresAt) => Math.max(60, Math.ceil((expiresAt + GRACE_MS - Date.now()) / 1000));

/* ---------- booth authentication ---------- */
async function sha256(s) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(x, y);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
export async function isBooth(request, env) {
  const key = env.BOOTH_API_KEY;
  if (!key || key.length < 16) return false; // refuse to run with a missing/weak key
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '');
  return !!m && (await safeEqual(m[1], key));
}
export async function requireBooth(request, env) {
  if (!(await isBooth(request, env))) throw new HttpError(401, 'unauthorized');
}

export async function readJson(request) {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : {};
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

/* ---------- tokens ---------- */
// 16 chars from a 32-symbol alphabet (no I/O/0/1) = 80 bits of randomness.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const TOKEN_RE = /^[A-HJ-NP-Z2-9]{16}$/;
export function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let s = '';
  for (const x of b) s += ALPHABET[x & 31];
  return s;
}

/* ---------- files ---------- */
export const FILE_NAME_RE = /^(?:photo-[1-9]|photo-strip)\.jpg$|^animation\.gif$/;
const RULES = {
  jpg: { type: 'image/jpeg', max: 15 * 1024 * 1024, magic: [0xff, 0xd8, 0xff] },
  gif: { type: 'image/gif', max: 30 * 1024 * 1024, magic: [0x47, 0x49, 0x46, 0x38] }
};
export const ruleFor = (name) => (FILE_NAME_RE.test(name) ? (name.endsWith('.gif') ? RULES.gif : RULES.jpg) : null);
export const fileRank = (n) => (n === 'photo-strip.jpg' ? 0 : n === 'animation.gif' ? 1 : 2);
export const sortFiles = (a, b) => fileRank(a.name) - fileRank(b.name) || a.name.localeCompare(b.name);
export const objectKey = (token, name) => `sessions/${token}/${name}`;

/* ---------- sessions ---------- */
export async function loadSession(env, token) {
  if (!TOKEN_RE.test(token)) return null;
  return (await env.SESSIONS.get('s:' + token, 'json')) || null;
}

// Delete every R2 object of a session (used when an expired link is opened; the R2 lifecycle rule is the main cleanup).
export async function purgeSession(env, token) {
  const prefix = `sessions/${token}/`;
  let cursor;
  do {
    const l = await env.PHOTOS.list({ prefix, cursor });
    if (l.objects.length) await env.PHOTOS.delete(l.objects.map((o) => o.key));
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
}

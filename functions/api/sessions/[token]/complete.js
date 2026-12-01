// POST /api/sessions/{token}/complete   (booth only)
// Verifies in R2 that every file really arrived (names + sizes), then marks the session "complete".
// Only after this succeeds should the booth show/print the QR code. Safe to call twice.
import { HttpError, json, needBindings, requireBooth, readJson, loadSession, ruleFor, sortFiles, ttlFor } from '../../../_lib/util.js';

export async function onRequestPost({ request, env, params }) {
  needBindings(env);
  await requireBooth(request, env);

  const token = params.token;
  const s = await loadSession(env, token);
  if (!s) throw new HttpError(404, 'not_found');
  if (Date.now() >= s.expiresAt) throw new HttpError(410, 'expired');

  const origin = new URL(request.url).origin;
  const done = (sess) => json({ ok: true, status: 'complete', url: `${origin}/p/${token}`, expiresAt: sess.expiresAt, files: sess.files });
  if (s.status === 'complete') return done(s);

  const prefix = `sessions/${token}/`;
  const listed = await env.PHOTOS.list({ prefix });
  const have = new Map(listed.objects.map((o) => [o.key.slice(prefix.length), o.size]));

  const body = await readJson(request);
  const missing = [];
  const mismatched = [];
  for (const f of Array.isArray(body.files) ? body.files : []) {
    const name = String(f && f.name);
    if (!ruleFor(name)) throw new HttpError(400, 'bad_file_name');
    if (!have.has(name)) missing.push(name);
    else if (Number.isFinite(f.size) && have.get(name) !== f.size) mismatched.push(name);
  }
  if (missing.length || mismatched.length) throw new HttpError(409, 'verification_failed', { missing, mismatched });

  const files = [...have]
    .filter(([name]) => ruleFor(name))
    .map(([name, size]) => ({ name, type: ruleFor(name).type, size }))
    .sort(sortFiles);
  if (!files.length) throw new HttpError(409, 'no_files');

  const updated = { ...s, status: 'complete', completedAt: Date.now(), files };
  await env.SESSIONS.put('s:' + token, JSON.stringify(updated), { expirationTtl: ttlFor(s.expiresAt) });
  return done(updated);
}

// POST /api/sessions   (booth only)
// Creates a session and returns its unguessable token + the public URL for the QR code.
// Send a stable "clientId" from the booth so a retry returns the SAME session (no duplicates).
import { HttpError, json, needBindings, requireBooth, readJson, newToken, retentionDays, ttlFor, loadSession } from '../../_lib/util.js';

export async function onRequestPost({ request, env }) {
  needBindings(env);
  await requireBooth(request, env);
  const body = await readJson(request);

  const clientId = body.clientId == null ? null : String(body.clientId);
  if (clientId !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(clientId)) throw new HttpError(400, 'bad_client_id');

  const origin = new URL(request.url).origin;
  const reply = (s, status) => json({ token: s.token, url: `${origin}/p/${s.token}`, status: s.status, expiresAt: s.expiresAt }, status);

  if (clientId) {
    const existing = await env.SESSIONS.get('idem:' + clientId);
    if (existing) {
      const s = await loadSession(env, existing);
      if (s && Date.now() < s.expiresAt) return reply(s, 200);
    }
  }

  const days = retentionDays(env, body.retentionDays);
  const now = Date.now();
  const session = {
    token: newToken(),
    status: 'pending',
    createdAt: now,
    expiresAt: now + days * 86400000,
    retentionDays: days,
    files: []
  };
  if (typeof body.boothName === 'string') session.boothName = body.boothName.slice(0, 60);

  const ttl = ttlFor(session.expiresAt);
  await env.SESSIONS.put('s:' + session.token, JSON.stringify(session), { expirationTtl: ttl });
  if (clientId) await env.SESSIONS.put('idem:' + clientId, session.token, { expirationTtl: ttl });
  return reply(session, 201);
}

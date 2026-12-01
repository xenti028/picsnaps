// GET /api/sessions/{token}   (public - the token is the secret)
// Tells the gallery page what to show. Never returns storage keys or credentials.
import { json, needBindings, loadSession, purgeSession, sortFiles } from '../../../_lib/util.js';

export async function onRequestGet({ env, params, waitUntil }) {
  needBindings(env);
  const token = params.token;
  const s = await loadSession(env, token);
  if (!s) return json({ error: 'not_found' }, 404);

  if (Date.now() >= s.expiresAt) {
    waitUntil(purgeSession(env, token).catch((e) => console.error('purge failed', e))); // belt and braces next to the R2 lifecycle rule
    return json({ error: 'expired', expiresAt: s.expiresAt }, 410);
  }
  if (s.status !== 'complete') return json({ status: 'pending' }, 202);

  const files = [...s.files].sort(sortFiles).map((f) => ({
    name: f.name,
    type: f.type,
    size: f.size,
    url: `/api/sessions/${token}/files/${f.name}`
  }));
  return json({ token, status: 'complete', createdAt: s.createdAt, expiresAt: s.expiresAt, files });
}

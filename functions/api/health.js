// GET /api/health
//  - without a key: public liveness check  -> {ok:true}
//  - with the booth Bearer key: real round-trip tests of R2 and KV (Phase 1 "test uploads and downloads")
import { isBooth, json } from '../_lib/util.js';

async function probe(fn) {
  try {
    return await fn();
  } catch (e) {
    return 'error: ' + (e && e.message ? e.message : String(e));
  }
}

export async function onRequestGet({ request, env }) {
  if (!(await isBooth(request, env))) return json({ ok: true, service: 'picsnaps' });

  const checks = { auth: 'ok' };
  checks.r2 = await probe(async () => {
    if (!env.PHOTOS) throw new Error('binding PHOTOS is missing');
    const key = 'healthcheck/ping.txt'; // outside sessions/ so it is never mistaken for customer data
    const value = 'ok-' + Date.now();
    await env.PHOTOS.put(key, value);
    const obj = await env.PHOTOS.get(key);
    if (!obj || (await obj.text()) !== value) throw new Error('read-back mismatch');
    return 'ok';
  });
  checks.kv = await probe(async () => {
    if (!env.SESSIONS) throw new Error('binding SESSIONS is missing');
    const key = 'healthcheck:ping';
    const value = 'ok-' + Date.now();
    await env.SESSIONS.put(key, value, { expirationTtl: 60 });
    if ((await env.SESSIONS.get(key)) !== value) throw new Error('read-back mismatch');
    await env.SESSIONS.delete(key);
    return 'ok';
  });
  const ok = Object.values(checks).every((v) => v === 'ok');
  return json({ ok, service: 'picsnaps', time: new Date().toISOString(), checks }, ok ? 200 : 503);
}

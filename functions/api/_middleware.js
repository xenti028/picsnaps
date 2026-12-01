// Runs for every /api/* request: CORS (the booth app runs from the tablet, a different origin),
// consistent JSON errors, and no stack traces leaking to clients.
import { HttpError, json } from '../_lib/util.js';

const CORS = {
  'Access-Control-Allow-Origin': '*', // safe: every write needs the secret Bearer key, reads need the unguessable token
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400'
};

export async function onRequest(context) {
  if (context.request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  let res;
  try {
    res = await context.next();
  } catch (e) {
    if (e instanceof HttpError) res = json({ error: e.code, ...e.extra }, e.status);
    else {
      console.error('Unhandled error', e);
      res = json({ error: 'server_error' }, 500);
    }
  }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
  return out;
}

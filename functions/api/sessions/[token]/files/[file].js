// GET /api/sessions/{token}/files/{file}[?download=1]   (public - the token is the secret)
// Streams the file from the PRIVATE R2 bucket after checking the session is complete and not expired.
import { HttpError, needBindings, loadSession, ruleFor, objectKey } from '../../../../_lib/util.js';

export async function onRequestGet({ request, env, params }) {
  needBindings(env);
  const { token, file } = params;
  const s = await loadSession(env, token);
  if (!s) throw new HttpError(404, 'not_found');
  if (Date.now() >= s.expiresAt) throw new HttpError(410, 'expired');
  if (s.status !== 'complete') throw new HttpError(404, 'not_found');

  const rule = ruleFor(file);
  if (!rule || !s.files.some((f) => f.name === file)) throw new HttpError(404, 'not_found');

  const obj = await env.PHOTOS.get(objectKey(token, file));
  if (!obj) throw new HttpError(404, 'not_found');

  const download = new URL(request.url).searchParams.get('download') === '1';
  return new Response(obj.body, {
    headers: {
      'Content-Type': rule.type,
      'Content-Length': String(obj.size),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="picsnaps-${file}"`,
      'Cache-Control': 'private, max-age=120',
      'X-Content-Type-Options': 'nosniff',
      ETag: obj.httpEtag
    }
  });
}

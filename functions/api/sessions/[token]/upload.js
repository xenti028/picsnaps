// POST /api/sessions/{token}/upload?name=photo-strip.jpg   (booth only)
// Body = the raw file bytes, Content-Type image/jpeg or image/gif.
// Re-uploading the same name just overwrites it, so retries never create duplicates.
import { HttpError, json, needBindings, requireBooth, loadSession, ruleFor, objectKey } from '../../../_lib/util.js';

export async function onRequestPost({ request, env, params }) {
  needBindings(env);
  await requireBooth(request, env);

  const token = params.token;
  const s = await loadSession(env, token);
  if (!s) throw new HttpError(404, 'not_found');
  if (Date.now() >= s.expiresAt) throw new HttpError(410, 'expired');
  if (s.status !== 'pending') throw new HttpError(409, 'already_complete');

  const name = new URL(request.url).searchParams.get('name') || '';
  const rule = ruleFor(name);
  if (!rule) throw new HttpError(400, 'bad_file_name');

  const ctype = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (ctype !== rule.type) throw new HttpError(415, 'bad_content_type');
  if (Number(request.headers.get('Content-Length')) > rule.max) throw new HttpError(413, 'too_large');

  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0) throw new HttpError(400, 'empty_file');
  if (buf.byteLength > rule.max) throw new HttpError(413, 'too_large');
  const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  if (!rule.magic.every((b, i) => head[i] === b)) throw new HttpError(415, 'bad_file_content');

  await env.PHOTOS.put(objectKey(token, name), buf, { httpMetadata: { contentType: rule.type } });
  return json({ ok: true, name, size: buf.byteLength });
}

// GET /p/{token}  -> serves the gallery page shell. The page itself reads the token from the URL
// and asks /api/sessions/{token} for the photos, so invalid/expired tokens get a friendly message.
export async function onRequestGet({ request, env }) {
  const res = await env.ASSETS.fetch(new URL('/gallery/', request.url));
  const out = new Response(res.body, res);
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  out.headers.set('Referrer-Policy', 'no-referrer');
  out.headers.set('Cache-Control', 'no-store');
  return out;
}

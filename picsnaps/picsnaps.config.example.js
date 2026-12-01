// Copy this file to "picsnaps.config.js" (same folder) and fill it in ON THE BOOTH TABLET ONLY.
// picsnaps.config.js is git-ignored: never commit the real booth key.
window.PICSNAPS = {
  apiBase: 'https://picsnaps.pages.dev', // your Cloudflare Pages address
  boothKey: 'PASTE_THE_BOOTH_API_KEY_HERE', // same value as the BOOTH_API_KEY secret in Cloudflare
  retentionDays: 30 // optional; cannot exceed the server's RETENTION_DAYS
};

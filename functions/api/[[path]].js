// Any /api/* route that doesn't exist -> JSON 404 (instead of the website's HTML page).
import { json } from '../_lib/util.js';
export const onRequest = () => json({ error: 'not_found' }, 404);

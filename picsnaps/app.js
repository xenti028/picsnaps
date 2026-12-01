/* ---------- config ---------- */
const CONFIG = {
  // Uploads the color copy (+ original photos) to PicSnaps (Cloudflare) and returns the public gallery URL for the QR.
  // Cloud address + booth key live in picsnaps.config.js (git-ignored; copy picsnaps.config.example.js).
  upload: async (files, clientId) => {
    const X = window.PICSNAPS;
    if (!X || !X.apiBase || !X.boothKey) throw new Error('PicSnaps cloud is not configured (see picsnaps.config.example.js)');
    const api = X.apiBase.replace(/\/+$/, ''), auth = { Authorization: 'Bearer ' + X.boothKey };
    const call = async (path, init) => {
      const r = await fetch(api + path, init), j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(path + ' -> ' + r.status + ' ' + (j.error || ''));
      return j;
    };
    const s = await call('/api/sessions', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId, retentionDays: X.retentionDays }) });
    for (const f of files) await call('/api/sessions/' + s.token + '/upload?name=' + encodeURIComponent(f.name), { method: 'POST', headers: { ...auth, 'Content-Type': f.blob.type }, body: f.blob });
    const c = await call('/api/sessions/' + s.token + '/complete', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ files: files.map((f) => ({ name: f.name, size: f.blob.size })) }) });
    return c.url; // only returned once the cloud has verified every file
  },
  countdown: 3, reviewMs: 900, idleMs: 60000,
  printGamma: 0.55, // photos in the B&W print: lower = lighter (try 0.45 - 0.8)
  printMode: 'usb', // 'usb' = direct ESC/POS over WebUSB (Chrome on Android, https); 'dialog' = normal system print dialog
  autoPrint: false // true = print straight after the photos are approved (USB printer must already be allowed once)
};
const PATHS = {
  star: 'M50 6 L61 38 L94 36 L67 57 L78 90 L50 70 L22 91 L33 57 L6 37 L40 38 Z M48 12 L40 44 L12 40',
  heart: 'M50 88 C20 66 8 48 12 30 C17 12 40 12 50 32 C60 10 86 14 88 32 C90 50 74 68 50 88 Z M30 24 L22 36',
  spark: 'M50 4 C54 34 66 46 96 50 C66 54 54 66 50 96 C46 66 34 54 4 50 C34 46 46 34 50 4 Z'
};
const $ = (s) => document.querySelector(s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let N = 4, tpl, geom, photoRects = [], stream, shots = [], cur = 0, sel = 0, mirror = true, busy = false, colorCanvas, idleT, seed = 1, rs = 1, sessionId;
const rnd = () => { rs = rs + 0x6D2B79F5 | 0; let t = Math.imul(rs ^ rs >>> 15, 1 | rs); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function show(id) { $('#app').dataset.s = id; document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('on', s.id === id)); }
function lockPortrait() {
  if (!matchMedia('(pointer:coarse)').matches) return;
  (document.documentElement.requestFullscreen?.() || Promise.resolve())
    .then(() => screen.orientation?.lock?.('portrait')).catch(() => {});
}
document.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { lockPortrait(); show(b.dataset.go); });

/* ---------- idle screen ---------- */
function arm() { clearTimeout(idleT); idleT = setTimeout(goIdle, CONFIG.idleMs); }
function goIdle() { if (busy) return arm(); stopCam(); shots = []; show('s-idle'); }
['pointerdown', 'keydown'].forEach((e) => addEventListener(e, arm, { passive: true }));
$('#s-idle').onclick = () => { lockPortrait(); show('s-home'); };
arm();


/* ---------- photo drawing (pan / zoom / mirror) ---------- */
function clampShot(s, w, h) {
  const iw = s.img.naturalWidth || s.img.width, ih = s.img.naturalHeight || s.img.height;
  const k = Math.max(w / iw, h / ih) * s.z, mx = (iw * k - w) / 2 / w, my = (ih * k - h) / 2 / h;
  s.ox = Math.max(-mx, Math.min(mx, s.ox)); s.oy = Math.max(-my, Math.min(my, s.oy));
  return { dw: iw * k, dh: ih * k };
}
function drawShot(x, s, w, h, m) {
  const { dw, dh } = clampShot(s, w, h);
  x.save(); x.translate(w / 2 + s.ox * w, h / 2 + s.oy * h); x.scale(m ? -1 : 1, 1);
  x.drawImage(s.img, -dw / 2, -dh / 2, dw, dh); x.restore();
}

function doodle(x, name, px, py, s, rot = 0) {
  x.save(); x.translate(px, py); x.rotate(rot); x.scale(s / 100, s / 100); x.translate(-50, -50);
  x.lineWidth = 5; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = '#000'; x.stroke(new Path2D(PATHS[name])); x.restore();
}
function wob(x, px, py, w, h, j = 2.5, lw = 6) { // hand-drawn double-stroke rectangle
  x.save(); x.lineCap = x.lineJoin = 'round'; x.strokeStyle = '#000';
  const r = () => (rnd() - .5) * 2 * j, pts = [[px, py], [px + w, py], [px + w, py + h], [px, py + h], [px, py]];
  for (let p = 0; p < 2; p++) {
    x.lineWidth = p ? lw * .45 : lw; x.beginPath(); x.moveTo(px + r(), py + r());
    for (let i = 1; i < 5; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; x.quadraticCurveTo((ax + bx) / 2 + r(), (ay + by) / 2 + r(), bx + r(), by + r()); }
    x.stroke();
  }
  x.restore();
}
function stamp(x, cx, cy, r, t) {
  x.save(); x.translate(cx, cy); x.rotate(-.25); x.strokeStyle = x.fillStyle = '#000';
  x.lineWidth = 5; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); x.lineWidth = 2; x.beginPath(); x.arc(0, 0, r - 8, 0, 7); x.stroke();
  x.textAlign = 'center'; x.font = "44px 'Caveat Brush', cursive"; x.fillText(t, 0, 13); x.restore();
}

/* ---------- templates: each returns canvas size, photo slots and background decoration ---------- */
const brush = (s) => `${s}px 'Caveat Brush', cursive`, hand = (s, w = 400) => `${w} ${s}px 'Gaegu', cursive`;
const txt = (x, t, X, Y, f, a = 'center') => { x.font = f; x.textAlign = a; x.fillText(t, X, Y); };
const dateStr = () => new Date().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
const stack = (n, x0, y0, w, h, gap) => Array.from({ length: n }, (_, k) => ({ k, x: x0, y: y0 + k * (h + gap), w, h }));
const grid4 = (x0, y0, s, gap) => [0, 1, 2, 3].map((k) => ({ k, x: x0 + (k % 2) * (s + gap), y: y0 + (k >> 1) * (s + gap), w: s, h: s }));
const bottom = (s) => Math.max(...s.map((q) => q.y + q.h));
function tri(x, cx, cy, s, d) { x.beginPath(); x.moveTo(cx + d * s, cy); x.lineTo(cx - d * s * .6, cy - s); x.lineTo(cx - d * s * .6, cy + s); x.closePath(); x.fill(); }

function rcpt(x, C, W, H, slots) { // receipt look: header, doodles between rows, footer with stamp
  wob(x, 14, 14, W - 28, H - 28, 3, 6); x.fillStyle = C.ink;
  txt(x, 'PicSnaps', W / 2, 112, brush(92));
  x.lineWidth = 4; x.beginPath();
  for (let i = 0; i <= 400; i += 4) { const X = W / 2 - 200 + i, Y = 134 + Math.sin(i / 12) * 5; i ? x.lineTo(X, Y) : x.moveTo(X, Y); } x.stroke();
  txt(x, 'your memories, kept.', W / 2, 184, hand(36));
  doodle(x, 'star', 76, 74, 62, -.3); doodle(x, 'spark', W - 70, 70, 56, .2); doodle(x, 'heart', 90, 168, 30, -.2); doodle(x, 'spark', W - 92, 160, 28, .3);
  const tops = [...new Set(slots.map((s) => s.y))].sort((a, b) => a - b);
  tops.slice(0, -1).forEach((t, r) => doodle(x, ['star', 'heart', 'spark'][r % 3], W / 2, (bottom(slots.filter((s) => s.y === t)) + tops[r + 1]) / 2 - 3, 24, r % 2 ? .3 : -.3));
  const fy = H - 260; x.lineWidth = 4; x.setLineDash([10, 12]); x.beginPath(); x.moveTo(52, fy + 12); x.lineTo(W - 52, fy + 12); x.stroke(); x.setLineDash([]);
  x.fillStyle = C.ink; txt(x, 'thank you for stopping by!', W / 2, fy + 90, brush(52));
  doodle(x, 'heart', 70, fy + 76, 40, -.2); doodle(x, 'heart', W - 70, fy + 76, 40, .2);
  x.fillStyle = C.ink; txt(x, dateStr(), 52, fy + 190, hand(32), 'left'); txt(x, new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), 52, fy + 222, hand(32), 'left');
  stamp(x, W - 104, fy + 186, 50, 'kept!');
}
const RM = (slots) => ({ W: 640, H: bottom(slots) + 280, slots, decor: rcpt });

function ticketDecor(x, C, W, H) { // boarding pass
  const M = 16, cx = 402, tx = 450; x.lineWidth = 6;
  x.beginPath(); x.roundRect(M, M, W - 2 * M, H - 2 * M, 32); x.stroke();
  [[M, 0, Math.PI], [H - M, Math.PI, 2 * Math.PI]].forEach(([y, a, b]) => { x.fillStyle = C.bg; x.beginPath(); x.arc(cx, y, 20, 0, 7); x.fill(); x.beginPath(); x.arc(cx, y, 20, a, b); x.stroke(); });
  x.fillStyle = C.ink; x.setLineDash([1, 14]); x.beginPath(); x.moveTo(cx, M + 44); x.lineTo(cx, H - M - 44); x.stroke(); x.setLineDash([]);
  x.beginPath(); x.roundRect(tx, 56, 262, 46, 12); x.stroke();
  txt(x, 'picsnaps pass', tx + 16, 89, hand(32, 700), 'left'); txt(x, 'your memories, kept.', W - 60, 90, hand(27), 'right');
  const lab = (t, X, Y) => txt(x, t, X, Y, hand(28), 'left'), val = (t, X, Y) => txt(x, t, X, Y, brush(52), 'left');
  lab('from', tx, 168); val('today', tx, 224); lab('to', tx + 250, 168); val('forever', tx + 250, 224);
  x.beginPath(); x.moveTo(tx + 150, 206); x.lineTo(tx + 220, 206); x.moveTo(tx + 205, 194); x.lineTo(tx + 220, 206); x.lineTo(tx + 205, 218); x.stroke();
  lab('date', tx, 296); val(dateStr(), tx, 350); lab('seat', tx + 300, 296); val('next to you', tx + 300, 350);
  for (let bx = tx; bx < W - 150;) { const w = 3 + rnd() * 7; x.fillRect(bx, 384, w, 70); bx += w + 3 + rnd() * 5; }
  doodle(x, 'heart', W - 86, 420, 58, .2);
}
function theaterDecor(x, C, W, H, slots) { // scalloped theater ticket
  x.fillStyle = C.ac; x.fillRect(0, 0, W, H); x.fillStyle = C.bg;
  for (let i = 22; i < W; i += 44) [0, H].forEach((y) => { x.beginPath(); x.arc(i, y, 13, 0, 7); x.fill(); });
  for (let j = 22; j < H; j += 44) [0, W].forEach((X) => { x.beginPath(); x.arc(X, j, 13, 0, 7); x.fill(); });
  x.fillRect(28, 28, W - 56, H - 56); x.strokeStyle = C.ac; x.lineWidth = 3; x.strokeRect(44, 44, W - 88, H - 88);
  doodle(x, 'star', W / 2, 88, 36); doodle(x, 'star', W / 2 - 60, 100, 24, -.3); doodle(x, 'star', W / 2 + 60, 100, 24, .3);
  x.fillStyle = C.ac; txt(x, 'PicSnaps Show', W / 2, 168, brush(68));
  x.lineWidth = 3; [[70, 120], [190, 120], [310, 260]].forEach(([X, w]) => x.strokeRect(X, 192, w, 82));
  txt(x, 'Row', 130, 220, hand(22)); txt(x, String.fromCharCode(65 + (rnd() * 6 | 0)) + (1 + (rnd() * 9 | 0)), 130, 262, brush(44));
  txt(x, 'Show', 250, 220, hand(22)); txt(x, '0' + slots.length, 250, 262, brush(44));
  txt(x, dateStr(), 440, 228, hand(28, 700)); txt(x, new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }), 440, 262, hand(28));
  const y = H - 140; x.beginPath(); x.moveTo(70, y); x.lineTo(W - 70, y); x.stroke();
  txt(x, 'SAVE THE BEST MOMENT', W / 2, y + 36, hand(26, 700)); txt(x, 'PicSnaps.', W / 2, y + 90, brush(58));
}
function filmDecor(x, C, W, H, slots) { // film strip with sprocket holes
  x.fillStyle = C.bw ? '#000' : '#141414'; x.fillRect(0, 0, W, H); x.fillStyle = '#fff';
  for (const X of [22, W - 54]) for (let y = 24; y < H - 24; y += 48) { x.beginPath(); x.roundRect(X, y, 32, 24, 6); x.fill(); }
  txt(x, 'PicSnaps 400  -  your memories, kept', W / 2, 62, hand(24, 700));
  slots.forEach((s) => txt(x, (s.k + 1) + 'A', s.x + 4, s.y + s.h + 19, hand(20, 700), 'left'));
}
function musicDecor(x, C, W, H, slots) { // now-playing card
  x.lineWidth = 7; x.beginPath(); x.roundRect(14, 14, W - 28, H - 28, 44); x.stroke();
  const y = bottom(slots) + 34; x.fillStyle = C.ink;
  txt(x, 'PicSnaps', 52, y + 40, brush(52), 'left'); txt(x, 'your memories, kept.', 52, y + 80, hand(30), 'left'); doodle(x, 'heart', W - 84, y + 52, 46, .1);
  const py = y + 130, pw = W - 104, px = 52 + pw * .45; x.lineWidth = 6; x.beginPath(); x.moveTo(52, py); x.lineTo(52 + pw, py); x.stroke();
  x.strokeStyle = C.ac; x.lineWidth = 10; x.beginPath(); x.moveTo(52, py); x.lineTo(px, py); x.stroke();
  x.fillStyle = C.ink; x.beginPath(); x.arc(px, py, 14, 0, 7); x.fill();
  txt(x, '0:03', 52, py + 40, hand(24), 'left'); txt(x, 'forever', 52 + pw, py + 40, hand(24), 'right');
  const cy = py + 110; tri(x, 175, cy, 20, -1); tri(x, 205, cy, 20, -1); tri(x, 415, cy, 20, 1); tri(x, 445, cy, 20, 1);
  x.beginPath(); x.arc(W / 2, cy, 38, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillRect(W / 2 - 14, cy - 18, 10, 36); x.fillRect(W / 2 + 4, cy - 18, 10, 36);
}
function momentsDecor(x, C, W, H) { // side label collage
  wob(x, 14, 14, W - 28, H - 28, 3, 6); x.fillStyle = C.ink;
  x.save(); x.translate(84, H / 2 - 20); x.rotate(-Math.PI / 2); txt(x, 'PicSnaps moments //', 0, 18, brush(Math.min(58, (H - 200) / 9.5))); x.restore();
  txt(x, dateStr(), 140, H - 48, hand(32), 'left'); doodle(x, 'heart', W - 70, H - 60, 36, .2);
}
function wantedDecor(x, C, W, H) { // wanted poster
  wob(x, 16, 16, W - 32, H - 32, 3, 9); wob(x, 34, 34, W - 68, H - 68, 2, 3);
  x.fillStyle = x.strokeStyle = C.ac; x.font = brush(170); x.textAlign = 'center'; x.lineWidth = 7; x.strokeText('WANTED', W / 2, 205); x.fillText('WANTED', W / 2, 205);
  txt(x, 'DEAD OR ALIVE', W / 2, 272, hand(46, 700)); doodle(x, 'star', 90, 258, 40); doodle(x, 'star', W - 90, 258, 40);
  txt(x, '$1,000,000 REWARD', W / 2, 835, brush(70)); txt(x, 'dangerously cute and', W / 2, 886, hand(32, 700)); txt(x, 'notoriously good looking', W / 2, 924, hand(32, 700));
}
function polaroidDecor(x, C, W, H, slots) { // polaroid cards with tape
  slots.forEach((s) => {
    const y = s.y - 40; x.fillStyle = '#000'; x.fillRect(48, y + 8, 560, 660); x.fillStyle = '#fff'; x.fillRect(40, y, 560, 660); wob(x, 40, y, 560, 660, 2, 6);
    x.save(); x.translate(W / 2, y + 4); x.rotate(.05); if (!C.bw) { x.fillStyle = C.ac; x.fillRect(-64, -16, 128, 32); }
    x.lineWidth = 3; x.strokeStyle = '#000'; x.strokeRect(-64, -16, 128, 32); x.beginPath(); x.moveTo(-40, 16); x.lineTo(-16, -16); x.moveTo(0, 16); x.lineTo(24, -16); x.stroke(); x.restore();
    x.fillStyle = C.ink; txt(x, 'memories, kept', W / 2, y + 590, brush(52)); txt(x, dateStr(), W / 2, y + 636, hand(28)); doodle(x, 'heart', 540, y + 575, 34, .2);
  });
}
function twinDecor(x, C, W, H) { // two identical strips to cut and share
  wob(x, 14, 14, W - 28, H - 28, 3, 6); x.fillStyle = C.ink;
  txt(x, 'PicSnaps', W / 2, 84, brush(66)); txt(x, 'one for you, one for a friend', W / 2, 118, hand(26));
  x.lineWidth = 4; x.setLineDash([10, 12]); x.beginPath(); x.moveTo(W / 2, 128); x.lineTo(W / 2, H - 100); x.stroke(); x.setLineDash([]);
  doodle(x, 'heart', W / 2, H - 72, 34, .2); txt(x, dateStr(), W / 2, H - 32, hand(26));
}
const TPL = [
  { id: 'solo', name: 'solo receipt', n: [1], ac: '#000', bg: '#fff', make: () => RM([{ k: 0, x: 52, y: 220, w: 536, h: 690 }]) },
  { id: 'ticket', name: 'boarding pass', n: [1], ac: '#000', bg: '#fff', make: () => ({ W: 1060, H: 500, slots: [{ k: 0, x: 56, y: 56, w: 300, h: 388 }], decor: ticketDecor }) },
  { id: 'wanted', name: 'wanted', n: [1], ac: '#2b1a0c', bg: '#ecd9ae', make: () => ({ W: 640, H: 1000, slots: [{ k: 0, x: 70, y: 310, w: 500, h: 440 }], decor: wantedDecor }) },
  { id: 'polaroid', name: 'polaroid', n: [1, 2], ac: '#f2c14e', bg: '#f1ebdd', make: (n) => ({ W: 640, H: n * 690 + 110, slots: stack(n, 85, 110, 470, 470, 220), decor: polaroidDecor, fr: 'plain' }) },
  { id: 'rcpt', name: 'receipt', n: [2, 3, 4], ac: '#000', bg: '#fff', make: (n) => RM(n === 4 ? grid4(52, 220, 248, 40) : stack(n, 52, 220, 536, n === 2 ? 380 : 330, 40)) },
  { id: 'long', name: 'long strip', n: [4], ac: '#000', bg: '#fff', make: () => RM(stack(4, 52, 220, 536, 270, 40)) },
  { id: 'mosaic', name: 'mosaic', n: [3, 4], ac: '#000', bg: '#fff', make: (n) => RM(n === 3
    ? [{ k: 0, x: 52, y: 220, w: 536, h: 400 }, { k: 1, x: 52, y: 660, w: 248, h: 248 }, { k: 2, x: 340, y: 660, w: 248, h: 248 }]
    : [{ k: 0, x: 52, y: 220, w: 536, h: 400 }, ...[1, 2, 3].map((k) => ({ k, x: 52 + (k - 1) * 184, y: 660, w: 168, h: 200 }))]) },
  { id: 'theater', name: 'theater', n: [2, 3, 4], ac: '#7a1015', bg: '#fbf1e6', make: (n) => { const h = n === 2 ? 400 : n === 3 ? 340 : 280; return { W: 640, H: 330 + n * (h + 24) + 190, slots: stack(n, 70, 330, 500, h, 24), decor: theaterDecor, fr: 'plain' }; } },
  { id: 'film', name: 'film', n: [2, 3, 4], ac: '#141414', bg: '#141414', make: (n) => { const h = n === 2 ? 400 : n === 3 ? 330 : 270; return { W: 640, H: 90 + n * (h + 24) + 66, slots: stack(n, 90, 90, 460, h, 24), decor: filmDecor, fr: 'plain' }; } },
  { id: 'music', name: 'now playing', n: [1, 2, 3], ac: '#1db954', bg: '#fff', make: (n) => { const s = stack(n, 50, 50, 540, n === 1 ? 540 : n === 2 ? 340 : 250, 20); return { W: 640, H: bottom(s) + 340, slots: s, decor: musicDecor, fr: 'round' }; } },
  { id: 'moments', name: 'moments', n: [1, 2, 3, 4], ac: '#000', bg: '#fff', make: (n) => { const s = n === 4 ? grid4(140, 60, 210, 30) : stack(n, 140, 60, 450, n === 1 ? 760 : n === 2 ? 380 : 250, 30); return { W: 640, H: bottom(s) + 110, slots: s, decor: momentsDecor }; } },
  { id: 'twin', name: 'twin strips', n: [1, 2, 3, 4], ac: '#000', bg: '#fff', make: (n) => { const h = [346, 300, 230, 170][n - 1]; return { W: 640, H: 140 + n * (h + 24) + 90, slots: [40, 340].flatMap((X) => stack(n, X, 140, 260, h, 24)), decor: twinDecor }; } }
];
function frame(x, sh, s, fr) {
  if (fr !== 'plain' && fr !== 'round') { x.fillStyle = '#000'; x.fillRect(s.x + 7, s.y + 7, s.w, s.h); }
  x.save(); x.beginPath(); fr === 'round' ? x.roundRect(s.x, s.y, s.w, s.h, 22) : x.rect(s.x, s.y, s.w, s.h); x.clip();
  x.translate(s.x, s.y); drawShot(x, sh, s.w, s.h, mirror); x.restore();
  x.strokeStyle = '#000';
  if (fr === 'round') { x.lineWidth = 5; x.beginPath(); x.roundRect(s.x, s.y, s.w, s.h, 22); x.stroke(); }
  else if (fr === 'plain') { x.lineWidth = 3; x.strokeRect(s.x, s.y, s.w, s.h); } else wob(x, s.x, s.y, s.w, s.h, 2, 6);
}
function compose(t, o = {}) { // o.bw = print version, o.sel = photo to outline, o.cv = canvas to draw on
  const g = t.make(shots.length), C = { ink: '#000', ac: o.bw ? '#000' : t.ac, bg: o.bw ? '#fff' : t.bg, bw: !!o.bw };
  const c = o.cv || document.createElement('canvas'); c.width = g.W; c.height = g.H; const x = c.getContext('2d');
  rs = seed; x.fillStyle = C.bg; x.fillRect(0, 0, g.W, g.H); x.fillStyle = x.strokeStyle = '#000'; x.lineCap = x.lineJoin = 'round';
  g.decor(x, C, g.W, g.H, g.slots); photoRects = [];
  g.slots.forEach((s) => { photoRects.push([s.x, s.y, s.w, s.h]); frame(x, shots[s.k], s, g.fr); });
  if (o.sel != null && shots.length > 1) g.slots.filter((s) => s.k === o.sel).forEach((s) => {
    x.save(); x.strokeStyle = '#fff'; x.lineWidth = 10; x.strokeRect(s.x - 10, s.y - 10, s.w + 20, s.h + 20);
    x.strokeStyle = '#000'; x.lineWidth = 5; x.setLineDash([14, 10]); x.strokeRect(s.x - 10, s.y - 10, s.w + 20, s.h + 20); x.restore();
  });
  return { c, g };
}

/* ---------- step 1: how many photos ---------- */
document.querySelectorAll('[data-n]').forEach((b) => b.onclick = () => startCapture(+b.dataset.n));

/* ---------- step 2: fullscreen capture ---------- */
function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }
async function startCapture(n) {
  N = n; shots = []; cur = 0; busy = false; mirror = true;
  $('#mirror').setAttribute('aria-pressed', true); $('#mirror').textContent = 'mirror: on';
  try {
    stopCam();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
  } catch (e) { alert('Camera blocked. Allow camera access (and open this over https or localhost).'); return; }
  $('#cv').srcObject = stream; $('#cv').play().catch(() => {});
  $('#shot').textContent = `photo 1 of ${N}`; $('#still').style.display = 'none'; $('#go').style.visibility = 'visible';
  $('#cnote').textContent = `each shot counts down from ${CONFIG.countdown} seconds`; show('s-cam');
}
function grab() {
  const v = $('#cv'), s = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
  c.width = v.videoWidth * s; c.height = v.videoHeight * s; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return { img: c, z: 1, ox: 0, oy: 0 };
}
function still(sh) { // freeze the captured shot on screen (mirrored like the live preview)
  const c = $('#still'); c.style.display = 'block'; c.width = c.clientWidth; c.height = c.clientHeight; drawShot(c.getContext('2d'), sh, c.width, c.height, true);
}
$('#cback').onclick = () => { busy = false; $('#count').classList.remove('on'); stopCam(); show('s-count'); };
$('#go').onclick = async () => {
  if (busy) return; busy = true; $('#go').style.visibility = 'hidden'; const cnt = $('#count');
  while (cur < N && busy) {
    $('#shot').textContent = `photo ${cur + 1} of ${N}`;
    for (let n = CONFIG.countdown; n > 0 && busy; n--) { cnt.textContent = n; cnt.classList.add('on'); await wait(850); }
    cnt.classList.remove('on'); if (!busy) return;
    shots[cur] = grab(); const f = $('#flash'); f.classList.add('on'); await wait(60); f.classList.remove('on');
    still(shots[cur]); cur++; await wait(CONFIG.reviewMs); $('#still').style.display = 'none';
  }
  if (!busy) return; busy = false; stopCam(); enterEdit();
};

/* ---------- step 3: choose layout, mirror, move / zoom ---------- */
const pv = $('#pv'), ptr = new Map();
const slotOf = (k) => geom.slots.find((s) => s.k === k);
const redraw = () => { geom = compose(tpl, { sel, cv: pv }).g; };
const syncZoom = () => { $('#zoom').value = shots[sel]?.z || 1; };
function renderThumbs() {
  document.querySelectorAll('.th').forEach((b) => {
    const { c } = compose(b._t), k = Math.min(84 / c.height, 110 / c.width), o = b.firstChild;
    o.width = c.width * k; o.height = c.height * k; o.style.cssText = `width:${o.width}px;height:${o.height}px`; o.getContext('2d').drawImage(c, 0, 0, o.width, o.height);
  });
}
const markThumbs = () => document.querySelectorAll('.th').forEach((b) => b.classList.toggle('on', b._t === tpl));
async function enterEdit() {
  try { await document.fonts.load(brush(64)); await document.fonts.load(hand(30)); await document.fonts.load(hand(30, 700)); } catch (e) {}
  seed = (Math.random() * 1e9) | 0; sel = 0; show('s-edit');
  const opts = TPL.filter((t) => t.n.includes(N)), th = $('#thumbs'); tpl = opts[0]; th.innerHTML = '';
  opts.forEach((t) => {
    const b = document.createElement('button'); b.className = 'th'; b.innerHTML = `<canvas></canvas><span>${t.name}</span>`; b._t = t;
    b.onclick = () => { tpl = t; markThumbs(); redraw(); }; th.appendChild(b);
  });
  renderThumbs(); markThumbs(); redraw(); syncZoom();
}
const dist = () => { const [a, b] = [...ptr.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 1; };
pv.addEventListener('pointerdown', (e) => {
  const r = pv.getBoundingClientRect(), X = (e.clientX - r.left) * pv.width / r.width, Y = (e.clientY - r.top) * pv.height / r.height;
  const s = geom.slots.find((q) => X >= q.x && X <= q.x + q.w && Y >= q.y && Y <= q.y + q.h);
  if (!s && !ptr.size) return;
  if (s && !ptr.size && s.k !== sel) { sel = s.k; syncZoom(); redraw(); }
  ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); pv.setPointerCapture(e.pointerId);
});
pv.addEventListener('pointermove', (e) => {
  const p = ptr.get(e.pointerId); if (!p) return;
  const f = pv.width / pv.getBoundingClientRect().width, s = shots[sel], q = slotOf(sel), d0 = dist();
  const dx = (e.clientX - p.x) * f, dy = (e.clientY - p.y) * f; p.x = e.clientX; p.y = e.clientY;
  if (ptr.size === 2) s.z = Math.min(3, Math.max(1, s.z * dist() / d0)); else { s.ox += dx / q.w; s.oy += dy / q.h; }
  syncZoom(); redraw();
});
['pointerup', 'pointercancel'].forEach((t) => pv.addEventListener(t, (e) => { ptr.delete(e.pointerId); if (!ptr.size) renderThumbs(); }));
pv.addEventListener('wheel', (e) => { e.preventDefault(); shots[sel].z = Math.min(3, Math.max(1, shots[sel].z * (e.deltaY < 0 ? 1.06 : .94))); syncZoom(); redraw(); }, { passive: false });
$('#zoom').oninput = (e) => { shots[sel].z = +e.target.value; redraw(); };
$('#zoom').onchange = renderThumbs;
$('#mirror').onclick = () => { mirror = !mirror; $('#mirror').setAttribute('aria-pressed', mirror); $('#mirror').textContent = 'mirror: ' + (mirror ? 'on' : 'off'); redraw(); renderThumbs(); };
$('#reset').onclick = () => { Object.assign(shots[sel], { z: 1, ox: 0, oy: 0 }); syncZoom(); redraw(); renderThumbs(); };
$('#retake').onclick = () => startCapture(N);
$('#ok').onclick = () => finish();

function toBW(c) {
  const W = c.width, H = c.height, bw = $('#bw'); bw.width = W; bw.height = H;
  const bx = bw.getContext('2d'); bx.drawImage(c, 0, 0);
  const d = bx.getImageData(0, 0, W, H), p = d.data;
  for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = .3 * p[i] + .59 * p[i + 1] + .11 * p[i + 2];
  photoRects.forEach(([rx, ry, rw, rh]) => { // per-photo auto-levels + brighten (thermal paper prints darker than a screen)
    const x0 = Math.round(rx) + 8, y0 = Math.round(ry) + 8, x1 = Math.round(rx + rw) - 8, y1 = Math.round(ry + rh) - 8, hist = new Uint32Array(256);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[p[(y * W + x) * 4] | 0]++;
    const n = (x1 - x0) * (y1 - y0); let lo = 0, hi = 255, a = 0;
    while (lo < 255 && (a += hist[lo]) < n * .02) lo++;
    a = 0; while (hi > 0 && (a += hist[hi]) < n * .02) hi--;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4, v = Math.pow(Math.max(0, Math.min(1, (p[i] - lo) / Math.max(1, hi - lo))), CONFIG.printGamma) * 255;
      p[i] = p[i + 1] = p[i + 2] = v;
    }
  });
  bx.putImageData(d, 0, 0);
}
/* ---------- step 4: print version + qr ---------- */
async function finish() {
  show('s-done');
  colorCanvas = compose(tpl).c; sessionId = (crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, ''); // same id on retry = same cloud session, no duplicates
  const b = compose(tpl, { bw: true }); toBW(b.c); // print version: white paper, black ink, photos levelled for thermal paper
  $('#paper').classList.toggle('wide', b.g.W > b.g.H);
  const m = mono576($('#bw')), pc = document.createElement('canvas'); pc.width = m.W; pc.height = m.h;
  const pcx = pc.getContext('2d'), id = pcx.createImageData(m.W, m.h);
  for (let i = 0; i < m.g.length; i++) { const v = m.g[i]; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  pcx.putImageData(id, 0, 0); $('#printImg').src = pc.toDataURL('image/png'); // pure black/white, rotated if landscape
  if (CONFIG.autoPrint) printReceipt(true);
  makeQR();
}

/* ---------- qr / softcopy / print ---------- */
async function makeQR() {
  const box = $('#qr'), msg = $('#qrmsg');
  box.innerHTML = '<span class="spin">...</span>'; msg.textContent = 'making your color copy';
  try {
    const jpg = (c) => new Promise((r) => c.toBlob(r, 'image/jpeg', .92));
    const files = [{ name: 'photo-strip.jpg', blob: await jpg(colorCanvas) }];
    for (let i = 0; i < shots.length; i++) files.push({ name: 'photo-' + (i + 1) + '.jpg', blob: await jpg(shots[i].img) });
    const url = await CONFIG.upload(files, sessionId);
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    box.innerHTML = qr.createImgTag(6, 0); msg.textContent = 'scan for your color copy!';
  } catch (e) {
    console.error(e); box.innerHTML = '<span class="spin">x</span>'; msg.textContent = 'no connection. tap to retry';
    box.onclick = () => { box.onclick = null; makeQR(); };
  }
}

/* ---------- ESC/POS thermal printing over USB (WebUSB: Chrome/Edge, https or localhost) ---------- */
function mono576(src) {
  const W = 576; // 72 mm printable width at 203 dpi (8 dots/mm)
  const rot = src.width > src.height; // ticket: rotate so it prints along the paper
  const h = Math.round((rot ? src.width : src.height) * W / (rot ? src.height : src.width));
  const c = document.createElement('canvas'); c.width = W; c.height = h; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, h);
  if (rot) { x.translate(W, 0); x.rotate(Math.PI / 2); x.drawImage(src, 0, 0, h, W); } else x.drawImage(src, 0, 0, W, h);
  const px = x.getImageData(0, 0, W, h).data, g = new Float32Array(W * h);
  for (let i = 0; i < g.length; i++) g[i] = .3 * px[i * 4] + .59 * px[i * 4 + 1] + .11 * px[i * 4 + 2];
  for (let y = 0; y < h; y++) for (let xx = 0; xx < W; xx++) { // Floyd-Steinberg dithering
    const i = y * W + xx, o = g[i], n = o < 128 ? 0 : 255, e = o - n; g[i] = n;
    if (xx + 1 < W) g[i + 1] += e * 7 / 16;
    if (y + 1 < h) { if (xx) g[i + W - 1] += e * 3 / 16; g[i + W] += e * 5 / 16; if (xx + 1 < W) g[i + W + 1] += e / 16; }
  }
  return { W, h, g };
}
function escposBytes(src) {
  const { W, h, g } = mono576(src);
  const out = [0x1B, 0x40], bpr = W / 8;
  for (let y0 = 0; y0 < h; y0 += 128) {
    const rows = Math.min(128, h - y0);
    out.push(0x1D, 0x76, 0x30, 0, bpr & 255, bpr >> 8, rows & 255, rows >> 8);
    for (let y = y0; y < y0 + rows; y++) for (let b = 0; b < bpr; b++) {
      let v = 0; for (let k = 0; k < 8; k++) if (g[y * W + b * 8 + k] < 128) v |= 0x80 >> k; out.push(v);
    }
  }
  out.push(0x1B, 0x64, 4, 0x1D, 0x56, 0x42, 0); // feed, then cut
  return new Uint8Array(out);
}
async function printUSB() {
  const data = escposBytes($('#bw'));
  let dev = (await navigator.usb.getDevices())[0] || await navigator.usb.requestDevice({ filters: [] });
  await dev.open(); if (!dev.configuration) await dev.selectConfiguration(1);
  let ifc, ep;
  for (const i of dev.configuration.interfaces) for (const a of i.alternates) for (const e of a.endpoints)
    if (e.direction === 'out' && e.type === 'bulk' && ep === undefined) { ifc = i.interfaceNumber; ep = e.endpointNumber; }
  await dev.claimInterface(ifc);
  for (let i = 0; i < data.length; i += 4096) await dev.transferOut(ep, data.slice(i, i + 4096));
  await dev.close();
}
async function printReceipt(silent) {
  if (CONFIG.printMode === 'usb') {
    if (!navigator.usb) { if (!silent) alert('USB printing needs Chrome (or Edge) opened over https.'); return; }
    try { await printUSB(); } catch (e) { console.error(e); if (!silent) alert('USB print failed: ' + (e.message || e)); }
    return;
  }
  if (!silent) window.print(); // normal system print dialog
}
$('#print').onclick = () => printReceipt(false);
$('#dl').onclick = () => $('#bw').toBlob((b) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'picsnaps-bw.png'; a.click();
});
$('#again').onclick = () => { shots = []; show('s-home'); };

/* ---------- responsive fit: scale the 480px-wide portrait design up to the device (phones stay as they were) ---------- */
function fit() {
  const w = Math.min(innerWidth, innerHeight * .65), s = Math.max(1, w / 480), el = $('#app'), st = el.style;
  st.maxWidth = 'none'; st.margin = '0'; st.position = 'absolute'; st.left = '0'; st.top = '0'; st.transformOrigin = '0 0';
  st.width = w / s + 'px'; st.height = innerHeight / s + 'px'; st.setProperty('--vh', innerHeight / s / 100 + 'px');
  st.transform = `translate(${(innerWidth - w) / 2}px,0) scale(${s})`;
}
addEventListener('resize', fit); addEventListener('orientationchange', fit); fit();

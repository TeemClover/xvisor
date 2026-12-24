// DK-108 Plus motion scenes: a still talking clip turned into pictures (24 ธ.ค. 2569, after Tom's four-minute RoutineX film).
// While something can be shown, the speaker glides down into a rounded card and the upper half becomes a stage: a number that
// counts, a list that ticks itself off, steps, a comparison, "not this but that", a product, the person's own photos, or the
// sentence itself, word by word. Then the speaker grows back to the whole frame. Both ends are the speaker's own full frame,
// so nothing ever cuts or flashes at the seam.
// One function, drawScene(g, b, c): the same scene and time always give the same picture. b = a plan.backdrops entry with
// b.scene (lib/stages.mjs readies it, times are clip seconds) · c = { t, W, H, base, cam, font, colors, img, near }.
// Loaded by engine.js only when a plan has a scene.

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, p) => a + (b - a) * p;
const out = p => 1 - Math.pow(1 - clamp(p), 3), inOut = p => ((p = clamp(p)) < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const back = p => { p = clamp(p); const k = 1.35; return 1 + (k + 1) * Math.pow(p - 1, 3) + k * Math.pow(p - 1, 2); };
export const IN = 0.5, OUT = 0.4;             // s: the speaker goes down into the card, and comes back
export const X = 76, TOP = 170, CARD = 930;   // the stage: left edge, highest letter, where the card starts (px of 1080 × 1920)
export const KINDS = ['count', 'list', 'steps', 'compare', 'flip', 'product', 'photos', 'say'];

// ---------- colours ----------
const rgb = h => { const n = parseInt(String(h).replace('#', '').slice(0, 6), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a, b, p) => { const [x, y] = [rgb(a), rgb(b)]; return '#' + x.map((v, i) => Math.round(lerp(v, y[i], p)).toString(16).padStart(2, '0')).join(''); };
const lum = h => { const [r, g, b] = rgb(h).map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const alpha = (h, a) => `rgba(${rgb(h).join(',')},${a})`;
// a colour that can be read on the stage: the brand's own, lighter or deeper until it stands 4.5 : 1 off the ground
export function readable(hex, ground, want = 4.5) {
  const g = lum(ground), dark = g < 0.2; let c = hex;
  for (let k = 0; k <= 20; k++) { c = mix(hex, dark ? '#ffffff' : '#000000', k / 20); const l = lum(c); if ((Math.max(l, g) + 0.05) / (Math.min(l, g) + 0.05) >= want) break; }
  return c;
}
export function toneOf(tone, colors = {}) {
  const deep = colors.deep2 ?? '#0b1a33', a = colors.accent ?? '#7ed957';
  if (tone === 'light') { const g = '#f6f4ee'; return { light: true, g0: '#ffffff', g1: '#eceae2', ink: '#141a26', mute: '#5d6575', a: readable(a, g), glow: a, card: '#ffffff', edge: 'rgba(20,26,38,.10)', neg: '#c8372d', on: '#ffffff' }; }
  const g0 = mix(deep, '#05070c', 0.5), g1 = mix(mix(deep, colors.accent2 ?? a, 0.1), '#05070c', 0.12), acc = readable(a, g1);
  return { light: false, g0, g1, ink: '#ffffff', mute: mix('#ffffff', g1, 0.36), a: acc, glow: a, card: 'rgba(255,255,255,.09)', edge: 'rgba(255,255,255,.16)', neg: readable('#ff5a4d', g1, 3), on: lum(acc) > 0.35 ? '#0d1420' : '#ffffff' };
}

// ---------- text ----------
const seg = new Intl.Segmenter('th', { granularity: 'word' });
export const wordsOf = s => [...seg.segment(String(s))].map(x => x.segment);
// a word that leans on the next one stays with it when the line breaks: "ไม่ง่าย", never "ไม่ / ง่าย"
const LEANS = /^(ไม่|จะ|ที่|ของ|เป็น|ให้|และ|หรือ|กับ|การ|ความ|ใน|ก็|ได้|มี|อยาก|ต้อง|\d[\d,.]*)$/;
const BACK = /^(นัก|เลย|มาก|แล้ว|ครับ|ค่ะ|คะ|นะ|ไหม|มั้ย|ๆ|บ้าง|เอง|ด้วย)$/;   // … and one that closes a phrase stays with the one before
export const phrases = s => {
  const out = []; let glue = '';
  for (const w of wordsOf(s)) {
    if (out.length && !glue && (BACK.test(w) || (w === 'จะ' && /(อาจ|น่า|กำลัง|ควร)$/.test(out.at(-1))))) out[out.length - 1] += w;
    else if (LEANS.test(w) || (glue && !w.trim() && /\d$/.test(glue))) glue += w;
    else { out.push(glue + w); glue = ''; }
  }
  if (glue) out.push(glue);
  return out;
};
const setFont = (g, px, w, c) => { g.font = `${w} ${px}px ${c.font}`; };
// lines no wider than max, broken at word ends; the last line is never a single short word when it can be helped
function wrap(g, text, max) {
  const lines = []; let now = '';
  for (const w of phrases(text)) { if (now && g.measureText((now + w).trimEnd()).width > max) { lines.push(now.trim()); now = w.trimStart(); } else now += w; }
  if (now.trim()) lines.push(now.trim());
  return lines;
}
// the same number of lines with even lengths: no single short word left alone on the last one
function even(g, text, max, L) { for (let m = max; L.length > 1 && m > max * 0.45; m -= max * 0.03) { const T = wrap(g, text, m); if (T.length !== L.length || !T.every(l => g.measureText(l).width <= max)) break; L = T; } return L; }
// the biggest size at which the text takes at most `rows` lines of `max` px
function fit(g, c, text, { max, rows = 1, size, least = 40, weight = 700 }) {
  for (let px = size; ; px -= 4) { setFont(g, px, weight, c); const L = wrap(g, text, max); if (px <= least || (L.length <= rows && L.every(l => g.measureText(l).width <= max))) return { px, lines: even(g, text, max, L), weight }; }
}
// a line that rises into place behind an edge nobody sees; the edge stands clear of Thai tone marks above and tails below
function rise(g, c, text, x, y, px, color, p, { align = 'left', weight = 700 } = {}) {
  if (p <= 0) return; const e = out(p);
  g.save(); setFont(g, px, weight, c); g.textAlign = align; g.textBaseline = 'alphabetic';
  g.beginPath(); g.rect(-50, y - px * 1.28, c.W + 100, px * 1.72); g.clip();
  g.globalAlpha *= clamp(p * 2.2); g.fillStyle = color; g.fillText(text, x, y + (1 - e) * px * 0.7); g.restore();
}
const box = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); };
function panel(g, T, x, y, w, h, r = 30) {
  g.save(); if (T.light) { g.shadowColor = 'rgba(30,40,70,.13)'; g.shadowBlur = 34; g.shadowOffsetY = 12; }
  box(g, x, y, w, h, r); g.fillStyle = T.card; g.fill(); g.restore();
  g.lineWidth = 1.5; g.strokeStyle = T.edge; box(g, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r); g.stroke();
}
function tick(g, x, y, r, T, p, bad = false) {   // a round mark that draws its own ✓ (or ✗)
  if (p <= 0) return; const s = back(p / 0.6), k = clamp((p - 0.35) / 0.65), R = r * s;
  g.save(); g.fillStyle = bad ? 'transparent' : T.a; g.strokeStyle = bad ? T.neg : T.a; g.lineWidth = 5; g.beginPath(); g.arc(x, y, Math.max(0, R), 0, 7); g.fill(); g.stroke();
  g.lineCap = g.lineJoin = 'round'; g.lineWidth = r * 0.26; g.strokeStyle = bad ? T.neg : T.on; g.beginPath();
  if (bad) { const d = r * 0.36; g.moveTo(x - d, y - d); g.lineTo(x - d + 2 * d * clamp(k * 2), y - d + 2 * d * clamp(k * 2)); if (k > 0.5) { g.moveTo(x + d, y - d); g.lineTo(x + d - 2 * d * clamp(k * 2 - 1), y - d + 2 * d * clamp(k * 2 - 1)); } }
  else if (k > 0) { const a = [x - r * 0.42, y + r * 0.03], b = [x - r * 0.1, y + r * 0.34], d = [x + r * 0.44, y - r * 0.32], u = clamp(k / 0.4), v = clamp((k - 0.4) / 0.6); g.moveTo(...a); g.lineTo(lerp(a[0], b[0], u), lerp(a[1], b[1], u)); if (v > 0) g.lineTo(lerp(b[0], d[0], v), lerp(b[1], d[1], v)); }
  g.stroke(); g.restore();
}
const nice = (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const decimals = n => (String(n).split('.')[1] ?? '').length;
// a picture kept whole inside a box
function contain(g, im, x, y, w, h) { const s = Math.min(w / im.width, h / im.height); g.drawImage(im, x + (w - im.width * s) / 2, y + (h - im.height * s) / 2, im.width * s, im.height * s); }
function cover(g, im, x, y, w, h, z = 1, fy = 0.5) { const s = Math.max(w / im.width, h / im.height) * z; g.drawImage(im, x + (w - im.width * s) / 2, y + (h - im.height * s) * fy, im.width * s, im.height * s); }

// ---------- what is on the stage: each gets the room y0…y1 and draws itself at time t ----------
const DRAW = {
  // one number that counts up to what is said. A percent fills a ring · a number of days or packs up to 60 is dots to be counted
  count(g, s, c, T, y0, y1) {
    const p = clamp((c.t - s.at) / 0.95), e = out(p), from = s.from ?? 0, d = Math.max(decimals(s.n), decimals(from)), small = s.from == null && s.n < 10, v = nice(p >= 1 || small ? s.n : lerp(from, s.n, e), d), pct = /%|เปอร์เซ็นต์/.test(s.unit ?? ''), dots = !pct && s.dots, h = y1 - y0;
    if (c.t < s.at - 0.02 && !s.ghost) return;
    if (small) g.globalAlpha *= clamp(p * 5);   // "2 reasons" does not run up through 1: it is there at once
    if (pct) {
      const R = Math.min(200, h / 2 - 16), x = c.W / 2, y = y0 + h / 2; g.lineCap = 'round'; g.lineWidth = 34;
      g.strokeStyle = T.edge; g.beginPath(); g.arc(x, y, R, 0, 7); g.stroke();
      g.strokeStyle = T.a; g.beginPath(); g.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, 2 * Math.PI * clamp(lerp(from, s.n, e) / 100))); g.stroke();
      setFont(g, R * 0.72, 700, c); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = T.ink; g.fillText(v + '%', x, y + R * 0.25); return;
    }
    const room = dots ? h * 0.46 : h * 0.86; let px = Math.min(430, room * 1.02); setFont(g, px, 700, c); const full = nice(s.n, d);
    const unitPx = q => Math.max(54, q * 0.34), width = q => { setFont(g, q, 700, c); const a = g.measureText(full).width; setFont(g, unitPx(q), 600, c); return a + (s.unit ? 22 + g.measureText(s.unit).width : 0); };
    while (px > 90 && width(px) > c.W - 2 * X) px -= 6;
    const w = width(px), x = (c.W - w) / 2, base = y0 + (dots ? px * 0.82 : (h + px * 0.7) / 2);
    g.globalAlpha *= clamp((c.t - s.at) / 0.15 + 0.01); setFont(g, px, 700, c); g.textAlign = 'right'; g.textBaseline = 'alphabetic'; const a = g.measureText(full).width; g.fillStyle = T.a; g.fillText(v, x + a, base);
    if (s.unit) { setFont(g, unitPx(px), 600, c); g.textAlign = 'left'; g.fillStyle = T.ink; g.fillText(s.unit, x + a + 22, base); }
    if (dots) {
      const n = Math.round(s.n), cols = n <= 10 ? n : n <= 31 ? 7 : n <= 48 ? 12 : 15, rows = Math.ceil(n / cols), top = base + 44, st = Math.min((c.W - 2 * X) / cols, (y1 - top) / rows, 96), left = (c.W - st * cols) / 2, r = st * 0.36;
      for (let i = 0; i < n; i++) { const q = clamp((e * n - i) / 1.4), cx = left + (i % cols + 0.5) * st, cy = top + (Math.floor(i / cols) + 0.5) * st; g.fillStyle = T.edge; box(g, cx - r, cy - r, 2 * r, 2 * r, r * 0.42); g.fill(); if (q > 0) { const k = r * back(q); g.fillStyle = T.a; box(g, cx - k, cy - k, 2 * k, 2 * k, k * 0.42); g.fill(); } }
    } else { const k = inOut((c.t - s.at) / 0.8), W = Math.min(w, 760); g.fillStyle = T.edge; box(g, (c.W - W) / 2, base + 46, W, 12, 6); g.fill(); g.fillStyle = T.a; box(g, (c.W - W) / 2, base + 46, Math.max(12, W * k), 12, 6); g.fill(); }
  },
  // things that are named one after another: each row comes in on its own word and is ticked
  list(g, s, c, T, y0, y1) {
    const n = s.items.length, gap = 18, h = Math.min(c.full ? 210 : 164, (y1 - y0 - gap * (n - 1)) / n), all = h * n + gap * (n - 1), top = y0 + (y1 - y0 - all) / 2, W = c.W - 2 * X, pic = s.items.some(i => i.src);
    const tx = X + h * (pic ? 1.12 : 0.98), px = Math.min(...s.items.map(i => fit(g, c, i.text, { max: X + W - tx - 34, size: Math.min(76, h * 0.52), weight: 600, least: 34 }).px));
    s.items.forEach((it, i) => {
      const q = (c.t - it.at) / 0.5, y = top + i * (h + gap), e = out(q); if (q <= 0) { g.save(); g.globalAlpha *= 0.5; g.setLineDash([10, 12]); g.lineWidth = 2; g.strokeStyle = T.edge; box(g, X, y, W, h, 30); g.stroke(); g.restore(); return; }
      g.save(); g.globalAlpha *= clamp(q * 2); g.translate(0, (1 - e) * 46); panel(g, T, X, y, W, h);
      if (it.im) contain(g, it.im, X + 14, y + 10, h * 0.94, h - 20); else if (pic || s.marks === 'dot') { g.fillStyle = T.a; g.beginPath(); g.arc(X + h / 2, y + h / 2, h * 0.12 * back(q), 0, 7); g.fill(); } else tick(g, X + h * 0.52, y + h / 2, h * 0.25, T, (c.t - it.at - 0.12) / 0.5, it.bad);
      setFont(g, px, 600, c); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = T.ink; g.fillText(it.text, tx, y + h / 2 + px * 0.33); g.restore();
    });
  },
  // things done in order: a line runs from number to number
  steps(g, s, c, T, y0, y1) {
    const n = s.items.length, h = Math.min(c.full ? 230 : 196, (y1 - y0) / n), top = y0 + (y1 - y0 - h * n) / 2, r = Math.min(52, h * 0.31), x = X + r + 4, tx = x + r + 34;
    const px = Math.min(...s.items.map(i => fit(g, c, i.text, { max: c.W - X - tx, size: Math.min(84, h * 0.46), weight: 600, least: 34 }).px));
    s.items.forEach((it, i) => {
      const y = top + (i + 0.5) * h, q = clamp((c.t - it.at) / 0.45), nx = s.items[i + 1];
      if (nx) { g.lineWidth = 6; g.lineCap = 'round'; g.strokeStyle = T.edge; g.beginPath(); g.moveTo(x, y + r + 8); g.lineTo(x, y + h - r - 8); g.stroke(); const k = inOut((c.t - nx.at + 0.3) / 0.4); if (k > 0) { g.strokeStyle = T.a; g.beginPath(); g.moveTo(x, y + r + 8); g.lineTo(x, lerp(y + r + 8, y + h - r - 8, k)); g.stroke(); } }
      g.lineWidth = 3; g.strokeStyle = T.edge; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); if (q > 0) { g.fillStyle = T.a; g.beginPath(); g.arc(x, y, Math.max(0, r * back(q)), 0, 7); g.fill(); }
      setFont(g, r * 1.05, 700, c); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = q > 0.3 ? T.on : T.mute; g.fillText(String(i + 1), x, y + r * 0.37);
      if (q > 0) { g.save(); g.globalAlpha *= clamp(q * 2); setFont(g, px, 600, c); g.textAlign = 'left'; g.fillStyle = T.ink; g.fillText(it.text, tx + (1 - out(q)) * 40, y + px * 0.33); g.restore(); }
    });
  },
  // two things side by side: bars when both have a number (true to scale from zero), else a ✗ card and a ✓ card
  compare(g, s, c, T, y0, y1) {
    const two = s.items.slice(0, 2), bars = two.every(i => Number.isFinite(i.n)), W = c.W - 2 * X;
    if (bars) {
      const top = Math.max(...two.map(i => i.n)) || 1, h = Math.min(190, (y1 - y0) / 2), y = y0 + (y1 - y0 - 2 * h) / 2;
      two.forEach((it, i) => {
        const q = (c.t - it.at) / 0.8, yy = y + i * h, e = out(q), hot = i === (s.hot ?? 1), H = Math.min(74, h * 0.42); if (q <= 0) return; g.save(); g.globalAlpha *= clamp(q * 3);
        const lab = fit(g, c, it.text, { max: W - 280, size: 64, weight: 600, least: 36 }); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = hot ? T.ink : T.mute; g.fillText(lab.lines[0], X, yy + 54);
        setFont(g, 84, 700, c); g.textAlign = 'right'; g.fillStyle = hot ? T.a : T.mute; g.fillText(nice(q >= 1 ? it.n : it.n * e, decimals(it.n)) + (it.unit ? ' ' + it.unit : ''), X + W, yy + 56);
        g.fillStyle = T.edge; box(g, X, yy + 78, W, H, 18); g.fill(); g.fillStyle = hot ? T.a : T.mute; box(g, X, yy + 78, Math.max(18, (W * it.n / top) * e), H, 18); g.fill(); g.restore();
      }); return;
    }
    const gap = 26, w = (W - gap) / 2, h = Math.min(400, y1 - y0), y = y0 + (y1 - y0 - h) / 2;
    two.forEach((it, i) => {
      const q = (c.t - it.at) / 0.5, x = X + i * (w + gap), good = i === (s.hot ?? 1); if (q <= 0) return; g.save(); g.globalAlpha *= clamp(q * 2); g.translate((i ? 1 : -1) * (1 - out(q)) * 60, 0); panel(g, T, x, y, w, h, 40);
      if (good) { g.lineWidth = 5; g.strokeStyle = T.a; box(g, x + 2.5, y + 2.5, w - 5, h - 5, 38); g.stroke(); }
      tick(g, x + w / 2, y + 92, 46, T, (c.t - it.at - 0.12) / 0.5, !good && s.marks !== false);
      const f = fit(g, c, it.text, { max: w - 56, rows: 3, size: 64, weight: 600, least: 36 }), lh = f.px * 1.34, t0 = y + 168 + (h - 190 - lh * f.lines.length) / 2; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = good ? T.ink : T.mute; f.lines.forEach((l, k) => g.fillText(l, x + w / 2, t0 + lh * k + f.px * 0.95)); g.restore();
    });
  },
  // "not this, but that": the first is struck through as the second comes in
  flip(g, s, c, T, y0, y1) {
    const [a, b] = s.items, W = c.W - 2 * X, fa = fit(g, c, a.text, { max: W, rows: 1, size: 112, weight: 600, least: 44 }), wa = (setFont(g, fa.px, 600, c), g.measureText(fa.lines[0]).width), fb = fit(g, c, b.text, { max: W, rows: 2, size: 164, weight: 700, least: 56 });
    const lh = fb.px * 1.32, all = fa.px * 1.5 + 40 + lh * fb.lines.length, y = y0 + (y1 - y0 - all) / 2, ya = y + fa.px, k = inOut((c.t - (s.cut ?? b.at - 0.35)) / 0.35);
    rise(g, c, fa.lines[0], X, ya, fa.px, k > 0.5 ? T.mute : T.ink, (c.t - a.at) / 0.45, { weight: 600 });
    if (k > 0) { g.strokeStyle = T.neg; g.lineWidth = Math.max(7, fa.px * 0.09); g.lineCap = 'round'; g.beginPath(); g.moveTo(X - 8, ya - fa.px * 0.27); g.lineTo(X - 8 + (wa + 16) * k, ya - fa.px * 0.27); g.stroke(); }
    fb.lines.forEach((l, i) => rise(g, c, l, X, ya + fa.px * 0.5 + 40 + fb.px * 0.95 + lh * i, fb.px, T.a, (c.t - b.at - i * 0.09) / 0.5));
  },
  // one product, cut out, on a ring of light
  product(g, s, c, T, y0, y1) {
    const q = (c.t - s.at) / 0.65, h = y1 - y0, x = c.W / 2, y = y0 + h / 2, R = Math.min(h * 0.56, 330); if (q <= 0) return;
    const gl = g.createRadialGradient(x, y, 20, x, y, R * 1.35); gl.addColorStop(0, alpha(T.glow, T.light ? 0.34 : 0.42)); gl.addColorStop(1, alpha(T.glow, 0)); g.save(); g.globalAlpha *= clamp(q * 1.6); g.fillStyle = gl; g.fillRect(x - R * 1.4, y - R * 1.4, R * 2.8, R * 2.8);
    g.lineWidth = 3; g.strokeStyle = alpha(T.a, 0.55); g.beginPath(); g.arc(x, y, R * 0.93, -1.2 + c.t * 0.25, -1.2 + c.t * 0.25 + 5.1 * out(q)); g.stroke();
    if (s.im) { const z = lerp(0.72, 1, back(q)) * (1 + 0.012 * Math.sin((c.t - s.at) * 1.5)), fy = Math.sin((c.t - s.at) * 1.5) * 7; g.shadowColor = 'rgba(0,0,0,.38)'; g.shadowBlur = 46; g.shadowOffsetY = 26; const w = Math.min(760, R * 2.2) * z, k = h * 0.96 * z; contain(g, s.im, x - w / 2, y - k / 2 + fy, w, k); }
    g.restore();
  },
  // the person's own pictures: one large, or up to three fanned out; phone = a screenshot inside a phone, slowly scrolled
  photos(g, s, c, T, y0, y1) {
    const I = s.items, n = I.length, h = y1 - y0;
    I.forEach((it, i) => {
      const q = (c.t - it.at) / 0.6; if (q <= 0 || !it.im) return; const e = back(q), ar = s.phone ? 0.49 : clamp(it.im.width / it.im.height, 0.72, 1.6), H = h * (n > 1 ? 0.86 : 0.98), w = Math.min(H * ar, n > 1 ? 430 : c.W - 2 * X), k = w / ar, x = c.W / 2 + (i - (n - 1) / 2) * (n > 2 ? 270 : 360), y = y0 + h / 2 + (1 - e) * 120, rot = n > 1 ? (i - (n - 1) / 2) * 0.09 : 0, r = s.phone ? 44 : 30;
      g.save(); g.globalAlpha *= clamp(q * 2.2); g.translate(x, y); g.rotate(rot * e); g.shadowColor = 'rgba(0,0,0,.36)'; g.shadowBlur = 40; g.shadowOffsetY = 18; const b = s.phone ? 12 : 9; box(g, -w / 2 - b, -k / 2 - b, w + 2 * b, k + 2 * b, r + b); g.fillStyle = s.phone ? '#0a0c12' : '#ffffff'; g.fill(); g.shadowColor = 'transparent';
      box(g, -w / 2, -k / 2, w, k, r); g.clip(); cover(g, it.im, -w / 2, -k / 2, w, k, 1.02 + 0.05 * clamp((c.t - it.at) / 5), s.phone ? inOut((c.t - it.at - 0.8) / 3) : 0.4); g.restore();
    });
  },
  // the sentence itself: every word comes in when it is said, the word that matters in the brand's colour
  say(g, s, c, T, y0, y1) {
    const W = c.W - 2 * X, words = s.words; let px = 148, rows;
    for (; ; px -= 4) { setFont(g, px, 700, c); rows = [[]]; let x = 0; for (const w of words) { const m = g.measureText(w.w).width; if (x && x + g.measureText(w.w.trimEnd()).width > W) { rows.push([]); x = 0; if (!w.w.trim()) continue; } rows.at(-1).push({ ...w, x }); x += m; } if (px <= 56 || rows.length * px * 1.36 <= y1 - y0) break; }
    const lh = px * 1.36, top = y0 + (y1 - y0 - lh * rows.length) / 2;
    rows.forEach((r, i) => { for (const w of r) rise(g, c, w.w, X + w.x, top + lh * i + px * 0.98, px, w.k ? T.a : T.ink, (c.t - w.t + 0.06) / 0.34); });
  },
};

// ---------- the whole frame ----------
export async function drawScene(g, b, c) {
  const s = b.scene, { t, W, H } = c, T = toneOf(s.tone, c.colors), k = W / 1080, D = { ...c, W: 1080, H: 1920, full: s.person === false };
  for (const it of [s, ...(s.items || [])]) if (it.src && it.im === undefined) it.im = await c.img(it.src).catch(() => null);
  const full = s.person === false, p = Math.min(b.hold0 ? 1 : inOut((t - b.t0 + c.near) / IN), b.hold1 ? 1 : inOut((b.t1 - t - c.near) / OUT)), show = full ? p : 1;
  g.save(); g.scale(k, H / 1920); g.beginPath(); g.rect(0, 0, 1080, 1920); g.clip();
  const cam = c.cam ?? { sc: 1, tx: 0, ty: 0 }, person = (x, y, z) => { g.save(); g.translate(x, y); g.scale(z, z); g.translate(540 + cam.tx / k, 960 + cam.ty / k); g.rotate(((cam.rot || 0) * Math.PI) / 180); g.scale(cam.sc, cam.sc); g.imageSmoothingQuality = 'high'; g.drawImage(c.base, -540, -960, 1080, 1920); g.restore(); };
  if (full) person(0, 0, 1);
  g.save(); g.globalAlpha = show;
  // the stage: a slow light behind everything, nothing that competes with the words
  const bg = g.createLinearGradient(0, 0, 500, 1920); bg.addColorStop(0, T.g0); bg.addColorStop(1, T.g1); g.fillStyle = bg; g.fillRect(0, 0, 1080, 1920);
  for (const [x, y, r, a, f] of [[860, 260, 620, T.light ? 0.2 : 0.26, 0.23], [140, 900, 560, T.light ? 0.13 : 0.16, 0.31]]) { const cx = x + Math.sin(t * f) * 90, cy = y + Math.cos(t * f * 1.3) * 60, gl = g.createRadialGradient(cx, cy, 0, cx, cy, r); gl.addColorStop(0, alpha(T.glow, a)); gl.addColorStop(1, alpha(T.glow, 0)); g.fillStyle = gl; g.fillRect(0, 0, 1080, 1920); }
  // headline, then the thing itself in the room that is left above the card
  const leave = clamp((b.t1 - t) / (OUT * 0.8)), up = (1 - inOut(leave)) * -70, end = full ? 1330 : CARD - 54; g.globalAlpha = show * clamp(leave * 1.4); g.translate(0, up);
  let y = TOP;
  if (s.small) { const f = fit(g, D, s.small, { max: 1080 - 2 * X, size: 52, weight: 600, least: 36 }); y += f.px; rise(g, D, f.lines[0], X, y, f.px, T.a, (t - b.t0 - 0.18) / 0.45, { weight: 600 }); y += 40; }
  if (s.head) { const f = fit(g, D, s.head, { max: 1080 - 2 * X, rows: 2, size: 100, least: 56 }), lh = f.px * 1.3; f.lines.forEach((l, i) => rise(g, D, l, X, y + f.px * 0.98 + lh * i, f.px, T.ink, (t - b.t0 - 0.24 - i * 0.08) / 0.5)); y += lh * f.lines.length + 26; }
  g.save(); DRAW[s.kind]?.(g, s, D, T, y + 14, end); g.restore(); g.restore();
  if (!full) {
    // where the speaker stands in this shot: the head just under the card's upper edge, the captions on the chest as always
    const fr = (b.frames || []).filter(f => f.t <= t + c.near).at(-1) ?? { x: 0.5, top: 0.2, z: 1 }, z = lerp(1, fr.z ?? 1, p), w1 = b.w ?? Math.min(1000, 1080 * (fr.z ?? 1)), hx = 0.5 + (fr.x - 0.5) * cam.sc + cam.tx / k / 1080, ht = 0.5 + (fr.top - 0.5) * cam.sc + cam.ty / k / 1920, x0 = lerp(0, (1080 - w1) / 2, p), y0 = lerp(0, CARD, p), w = lerp(1080, w1, p), r = 58 * Math.min(1, p * 4);
    const px = lerp(0, clamp(540 - hx * 1080 * (fr.z ?? 1), (1080 + w1) / 2 - 1080 * (fr.z ?? 1), (1080 - w1) / 2), p), py = lerp(0, clamp(CARD + 64 - ht * 1920 * (fr.z ?? 1), 1920 - 1920 * (fr.z ?? 1), CARD), p);
    if (p > 0) { g.save(); g.shadowColor = `rgba(0,0,0,${0.4 * p})`; g.shadowBlur = 60; g.shadowOffsetY = -10; box(g, x0, y0, w, 2100 - y0, r); g.fillStyle = '#111'; g.fill(); g.restore(); }
    g.save(); if (p > 0) { box(g, x0, y0, w, 2100 - y0, r); g.clip(); } person(px, py, z); g.restore();
    if (p > 0) { g.globalAlpha = p; g.lineWidth = 2.5; g.strokeStyle = T.light ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.22)'; box(g, x0 + 1.25, y0 + 1.25, w - 2.5, 2100 - y0, r); g.stroke(); }
  }
  g.restore();
}

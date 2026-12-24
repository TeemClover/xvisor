// A window into an insert (22 ธ.ค. 2569): the camera goes to the part of the shot that matters, and it moves.
//   zoom = how close (1 = the whole height of the frame) · fx, fy = the centre of the window in the shot (0–1)
//   to   = [zoom, fx, fy] or {zoom, fx, fy}: the window glides there while the insert is on screen, like a camera on a slider
//   ease = '' one steady speed (default) · 'out' settles at the end · 'inout' starts and stops softly
// The window is cut from the shot's own pixels, so a 4K shot stays sharp up to zoom 2. Same names and same maths as the
// inserts of DK-103 (kit/lib/build.py Insert), so a shot framed there looks the same here.
const n = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);

// where the window is at p (0–1 of the insert), in fractions of the picture the frames hold: [x, y, w, h]
// (the engine has the same function, word for word: engine/engine.js runs in the browser and imports nothing)
// A picture moves evenly when every frame of the clip is the same number of frames further on in the file: 60 at 1 or 0.5, 30 at 1.
// 60 at 0.8 goes 2, 1, 2, 2, 1: the hand trembles (ทีม 23 ธ.ค. 2569). → what to do instead, or null when it is even
export function unevenRate(fileFps, rate, fps = 30) {
  if (!(fileFps > 0)) return null;
  const step = (fileFps * rate) / fps, near = Math.round(step);
  if (near >= 1 && Math.abs(step - near) < 0.02) return null;
  const good = [1, 2, 3, 4].map(k => +((k * fps) / fileFps).toFixed(3)).filter(r => r <= 2).sort((a, b) => Math.abs(a - rate) - Math.abs(b - rate)).slice(0, 2).sort((a, b) => a - b);
  return `rate ${good.join(' หรือ ')}`;
}

export const winAt = (w, p) => {
  const e = w.ease === 'out' ? 1 - Math.pow(1 - p, 3) : w.ease === 'inout' ? p * p * (3 - 2 * p) : p;
  const z = w.v0[0] * Math.pow(w.v1[0] / w.v0[0], e), ww = w.base[0] / z, wh = w.base[1] / z;
  const x = Math.min(Math.max(w.v0[1] + (w.v1[1] - w.v0[1]) * e - ww / 2, 0), 1 - ww), y = Math.min(Math.max(w.v0[2] + (w.v1[2] - w.v0[2]) * e - wh / 2, 0), 1 - wh);
  return [(x - w.box[0]) / w.box[2], (y - w.box[1]) / w.box[3], ww / w.box[2], wh / w.box[3]];
};

// b = the insert as asked · w, h = the shot's size (rotation applied) · W, H = the clip's size · still = a picture, not a clip
// → null when it shows the whole shot as before · else { win (for the engine), crop: [x, y, w, h] in source pixels, size: [w, h] of the frames }
export function windowOf(b, w, h, W, H, still = false) {
  const v0 = [Math.max(1, n(b.zoom, 1)), n(b.fx, 0.5), n(b.fy, 0.5)], to = b.to;
  const v1 = Array.isArray(to) ? [Math.max(1, n(to[0], v0[0])), n(to[1], v0[1]), n(to[2], v0[2])]
    : to && typeof to === 'object' ? [Math.max(1, n(to.zoom, v0[0])), n(to.fx, v0[1]), n(to.fy, v0[2])] : [...v0];
  if (v0[0] === 1 && v0[1] === 0.5 && v0[2] === 0.5 && String(v1) === String(v0)) return null;
  if (to == null && still) v1[0] = v0[0] * 1.05;   // a still never stands still
  const k = Math.max(W / w, H / h), win = { v0, v1, ease: b.ease || '', base: [W / k / w, H / k / h], box: [0, 0, 1, 1] };
  // the part of the shot the window ever shows: only that is decoded and kept
  const at = [0, 0.25, 0.5, 0.75, 1].map(p => winAt(win, p)), even = v => Math.floor(v / 2) * 2;
  const x0 = Math.max(0, even(Math.min(...at.map(a => a[0])) * w - 4)), y0 = Math.max(0, even(Math.min(...at.map(a => a[1])) * h - 4));
  const cw = even(Math.min(w - x0, Math.ceil(Math.max(...at.map(a => a[0] + a[2])) * w - x0) + 6)), ch = even(Math.min(h - y0, Math.ceil(Math.max(...at.map(a => a[1] + a[3])) * h - y0) + 6));
  const m = Math.min(1, k * Math.max(v0[0], v1[0]));   // frame pixels per source pixel at the closest point (never enlarged)
  win.box = [x0 / w, y0 / h, cw / w, ch / h];
  return { win, crop: [x0, y0, cw, ch], size: [Math.max(2, Math.round((cw * m) / 2) * 2), Math.max(2, Math.round((ch * m) / 2) * 2)], sharp: k * Math.max(v0[0], v1[0]) <= 1.02 };
}

// Several shots in one frame: rows (one above the other, the way that suits an upright picture) or cols, a thin white line
// between them. Each panel has its own window: zoom 1 = as wide as the shot goes in that panel, fx fy = its centre.
//   panels = [{ zoom, fx, fy }] · sizes = [[w, h]] of the shots → [{ crop: [x, y, w, h] in source pixels, size: [w, h] on screen, gap after it, sharp }]
export function panelsOf(panels, sizes, W, H, { layout = 'rows', gap = 8 } = {}) {
  const k = panels.length, cols = layout === 'cols', even = v => Math.floor(v / 2) * 2, line = even(Math.max(0, n(gap, 8))), full = cols ? W : H, each = even((full - line * (k - 1)) / k);
  return panels.map((p, i) => {
    const long = i < k - 1 ? each : full - (each + line) * (k - 1), size = cols ? [long, H] : [W, long], [iw, ih] = sizes[i], z = Math.max(1, n(p.zoom, 1)), s = Math.max(size[0] / iw, size[1] / ih);
    const cw = Math.max(2, even(Math.min(iw, size[0] / s / z))), ch = Math.max(2, even(Math.min(ih, size[1] / s / z)));
    const x = even(Math.min(Math.max(n(p.fx, 0.5) * iw - cw / 2, 0), iw - cw)), y = even(Math.min(Math.max(n(p.fy, 0.5) * ih - ch / 2, 0), ih - ch));
    return { crop: [x, y, cw, ch], size, gap: i < k - 1 ? line : 0, sharp: s * z <= 1.02 };
  });
}

// "[zoom=1.5,to=1.9/.5/.35,rate=.5]" at the end of an --insert / --behind → its options
export function parseTail(s) {
  const out = {};
  for (const kv of String(s || '').split(',').map(x => x.trim()).filter(Boolean)) {
    const [k, v = ''] = kv.split('=').map(x => x.trim());
    if (k === 'to') out.to = v.split('/').map(Number); else if (k === 'ease') out.ease = v; else if (k === 'ink' && ['dark', 'light'].includes(v)) out.ink = v; else if (k === 'span') out.span = v !== '0'; else if (['zoom', 'fx', 'fy', 'rate', 'ss', 'push', 'fade'].includes(k) && v !== '' && Number.isFinite(Number(v))) out[k] = Number(v); else throw new Error(`ไม่รู้จัก "${kv}" (ใช้ได้: zoom fx fy to ease rate push fade span ink)`);
    if (k === 'to' && (out.to.length !== 3 || out.to.some(x => !Number.isFinite(x)))) throw new Error('to ต้องเป็น zoom/fx/fy เช่น to=1.9/.5/.35');
  }
  return out;
}

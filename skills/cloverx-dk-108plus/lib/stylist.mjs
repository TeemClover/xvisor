// DK-108 Plus stylist: what is said (director moments) + the look library + settings + a seed → engine items.
// Every look in library/looks.json has a recipe here. Looks are drawn by weighted chance: mood tags, the
// situation (number, product, "ไม่มี", question …), energy and recent use all count, so the same clip
// comes out different on every seed but never random-looking. Zones keep pieces from covering each other.
// Isomorphic: no fs here (the web panel preview runs it too); the caller passes the library in.
import { resolve } from './settings.mjs';
import { findMoments, pickHeroes, normalise, emW } from './director.mjs';
import { FX46, FX46_FITS, fitWindow } from './fx46-params.mjs';
import { BG_LIMITS, holds } from './bgcheck.mjs';

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (arr, avoid = []) => { const pool = arr.filter(x => !avoid.includes(x)); const p = pool.length ? pool : arr; return p[Math.floor(next() * p.length)]; };
  const range = (a2, b) => a2 + (b - a2) * next();
  const chance = p => next() < p;
  const weighted = list => { const sum = list.reduce((s, x) => s + x.s, 0); let r = next() * sum; for (const x of list) { if ((r -= x.s) <= 0) return x; } return list.at(-1); };
  return { next, pick, range, chance, weighted };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const GENERIC = ['emphasis', 'speech', 'hook', 'cut', 'name', 'ending'];
const isLatin = s => /^[\x00-\x7F\s·]+$/.test(s);
const glyphs = s => [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)].length;
export function bigSize(text) {
  const n = glyphs(text);
  if (isLatin(text)) return n <= 5 ? 250 : n <= 8 ? 205 : n <= 11 ? 165 : 130;
  return n <= 4 ? 300 : n <= 7 ? 260 : n <= 10 ? 200 : 160;
}
// width of a line of text as a fraction of the frame width (per-letter widths measured from the font)
const estW = (text, size, W) => (emW(text) * size) / W;

// ---------- look picker ----------
function makeChooser(lib, S, R, B = {}) {
  const recent = {};
  const allow = new Set(S.allow || []), block = new Set(S.block || []);
  // Looks that play with the background (l.bg, lib/bgcheck.mjs). background = off: the system never picks one ·
  // check: only on a shot that measured well for that kind of look (limits moved by what was learned for the look) ·
  // on: anywhere. A look locked in for this job (allow) is the person's own decision and always goes through.
  // once: show-stopper looks that read as a trick when they come back (strike-through, red neon, black-and-white) go in
  // at most once a clip · lookWhen: a look only on the moments it means something on ({"hero-neon": ["negative"]})
  const once = new Set(S.once || []), used = new Set(), lookWhen = S.lookWhen || {};
  const bgMode = S.background ?? 'off';
  const bgWhy = (l, t) => {
    if (!l.bg || bgMode === 'on' || allow.has(l.id)) return null;
    if (bgMode !== 'check') return ['off'];
    const h = holds(B.bg, t ?? 0, l.bg, B.learned?.[l.id] ?? BG_LIMITS[l.bg]);
    return h.state === 'ok' ? null : h.state === 'unknown' ? ['unknown'] : h.why;
  };
  const choose = function (cat, ctx = {}) {
    let pool = lib.looks.filter(l => l.cat === cat && !block.has(l.id) && !(ctx.exclude || []).includes(l.id));
    const only = pool.filter(l => allow.has(l.id));
    if (only.length) pool = only;
    else pool = pool.filter(l => !l.off);   // switched off by the team's curation ("คัดคลัง"); a lock in this job still brings it back
    pool = pool.filter(l => (!l.needs?.includes('cutout') || ctx.cutout) && (!l.needs?.includes('head') || ctx.head));
    pool = pool.filter(l => l.when.some(w => GENERIC.includes(w)) || l.when.some(w => (ctx.when || []).includes(w)));
    if (ctx.filter) pool = pool.filter(ctx.filter);
    pool = pool.filter(l => !used.has(l.id) && (!lookWhen[l.id] || lookWhen[l.id].some(w => (ctx.when || []).includes(w))));
    // the background check comes last: only looks that would otherwise have been in the draw count as passed over
    const why = new Set();
    pool = pool.filter(l => { const w = bgWhy(l, ctx.t); if (w) w.forEach(x => why.add(x)); return !w; });
    if (why.size && bgMode === 'check') B.passed?.push({ cat, t: +(ctx.t ?? 0).toFixed(2), why: [...why] });
    if (!pool.length) return null;
    const v = S.variety ?? 0.6, boosts = S.tagBoost || {};
    const r = recent[cat] || [];
    const scored = pool.map(l => {
      const boost = l.tags.reduce((a, t) => a + (boosts[t] || 0), 0);
      let s = l.weight * Math.pow(1 + boost, 1.6 * (1 - v));
      if (v < 0.35 && boost === 0 && Object.keys(boosts).length) s *= 0.1;
      if (ctx.when && l.when.some(w => ctx.when.includes(w))) s *= 2.2;
      if (ctx.energy) s *= 1 / (1 + Math.abs(ctx.energy - l.energy) * 0.6);
      if (r[0] === l.id) s *= 0.05; else if (r.includes(l.id)) s *= 0.35;
      return { l, s };
    });
    const got = R.weighted(scored).l;
    recent[cat] = [got.id, ...r].slice(0, 3);
    if (once.has(got.id)) used.add(got.id);
    return got;
  };
  choose.release = id => used.delete(id);   // a picked one-time look that could not be placed after all stays available
  return choose;
}

// ---------- zones: named areas of the frame booked over time ----------
class Zones {
  constructor() { this.r = []; }
  free(z, a, b) { return !this.r.some(x => x.z === z && x.a < b && a < x.b); }
  ok(zs, a, b) { return zs.every(z => this.free(z, a, b) && (z !== 'face' || this.free('head', a, b)) && (z !== 'head' || this.free('face', a, b))); }
  take(zs, a, b) { for (const z of zs) this.r.push({ z, a, b }); }
}

// ---------- recipes ----------
// c: { word, t0, t1, head, side, R, S, W, H, outFx, kicker, count, products }
// return { items, zones, at: {x, y, size, layer} }
const sideX = side => (side === 'left' ? 0.07 : 0.93);
const other = side => (side === 'left' ? 'right' : 'left');
const slot = (side, n) => (side === 'left' ? 'L' : 'R') + n;
// Text behind the person. Two ways, in this order:
//   stand   the word stands on top of the head: the hair covers only the foot of the letters, every letter reads.
//           Needs room above the head, and a word wide enough to look intended.
//   clear   no room above (close shot, head near the top): the word sits behind the head, so it must clear the head
//           well on both sides or the head swallows its middle ("G.U.S.+" → "G. +", "2 วัน" → "วัน").
// Returns { size, y, stand } — size may be up to 25% over the look's own to reach the width — or null when the
// word is too short for either (another look takes it).
function behind(c, base, text = c.word) {
  const hw = c.head.w, top = c.head.top;
  const sized = need => { if (need > 0.95) return null; const w = estW(text, base, c.W); if (w >= need) return base; const s = (base * need) / w; return s <= base * 1.25 && s <= 360 ? Math.round(s) : null; };
  let size = sized(Math.max(0.6, hw * 2));
  // the letters' feet go behind the hair by 30% of their height, never more than 54 px (a giant word would sink too deep)
  if (size) { const y = top + Math.min((0.21 * size) / c.H, 0.028) - (0.26 * size) / c.H; if (y >= (0.74 * size) / c.H + 0.01) return { size, y: +y.toFixed(4), stand: true }; }
  size = sized(Math.max(0.78, hw * 2.9));
  return size ? { size, y: topSafe(clamp(top + 0.035, 0.1, 0.42), size, c.H), stand: false } : null;
}
// a wide word centred on the head must still sit inside the frame
const inFrame = (x, text, size, W, fitW = 0.94) => { const half = Math.min(fitW, estW(text, size, W)) / 2 + 0.02; return half >= 0.5 ? 0.5 : clamp(x, half, 1 - half); };
const topSafe = (y, size, H) => Math.max(y, (size * 0.7) / H + 0.01);
function geo(head) {
  return {
    yBehind: clamp(head.top + 0.035, 0.1, 0.42),
    yC: clamp(head.y + 0.21, 0.42, 0.62),
    y1: clamp(head.y + 0.16, 0.38, 0.56),
    y2: clamp(head.y + 0.31, 0.56, 0.72),
  };
}
const ENTER_BIG = ['blur', 'pop', 'zoom', 'mask', 'letters', 'drop'];

function front(c, o) {
  const y = geo(c.head).yC, size = o.size ?? Math.min(150, bigSize(c.word) * 0.6);
  return { zones: ['center', 'L1', 'R1'], at: { x: 0.5, y, size, layer: 'front' }, items: [
    { type: 'text', text: c.word, x: 0.5, y, size, fitW: 0.86, weight: o.weight ?? 900, color: o.color ?? c.R.pick(['accent', 'ink', 'accent']), anim: o.anim, t0: c.t0, t1: c.t1, out: o.out ?? c.outFx,
      ...(o.fill ? { fill: o.fill, color2: 'accent2' } : {}), ...(o.glow ? { glow: true } : {}) }] };
}
const HERO = {
  'hero-behind': c => { const b = behind(c, bigSize(c.word)); if (!b) return null; const { size, y } = b, x = inFrame(c.head.x, c.word, size, c.W); return { zones: b.stand ? ['head', 'top'] : ['head'], at: { x, y, size, layer: 'behind' }, items: [
    { type: 'text', text: c.word, layer: 'behind', x, y, size, fitW: 0.94, weight: 900, color: c.R.pick(['accent', 'accent', 'ink', 'accent2']), anim: c.R.pick(ENTER_BIG), t0: c.t0, t1: c.t1, out: c.outFx, shadow: false }] }; },
  'hero-outline': c => { const b = behind(c, bigSize(c.word) * 1.05); if (!b) return null; const { size, y } = b, x = inFrame(c.head.x, c.word, size, c.W, 0.95); return { zones: b.stand ? ['head', 'top'] : ['head'], at: { x, y, size, layer: 'behind' }, items: [
    { type: 'text', text: c.word, layer: 'behind', x, y, size, fitW: 0.95, weight: 900, stroke: 5, color: c.R.pick(['accent', 'ink']), anim: c.R.pick(['blur', 'mask', 'zoom']), t0: c.t0, t1: c.t1, out: c.outFx }] }; },
  'hero-echo': c => { const b = behind(c, bigSize(c.word) * 0.9), col = c.R.pick(['accent', 'ink']); if (!b) return null;
    const { size, y } = b, step = (size * 0.62) / c.H, dir = y - 2 * step > (size * 0.6) / c.H ? -1 : 1;   // copies above when there is room, else below (behind the person)
    const x = inFrame(c.head.x, c.word, size, c.W, 0.92);
    const base = { type: 'text', text: c.word, layer: 'behind', x, size, fitW: 0.92, weight: 900, t1: c.t1, out: c.outFx, shadow: false };
    return { zones: ['head', 'top'], stack: true, at: { x, y, size, layer: 'behind' }, items: [
      { ...base, y: y + dir * 2 * step, stroke: 3, color: col, opacity: 0.35, anim: 'rise', t0: c.t0 + 0.16 },
      { ...base, y: y + dir * step, stroke: 4, color: col, opacity: 0.6, anim: 'rise', t0: c.t0 + 0.08 },
      { ...base, y, color: col, anim: 'rise', t0: c.t0 }] }; },
  // fills the frame from edge to edge, never past it (a word cut by the frame edge reads as a mistake); no drift for the same reason
  'hero-giant': c => { const size = Math.min(430, bigSize(c.word) * 1.5, Math.floor((0.96 * c.W) / emW(c.word))), b = behind(c, size); if (!b || b.size !== size) return null;
    return { zones: ['head', 'top'], stack: true, at: { x: 0.5, y: b.y, size, layer: 'behind' }, items: [
    { type: 'text', text: c.word, layer: 'behind', x: 0.5, y: b.y, size, fitW: 0.96, weight: 900, color: c.R.pick(['accent', 'accent2']), opacity: 0.92, anim: c.R.pick(['zoom', 'blur']), t0: c.t0, t1: c.t1, out: c.outFx, shadow: false }] }; },
  'hero-question': c => { const g = geo(c.head); return { zones: ['head', 'center'], stack: true, at: { x: 0.5, y: g.yC, size: 104, layer: 'front' }, items: [
    { type: 'text', text: '?', layer: 'behind', x: clamp(c.head.x + 0.2, 0.3, 0.8), y: g.yBehind + 0.02, size: 620, weight: 900, color: 'accent', opacity: 0.9, anim: 'drop', rotate: 8, t0: c.t0, t1: c.t1, out: c.outFx, shadow: false },
    { type: 'text', text: c.word, x: 0.5, y: g.yC, size: 104, fitW: 0.86, weight: 900, anim: c.R.pick(['mask', 'bump', 'words']), t0: c.t0 + 0.1, t1: c.t1, out: c.outFx }] }; },
  'hero-center': c => front(c, { anim: c.R.pick(['zoom', 'bump', 'mask']) }),
  'hero-flip': c => front(c, { anim: 'flip' }),
  'hero-gradient': c => front(c, { anim: c.R.pick(['pop', 'zoom', 'blur']), fill: 'gradient', color: 'accent' }),
  'hero-neon': c => front(c, { anim: 'blur', glow: true, color: 'accent', weight: 800 }),
  'hero-letters': c => front(c, { anim: 'letters', weight: 800, out: 'blur' }),
  'hero-underline': c => { const r = front(c, { anim: c.R.pick(['mask', 'rise']) }); const w = Math.min(0.86, estW(c.word, r.at.size, c.W)) + 0.04;
    r.items.push({ type: 'bar', x: 0.5 - w / 2, y: r.at.y + (r.at.size * 0.62) / c.H, w, h: 12, color: 'accent', t0: c.t0 + 0.2, t1: c.t1 }); return r; },
  'hero-highlight': c => { const size = Math.min(140, bigSize(c.word) * 0.56), y = geo(c.head).yC, w = Math.min(0.88, estW(c.word, size, c.W)) + 0.05;
    return { zones: ['center'], at: { x: 0.5, y, size, layer: 'front' }, items: [
      { type: 'bar', x: 0.5 - w / 2, y: y - (size * 0.05) / c.H, w, h: size * 0.5, color: 'accent', t0: c.t0, t1: c.t1, inDur: 0.3 },
      { type: 'text', text: c.word, x: 0.5, y, size, fitW: 0.86, weight: 900, color: c.light('accent') ? '#141414' : 'ink', anim: 'rise', t0: c.t0 + 0.08, t1: c.t1, out: c.outFx, shadow: false }] }; },
  'hero-strike': c => { const obj = c.negObj ?? c.word, r = front({ ...c, word: obj }, { anim: 'pop', color: 'ink' }); const w = Math.min(0.88, estW(obj, r.at.size, c.W)) + 0.06;
    r.items.push({ type: 'bar', x: 0.5 - w / 2, y: r.at.y - (r.at.size * 0.06) / c.H, w, h: Math.max(10, r.at.size * 0.09), color: 'accent', t0: c.t0 + 0.45, t1: c.t1 });
    if (c.neg) r.items.push({ type: 'text', text: c.neg, x: 0.5, y: r.at.y - (r.at.size * 0.5 + 50) / c.H, size: 64, weight: 800, color: 'accent', anim: 'bump', t0: c.t0 + 0.4, t1: c.t1, out: c.outFx });
    r.noKicker = true; return r; },
  'hero-sticker': c => { const g = geo(c.head), s = c.side, size = Math.min(130, bigSize(c.word) * 0.5); return { zones: [slot(s, 2)], at: { x: sideX(s), y: g.y2, size, layer: 'front', anchor: s }, items: [
    { type: 'text', text: c.word, x: sideX(s), anchor: s, y: g.y2, size, fitW: 0.6, weight: 900, box: { color: c.R.pick(['accent', 'accent2']) }, rotate: c.R.range(-5, 5), anim: c.R.pick(['bump', 'drop', 'pop']), t0: c.t0, t1: c.t1, out: c.outFx, shadow: false }] }; },
  'hero-serif': c => { const g = geo(c.head), s = c.side, size = Math.min(150, bigSize(c.word) * 0.6); return { zones: [slot(s, 2)], at: { x: sideX(s), y: g.y2, size, layer: 'front', anchor: s }, items: [
    { type: 'text', text: c.word, x: sideX(s), anchor: s, y: g.y2, size, fitW: 0.62, weight: 800, font: 'serif', color: c.R.pick(['accent', 'ink']), anim: 'mask', t0: c.t0, t1: c.t1, out: 'blur', tracking: 0 }] }; },
  'hero-glass': c => { const g = geo(c.head), size = Math.min(110, bigSize(c.word) * 0.45); return { zones: ['L2', 'R2'], at: { x: 0.5, y: g.y2, size, layer: 'front' }, items: [
    { type: 'text', text: c.word, x: 0.5, y: g.y2, size, fitW: 0.8, weight: 800, box: { glass: true }, anim: 'words', t0: c.t0, t1: c.t1, out: 'blur' }] }; },
  'hero-barred': c => { const g = geo(c.head), s = c.side, size = Math.min(120, bigSize(c.word) * 0.48), yb = g.y2; const w = Math.min(0.6, estW(c.word, size, c.W) + 0.08);
    const x0 = s === 'left' ? 0.055 : 0.945 - w;
    const bc = c.R.pick(['accent', 'accent2']);
    return { zones: [slot(s, 2)], at: { x: x0 + 0.025, y: yb, size, layer: 'front', anchor: 'left' }, items: [
      { type: 'bar', x: x0, y: yb - (size * 0.59) / c.H, w, h: size * 1.18, t0: c.t0 - 0.08, t1: c.t1, color: bc, from: s === 'left' ? 'left' : 'right' },
      { type: 'text', text: c.word, x: x0 + 0.025, anchor: 'left', y: yb, size, fitW: w - 0.04, weight: 900, color: c.light(bc) ? '#141414' : 'ink', anim: 'rise', t0: c.t0, t1: c.t1, out: c.outFx, shadow: false }] }; },
};

const NUMBER = {
  'num-side': c => { const g = geo(c.head), s = c.side, n = c.count; return { zones: [slot(s, 1), slot(s, 2)], at: { x: sideX(s), y: g.y1 + 0.06, size: 210, layer: 'front', anchor: s }, items: [
    { type: 'count', from: 0, to: n.to, countDur: n.to > 20 ? 0.7 : 0.35, x: sideX(s), anchor: s, y: g.y1 + 0.06, size: 210, fitW: 0.5, weight: 900, color: 'accent', t0: c.t0, t1: c.t1, out: c.outFx },
    ...(n.suffix ? [{ type: 'text', text: n.suffix, x: sideX(s), anchor: s, y: g.y1 + 0.06 + 0.095, size: 84, weight: 800, anim: 'rise', t0: c.t0 + 0.2, t1: c.t1, out: c.outFx }] : [])] }; },
  'num-behind': c => { const n = c.count, full = `${n.to}${n.suffix ? ' ' + n.suffix : ''}`, b = behind(c, 300, full); if (!b) return null; const { size, y } = b, x = inFrame(c.head.x, full, size, c.W); return { zones: b.stand ? ['head', 'top'] : ['head'], at: { x, y, size, layer: 'behind' }, items: [
    { type: 'count', from: 0, to: n.to, countDur: n.to > 20 ? 0.7 : 0.35, layer: 'behind', x, y, size, fitW: 0.94, weight: 900, color: 'accent', t0: c.t0, t1: c.t1, suffix: n.suffix ? ' ' + n.suffix : '', out: c.outFx, shadow: false }] }; },
  'num-box': c => { const y = geo(c.head).yC, n = c.count; return { zones: ['center'], at: { x: 0.5, y, size: 140, layer: 'front' }, items: [
    { type: 'count', from: 0, to: n.to, countDur: n.to > 20 ? 0.6 : 0.3, x: 0.5, y, size: 140, fitW: 0.8, weight: 900, box: { color: 'accent' }, anim: 'bump', t0: c.t0, t1: c.t1, suffix: n.suffix ? ' ' + n.suffix : '', out: c.outFx, shadow: false }] }; },
  'num-dial': c => { const g = geo(c.head), s = c.side, n = c.count, x = s === 'left' ? 0.24 : 0.76, y = g.y1 + 0.07; return { zones: [slot(s, 1), slot(s, 2)], at: { x, y, size: 120, layer: 'front' }, items: [
    { type: 'shape', kind: 'arc', x, y, r: 150, stroke: 16, t0: c.t0, t1: c.t1, fillDur: 0.8 },
    { type: 'count', from: 0, to: n.to, countDur: 0.8, x, y: y - 0.008, size: 120, fitW: 0.24, weight: 900, t0: c.t0, t1: c.t1, anim: 'pop' },
    ...(n.suffix ? [{ type: 'text', text: n.suffix, x, y: y + 0.042, size: 44, weight: 700, t0: c.t0 + 0.2, t1: c.t1, anim: 'rise' }] : [])] }; },
};

const label = (c, x, y, text, t) => ({ type: 'text', text, x, y, size: 46, weight: 800, anim: 'rise', t0: t + 0.12, t1: c.t1, out: c.outFx });
function single(c, o) {
  const p = c.products[0], s = c.side, x = s === 'left' ? 0.24 : 0.76, w = o.w ?? 0.27;
  // a big word sits in the middle right now: the picture goes just under it (never onto it), as far down as the captions allow
  if (c.said) o = { ...o, noLabel: true, card: false };
  const g = geo(c.head), half = (w * c.W * 0.5 + (o.card ? 75 : 0)) / c.H, top = c.centerBusy ? g.yC + 0.055 + half : 0.45;
  // how far below its centre the picture (and its label) reaches; it must end above the captions (c.floor)
  const down = o.noLabel ? (w * c.W * 0.62 + (o.card ? 75 : 0)) / c.H : (w * c.W * 0.62 + 46 * 0.6) / c.H + 0.03;
  const y = Math.min(c.centerBusy ? Math.max(g.y2 + 0.01, top) : g.y2 + 0.01, (c.floor ?? 0.8) - down);
  if (y < top) return null;   // no room between the big word / the face and the captions
  const items = [{ type: 'image', src: p.src, x, y, w, rotate: o.rotate ?? 0, anim: o.anim, from: s, t0: c.t0, t1: c.t1, out: c.outFx,
    ...(o.bob ? { bob: o.bob } : {}), ...(o.swing ? { swing: o.swing } : {}), ...(o.glow ? { glow: true } : {}), ...(o.card ? { card: true, label: p.label } : {}) }];
  if (!o.noLabel) items.push(label(c, x, y + (w * c.W * 0.62) / c.H + 0.03, p.label, c.t0));
  return { zones: [slot(s, 2)], at: { x, y, size: 0 }, items };
}
const PRODUCT = {
  'prod-pop': c => single(c, { anim: 'pop', rotate: c.R.range(-9, 9) }),
  'prod-slide': c => single(c, { anim: 'slide', rotate: c.R.range(-5, 5) }),
  'prod-float': c => { const r = single(c, { anim: 'rise', bob: 12, glow: true }); if (!r) return null; r.items.unshift({ type: 'shape', kind: 'halo', x: r.at.x, y: r.at.y, r: 250, t0: c.t0, t1: c.t1 }); return r; },
  'prod-card': c => single(c, { anim: c.R.pick(['pop', 'rise']), card: true, w: 0.24, noLabel: true }),
  'prod-swing': c => single(c, { anim: 'pop', swing: 16 }),
  'prod-row': c => { const ps = c.products.slice(0, 3), n = ps.length, y = Math.min(c.centerBusy ? 0.68 : 0.645, (c.floor ?? 0.8) - 0.13); if (c.centerBusy && y - 0.075 < geo(c.head).yC + 0.04) return null;
    const items = []; let tPrev = -9;
    ps.forEach((p, k) => { const x = n === 1 ? 0.5 : 0.2 + (0.6 * k) / (n - 1); const t = Math.max(p.t, tPrev + 0.3); tPrev = t;
      items.push({ type: 'image', src: p.src, x, y, w: 0.25, rotate: c.R.range(-6, 6), anim: c.R.pick(['pop', 'drop', 'bump']), t0: t, t1: c.t1, out: c.outFx });
      items.push(label(c, x, y + 0.115, p.label, t)); });
    return { zones: ['L2', 'R2'], at: { x: 0.5, y, size: 0 }, items }; },
};

function side(c, o) {
  const s = c.side, y = c.y ?? geo(c.head).y1;
  return { zones: [slot(s, 1)], at: { x: sideX(s), y, size: 62 }, items: [
    { type: 'text', text: o.text ?? c.word, x: sideX(s), anchor: s, y, size: o.size ?? (c.emph ? 100 : 62), fitW: 0.62, weight: o.weight ?? (c.emph ? 900 : 700), color: c.emph ? 'accent' : 'ink', anim: o.anim, from: s,
      t0: c.t0, t1: c.t1, out: c.outFx, ...(o.box ? { box: o.box, shadow: false } : {}), ...(o.font ? { font: o.font } : {}) }] };
}
const LINE = {
  'line-rise': c => side(c, { anim: 'rise' }), 'line-slide': c => side(c, { anim: 'slide' }), 'line-mask': c => side(c, { anim: 'mask' }),
  'line-words': c => side(c, { anim: 'words' }), 'line-bump': c => side(c, { anim: 'bump' }), 'line-type': c => side(c, { anim: 'type' }),
  'line-chip': c => side(c, { anim: 'slide', box: { color: 'rgba(10,12,16,.55)' }, size: 52 }),
  'line-quote': c => side(c, { anim: 'mask', font: 'serif', text: `“${c.word}”`, weight: 700 }),
};

const ACCENT = {
  'acc-ring': c => c.head.top < 0.13 ? null : ({ zones: ['ring'], items: [{ type: 'ring', text: (c.word + ' · ').repeat(c.word.length > 8 ? 2 : 3), layer: 'behind', x: c.head.x, y: c.head.y + 0.005, r: clamp(c.head.w * c.W * 0.78, 220, 290), size: 50, weight: 900, spin: c.R.pick([-30, 26, 34]), color: c.R.pick(['accent', 'ink']), t0: c.t0 + 0.2, t1: c.t1 }] }),
  'acc-brackets': c => { const w = clamp(c.head.w * 1.5, 0.34, 0.55); return { zones: ['face'], items: [{ type: 'shape', kind: 'brackets', x: c.head.x, y: c.head.y - 0.01, w, h: (w * c.W * 1.2) / c.H, color: 'ink', t0: c.t0, t1: c.t1 }] }; },
  'acc-burst': (c, at) => ({ zones: [], items: [{ type: 'shape', kind: 'burst', layer: at.layer, x: at.x, y: at.y, r: Math.max(150, at.size * 1.2), color: 'accent', t0: c.t0, t1: c.t0 + 0.7 }] }),
  'acc-dot': (c, at) => ({ zones: [], items: [{ type: 'text', text: '●', x: clamp(at.x + estW(c.word, at.size, c.W) / 2 + 0.035, 0.05, 0.95), y: at.y - (at.size * 0.25) / c.H, size: Math.max(34, at.size * 0.22), color: 'accent', anim: 'pop', t0: c.t0 + 0.25, t1: c.t1, out: c.outFx, shadow: false }] }),
  'acc-kicker': (c, at) => (c.kicker ? { zones: [], items: [{ type: 'text', text: c.kicker, x: at.layer === 'behind' ? c.head.x : at.x, anchor: at.anchor, y: at.y - (at.size * 0.5 + 46) / c.H, size: 44, weight: 600, opacity: 0.92, anim: 'rise', t0: Math.max(0, c.t0 - 0.25), t1: c.t1, out: c.outFx }] } : null),
};

const TITLE = {
  'title-chip': (c, T) => [{ type: 'title', lead: T.lead, key: T.key, sub: T.sub, x: 0.06, y: 0.075, anchor: 'left', size: 58, t0: 0.1, t1: c.t1, out: 'up' }],
  'title-center': (c, T) => [
    ...(T.lead ? [{ type: 'text', text: T.lead, x: 0.5, y: 0.07, size: 46, weight: 600, anim: 'rise', t0: 0.1, t1: c.t1, out: 'up' }] : []),
    { type: 'text', text: T.key, x: 0.5, y: 0.115, size: 92, fitW: 0.9, weight: 900, color: 'accent', anim: 'mask', t0: 0.2, t1: c.t1, out: 'up' },
    ...(T.sub ? [{ type: 'text', text: T.sub, x: 0.5, y: 0.158, size: 34, weight: 500, anim: 'rise', t0: 0.45, t1: c.t1, out: 'up' }] : [])],
  'title-boxed': (c, T) => [
    { type: 'text', text: [T.lead, T.key].filter(Boolean).join(' '), x: 0.06, y: 0.08, anchor: 'left', size: 64, fitW: 0.88, weight: 900, box: { color: 'accent' }, anim: 'slide', t0: 0.1, t1: c.t1, out: 'up', shadow: false },
    ...(T.sub ? [{ type: 'text', text: T.sub, x: 0.065, y: 0.128, anchor: 'left', size: 34, weight: 600, anim: 'rise', t0: 0.4, t1: c.t1, out: 'up' }] : [])],
  'title-stack': (c, T) => [
    { type: 'text', text: T.key, x: 0.94, y: 0.085, anchor: 'right', size: 76, fitW: 0.86, weight: 900, font: 'serif', anim: 'mask', t0: 0.15, t1: c.t1, out: 'blur' },
    { type: 'text', text: [T.lead, T.sub].filter(Boolean).join(' · '), x: 0.94, y: 0.128, anchor: 'right', size: 34, weight: 600, color: 'accent', anim: 'rise', t0: 0.4, t1: c.t1, out: 'blur' }],
  'title-kicker': (c, T) => [
    { type: 'text', text: T.lead || T.sub || '', x: 0.07, y: 0.07, anchor: 'left', size: 38, weight: 600, color: 'accent', anim: 'rise', t0: 0.1, t1: c.t1, out: 'up' },
    { type: 'bar', x: 0.07, y: 0.088, w: 0.18, h: 5, color: 'accent', t0: 0.2, t1: c.t1 },
    { type: 'text', text: T.key, x: 0.07, y: 0.13, anchor: 'left', size: 96, fitW: 0.86, weight: 900, anim: 'mask', t0: 0.3, t1: c.t1, out: 'up' }],
  'title-behind': (c, T) => (c.titleAt ??= behind({ ...c, word: T.key }, bigSize(T.key)) ?? { size: bigSize(T.key), y: topSafe(geo(c.head).yBehind, bigSize(T.key), c.H) }, [
    ...(T.lead ? [{ type: 'text', text: T.lead, x: 0.5, y: 0.065, size: 44, weight: 600, anim: 'rise', t0: 0.1, t1: c.t1, out: 'up' }] : []),
    { type: 'text', text: T.key, layer: 'behind', x: inFrame(c.head.x, T.key, c.titleAt.size, c.W, 0.95), y: Math.max(c.titleAt.y, T.lead ? 0.065 + (0.62 * c.titleAt.size + 40) / c.H : 0), size: c.titleAt.size, fitW: 0.95, weight: 900, color: 'accent', anim: 'zoom', t0: 0.15, t1: c.t1, out: 'blur', shadow: false }]),
  'title-glass': (c, T) => [
    { type: 'text', text: T.key, x: 0.5, y: 0.1, size: 72, fitW: 0.84, weight: 800, box: { glass: true, padX: 0.5, pad: 0.2 }, anim: 'words', t0: 0.15, t1: c.t1, out: 'blur' },
    ...(T.sub || T.lead ? [{ type: 'text', text: T.sub || T.lead, x: 0.5, y: 0.158, size: 34, weight: 600, anim: 'rise', t0: 0.45, t1: c.t1, out: 'blur' }] : [])],
  'title-type': (c, T) => [
    ...(T.lead ? [{ type: 'text', text: T.lead, x: 0.07, y: 0.07, anchor: 'left', size: 42, weight: 600, anim: 'fade', t0: 0.1, t1: c.t1, out: 'up' }] : []),
    { type: 'text', text: T.key, x: 0.07, y: 0.12, anchor: 'left', size: 86, fitW: 0.84, weight: 900, color: 'accent', anim: 'type', stagger: 0.06, cursor: true, t0: 0.25, t1: c.t1, out: 'up' }],
};
// the question card (title.card, mood "interview"): the title's lines stacked mid-frame over the blurred picture (plan.veil),
// one colour per line: lead = key colour, key = white on the box colour, sub = question colour
TITLE['title-card'] = (c, T) => {
  const ls = [T.lead, T.key, T.sub].filter(Boolean), n = ls.length, size = 104, gap = (size * 1.22) / c.H, y0 = 0.44 - ((n - 1) * gap) / 2;
  return ls.map((text, k) => {
    const base = { type: 'text', text, x: 0.5, y: +(y0 + k * gap).toFixed(4), size, fitW: 0.86, weight: 900, anim: 'rise', inDur: 0.3, t0: 0.08 + 0.12 * k, t1: c.t1, out: 'blur' };
    if (text === T.key && n > 1) return { ...base, size: Math.round(size * 0.9), box: { color: 'box' }, color: 'ink', shadow: false };
    return { ...base, color: k === 0 && n > 1 ? 'accent' : k === n - 1 && n === 3 ? 'ask' : 'ink' };
  });
};
const TITLE_ZONES = { 'title-behind': ['head', 'top'], 'title-card': ['top', 'head', 'face', 'center', 'L1', 'R1', 'L2', 'R2'] };

// colours by what the word does (settings.roles, mood "interview"): key words in the key colour (= accent), questions in
// the question colour, "ไม่…" words in red, every box in the box colour; the crossed-out word of a strike stays white
function paintRoles(items, kinds, id) {
  const role = kinds.includes('negative') ? 'neg' : kinds.includes('question') ? 'ask' : 'accent';
  for (const it of items) {
    if (it.type === 'bar') { it.color = id === 'hero-strike' || role === 'neg' ? 'neg' : 'box'; continue; }
    if (it.type === 'count') { it.color = 'accent'; if (it.box) it.box = { ...it.box, color: 'box' }; continue; }
    if (it.type !== 'text') continue;
    if (it.box && !it.box.glass) { it.box = { ...it.box, color: role === 'neg' ? 'neg' : 'box' }; it.color = 'ink'; continue; }
    if (it.color === '#141414') { it.color = 'ink'; continue; }
    if (it.text === '?') { it.color = 'ask'; continue; }
    if (id === 'hero-strike' && (it.size ?? 0) >= 100) { it.color = 'ink'; continue; }
    it.color = role;
  }
}
export const RECIPES = { ...HERO, ...NUMBER, ...PRODUCT, ...LINE, ...ACCENT, ...TITLE };

// head position per shot (median of the probe samples inside the shot); null = nobody in the shot
const DEF_HEAD = { x: 0.5, y: 0.3, top: 0.19, w: 0.3 };
export function headsOf(input, cuts, dur) {
  const shots = [0, ...cuts, dur + 1], cache = new Map();
  const headAt = t => {
    const k = Math.max(0, shots.findIndex((c, i) => t >= c && t < shots[i + 1]));
    if (cache.has(k)) return cache.get(k);
    const hs = (input.heads || []).filter(h => h.x != null && h.t >= shots[k] && h.t < shots[k + 1]);
    const med = key => { const v = hs.map(h => h[key]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
    const h = hs.length ? { x: med('x'), y: med('y'), top: med('top'), w: med('w'), known: true } : input.heads?.length ? null : { ...DEF_HEAD, known: !!input.cutout };
    cache.set(k, h);
    return h;
  };
  return { shots, headAt };
}
export const cleanCuts = (input, dur) => [...new Set((input.cuts || []).filter(t => t > 0.05 && t < dur - 0.2))].sort((a, b) => a - b);
export const isLightColor = (name, colors) => { const hex = name === 'accent' ? colors.accent : name === 'accent2' ? (colors.accent2 ?? colors.accent) : name; const n = parseInt(String(hex).replace('#', ''), 16); return ((0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255) > 0.62; };
export { DEF_HEAD };

// sounds for a plan: a quiet pop for big words and products, a tick when a number lands; cut sounds only when DK-103 did not add
// its own. Rebuilt after an edit, so a removed word takes its sound with it.
export function buildSfx(plan) {
  const o = plan.sfxOpts;
  if (!o?.on) return [];
  const v = o.volume ?? 0, sfx = [];
  for (const it of plan.items) {
    if (it.type === 'count') sfx.push(['pro_hover_tick_glass', +(it.t0 + (it.countDur ?? 0.5)).toFixed(3), -19 + v]);
    else if (it.type === 'image') sfx.push(['pro_pop_in_round', +it.t0.toFixed(3), -22 + v]);
    else if (it.type === 'text' && (it.size ?? 0) >= 100 && it.text !== '●' && it.text !== '?') sfx.push(['pro_pop_in_round', +it.t0.toFixed(3), -21 + v]);
  }
  if (!o.bridge) {
    for (const c of plan.cuts || []) {
      if (['whip', 'spin', 'zoom'].includes(c.fx)) sfx.push(['whoosh_fast_whip', +Math.max(0, c.t - 0.12).toFixed(3), -16 + v]);
      else if (['punch', 'flash', 'shake', 'glitch'].includes(c.fx)) sfx.push(['cut_hit_punch', +c.t.toFixed(3), -17 + v]);
    }
    if (o.titleEnd) sfx.push(['swish_zing', 0.08, -18 + v]);
  }
  for (let k = sfx.length - 1; k >= 0; k--) if ((plan.fx || []).some(f => sfx[k][1] >= f.t0 - 0.1 && sfx[k][1] < f.t1)) sfx.splice(k, 1);
  sfx.sort((a, b) => a[1] - b[1]);
  return sfx.filter((x, i) => i === 0 || x[1] - sfx[i - 1][1] > 0.12);   // no two sounds closer than 0.12 s
}

// ---------- main ----------
// input: { width, height, fps, duration, brand, lines, title:{lead,key,sub}, nameTag:{name,role,t0,dur}, cuts:[t], heads:[{t,x,y,top,w}],
//          cutout, bridge, force:[{t, word, t1?, look?}], images:[{t, product|src, label?}] }
export function design(input, lib, user = {}, seed = 1) {
  const R = rng(seed);
  const S = resolve(lib, user, R, input.brand);
  const W = input.width ?? 1080, H = input.height ?? 1920, dur = input.duration;
  // safe zone: Reels / TikTok / Shorts cover the bottom ~420 px of a 1920 frame with their caption and buttons, so nothing
  // goes below SAFE; the speech captions sit just above it (where DK-103 puts its subtitles) and every other piece stays
  // above the captions (FLOOR). keepSafe() at the end moves up anything a recipe still placed lower.
  const SAFE = Math.min(0.8, S.safe?.bottom ?? 0.78);
  const capHalf = ((S.captions.size ?? 50) * 0.78) / H;
  const capY = +Math.min(S.captions.y ?? 0.755, SAFE - capHalf).toFixed(4);
  const FLOOR = S.captions.on ? capY - capHalf - 0.012 : SAFE;
  const brand = lib.presets.brands[S.brand] ?? lib.presets.brands.habix;
  const pal = S.palette ?? (S.roles ? [S.roles.key, S.roles.box] : R.pick(brand.palettes));
  const passed = [];
  const choose = makeChooser(lib, S, R, { bg: input.bg, learned: input.bgLearned, passed });
  const light = name => isLightColor(name, { accent: pal[0], accent2: pal[1] ?? pal[0] });
  const Z = new Zones();
  const items = [], log = { seed, mood: S.mood, palette: pal, heroes: [] }, veil = [];
  const cutout = !!(input.cutout && S.hero.behind);
  const cuts = cleanCuts(input, dur);
  const { shots, headAt } = headsOf(input, cuts, dur);
  const outFx = () => R.pick(['fade', 'up', 'blur', 'down']);
  let lastSide = R.pick(['left', 'right']);
  const pickSide = head => { if (head && head.x < 0.42) return 'right'; if (head && head.x > 0.58) return 'left'; lastSide = R.chance(0.7) ? other(lastSide) : lastSide; return lastSide; };
  const imgSrc = p => p.src ?? (p.image ? (input.assetBase ?? '/assets/products/') + p.image : null);

  for (const r of input.reserved || []) Z.take(r.zones, r.t0 - 0.1, r.t1 + 0.2);

  // 1. what is said → moments
  const kw = lib.keywords;
  const { lines, moments } = findMoments(input.lines || [], kw, { brand: S.brand, topics: !!S.hero.topics });

  // 2. title (start only)
  const titleEnd = S.title.on && input.title?.key ? Math.min(S.title.secs ?? 3, dur * 0.4) : 0;
  if (titleEnd) {
    const T = Object.fromEntries(['lead', 'key', 'sub'].map(k => [k, String(input.title[k] ?? '').replace(/\*/g, '').trim()]));   // DK-103 marks its gold words with *…*
    const h0 = headAt(0.5);
    const titleAt = behind({ head: h0 ?? DEF_HEAD, W, H, word: T.key }, bigSize(T.key));
    const look = S.title.card ? lib.looks.find(l => l.id === 'title-card')
      : choose('title', { when: ['hook'], cutout, head: !!h0?.known, energy: 2, t: 0.5, filter: l => l.id !== 'title-card' && (l.id !== 'title-behind' || !!titleAt) });
    if (look) {
      const zones = TITLE_ZONES[look.id] ?? ['top']; Z.take(zones, 0, titleEnd + 0.3);
      const got = TITLE[look.id]({ t1: titleEnd, head: h0 ?? DEF_HEAD, R, W, H, titleAt }, T);
      if (S.roles) for (const it of got) if (it.box && !it.box.glass) it.box = { ...it.box, color: 'box' };
      items.push(...got.map(it => ({ ...it, g: 'title' }))); log.title = look.id;
      if (look.id === 'title-card') veil.push({ t0: 0, t1: titleEnd, blur: 14 });
    }
  }

  // 3. name tags: one per person (nameTags, e.g. a clip of several reviewers) or the one nameTag; one look for the whole
  // clip so the people read as a set. Each tag ends before the next one starts. Groups: tag, tag2, tag3 …
  // the question card has the frame to itself: a name tag that would start under it waits until it is gone
  const cardEnd = log.title === 'title-card' ? titleEnd + 0.15 : 0;
  const tags = tagsOf(cardEnd ? { ...input, nameTags: (input.nameTags?.length ? input.nameTags : input.nameTag ? [input.nameTag] : []).map(t => ((t.t0 ?? 0) < cardEnd ? { ...t, t0: cardEnd } : t)) } : input, dur);
  if (S.nameTag && tags.length) {
    const look = choose('nametag', { when: ['name'] });
    if (look) {
      tags.forEach((nt, k) => {
        const head = headAt(nt.t0 + 0.3), s = head && head.x > 0.58 ? 'right' : 'left';
        Z.take([slot(s, 2)], nt.t0, nt.t1 + 0.3);
        items.push({ type: 'nametag', g: k ? `tag${k + 1}` : 'tag', look: look.id.replace('tag-', ''), name: nt.name, role: nt.role, x: s === 'left' ? 0.07 : 0.55, y: +Math.min(0.68, FLOOR - (54 * 1.6) / H).toFixed(4), anchor: 'left', size: 54, t0: nt.t0, t1: nt.t1, out: 'fade' });
      });
      log.nameTag = look.id;
      if (tags.length > 1) log.nameTags = tags.length;
    }
  }

  // 3b. whole-frame scenes from CloverX FX 46 pack (slow to render, so 1–2 a clip). Only effects DK-108 Plus can
  // fill on its own (auto), only inside one continuous shot with the person in it; DK-108 Plus keeps every zone free there.
  const fxList = [];
  const ALL_ZONES = ['top', 'head', 'face', 'ring', 'center', 'L1', 'L2', 'R1', 'R2'];
  // hand-picked scenes (any of the 46, params from `apply.py <id> --example`, times in clip seconds): settings fx.force or job.fxForce
  for (const f of [...(input.fxForce || []), ...(S.fx?.force || [])]) {
    const look = lib.looks.find(l => l.id === f.id || l.engine === f.id);
    if (!look || !input.fx46) continue;
    const a = f.params.t0, b = f.params.t0 + f.params.dur;
    Z.take(ALL_ZONES, a - 0.15, b + 0.15);
    fxList.push({ id: look.id, engine: look.engine, t0: a, t1: b, params: f.params, g: `x${fxList.length}` });
    log.heroes.push({ t: a, t1: b, word: '(เลือกเอง)', look: look.id, g: `x${fxList.length - 1}`, kind: 'fx' });
  }
  if (S.fx?.on && input.fx46 && (S.fx.max ?? 1) > fxList.length) {
    // products named close together → a list moment (checklist, chips, word pile)
    const pe = moments.flatMap(m => (m.products || []).map(p => ({ ...p, m })));
    const lists = [];
    for (const e of pe) { const g = lists.at(-1); if (g && e.t - g.at(-1).t < 2.5 && !g.some(x => x.label === e.label)) g.push(e); else if (!g || !g.some(x => x.label === e.label)) lists.push([e]); }
    const listMoments = lists.filter(g => g.length >= 2).map(g => ({ ...g[0].m, kinds: ['list', 'product'], score: 4 + g.length, items: g.map(e => ({ label: e.label, short: e.short, t: e.t })) }));
    const cands = [...moments.filter(m => m.word || m.count), ...listMoments].map(m => ({ m, s: m.score + R.range(0, 1.5) })).sort((x, y) => y.s - x.s);
    for (const { m } of cands) {
      if (fxList.length >= (S.fx.max ?? 1)) break;   // forced scenes count toward the limit
      const look = choose('fx', { when: m.items ? ['list', 'product'] : m.kinds, t: m.wordT ?? m.count?.t ?? m.items?.[0]?.t ?? m.t ?? 0, filter: l => l.auto && !!FX46_FITS[l.engine]?.(m) });
      if (!look) continue;
      // the effect's ideal window, squeezed into the shot the moment sits in (short shots still get a scene when the least it needs fits)
      const anchor = m.items ? m.items[0].t : (m.count && ['stat_stack', 'odometer'].includes(look.engine) ? m.count.t : m.wordT);
      const k = Math.max(0, shots.findIndex((c, i) => anchor >= c && anchor < shots[i + 1]));
      const P = fitWindow(look.engine, FX46[look.engine](m, { accent: pal[0] }), m, Math.max(shots[k] + 0.12, titleEnd, 0.3), Math.min(shots[k + 1] - 0.12, dur - 0.2));
      if (!P) continue;
      const a = P.t0, b = +(P.t0 + P.dur).toFixed(3);
      if (cuts.some(c => c > a - 0.1 && c < b + 0.1)) continue;
      if (fxList.some(f => a < f.t1 + (S.fx.gap ?? 8) && f.t0 < b + (S.fx.gap ?? 8))) continue;
      if (!headAt(a + 0.3) || !Z.ok(ALL_ZONES, a - 0.15, b + 0.15)) continue;
      Z.take(ALL_ZONES, a - 0.15, b + 0.15);
      fxList.push({ id: look.id, engine: look.engine, t0: a, t1: b, params: P, g: `x${fxList.length}` });
      log.heroes.push({ t: a, t1: b, word: m.word ?? m.items?.map(x => x.label).join('+') ?? '', look: look.id, g: `x${fxList.length - 1}`, kind: 'fx' });
    }
  }

  // 3c. end card (ending.logo, mood "interview"): white card with the logo after the last word, nothing else on it
  let endAt = null;
  if (S.ending?.logo) {
    const lastWord = Math.max(0, ...lines.map(l => l.t1));
    const t0 = +Math.max(lastWord + 0.05, dur - (S.ending.secs ?? 0.8)).toFixed(3);
    if (dur - t0 >= 0.35) {
      endAt = t0;
      Z.take(ALL_ZONES, t0 - 0.3, dur + 1);
      items.push({ type: 'bar', g: 'end', full: true, x: 0, y: 0, w: 1, h: H, color: '#ffffff', inDur: 0.01, t0, t1: dur + 0.5 },
        { type: 'image', g: 'end', src: (input.logoBase ?? '/assets/logos/') + (S.ending.src ?? 'cloverx-logo.svg'), x: 0.5, y: 0.5, w: 0.44, shadow: false, anim: 'fade', t0: +(t0 + 0.04).toFixed(3), t1: dur + 0.5 });
      log.ending = 'logo';
    } else log.ending = `no room: ${(dur - lastWord).toFixed(2)} s after the last word`;
  }

  // 4. big words: numbers count up when on; the rest picked by density
  const avoid = titleEnd ? [[0, Math.max(0, titleEnd - 0.6)]] : [];
  const forced = (input.force || []).map(f => ({ ...f, wordT: f.t, kinds: f.kinds || ['emphasis'], heroT1: f.t1 ?? f.t + 2, line: f.word }));
  let heroes = S.hero.on ? pickHeroes(moments.filter(m => (S.numbers || !m.count) && (S.only !== 'number' || m.count)), dur, S.density, R, { avoid }) : [];
  if (forced.length) heroes = [...heroes.filter(h => !forced.some(f => Math.abs(f.wordT - h.wordT) < 1)), ...forced].sort((a, b) => a.wordT - b.wordT);
  let nHero = 0, nProd = 0;
  for (const m of heroes) {
    const t0 = m.wordT, t1 = m.heroT1, head = headAt(t0 + 0.1);
    const hk = !!head?.known;
    const energy = m.kinds.includes('hook') ? 3 : m.kinds.includes('ending') ? 1 : 2;
    const c = { word: m.word, t0, t1, head: head ?? DEF_HEAD, R, S, W, H, outFx: outFx(), kicker: S.hero.kicker ? m.kicker : null, count: m.count, products: [], light, neg: m.neg, negObj: m.negObj };
    let got = null, look = null;
    const tried = [];
    for (let k = 0; k < 6 && !got; k++) {
      c.side = pickSide(head);
      if (m.count && S.numbers && !m.look) {
        look = choose('number', { when: ['number'], cutout, head: hk, energy, t: t0, exclude: tried });
        if (look) got = NUMBER[look.id](c);
      } else {
        // the strike-through only crosses out what follows "ไม่มี/ไม่ใช่…", never a word that merely shares a line with "ไม่"
        look = m.look ? lib.looks.find(l => l.id === m.look) : choose('hero', { when: m.kinds, cutout, head: hk, energy, t: t0, exclude: tried, filter: l => l.id !== 'hero-strike' || !!(m.neg && m.negObj && m.word.startsWith(m.neg)) });
        if (look) got = HERO[look.id]?.(c) ?? null;
      }
      if (!look) break;
      if (!got) { tried.push(look.id); choose.release(look.id); if (m.look) break; continue; }
      if (got && !Z.ok(got.zones, t0 - 0.05, t1 + 0.35)) { tried.push(look.id); choose.release(look.id); got = null; if (m.look) break; }
    }
    if (!got) continue;
    if (S.roles) paintRoles(got.items, m.kinds, look.id);
    Z.take(got.zones, t0 - 0.05, t1 + 0.35);
    const g = `h${nHero++}`;
    items.push(...got.items.map(it => ({ ...it, g })));
    const note = { t: +t0.toFixed(2), t1: +t1.toFixed(2), word: m.word, look: look.id, g, kind: m.count && look.cat === 'number' ? 'number' : 'hero', side: c.side,
      ...(m.count ? { count: m.count } : {}), ...(m.neg ? { neg: m.neg, negObj: m.negObj } : {}), ...(m.kicker ? { kicker: m.kicker } : {}) };
    // accents now and then: kicker above, ring round the head, focus brackets, spark, dot
    if (S.accents) {
      const tries = [];
      if (S.only === 'accent') tries.push(...(S.allow || []).filter(id => id.startsWith('acc-')));   // preview of one accent: always on
      else if (c.kicker && !got.noKicker && R.chance(0.55)) tries.push('acc-kicker');
      if (S.only !== 'accent' && R.chance(0.3 + 0.1 * energy)) {
        const a = choose('accent', { when: m.kinds, cutout, head: hk, energy, t: t0, filter: l => l.id !== 'acc-kicker' && (got.at.layer === 'behind' ? l.id !== 'acc-brackets' && !(got.stack && l.id === 'acc-ring') : l.id !== 'acc-ring') });   // the ring goes round one line of text, not a stack
        if (a) tries.push(a.id);
      }
      for (const id of tries) {
        const r = ACCENT[id]?.(c, got.at);
        if (r && Z.ok(r.zones, t0, t1)) { Z.take(r.zones, t0, t1); items.push(...r.items.map(it => ({ ...it, g, acc: id }))); note.accent = (note.accent ? note.accent + '+' : '') + id; }
      }
    }
    log.heroes.push(note);
  }

  // A preview of ONE big-word look must show that look. Looks made for a special moment (a question, a "ไม่มี") find none
  // in a clip that has no such line: then the look goes on a plain line of the clip, so the card still shows what it is.
  if (S.only === 'hero' && (S.allow || []).length === 1 && !log.heroes.some(h => h.look === S.allow[0]) && HERO[S.allow[0]]) {
    const id = S.allow[0];
    const plain = lines.filter(l => l.t0 >= titleEnd && l.t1 <= dur && glyphs(l.text) >= 3 && glyphs(l.text) <= 14);
    // a short line with no product name and no number in it first (a struck-through product name would read as a statement about it)
    const order = [...plain.filter(l => !moments.find(m => m.t0 === l.t0)?.products && !/\d/.test(l.text)).sort((a, b) => glyphs(a.text) - glyphs(b.text)), ...plain];
    for (const l of order) {
      const head = headAt(l.t0 + 0.1), t1 = +Math.min(l.t1 + 0.7, dur).toFixed(3);
      const c = { word: l.text.trim(), t0: l.t0, t1, head: head ?? DEF_HEAD, R, S, W, H, outFx: outFx(), kicker: null, products: [], light, side: pickSide(head) };
      const got = HERO[id](c);
      if (!got || !Z.ok(got.zones, c.t0 - 0.05, t1 + 0.35)) continue;
      Z.take(got.zones, c.t0 - 0.05, t1 + 0.35);
      const g = `h${nHero++}`;
      items.push(...got.items.map(it => ({ ...it, g })));
      log.heroes.push({ t: +c.t0.toFixed(2), t1, word: c.word, look: id, g, kind: 'hero', side: c.side, sample: true });
      break;
    }
  }

  // 5. product pictures when they are named (grouped when several come close together)
  if (S.products) {
    const events = [];
    for (const m of moments) for (const p of m.products || []) events.push({ ...p, src: imgSrc(p), t1: Math.min(m.t1 + 0.8, p.t + 2.8, dur) });
    for (const im of input.images || []) {
      const p = im.product ? kw.products.find(x => x.id === im.product) : null;
      events.push({ t: im.t, label: im.label ?? p?.label ?? '', src: im.src ?? (p ? imgSrc(p) : null), t1: im.t1 ?? Math.min(im.t + 2.6, dur) });
    }
    events.sort((a, b) => a.t - b.t);
    const groups = [];
    for (const e of events) {
      if (!e.src) continue;
      const g = groups.at(-1);
      if (g && g.some(x => x.label === e.label) && e.t - g.at(-1).t < 2) continue;      // same product said again: keep showing it
      const near = S.only === 'product' && (S.allow || []).includes('prod-row') ? 3 : 1.6;   // the row preview gathers what is said close together
      if (g && e.t - g.at(-1).t < near && g.length < 3) g.push(e); else groups.push([e]);
    }
    for (const g of groups) {
      const t0 = g[0].t, t1 = Math.max(...g.map(e => e.t1)), head = headAt(t0 + 0.1);
      const c = { t0, t1, head: head ?? DEF_HEAD, R, S, W, H, floor: FLOOR, outFx: outFx(), products: g, side: pickSide(head),
        centerBusy: !Z.free('center', t0 - 0.05, t1 + 0.3),
        said: g.length === 1 && heroes.some(h => h.word === g[0].label && h.wordT < t1 && h.heroT1 > t0) };   // the big word already shows the name
      let got = null, look = null;
      const tried = [];
      for (let k = 0; k < 6 && !got; k++) {
        if (k) c.side = other(c.side);
        look = choose('product', { when: g.length > 1 ? ['product', 'list'] : ['product'], exclude: tried, filter: l => (g.length > 1) === (l.id === 'prod-row') });
        if (!look) break;
        got = PRODUCT[look.id](c);
        if (!got) { tried.push(look.id); continue; }
        if (!Z.ok(got.zones, t0 - 0.05, t1 + 0.3)) { if (k % 2) tried.push(look.id); got = null; }
      }
      if (!got) { log.skipped = (log.skipped || 0) + 1; continue; }
      Z.take(got.zones, t0 - 0.05, t1 + 0.3);
      const gid = `p${nProd++}`;
      items.push(...got.items.map(it => ({ ...it, g: gid })));
      log.heroes.push({ t: +t0.toFixed(2), t1: +t1.toFixed(2), word: g.map(e => e.label).join('+'), look: look.id, g: gid, kind: 'product', side: c.side, products: g.map(e => ({ label: e.label, src: e.src, t: e.t, t1: e.t1 })) });
    }
  }

  // 6. side lines carry the speech when captions are off (or when asked)
  if (S.lines === 'on' || (S.lines === 'auto' && !S.captions.on)) {
    let look = null, n = 0;
    for (const ln of lines) {
      if (!look || n++ % 3 === 0) look = choose('line', { when: ['speech'] });
      if (!look) break;
      const head = headAt(ln.t0 + 0.1), s0 = pickSide(head);
      const c = { word: ln.text, t0: ln.t0, t1: ln.t1 + 0.15, head: head ?? DEF_HEAD, R, S, W, H, outFx: outFx(), emph: ln.big };
      for (const sd of [s0, other(s0)]) {
        c.side = sd; const r = LINE[look.id](c);
        if (Z.ok(r.zones, c.t0, c.t1)) { Z.take(r.zones, c.t0, c.t1); items.push(...r.items); break; }
      }
    }
    log.lines = true;
  }

  // 7. captions under everything
  if (S.captions.on && lines.length) {
    const want = S.captions.style;
    const look = want && want !== 'auto' ? lib.looks.find(l => l.id === want || l.id === 'cap-' + want) : choose('caption', { when: ['speech'] });
    log.captions = look?.id ?? 'cap-premium';
    // yield: the captions step aside while a big word is on screen (one layer of text at a time), and on the end card
    const mute = [...fxList.map(f => [f.t0, f.t1]), ...(S.captions.yield ? log.heroes.filter(h => h.kind === 'hero' || h.kind === 'number').map(h => [+(h.t - 0.05).toFixed(3), +(h.t1 + 0.25).toFixed(3)]) : []), ...(endAt != null ? [[endAt, dur + 1]] : []), ...(cardEnd ? [[0, cardEnd]] : [])];
    items.push({ type: 'caption', g: 'cap', mute, ...(S.captions.keyFont ? { keyFont: S.captions.keyFont } : {}), style: log.captions.replace(/^cap-/, ''), x: 0.5, y: capY, size: S.captions.size ?? 50, maxChars: S.captions.maxChars ?? 18,
      lines: lines.map(l => ({ text: l.text, t0: l.t0, t1: l.t1, words: l.words.map(w => ({ w: w.w, t: w.t, k: !!w.k })) })) });
  }

  log.safeMoved = keepSafe(items, FLOOR, H, W);

  // 8. camera at every cut
  const out = { width: W, height: H, fps: input.fps ?? 30, duration: dur, items, colors: { ink: '#ffffff', accent: pal[0], accent2: pal[1] ?? pal[0], box: S.roles?.box ?? pal[1] ?? pal[0], ask: S.roles?.ask ?? '#ffd23f', neg: S.roles?.neg ?? '#ff3b30' } };
  if (veil.length) out.veil = veil;
  if (S.cuts.on && cuts.length) {
    const only = Array.isArray(S.cuts.fx) && S.cuts.fx.length ? S.cuts.fx.map(x => (x.startsWith('cut-') ? x : 'cut-' + x)) : null;
    let prev = null;
    out.cuts = cuts.map(t => {
      const look = choose('cut', { when: ['cut'], exclude: prev && prev !== 'cut-none' && (!only || only.length > 1) ? [prev] : [], filter: only ? l => only.includes(l.id) : null }) ?? { id: 'cut-none' };
      prev = look.id;
      return { t, fx: look.id.replace(/^cut-/, ''), dir: R.pick([-1, 1]) };
    });
    out.punchIn = S.cuts.punchIn === 'auto' ? R.chance({ punchy: 0.8, fun: 0.7, news: 0.5, premium: 0.35, calm: 0.2, minimal: 0.2 }[S.mood] ?? 0.5) : !!S.cuts.punchIn;
    out.cutStrength = S.cuts.strength ?? 1;
    log.cuts = out.cuts.map(c => c.fx);
  }

  // 9. sound
  if (fxList.length) { out.fx = fxList; out.calm = fxList.map(f => [f.t0, f.t1]); }
  out.sfxOpts = { on: !!S.sfx.on, volume: S.sfx.volume ?? 0, bridge: !!input.bridge, titleEnd: !!titleEnd };
  if (S.sfx.on) out.sfx = buildSfx(out);

  out.grain = Math.min(0.05, S.finish.grain ?? 0);
  out.vignette = S.finish.vignette ?? 0;   // no dark edges by default (Teem 14 ธ.ค. 2569: the shade lands where it should not)
  if (S.finish.scrim) { out.scrim = { bottom: 0.6, top: titleEnd ? 0.35 : 0.2 }; out.scrimSize = { bottom: 0.26, top: 0.16 }; }
  out.drift = 0.012;
  // what the background check did: which of those looks went in (and how the shot measured), and where one was passed over
  const byId = new Map(lib.looks.map(l => [l.id, l]));
  const went = [
    ...(log.title && byId.get(log.title)?.bg ? [{ t: 0.5, look: log.title, g: 'title' }] : []),
    ...log.heroes.flatMap(h => [{ t: h.t, look: h.look, g: h.g }, ...String(h.accent ?? '').split('+').filter(Boolean).map(a => ({ t: h.t, look: a, g: h.g }))]).filter(x => byId.get(x.look)?.bg),
  ];
  log.bg = {
    mode: S.background ?? 'off',
    used: went.map(x => { const kind = byId.get(x.look).bg, h = holds(input.bg, x.t, kind, input.bgLearned?.[x.look] ?? BG_LIMITS[kind]); return { ...x, kind, state: h.state, why: h.why, ...(h.shot?.n ? { flick: h.shot.flick, soft: h.shot.soft, move: h.shot.move } : {}) }; }),
    passed,
  };
  out.style = log;
  out.settings = S;
  return out;
}

// the people to name, in time order: nameTags (several) or nameTag (one). A tag shows dur seconds (2.6 by default) and
// ends before the next person's tag starts; tags without a name or outside the clip are left out.
export function tagsOf(input, dur = input.duration ?? Infinity) {
  const raw = (input.nameTags?.length ? input.nameTags : input.nameTag ? [input.nameTag] : []).filter(t => t?.name && Number.isFinite(t.t0 ?? 0) && (t.t0 ?? 0) < dur - 0.5);
  const list = raw.map(t => ({ name: t.name, role: t.role ?? '', t0: Math.max(0, t.t0 ?? 0), dur: t.dur ?? 2.6 })).sort((a, b) => a.t0 - b.t0);
  return list.map((t, k) => ({ ...t, t1: +Math.min(t.t0 + t.dur, dur, list[k + 1] ? list[k + 1].t0 - 0.15 : Infinity).toFixed(3) })).filter(t => t.t1 - t.t0 >= 0.6);
}

// Move up any piece that reaches below the floor (the top of the captions, or the safe-zone edge when there are none).
// Pieces of one look (g) move together so a picture keeps its label. Returns how many looks moved.
const DOWN = {
  text: (it, H) => (it.size ?? 60) * (it.box ? 0.85 : 0.62) / H,
  count: (it, H) => (it.size ?? 60) * 0.62 / H,
  nametag: (it, H) => (it.size ?? 58) * 1.6 / H,
  image: (it, H, W) => ((it.w ?? 0.25) * W * 0.62 + (it.card ? 75 : 0)) / H,
  bar: (it, H) => (it.h ?? 0) / H,
};
export function keepSafe(items, floor, H = 1920, W = 1080) {
  const groups = new Map();
  items.forEach((it, i) => { if (it.type === 'caption' || it.full || it.layer === 'behind' || !DOWN[it.type] || typeof it.y !== 'number') return; const k = it.g ?? `#${i}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(it); });
  let moved = 0;
  for (const g of groups.values()) {
    const over = Math.max(...g.map(it => it.y + DOWN[it.type](it, H, W))) - floor;
    if (over <= 0.001) continue;
    moved++;
    for (const it of items) if ((it.g !== undefined && it.g === g[0].g) || (g.length === 1 && it === g[0])) if (typeof it.y === 'number') it.y = +(it.y - over).toFixed(4);
  }
  return moved;
}

// node helper: read the library from disk
export async function loadLibrary(dir) {
  const { readFile } = await import('node:fs/promises');
  const j = async f => JSON.parse(await readFile(`${dir}/${f}`, 'utf8'));
  return { looks: (await j('looks.json')).looks, presets: await j('presets.json'), keywords: await j('keywords.json'), settings: await j('settings.default.json') };
}
export { normalise };

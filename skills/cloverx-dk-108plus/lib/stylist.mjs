// DK-108 Plus stylist: what is said (director moments) + the look library + settings + a seed → engine items.
// Every look in library/looks.json has a recipe here. Looks are drawn by weighted chance: mood tags, the
// situation (number, product, "ไม่มี", question …), energy and recent use all count, so the same clip
// comes out different on every seed but never random-looking. Zones keep pieces from covering each other.
// Isomorphic: no fs here (the web panel preview runs it too); the caller passes the library in.
import { stagesOf, revealsOf } from './stages.mjs';
import { resolve } from './settings.mjs';
import { findMoments, pickHeroes, normalise, emW } from './director.mjs';
import { FX46, FX46_FITS, fitWindow } from './fx46-params.mjs';
import { BG_LIMITS, holds } from './bgcheck.mjs';
import { reflow } from './reflow.mjs';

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
    // onlyMood: a look made for one mood is not in any other mood's draw unless it is locked in or asked for by name.
    // (A new look in everybody's draw would also change what an old seed gives: an edit of an older clip must not.)
    pool = pool.filter(l => !l.onlyMood || l.onlyMood.includes(S.mood) || allow.has(l.id) || (ctx.named || []).includes(l.id));
    const only = pool.filter(l => allow.has(l.id));
    if (only.length) pool = only;
    else pool = pool.filter(l => !l.off);   // switched off by the team's curation ("คัดคลัง"); a lock in this job still brings it back
    // pick: a mood that is one look, not a mix (mood "duo"), names the looks it is made of per category. Unlike a lock,
    // the background check still applies to them.
    const want = S.pick?.[cat];
    if (!only.length && want?.length) pool = pool.filter(l => want.includes(l.id));   // none of them fits here → nothing (never another look)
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

// The headline pair (mood "duo", from the reference refs/ai-edit-reel-1216): a small white line, and under it the key
// phrase huge, slanted, in the brand gradient. It comes out of a blur and stays for the whole thought (t1 is stretched by
// hero.hold), up at the top of the frame.
//   front    above the head with clear air between: nothing to cut out, works on any footage
//   behind   the head reaches into the band: the word goes behind the person (a look that plays with the background)
function duo(c, layer) {
  const text = c.word;
  let size = Math.min(220, Math.round(bigSize(text) * 0.82), Math.floor((0.88 * c.W) / emW(text)));
  if (size < 92) return null;
  let x = 0.5, y, low = false;
  const kGap = sz => (0.5 * sz + 36) / c.H;   // the small line sits this far above the middle of the big one
  // the camera pushes in slowly inside a shot (plan.drift): the head rises on screen while the words stay where they
  // are. In front the pair must still clear the head when the hold ends (topMax); behind, it is placed on the head as
  // it is when the word comes in (topNow).
  if (layer === 'front') {
    // the small line starts under the bar the apps put on top of the picture (safe.top; what is written for a clip keeps to 0.1)
    const least = Math.max(0.052, (c.safeTop ?? c.S?.safe?.top ?? 0) + (0.5 * 46 * (c.S?.type?.scale ?? 1)) / c.H);
    const topY = sz => Math.min(Math.max(0.168, least + kGap(sz)), (c.topMax ?? c.head.top) - (0.4 * sz) / c.H - 0.014);
    y = Number.isFinite(c.at) ? c.at : topY(size);   // a height of its own (a picture without a face: the empty band of a label)
    // a written headline would rather be a little smaller than not there (never under 92 px)
    if (c.written && c.at !== 'low' && !Number.isFinite(c.at)) while (y - kGap(size) < least && size > 100) { size -= 4; y = topY(size); }
    if (Number.isFinite(c.at)) { if (y - kGap(size) < 0.03 || y + (0.6 * size) / c.H > 0.8) return null; }
    else if (c.at === 'low' || (c.written && y - kGap(size) < least)) {
      // no room above the head: the pair goes low, right above the captions, where it covers the chest and never the face
      if (c.at === 'top') return null;
      size = Math.min(Math.round(bigSize(text) * 0.7), 170, Math.floor((0.86 * c.W) / emW(text)));
      if (size < 80) return null;
      y = (c.floor ?? 0.72) - (0.62 * size * (c.S?.type?.scale ?? 1)) / c.H - 0.006;
      low = true;
    } else if (y - kGap(size) < least) return null;   // the head is too high: no room above it
  } else {
    // behind the person only when it reads as well as in front: standing on the head (the hair covers the letters' feet),
    // or, when there is no room above the head at all, clear of the head on both sides
    c = { ...c, head: { ...c.head, top: c.topNow ?? c.head.top } };
    const b = behind(c, size);
    if (!b || (!b.stand && duo(c, 'front'))) return null;
    // standing on the head, a little higher than the other behind looks: slanted letters lose more when their feet are covered
    size = b.size; y = Math.max(b.stand ? b.y - (0.09 * size) / c.H : b.y, 0.056 + kGap(size)); x = inFrame(c.head.x, text, size, c.W, 0.92);
  }
  y = +y.toFixed(4);
  const t1 = c.tHold ?? c.t1, base = { layer: layer === 'behind' ? 'behind' : undefined, anim: 'soft', inDur: 0.3, t1, out: 'blur' };
  const items = [{ ...base, type: 'text', text, x, y, size, fitW: 0.9, weight: 700, italic: true, fill: 'gradient', color: 'accent', color2: 'accent2', shade: 'soft', tracking: -0.01, t0: c.t0 }];   // 700, not the 900 of the other big-word looks: fat letters read badly (ทีม 16 ธ.ค. 2569)
  if (c.kicker) items.unshift({ ...base, type: 'text', text: c.kicker, x, y: +(y - kGap(size)).toFixed(4), size: 46, fitW: 0.86, weight: 500, color: 'ink', shadow: '0 2px 5px rgba(0,0,0,.5), 0 4px 20px rgba(0,0,0,.42)', t0: c.t0 });   // with the word, never ahead of it (the word often lands right on a cut)
  for (const it of items) if (!it.layer) delete it.layer;
  return { zones: layer === 'behind' ? ['head', 'top'] : low ? ['center', 'L2', 'R2'] : ['top'], at: { x, y, size, layer }, items, noKicker: true, t1, ...(low ? { low } : {}) };
}
HERO['hero-duo'] = c => duo(c, 'front');
HERO['hero-duo-behind'] = c => duo(c, 'behind');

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
// the headline pair as the clip's title (mood "duo"): lead small and white, key huge, slanted, in the brand gradient.
// It sits above the head; when the head is high the pair gets smaller rather than covering the face.
TITLE['title-duo'] = (c, T) => {
  let size = Math.min(200, Math.round(bigSize(T.key) * 0.78), Math.floor((0.88 * c.W) / emW(T.key)));
  // three parts (lead / key / sub, a question title: "นวัตกรรมอาหารเสริม / ต้องเป็นสารใหม่ / จริงหรือ?"): the sub is a second small line under the big one
  const lead = T.lead || (T.sub && !T.lead ? T.sub : ''), under = T.lead && T.sub ? T.sub : '';
  const kGap = sz => (0.5 * sz + 36) / c.H, uGap = sz => (0.5 * sz + 40) / c.H, foot = sz => (under ? uGap(sz) + 30 / c.H : (0.4 * sz) / c.H);
  const top = sz => Math.min(under ? 0.15 : 0.168, c.head.top - foot(sz) - 0.014), need = sz => 0.05 + (lead ? kGap(sz) : (0.42 * sz) / c.H);
  while (size > 96 && top(size) < need(size)) size -= 8;
  const y = +Math.max(top(size), need(size)).toFixed(4);
  const base = { type: 'text', x: 0.5, anim: 'soft', inDur: 0.32, t1: c.t1, out: 'blur' }, small = { size: 46, fitW: 0.86, weight: 500, color: 'ink', shadow: '0 2px 5px rgba(0,0,0,.5), 0 4px 20px rgba(0,0,0,.42)' };
  return [
    ...(lead ? [{ ...base, ...small, text: lead, y: +(y - kGap(size)).toFixed(4), t0: 0.08 }] : []),
    { ...base, text: T.key, y, size, fitW: 0.9, weight: 700, italic: true, fill: 'gradient', color: 'accent', color2: 'accent2', shade: 'soft', tracking: -0.01, t0: 0.18 },
    ...(under ? [{ ...base, ...small, size: 52, text: under, y: +(y + uGap(size)).toFixed(4), t0: 0.34 }] : [])];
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
  // a clip written with a direction sheet has thirty of these: each kind of thing has its own quiet sound, so the ear is told
  // what is happening instead of hearing one swish thirty times (23 ธ.ค. 2569): a new part = a whoosh · a number = a pop ·
  // a line of a list, a group of packs = a softer pop · the light = a tick · any other headline = the swish
  const part = t => (o.parts || []).some(p => Math.abs(p - t) < 0.3);
  for (const d of plan.backdrops || []) if (d.scene) {   // a motion scene: the speaker goes down (whoosh) · each thing that comes in (soft pop) · a number that lands (tick)
    sfx.push(['whoosh_fast_whip', +Math.max(0, d.t0 - 0.03).toFixed(3), -22 + v]);
    for (const t of revealsOf(d.scene)) if (d.scene.kind !== 'say' && t > d.t0 + 0.25) sfx.push(['pro_pop_in_round', t, -23 + v]);
    if (d.scene.kind === 'count') sfx.push(['pro_hover_tick_glass', +(d.scene.at + 0.92).toFixed(3), -21 + v]);
  }
  for (const it of plan.items) {
    if (it.g === 'loop') continue;   // the opening headline comes back without a sound: the clip starts again with its own
    if (it.type === 'days') { for (const s of it.sets) sfx.push(['pro_pop_in_round', +s.t.toFixed(3), -23 + v]); continue; }
    if (it.type === 'spot') { for (const k of it.keys) sfx.push(['pro_hover_tick_glass', +k.t.toFixed(3), -22 + v]); continue; }
    if (it.type === 'text' && /^n\d/.test(it.g ?? '')) { sfx.push(['pro_pop_in_round', +it.t0.toFixed(3), -23 + v]); continue; }
    if (it.type === 'text' && (it.size ?? 0) >= 100 && it.anim === 'soft' && o.written && part(it.t0)) { sfx.push(['whoosh_fast_whip', +Math.max(0, it.t0 - 0.12).toFixed(3), -21 + v]); continue; }
    if (it.type === 'text' && (it.size ?? 0) >= 100 && it.anim === 'soft' && o.written && /\d/.test(String(it.text)) && !/[A-Za-z]-\d/.test(String(it.text))) { sfx.push(['pro_pop_in_round', +it.t0.toFixed(3), -21 + v]); continue; }
    if (it.type === 'count') sfx.push(['pro_hover_tick_glass', +(it.t0 + (it.countDur ?? 0.5)).toFixed(3), -19 + v]);
    else if (it.type === 'image') sfx.push(['pro_pop_in_round', +it.t0.toFixed(3), -22 + v]);
    else if (it.type === 'text' && (it.size ?? 0) >= 100 && it.text !== '●' && it.text !== '?') sfx.push(it.anim === 'soft' ? ['swish_zing', +Math.max(0, it.t0 - 0.04).toFixed(3), -23 + v] : ['pro_pop_in_round', +it.t0.toFixed(3), -21 + v]);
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

const SLIVER = 0.34;      // less of a shot than this (10 frames) between a cut and an insert, or between two inserts, reads as a mistake
const QUICK_OUT = 0.24;   // a written headline leaves in this many seconds when the picture changes under it
export const WARN_LINES = ['เด็กและสตรีมีครรภ์', 'ไม่ควรรับประทาน', 'ไม่มีผลในการป้องกัน', 'หรือรักษาโรค', 'อ่านคำเตือนในฉลาก', 'ก่อนบริโภค'];
export const WARN_PX = 100;   // on screen: the company typeface at 100 px = 78 px from the tail of a letter to its tone mark, 1/25 of 1920 is 77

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
  const capHalf = ((S.captions.size ?? 50) * (S.type?.scale ?? 1) * 0.78) / H;   // captions grow with type.scale
  const capY = +Math.min(S.captions.y ?? 0.755, SAFE - capHalf).toFixed(4);
  // captions.y in the upper part of the frame (22 ธ.ค. 2569): the captions and the headlines share one place, the free wall above
  // the head. For a speaker who holds the products in front of the chest (or wears a busy pattern): nothing is ever written over
  // hands, packs or dress. Then no other piece has to stay above the captions, and while a headline stands there they are silent.
  const capTop = !!S.captions.on && capY < 0.5;
  const FLOOR = S.captions.on && !capTop ? capY - capHalf - 0.012 : SAFE;
  const brand = lib.presets.brands[S.brand] ?? lib.presets.brands.habix;
  // gradient 'brand' (mood "duo"): the brand's own light-to-deep pair · a palette can be given by name ("gold")
  const pal0 = S.palette ?? (S.gradient === 'brand' && brand.gradient ? brand.gradient : S.roles ? [S.roles.key, S.roles.box] : R.pick(brand.palettes));
  const pal = pal0.length === 1 && lib.presets.palettes?.[pal0[0]] ? lib.presets.palettes[pal0[0]] : pal0;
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

  const ALL_ZONES = ['top', 'head', 'face', 'ring', 'center', 'L1', 'L2', 'R1', 'R2'];
  for (const r of input.reserved || []) Z.take(r.zones, r.t0 - 0.1, r.t1 + 0.2);

  // 0. inserts shown behind the person (input.behind, made ready by render.mjs: frames, picture ratio). 'full' takes the
  // place of the background, 'card' floats behind the head. Each stays inside the shot it starts in and keeps the top of
  // the frame to itself (a headline over a new background reads as two things at once). Somebody asked for these by
  // name, so they always go in; how well the cut-out will hold on that shot is measured and said (state, why).
  // A cover insert may run on over the cuts of the speaker under it (span: the voice goes on, the jump is hidden), and it
  // comes in on a straight cut or melts in (fade, seconds; 0.25 unless said).
  const drops = [];
  for (const b of input.behind || []) {
    if (!b?.src || !Number.isFinite(b.t)) continue;
    const k = Math.max(0, shots.findIndex((c, i) => b.t >= c && b.t < shots[i + 1]));
    const as = b.as === 'card' ? 'card' : b.as === 'cover' ? 'cover' : 'full', want1 = b.t1 ?? b.t + (b.dur ?? 3.5);
    // a cover insert (the whole picture, an ordinary cutaway) that is asked to start or end within a few frames of a cut
    // joins that cut exactly, with no dissolve: a sliver of the speaker between two inserts reads as a mistake
    const span = as === 'cover' && !!b.span, fade = as === 'cover' && Number.isFinite(b.fade) ? Math.max(0, b.fade) : 0.25;
    const next = span ? shots.find(c => c > b.t + 0.3 && c >= want1 - 0.2) ?? dur : shots[k + 1];   // the cut it may end on: with span, the one nearest to where it was asked to end
    const snapIn = as === 'cover' && b.t - shots[k] <= SLIVER && (shots[k] > 0 || (span && !fade)), snapOut = as === 'cover' && next - want1 <= 0.4 && next <= dur;
    const onFrame = x => (as === 'cover' ? Math.round(x * (input.fps ?? 30)) / (input.fps ?? 30) : x);   // a cutaway starts and ends on a frame, so what changes with it can change in the same one
    const t0 = +(snapIn ? shots[k] : onFrame(Math.max(b.t, shots[k] + 0.08, 0.1))).toFixed(3), t1 = +(snapOut ? next : onFrame(Math.min(want1, next - 0.3, dur - 0.3))).toFixed(3);
    if (t1 - t0 < (as === 'cover' ? 0.1 : 0.8)) { (log.behindSkipped ??= []).push({ t: b.t, why: 'short' }); continue; }   // a cover insert may be a few frames (it can patch a stray shot); behind the person nothing under 0.8 s reads
    const head = headAt(t0 + 0.2) ?? DEF_HEAD, g = `b${drops.length}`;
    const d = { g, as, t0, t1, src: b.src, n: b.n ?? 1, fps: b.fps ?? input.fps ?? 30, ...(b.file ? { file: b.file } : {}), ...(b.win && as !== 'card' ? { win: b.win } : {}), ...(Number.isFinite(b.push) ? { push: b.push } : {}), ...(as === 'cover' && b.ink ? { ink: b.ink } : {}), ...(as === 'cover' && b.lum ? { lum: b.lum } : {}), ...(as === 'cover' && b.quiet ? { quiet: true } : {}),
      ...(as === 'cover' ? { inDur: snapIn ? 0 : fade, outDur: snapOut ? 0 : fade, ...(t1 - t0 < 1.2 && !Number.isFinite(b.push) ? { push: 0 } : {}) } : {}) };
    if (as === 'card') {
      // behind the head, a little to the side the head is not on, its lower third hidden by the head and shoulder
      const ar = b.ar ?? 0.5625, w = ar < 1 ? 0.42 : 0.66, h = (w * W) / ar / H;
      d.box = { x: +clamp(head.x < 0.47 ? head.x + 0.2 : head.x > 0.53 ? head.x - 0.2 : 0.5, w / 2 + 0.04, 1 - w / 2 - 0.04).toFixed(3), y: +Math.max(h / 2 + 0.05, head.top + 0.02 - h * 0.18).toFixed(3), w, h: +h.toFixed(4) };
    }
    // nothing is cut out for a cover insert, so there is nothing to measure, and the headline may stay over it
    const hold = as === 'cover' ? { state: 'ok', why: [] } : holds(input.bg, t0, 'scene', BG_LIMITS.scene);
    drops.push(d);
    if (as !== 'cover') Z.take(['top', 'head'], t0 - 0.25, t1 + 0.3);
    (log.behind ??= []).push({ t: t0, t1, g, as, file: b.file ?? b.src, state: hold.state, why: hold.why });
  }

  // 0a. motion scenes (lib/stages.mjs, docs/scenes.md): the speaker goes down into a card and what is said is drawn above. A scene
  // has the frame to itself, like a whole-frame look; only the captions run on, on the speaker's chest
  const stages = stagesOf([...(input.scenes || []), ...(S.scenes || [])], { shots, headAt, fps: input.fps ?? 30, end: dur - (S.ending?.loop ? 1.9 : S.ending?.logo ? 1.6 : 0.3), taken: drops, tone: S.sceneTone });
  for (const d of stages.list) { d.g = `s${drops.length}`; drops.push(d); Z.take(ALL_ZONES, d.t0 - 0.12, d.t1 + 0.1); (log.scenes ??= []).push({ t: d.t0, t1: d.t1, kind: d.scene.kind, head: d.scene.head ?? '', at: revealsOf(d.scene) }); }
  if (stages.skipped.length) log.scenesSkipped = stages.skipped;

  // two cutaways with a sliver of the speaker between them, or one laid over the end of another: the first runs up to the second
  const covers = drops.filter(d => d.as === 'cover' && !d.scene).sort((a, b) => a.t0 - b.t0);
  covers.forEach((d, i) => { const nx = covers[i + 1]; if (nx && nx.t0 - d.t0 > 0.1 && nx.t0 - d.t1 <= SLIVER && nx.t0 !== d.t1) { d.t1 = nx.t0; if (!nx.inDur) d.outDur = 0; } });

  // where the picture changes on screen: the cuts of the clip that no cutaway hides, and both ends of every cutaway
  const openCuts = cuts.filter(t => !covers.some(d => t > d.t0 + 0.02 && t < d.t1 - 0.02));
  const changes = [...openCuts, ...covers.flatMap(d => [d.t0, d.t1])].sort((a, b) => a - b);

  // 0b. the label warning of a food supplement, inside the clip (settings.warning or the direction sheet): a clip that ends by
  // going round has no end card to carry it. At least 5 s, letters at least 1/25 of the picture's height with their marks
  // (WARN_PX on screen, whatever type.scale says). It has the frame to itself, only the captions run on under it, and it
  // wants a picture without a face: a product shot (style.warning.face says when it lands on somebody).
  const w0 = input.warning ?? S.warning; let capAway = null;
  if (w0) {
    const w = w0 === true ? {} : w0, secs = Math.max(5, w.secs ?? 5), size = +(WARN_PX / (S.type?.scale ?? 1)).toFixed(2), lines6 = w.lines?.length ? w.lines : WARN_LINES;
    const last = dur - secs - (S.ending?.loop ? 1.7 : S.ending?.logo ? 1.3 : 0.3), t0 = +clamp(w.t ?? last, 0, Math.max(0, last)).toFixed(3), t1 = +(t0 + secs).toFixed(3);
    const pitch = (WARN_PX * 1.03) / H, tall = (pitch * (lines6.length - 1)) / 2, half = (WARN_PX * 0.5) / H;
    // it and the captions keep clear of each other (23 ธ.ค. 2569): close together, in the same ink and the same middle, they read on
    // as one sentence ("1 กล่องไม่ได้หมายความว่า / เด็กและสตรีมีครรภ์ไม่ควรรับประทาน"). Captions low: the block stays well above them.
    // Captions above the head: while it is on screen they stand low instead
    const lowY = capTop ? +Math.min(0.755, SAFE - capHalf).toFixed(4) : capY, free = 0.06, y0 = Math.min(w.y ?? 0.4, S.captions.on ? lowY - capHalf - free - half - tall : 1) - tall;
    capAway = capTop && y0 - half - (capY + capHalf) < free ? { t0, t1, y: lowY } : null;
    lines6.forEach((text, k) => items.push({ type: 'text', g: 'warn', text, x: w.x ?? 0.5, y: +(y0 + pitch * k).toFixed(4), size, weight: 500, color: 'ink', tracking: 0, anim: 'soft', inDur: 0.3, out: 'fade', shadow: '0 2px 5px rgba(0,0,0,.5), 0 4px 22px rgba(0,0,0,.5)', t0, t1 }));
    Z.take(ALL_ZONES, t0 - 0.3, t1 + 0.3);
    log.warning = { t: t0, t1, px: WARN_PX, lines: lines6.length, ...(capAway ? { capY: capAway.y } : {}) };
  }

  // 1. what is said → moments
  const kw = lib.keywords;
  const { lines, moments } = findMoments(input.lines || [], kw, { brand: S.brand, topics: !!S.hero.topics });

  // 2. title (start only). A headline written for the opening is the title of this clip: the usual title stays away
  const opening = [...(input.headlines || []), ...(S.headlines || [])].filter(h => h?.big && Number.isFinite(h.t)).sort((a, b) => a.t - b.t)[0];
  const opens = !!opening && opening.t < Math.min(S.title.secs ?? 3, dur * 0.4);
  const stage0 = Math.min(...stages.list.map(d => d.t0 - 0.35), Infinity), titleRoom = Math.min(S.title.secs ?? 3, dur * 0.4, stage0);   // the title is gone before the first scene; under 1.2 s it cannot be read
  const titleEnd = S.title.on && input.title?.key && !opens && titleRoom >= 1.2 ? titleRoom : 0;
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
  // (nor does it come in beside a headline written for the opening: one thing at a time)
  const cardEnd = log.title === 'title-card' ? titleEnd + 0.15 : 0, tagFrom = cardEnd || (opens ? +(opening.t1 ?? opening.t + 3).toFixed(3) + 0.35 : 0);
  const tags = tagsOf(tagFrom ? { ...input, nameTags: (input.nameTags?.length ? input.nameTags : input.nameTag ? [input.nameTag] : []).map(t => ((t.t0 ?? 0) < tagFrom ? { ...t, t0: tagFrom } : t)) } : input, dur);
  for (const nt of tags) for (const d of stages.list) if (nt.t0 < d.t1 + 0.1 && nt.t1 > d.t0 - 0.35) { if (d.t0 - 0.35 - nt.t0 >= 1.6) nt.t1 = +(d.t0 - 0.35).toFixed(3); else { const long = nt.t1 - nt.t0; nt.t0 = +(d.t1 + 0.15).toFixed(3); nt.t1 = +Math.min(dur, nt.t0 + long).toFixed(3); } }   // a tag never stands in a motion scene: it ends before it, or waits until the speaker is back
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

  // 3d. loop ending (ending.loop): the clip ends the way it began. Over the last loopSecs the first frame melts in
  // (plan.loop, drawn by the engine), the title comes back just before, and at second 0 the title is already there,
  // so the join between the end and the next play cannot be seen. The question the title asks is on screen as the
  // clip starts answering it again. No logo card with it.
  let loopAt = null, topEnd = null, loopBack = null;
  if (S.ending?.loop && endAt == null && dur > 6) {
    // the picture may end a few frames before the job's duration (a base clip whose sound runs longer): the join is
    // where the last FRAME is, so everything here counts back from input.pictureEnd when the renderer gives it
    const end = Math.min(dur, input.pictureEnd ?? dur);
    // loopSecs 0: a straight cut back to the first shot (the last shot has the first one's framing: a jump cut like the others
    // in the clip, where a melt would show two faces at once). The title still comes back before it
    // (0.55 s: long enough to be all there on the last frame, short enough not to push out the caption of her last words)
    const xf = S.ending.loopSecs === 0 ? 0 : clamp(S.ending.loopSecs ?? 0.5, 0.2, 1.2), back = +(end - (xf ? Math.max(0.8, xf + 0.25) : 0.55)).toFixed(3);
    loopAt = xf ? +(end - xf).toFixed(3) : null;
    const titles = items.filter(it => it.g === 'title' && log.title !== 'title-card');
    if (titles.length) {
      for (const [k, it] of titles.entries()) {
        items.push({ ...it, g: 'loop', t0: +(back + 0.08 * k).toFixed(3), t1: +(dur + 0.5).toFixed(3), inDur: 0.3, out: undefined });
        it.t0 = 0; it.inDur = 0.001;   // there from the very first frame, as it is on the last one
      }
    }
    if (titles.length || opens) {
      topEnd = +(back - 0.15).toFixed(3); loopBack = back;
      Z.take(['top', 'head'], topEnd, dur + 1);
    }
    log.ending = 'loop';
  }

  // 4. big words: numbers count up when on; the rest picked by density
  const avoid = titleEnd ? [[0, Math.max(0, titleEnd - 0.6)]] : [];
  // headlines (22 ธ.ค. 2569): the big words written for this clip by the person who cuts it, [{t, t1?, big, small?, look?}].
  // With them on, the system adds no big word of its own (hero.fill = true brings those back in the gaps): a clip that
  // explains something reads better with six headlines that tell the story than with thirty words picked from the speech.
  // chapters [{t, n, of, name, small?}]: the parts of the clip ("ชิ้นที่ 1 จาก 3" / Protein HMB). A part opens with its own
  // headline unless one is written there, and its name is the small line of every headline in it that has none.
  const parts = [...(input.chapters || []), ...(S.chapters || [])].filter(c => c?.name && Number.isFinite(c.t)).sort((a, b) => a.t - b.t);
  const partAt = t => parts.filter(c => c.t <= t + 0.05).at(-1);
  const written = [...(input.headlines || []), ...(S.headlines || [])].filter(h => h?.big && Number.isFinite(h.t) && h.t < dur - 0.4).map(h => ({ ...h }));
  const tagOn = (S.chapter?.tag ?? true) && parts.some(c => c.n);   // the pill in the corner says which part this is
  for (const c of parts) if (!written.some(h => Math.abs(h.t - c.t) < 1.2)) written.push({ t: c.t, big: c.name, small: c.small ?? (c.n ? `${c.unit ?? 'ชิ้นที่'} ${c.n}${c.of ? ` จาก ${c.of}` : ''}` : undefined) });
  written.sort((a, b) => a.t - b.t);
  const nearest = (t, lo, hi) => changes.filter(x => x >= t - lo && x <= t + hi).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
  // a headline belongs to its picture: within a quarter of a second of a change it comes in with the new picture …
  for (const h of written) { const x = h.t > 0.05 ? nearest(h.t, 0.25, 0.25) : null; if (x != null) h.t = x; }
  for (const [k, h] of written.entries()) {
    const c = partAt(h.t), next = written[k + 1]?.t ?? Infinity;
    h.end = +Math.min(h.t1 ?? h.t + (S.hero.holdMax ?? 9), next - 0.42, dur).toFixed(3);   // 0.42: gone (blurred out) before the next one comes in
    // … and it is gone when the picture changes, instead of melting away over the next one
    const x = nearest(h.end, 0.3, 0.5);
    if (x != null && x - QUICK_OUT - h.t >= 0.6) { h.end = +(x - QUICK_OUT).toFixed(3); h.quick = true; }
    h.kicker = h.small ?? (c && c.name !== h.big && !(c.t1 && h.t > c.t1) ? (c.n ? `${c.n}${c.of ? `/${c.of}` : ''} · ${c.name}` : c.name) : null);
    h.own = h.small != null;
  }
  if (parts.length) log.chapters = parts.map(c => ({ t: c.t, n: c.n ?? null, of: c.of ?? null, name: c.name }));
  const forced = [...(input.force || []).map(f => ({ ...f, wordT: f.t, kinds: f.kinds || ['emphasis'], heroT1: f.t1 ?? f.t + 2, line: f.word })),
    ...written.map(h => ({ word: String(h.big), wordT: h.t, kinds: ['emphasis'], heroT1: h.end, line: String(h.big), kicker: h.kicker, own: h.own, look: h.look, at: h.at, quick: h.quick, written: true }))];
  // hero.countWords: with the counting numbers off, a number still goes big as a word ("70 คลิป" in the headline pair)
  let heroes = S.hero.on && (!written.length || S.hero.fill) ? pickHeroes(moments.filter(m => (S.numbers || !m.count || (S.hero.countWords && m.word)) && (S.only !== 'number' || m.count)), dur, S.density, R, { avoid }) : [];
  if (forced.length) heroes = [...heroes.filter(h => !forced.some(f => Math.abs(f.wordT - h.wordT) < 1 || (f.written && h.wordT > f.wordT - 1.2 && h.wordT < f.heroT1 + 0.4))), ...forced].sort((a, b) => a.wordT - b.wordT);
  let nHero = 0, nProd = 0;
  const placed = [];   // the big words that went in: { g, zones, t0, t1, hold, note }
  // hero.kickerTitle: a big word with nothing before it in its sentence takes the clip's own headline as its small line
  // (the way a show keeps its name over every chapter)
  const runner = (() => { const t = x => String(input.title?.[x] ?? '').replace(/\*/g, '').trim(); const ok = x => glyphs(x) >= 3 && glyphs(x) <= 22, r = [t('lead'), t('key')].filter(Boolean).join(' '); return ok(r) ? r : ok(t('lead')) ? t('lead') : ok(t('key')) ? t('key') : null; })();
  const covered = t => drops.some(d => d.as === 'cover' && t >= d.t0 + (d.inDur ?? 0) * 0.6 && t <= d.t1 - (d.outDur ?? 0) * 0.6);
  const topOver = (a, b) => {
    let top = 0.4;
    for (let t = a; t <= b + 1e-6; t += 0.1) {
      if (covered(t)) continue;
      const h = headAt(t), k = Math.max(0, shots.findIndex((c, i) => t >= c && t < shots[i + 1]));
      if (h?.known) top = Math.min(top, 0.5 - (0.5 - h.top) * (1 + 0.012 * clamp(t - shots[k], 0, 6)));
    }
    return top;
  };
  for (const [hi, m] of heroes.entries()) {
    const t0 = m.wordT, head = headAt(t0 + 0.1);
    let t1 = m.heroT1;
    if (topEnd != null && t0 < topEnd - 1) t1 = Math.min(t1, +(topEnd - 0.4).toFixed(3));   // gone before the title comes back for the loop
    // hero.hold 'shot': a look that asks for it (the headline pair) stays until the shot ends, the next big word comes, a
    // backdrop takes the top, or holdMax seconds have passed
    let tHold = null;
    if (m.written) {
      const nextDrop = Math.min(Infinity, ...drops.filter(d => d.as !== 'cover' && d.t0 > t0).map(d => d.t0 - 0.3));   // a cutaway may pass under it; a new background may not
      tHold = +Math.max(t0 + 0.8, Math.min(m.heroT1, nextDrop, endAt ?? Infinity, topEnd != null ? topEnd - 0.4 : Infinity, dur - 0.05)).toFixed(3);
      t1 = tHold;
    } else if (S.hero.hold === 'shot') {
      const k = Math.max(0, shots.findIndex((c, i) => t0 >= c && t0 < shots[i + 1]));
      const nextDrop = Math.min(Infinity, ...drops.filter(d => d.t0 > t0).map(d => d.t0 - 0.3));
      tHold = +Math.max(t1, Math.min(shots[k + 1] - 0.12, (heroes[hi + 1]?.wordT ?? Infinity) - 0.4, nextDrop, t0 + (S.hero.holdMax ?? 9), endAt ?? Infinity, topEnd != null ? topEnd - 0.4 : Infinity, dur - 0.25)).toFixed(3);
    }
    // where the head top is on screen once the camera's slow push-in is counted (it scales about the middle of the frame)
    const k0 = Math.max(0, shots.findIndex((c2, i) => t0 >= c2 && t0 < shots[i + 1])), topAt = t => { const top = (head ?? DEF_HEAD).top; return +(0.5 - (0.5 - top) * (1 + 0.012 * clamp(t - shots[k0], 0, 6))).toFixed(4); };
    const hk = !!head?.known;
    const energy = m.kinds.includes('hook') ? 3 : m.kinds.includes('ending') ? 1 : 2;
    // … the highest head it ever meets on its way (a shot with nobody in it, or a cutaway over the person, leaves the top free)
    const topAll = m.written ? topOver(t0, tHold) : null;
    const c = { word: m.word, t0, t1, tHold, ...(m.written ? { written: true, at: m.at, safeTop: S.safe?.top ?? 0.1, floor: FLOOR } : {}), topNow: topAt(t0), topMax: topAll != null ? +topAll.toFixed(4) : topAt(tHold ?? t1), head: topAll != null ? { ...(head ?? DEF_HEAD), top: topAll } : head ?? DEF_HEAD, R, S, W, H, outFx: outFx(), kicker: S.hero.kicker ? (m.kicker ?? (S.hero.kickerTitle && runner && runner !== m.word && !m.word.includes(runner) ? runner : null)) : null, count: m.count, products: [], light, neg: m.neg, negObj: m.negObj };
    let got = null, look = null, busy = false;
    const tried = [], tail = m.quick ? QUICK_OUT - 0.06 : 0.35;   // how long its place stays taken after it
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
      // a held look that cannot have the whole stretch takes what is free (down to the word's own time)
      if (got?.t1 && got.t1 > t1 && !Z.ok(got.zones, t0 - 0.05, got.t1 + 0.35) && Z.ok(got.zones, t0 - 0.05, t1 + 0.35)) { for (const it of got.items) if (it.t1 === got.t1) it.t1 = t1; got.t1 = t1; }
      if (got && !Z.ok(got.zones, t0 - 0.05, (got.t1 ?? t1) + tail)) { busy = true; tried.push(look.id); choose.release(look.id); got = null; if (m.look) break; }
    }
    if (!got) { if (m.written) (log.noRoom ??= []).push({ t: +t0.toFixed(2), word: m.word, why: busy ? 'busy' : 'head' }); continue; }   // somebody wrote this one: say so
    if (got.t1) t1 = got.t1;
    // a low headline has the pill of its part on screen above it: the same words are not said twice
    if (tagOn && m.written && !m.own && got.low && got.items.length > 1) got.items.shift();
    if (m.quick) for (const it of got.items) it.outDur = QUICK_OUT;
    if (S.roles) paintRoles(got.items, m.kinds, look.id);
    Z.take(got.zones, t0 - 0.05, t1 + tail);
    const g = `h${nHero++}`;
    items.push(...got.items.map(it => ({ ...it, g })));
    const note = { t: +t0.toFixed(2), t1: +t1.toFixed(2), word: m.word, look: look.id, g, kind: m.count && look.cat === 'number' ? 'number' : 'hero', side: c.side,
      ...(m.count ? { count: m.count } : {}), ...(m.neg ? { neg: m.neg, negObj: m.negObj } : {}), ...(m.kicker ? { kicker: m.kicker } : {}), ...(m.written ? { written: true } : {}) };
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
    placed.push({ g, zones: got.zones, t0, t1, hold: !!got.t1, note });
  }
  // hero.hold: the next big word on the list may not have found a place. A held look runs on to the next one that DID
  // go in (or the end of its shot), as long as its part of the frame is free.
  if (S.hero.hold === 'shot') for (const p of placed.filter(x => x.hold && !x.note.written)) {
    const k = Math.max(0, shots.findIndex((c, i) => p.t0 >= c && p.t0 < shots[i + 1]));
    const nextIn = Math.min(Infinity, ...log.heroes.filter(h => h.t > p.t0 + 0.01).map(h => h.t - 0.4), ...drops.filter(d => d.t0 > p.t0).map(d => d.t0 - 0.3));
    const want = +Math.min(shots[k + 1] - 0.12, nextIn, p.t0 + (S.hero.holdMax ?? 9), endAt ?? Infinity, topEnd != null ? topEnd - 0.4 : Infinity, dur - 0.25).toFixed(3);
    if (want > p.t1 + 0.2 && Z.ok(p.zones, p.t1 + 0.36, want + 0.35)) {
      for (const it of items) if (it.g === p.g && it.t1 === p.t1) it.t1 = want;
      Z.take(p.zones, p.t1 + 0.36, want + 0.35); p.note.t1 = +want.toFixed(2); p.t1 = want;
    }
  }

  if (loopBack != null && opens) {
    const p = placed.find(x => x.note.written && x.t0 < 1);
    for (const [k, it] of (p ? items.filter(i => i.g === p.g) : []).entries()) {
      items.push({ ...it, g: 'loop', t0: +(loopBack + 0.08 * k).toFixed(3), t1: +(dur + 0.5).toFixed(3), inDur: 0.3, out: undefined });
      it.t0 = 0; it.inDur = 0.001;
    }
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

  // 6b. call-outs: words written beside the thing in the picture (labels, from the direction sheet)
  const notes = callOuts([...(input.labels || []), ...(S.labels || [])], { changes, end: topEnd ?? endAt ?? dur, W, H, scale: S.type?.scale ?? 1 });

  // 6c. the light on the one line or place of the picture that is being said (spots, from the direction sheet): under every text
  const lights = spotLights([...(input.spots || []), ...(S.spots || [])], { changes, end: topEnd ?? endAt ?? dur });
  items.unshift(...lights);
  if (lights.length) log.spots = lights.map(l => ({ t: l.t0, t1: l.t1, n: l.keys.length }));

  // … a name tag and the label warning fade out inside their own picture, not over the next one
  leaveInside(items.filter(it => it.type === 'nametag'), changes, 1.2);
  leaveInside(items.filter(it => it.g === 'warn'), changes, 5);
  if (log.warning) log.warning.t1 = items.find(it => it.g === 'warn').t1;

  // 6d. one pack for every day (days, from the direction sheet)
  const packs = dayPacks([...(input.days || []), ...(S.days || [])], { changes, end: topEnd ?? endAt ?? dur });
  items.push(...packs);
  if (packs.length) log.days = packs.map(p => ({ t: p.t0, t1: p.t1, n: p.n, sets: p.sets.length }));

  // 7. captions under everything
  if (S.captions.on && lines.length) {
    const want = S.captions.style;
    const look = want && want !== 'auto' ? lib.looks.find(l => l.id === want || l.id === 'cap-' + want) : choose('caption', { when: ['speech'] });
    log.captions = look?.id ?? 'cap-premium';
    // captions.reflow: the lines are laid out again phrase by phrase (lib/reflow.mjs); the engine then shows them as they are
    const laid = S.captions.reflow ? reflow(lines, { max: S.captions.maxChars ?? 20, cuts: shots.slice(1), views: covers.flatMap(d => [d.t0, d.t1]) }) : lines.map(l => ({ text: l.text, t0: l.t0, t1: l.t1, words: l.words.map(w => ({ w: w.w, t: w.t, k: !!w.k })) }));
    const capLines = linesAtChanges(laid, [...openCuts.map(t => ({ t, after: 0.3 })), ...covers.flatMap(d => [...(d.inDur ? [] : [d.t0]), ...(d.outDur ? [] : [d.t1])]).filter(t => !openCuts.includes(t)).map(t => ({ t, after: 0.15 }))]);
    // yield: the captions step aside while a big word is on screen (one layer of text at a time), and on the end card
    const mute = [...fxList.map(f => [f.t0, f.t1]), ...stages.list.filter(d => d.scene.kind === 'say').map(d => [d.t0 + 0.1, d.t1 - 0.15]), ...(S.captions.yield || capTop ? log.heroes.filter(h => h.kind === 'hero' || h.kind === 'number').flatMap(h => yieldTo(h, S.captions.reflow ? capLines : lines, !capTop && placed.some(p => p.note === h && p.hold))) : []), ...(capTop && titleEnd ? [[0, titleEnd + 0.2]] : []), ...(capTop && topEnd != null ? [[topEnd, dur + 1]] : []), ...notes.flatMap(l => yieldTo({ t: l.t, t1: l.t1, word: l.text }, S.captions.reflow ? capLines : lines, !(capTop && Math.abs(l.y - capY) < capHalf + (0.55 * (l.items[0].size ?? 62) * (S.type?.scale ?? 1)) / H))), ...covers.filter(d => d.quiet).map(d => [+(d.t0 - 0.02).toFixed(3), +(d.t1 - 0.02).toFixed(3)]), ...(endAt != null ? [[endAt, dur + 1]] : []), ...(cardEnd ? [[0, cardEnd]] : [])];
    if (S.captions.reflow) log.reflow = { from: lines.length, to: capLines.length };
    if (capTop) for (const l of capLines) if (stages.list.some(d => Math.min(l.t1, d.t1) - Math.max(l.t0, d.t0) > (l.t1 - l.t0) / 2)) l.y = Math.min(0.755, +(SAFE - capHalf).toFixed(4));   // captions above the head stand on the chest while the speaker is in the card
    if (capAway) for (const l of capLines) if (Math.min(l.t1, capAway.t1) - Math.max(l.t0, capAway.t0) > 0.08) l.y = capAway.y;
    items.push({ type: 'caption', g: 'cap', mute, ...(S.captions.keyFont ? { keyFont: S.captions.keyFont } : {}), style: log.captions.replace(/^cap-/, ''), x: 0.5, y: capY, size: S.captions.size ?? 50, maxChars: S.captions.reflow ? 99 : S.captions.maxChars ?? 18,
      lines: capLines });
  }

  TSC = +(S.type?.scale ?? 1);
  log.safeMoved = keepSafe(items, FLOOR, H, W);
  const seen = (input.heads || []).filter(h => !covered(h.t));   // a face under a cutaway is not on the picture
  // a written headline that runs on over a cut into a closer shot, where the face is in its place, leaves at that cut
  const theirs = p => items.filter(it => it.g === p.g);
  for (const p of placed.filter(x => x.note.written)) {
    const bs = theirs(p).map(it => boxOf(it, H, W)).filter(Boolean), first = seen.find(h => h.t >= p.t0 && h.t <= p.t1 + 0.1 && (h.faces || []).some(f => bs.some(b => hit(b, f))));
    const cut = first ? Math.max(...shots.filter(c => c <= first.t + 0.05)) : 0;
    if (!first || cut - p.t0 < 1.2) continue;
    p.t1 = +(cut - 0.1).toFixed(3); p.note.t1 = p.t1;
    for (const it of theirs(p)) it.t1 = Math.min(it.t1, p.t1);
    (log.noRoom ??= []).push({ t: p.note.t, t1: p.t1, word: p.note.word, why: 'cut' });
  }
  if (capTop) {
    const cap = items.find(it => it.type === 'caption'), on = t => !cap.mute.some(([a, b]) => t >= a && t < b);
    for (const l of cap?.lines ?? []) {
      const w = Math.min(0.94, estW(l.text, sz(cap, 54), W)), y = l.y ?? capY, box = [0.5 - w / 2, y - capHalf * 0.8, 0.5 + w / 2, y + capHalf * 0.8], h = seen.find(h => h.t >= l.t0 && h.t <= l.t1 && on(h.t) && (h.faces || []).some(f => hit(box, f)));
      if (h) (log.capFace ??= []).push({ t: +h.t.toFixed(2), text: l.text });
    }
  }
  const had = placed.filter(x => x.note.written && theirs(x).length);
  log.faces = keepFaces(items, seen, FLOOR, H, W);
  for (const p of had) if (!theirs(p).length) { (log.noRoom ??= []).push({ t: p.note.t, word: p.note.word, why: 'head' }); log.heroes = log.heroes.filter(h => h !== p.note); }
  if (log.warning) { const bs = items.filter(it => it.g === 'warn').map(it => boxOf(it, H, W)).filter(Boolean); log.warning.face = seen.some(h => h.t >= log.warning.t && h.t <= log.warning.t1 && (h.faces || []).some(f => bs.some(b => hit(b, f)))); }

  // 7a. the call-outs stand where they were put; one that runs off the frame, over a face or into another text is reported
  if (notes.length) {
    const others = items.filter(it => it.type !== 'caption' && !it.full && it.layer !== 'behind');
    for (const [k, l] of notes.entries()) {
      const b = l.items.map(it => boxOf(it, H, W)).reduce((p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]), on = (a0, a1) => a0 < l.t1 - 0.05 && a1 > l.t + 0.05;
      const clash = others.find(it => { const x = boxOf(it, H, W); return x && on(it.t0 ?? 0, it.t1 ?? (it.t0 ?? 0) + 3) && hit(x, b); }), twin = notes.slice(0, k).find(o => on(o.t, o.t1) && o.items.some(it => hit(boxOf(it, H, W), b)));
      const why = b[0] < 0.02 || b[2] > 0.985 || b[1] < 0.03 || b[3] > FLOOR + 0.01 ? 'frame' : seen.some(h => h.t >= l.t && h.t <= l.t1 && (h.faces || []).some(f => hit(b, f))) ? 'face' : clash || twin ? 'over' : null;
      (log.labels ??= []).push({ t: +l.t.toFixed(2), t1: +l.t1.toFixed(2), text: l.text, ...(why ? { why, ...(why === 'over' ? { with: String(twin?.text ?? clash.text ?? clash.name ?? clash.g ?? clash.type) } : {}) } : {}) });
    }
    items.push(...notes.flatMap(l => l.items));
  }

  // 7a. which part this is, small in the corner
  if (tagOn) log.tags = partTags(items, parts, { tag: S.chapter, end: topEnd ?? endAt ?? dur, seen, changes: [...new Set(changes)], away: [...stages.list.map(d => [d.t0, d.t1]), ...fxList.map(f => [f.t0, f.t1]), ...(log.warning ? [[log.warning.t, log.warning.t1]] : [])], colors: kw.products, H, W });

  // 7b. dark letters where the text stands on a bright cutaway
  const mixed = [];
  log.ink = setInk(items, covers, { on: (S.type?.ink ?? 'auto') !== 'light', capY, capHalf, H, W, dim: lights.map(l => [l.t0, l.t1]), mixed });
  for (const m of mixed) { const h = log.heroes.find(h => h.g === m.g && h.written); if (h) (log.mixed ??= []).push({ t: h.t, word: h.word, at: m.at }); }
  for (const d of drops) delete d.lum;   // told all it had to tell

  // 8. camera at every cut
  const [dark, deep, deep2] = brand.ink ?? ['#161a26', deepen(pal[1] ?? pal[0], 0.2), deepen(pal[1] ?? pal[0], 0.11)];
  const out = { width: W, height: H, fps: input.fps ?? 30, duration: dur, items, colors: { ink: '#ffffff', dark, deep, deep2, accent: pal[0], accent2: pal[1] ?? pal[0], box: S.roles?.box ?? pal[1] ?? pal[0], ask: S.roles?.ask ?? '#ffd23f', neg: S.roles?.neg ?? '#ff3b30' } };
  if (veil.length) out.veil = veil;
  if (drops.length) out.backdrops = drops;
  if (loopAt != null) out.loop = { t0: loopAt, xf: +(Math.min(dur, input.pictureEnd ?? dur) - loopAt).toFixed(3) };   // render.mjs gives it the first frame (src)
  if (S.cuts.on && cuts.length) {
    const only = Array.isArray(S.cuts.fx) && S.cuts.fx.length ? S.cuts.fx.map(x => (x.startsWith('cut-') ? x : 'cut-' + x)) : null;
    let prev = null;
    // cuts.at 'parts': the camera move marks a new part of the clip (a written headline or a chapter begins there); every
    // other cut is a plain one. A white mist every three seconds stops meaning anything (22 ธ.ค. 2569).
    // With more than eight headlines that would be every few seconds again: then only the numbered parts are marked ('chapters').
    const mode = S.cuts.at ?? (!written.length ? 'all' : parts.length && written.length > 8 ? 'chapters' : 'parts');
    const starts = mode === 'chapters' ? parts.map(h => h.t) : mode === 'parts' ? [...written, ...parts].map(h => h.t) : null;
    const marks = starts && new Set(starts.map(h => cuts.filter(c => c >= h - 1 && c <= h + 0.3).at(-1)));
    out.cuts = cuts.map(t => {
      const look = choose('cut', { when: ['cut'], named: only ?? [], exclude: prev && prev !== 'cut-none' && (!only || only.length > 1) ? [prev] : [], filter: only ? l => only.includes(l.id) : null }) ?? { id: 'cut-none' };
      prev = look.id;
      // two cuts within a second of each other are rhythm, not a change of scene: the mist would come twice in a row
      const k = cuts.indexOf(t), quick = look.id === 'cut-mist' && ((k > 0 && t - cuts[k - 1] < 1) || (k < cuts.length - 1 && cuts[k + 1] - t < 1));
      const under = drops.some(d => d.as === 'cover' && t > d.t0 - (d.scene ? 0.45 : -0.02) && t < d.t1 + (d.scene ? 0.15 : -0.02));   // a cut hidden under a cutaway: nothing changes on screen, so nothing may flash
      return { t, fx: quick || under || (marks && !marks.has(t)) ? 'none' : look.id.replace(/^cut-/, ''), dir: R.pick([-1, 1]) };
    });
    out.cuts = cutsSeen(out.cuts, [...drops.filter(d => d.as === 'cover' && !d.scene).map(d => [d.t0, d.t1]), ...(input.dk103?.inserts || []).filter(i => !/^behind/.test(i.fit ?? '')).map(i => [i.t0, i.t0 + i.dur])]);
    out.punchIn = S.cuts.punchIn === 'auto' ? R.chance({ punchy: 0.8, fun: 0.7, news: 0.5, premium: 0.35, calm: 0.2, minimal: 0.2 }[S.mood] ?? 0.5) : !!S.cuts.punchIn;
    out.cutStrength = S.cuts.strength ?? 1;
    log.cuts = out.cuts.map(c => c.fx);
  }

  // 9. sound
  if (fxList.length) { out.fx = fxList; out.calm = fxList.map(f => [f.t0, f.t1]); }
  out.sfxOpts = { on: !!S.sfx.on, volume: S.sfx.volume ?? 0, bridge: !!input.bridge, titleEnd: !!titleEnd, ...(written.length ? { written: true, parts: parts.map(c => c.t) } : {}) };
  if (S.sfx.on) out.sfx = buildSfx(out);

  out.grain = Math.min(0.05, S.finish.grain ?? 0);
  out.vignette = S.finish.vignette ?? 0;   // no dark edges by default (ทีม 14 ธ.ค. 2569: the shade lands where it should not)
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
  out.type = { scale: +(S.type?.scale ?? 1), medium: !!S.type?.medium, ...(S.type?.lift === false ? { lift: false } : {}) };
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
let TSC = 1;   // type.scale of the clip being designed (the engine draws every text size × this)
const sz = (it, d) => (it.size ?? d) * TSC;
const DOWN = {
  text: (it, H) => sz(it, 60) * (it.box ? 0.85 : 0.62) / H,
  count: (it, H) => sz(it, 60) * 0.62 / H,
  nametag: (it, H) => sz(it, 58) * 1.6 / H,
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

// No text over a face (ทีม 18 ธ.ค. 2569): every look in front of the person (behind-the-person looks and the speech
// captions are left alone) is boxed — its pieces together, as keepSafe moves them — over the seconds it is on screen,
// and checked against every face the head probe found in those seconds (engine facesOf: all people, not only the
// main one). A look that covers a face moves just below the faces, or just above them, whichever is the smaller move
// and still clears every face inside the frame and above the floor; when neither fits it is left out.
const UP = { text: (it, H) => sz(it, 60) * (it.box ? 0.85 : 0.62) / H, count: (it, H) => sz(it, 60) * 0.62 / H, nametag: () => 0, image: (it, H, W) => ((it.w ?? 0.25) * W * 0.62) / H, bar: () => 0 };
function boxOf(it, H, W) {
  if (!DOWN[it.type] || typeof it.y !== 'number' || typeof it.x !== 'number') return null;
  const w = it.type === 'image' ? (it.w ?? 0.25) : it.type === 'bar' ? (it.w ?? 0.5) : it.type === 'nametag' ? estW(it.name ?? '', sz(it, 58), W) + 0.08
    : Math.min(it.fitW ?? 0.94, estW(String(it.text ?? it.to ?? ''), sz(it, 60), W)) + (it.box ? 0.06 : 0.02);
  const x0 = it.anchor === 'left' ? it.x : it.anchor === 'right' ? it.x - w : it.x - w / 2;
  return [x0, it.y - UP[it.type](it, H, W), x0 + w, it.y + DOWN[it.type](it, H, W)];
}
const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// Call-outs (22 ธ.ค. 2569): a few words beside the thing the picture shows, put there by the person who cuts the clip:
// [{ t, t1?, text, n?, x?, y?, size?, anchor?, ink? }]. n = a number in the brand colour before the words ("1 โปรตีน"). A call-out
// belongs to its picture: said within a fifth of a second of a change it comes in with it, and unless told otherwise it
// leaves when the picture changes. Without y it goes under the one before it, so a list builds up line by line.
export function callOuts(labels, { changes = [], end = Infinity, W = 1080, H = 1920, scale = 1 } = {}) {
  const at = [...changes].sort((a, b) => a - b), out = [];
  const near = (t, lo, hi) => at.filter(x => x >= t - lo && x <= t + hi).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
  for (const [k, l] of labels.filter(l => l?.text && Number.isFinite(l.t) && l.t < end - 0.3).sort((a, b) => a.t - b.t).entries()) {
    const t0 = l.t <= 0.05 ? 0 : near(l.t, 0.12, 0.2) ?? l.t, soon = at.find(x => x > t0 + 0.4);
    const t1 = Math.min(end, l.t1 != null ? near(l.t1, 0.3, 0.4) ?? l.t1 : soon ?? end), hard = at.some(x => Math.abs(x - t1) < 0.02), first = at.some(x => Math.abs(x - t0) < 0.02);
    if (t1 - t0 < 0.4) continue;
    const size = l.size ?? 62, up = out.at(-1), y = l.y ?? (up && up.t1 > t0 + 0.05 ? +(up.y + (1.42 * size * scale) / H).toFixed(4) : 0.24), x = l.x ?? (up && l.y == null && up.t1 > t0 + 0.05 ? up.x : 0.08);
    const anchor = l.anchor ?? (x > 0.6 ? 'right' : x >= 0.4 ? 'center' : 'left'), px = size * scale, num = l.n != null ? String(l.n) : '', wn = num ? estW(num, px, W) + (0.42 * px) / W : 0, wide = wn + estW(l.text, px, W);
    const left = anchor === 'right' ? x - wide : anchor === 'center' ? x - wide / 2 : x;
    const look = { type: 'text', g: `n${k}`, y, size, weight: 600, anchor: 'left', tracking: 0, anim: 'soft', shadow: '0 2px 14px rgba(0,0,0,.45)', t0: +t0.toFixed(3), t1: +t1.toFixed(3), inDur: first && t0 > 0 ? 0.2 : t0 === 0 ? 0.001 : 0.26, outDur: hard ? 0.01 : 0.2, out: hard ? 'cut' : 'fade', ...(l.ink === 'dark' ? { ink: 'dark' } : {}) };
    out.push({ t: t0, t1, x, y, text: String(l.text), items: [...(num ? [{ ...look, text: num, x: +left.toFixed(4), weight: 700, color: 'accent2' }] : []), { ...look, text: String(l.text), x: +(left + wn).toFixed(4), color: 'ink' }] });
  }
  return out;
}

// An item whose fade would still be running when the picture changes is gone just before the change instead; when that leaves it less
// than `least` seconds it goes with the picture, at once. Items that leave long before the change, or live on past it, stay as they are.
export function leaveInside(items, changes, least = 0.6) {
  for (const it of items) {
    if (it.t1 == null || it.out === 'cut') continue;
    const o = it.outDur ?? (it.out === 'blur' ? 0.4 : 0.22), x = changes.find(c => c > it.t1 - 0.05 && c < it.t1 + o - 0.01);
    if (x == null) continue;
    if (x - o - it.t0 >= least) it.t1 = +(x - o).toFixed(3); else if (x - it.t0 >= least) Object.assign(it, { t1: +x.toFixed(3), outDur: 0.01, out: 'cut' });
  }
  return items;
}

// The slow push-in begins again at every cut. At a cut that a cutaway hides nobody sees a new shot, only a cutaway that jumps back by
// up to 7 % in one frame (ทีม 23 ธ.ค. 2569: "เฟรมกระตุก เจอบ่อยในหลายคลิป"). So that cut counts from where the cutaway ends.
export function cutsSeen(cuts, over) {
  return cuts.map(c => { const o = over.find(([a, b]) => c.t > a + 0.02 && c.t < b - 0.02); return o ? { ...c, t: +o[1].toFixed(3), fx: 'none' } : c; }).sort((a, b) => a.t - b.t);
}

// A light on one line of a label, one number of an app screen (22 ธ.ค. 2569): the rest of the picture goes dim, so the eye is
// where the voice is: [{ t, t1?, x, y, w, h, dim? }], x y = the middle of the lit box, all parts of the frame (0–1). The next light
// on the same picture does not switch on beside the first one: the light glides over to it. It leaves with the picture.
export function spotLights(spots, { changes = [], end = Infinity } = {}) {
  const at = [...changes].sort((a, b) => a - b), out = [];
  for (const s of spots.filter(s => Number.isFinite(s?.t) && s.w > 0 && s.h > 0 && s.t < end - 0.3).sort((a, b) => a.t - b.t)) {
    const cut = at.find(x => x > s.t + 0.25) ?? Infinity, t1 = +Math.min(end, cut, s.t1 != null && cut - s.t1 > 0.3 ? s.t1 : Infinity).toFixed(3), key = { t: +s.t.toFixed(3), x: s.x ?? 0.5, y: s.y ?? 0.5, w: s.w, h: s.h }, up = out.at(-1), how = { t1, outDur: t1 === cut ? 0.01 : 0.2, out: t1 === cut ? 'cut' : 'fade' };
    if (up && s.t - up.t1 < 0.5 && !at.some(x => x > up.keys.at(-1).t + 0.1 && x <= s.t + 0.05)) { up.keys.push(key); Object.assign(up, how); continue; }
    // said just as its picture comes in: the light is on from the picture's first frame. With a fade the picture stood there bright
    // for two or three frames and then went dark, a flash (23 ธ.ค. 2569)
    const born = at.filter(x => x >= s.t - 0.4 && x <= s.t + 0.06).at(-1);
    if (born != null) key.t = +born.toFixed(3);
    out.push({ type: 'spot', g: `light${out.length}`, keys: [key], t0: key.t, inDur: born != null ? 0 : 0.22, dim: clamp(s.dim ?? 0.66, 0.2, 0.9), ...how });
  }
  return out;
}

// One small pack for every day of the box (22 ธ.ค. 2569: "14 วันไม่มี G.U.S.+ อีก 14 วันมี" was said in four seconds and nobody
// could picture it): [{ t, t1?, n?, cols?, x?, y?, w?, sets: [{ t, from?, every?, stick? }] }]. A set is every `every`-th pack starting
// at number `from`; its packs come in one after another when it is said, stick = a stick in the brand colour comes out of each.
// Places whose set has not been said yet are thin outlines, so the eye sees how many are still to come. It leaves with its picture.
export function dayPacks(days, { changes = [], end = Infinity } = {}) {
  const at = [...changes].sort((a, b) => a - b), near = (t, lo, hi) => at.filter(x => x >= t - lo && x <= t + hi).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
  return days.filter(d => Number.isFinite(d?.t) && d.sets?.length && d.t < end - 0.8).map((d, k) => {
    const t0 = near(d.t, 0.15, 0.2) ?? d.t, cut = at.find(x => x > t0 + 0.8) ?? Infinity, t1 = +Math.min(end, cut, d.t1 != null && cut - d.t1 > 0.4 ? d.t1 : Infinity).toFixed(3), hard = t1 === +cut.toFixed(3);
    return { type: 'days', g: `days${k}`, n: clamp(Math.round(d.n ?? 28), 1, 60), cols: clamp(Math.round(d.cols ?? 7), 1, 14), x: d.x ?? 0.5, y: d.y ?? 0.42, w: clamp(d.w ?? 0.84, 0.2, 0.96),
      sets: d.sets.map(s => ({ t: +Math.max(t0, s.t ?? t0).toFixed(3), from: Math.max(1, Math.round(s.from ?? 1)), every: Math.max(1, Math.round(s.every ?? 1)), stick: !!s.stick })), t0: +t0.toFixed(3), t1, inDur: 0.01, outDur: hard ? 0.01 : 0.2, out: hard ? 'cut' : 'fade' };
  });
}

// Where in the clip the viewer is (22 ธ.ค. 2569): "2/3 Core Duo", a small pill in the upper left corner for a clip told in numbered
// parts (chapters with n). Someone who scrolls into the middle knows at once what is being shown and how much is left. It stays
// through its part and steps aside while a headline is in its place, during the label warning and a whole-frame scene, and in a
// shot where a face is there. Where the picture changes it comes and goes with the picture, never by itself in mid-shot.
export function partTags(items, parts, { tag, end, seen = [], changes = [], away = [], colors = [], H = 1920, W = 1080 }) {
  const size = tag?.size ?? 32, x = tag?.x ?? 0.05, y = tag?.y ?? 0.138, made = [], at = [...changes].sort((a, b) => a - b);
  // the probe's box is the whole head with its hair: the pill may touch the hair at the side, never the face itself
  const core = f => { const w = f[2] - f[0], h = f[3] - f[1]; return [f[0] + 0.22 * w, f[1] + 0.14 * h, f[2] - 0.22 * w, f[3]]; };
  for (const [k, c] of parts.entries()) {
    if (!c.n) continue;
    const text = `${c.n}${c.of ? `/${c.of}` : ''} ${c.name}`, px = sz({ size }, 36), w = estW(text, px, W) + (2.44 * px) / W, half = (0.95 * px) / H, box = [x, y - half, x + w, y + half];
    const from = c.t, to = Math.min(c.t1 ?? Infinity, parts[k + 1]?.t ?? Infinity, end) - 0.02;
    const near = [box[0] - 0.02, box[1] - 0.012, box[2] + 0.02, box[3] + 0.012], off = away.map(([a, b]) => [a - 0.1, b + 0.1]);
    for (const it of items) if (it.type !== 'caption' && it.g !== 'loop' && it.layer !== 'behind') { const b = boxOf(it, H, W); if (b && hit(b, near)) off.push([(it.t0 ?? 0) - 0.12, (it.t1 ?? (it.t0 ?? 0) + 3) + 0.05]); }
    // a shot in which any face comes into its place: not in that shot at all
    const edges = [from, ...at.filter(t => t > from + 0.05 && t < to - 0.05), to];
    for (let i = 0; i < edges.length - 1; i++) if (seen.some(h => h.t >= edges[i] - 0.05 && h.t < edges[i + 1] + 0.05 && (h.faces || []).some(f => hit(core(f), box)))) off.push([edges[i], edges[i + 1]]);
    let free = [[from, to]];
    for (const [a, b] of off) free = free.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(([m, n]) => n - m > 0.05)));
    for (let [a, b] of free) {
      // free again just before the picture changes, or for a moment after it: it would blink in the old picture. It waits for the new one
      const next = at.find(v => v > a + 0.16 && v < a + 0.75), last = at.filter(v => v < b - 0.16 && v > b - 0.6).at(-1);
      if (next != null && !at.some(v => Math.abs(v - a) < 0.16)) a = next;
      if (last != null && !at.some(v => Math.abs(v - b) < 0.16)) b = last;
      if (b - a < 1.2) continue;
      const hard = t => at.some(v => Math.abs(v - t) < 0.16), t0 = hard(a) ? at.reduce((m, v) => (Math.abs(v - a) < Math.abs(m - a) ? v : m)) : a, t1 = hard(b) ? at.reduce((m, v) => (Math.abs(v - b) < Math.abs(m - b) ? v : m)) : b;
      const own = colors.find(p => p.color && (p.names || []).some(n => n.length > 2 && String(c.name).toLowerCase().includes(n.toLowerCase())))?.color;
      items.push({ type: 'chip', g: 'part', text, x, y, size, anchor: 'left', dot: c.color ?? own ?? 'accent2', t0: +t0.toFixed(3), t1: +t1.toFixed(3), inDur: hard(a) ? 0.01 : 0.28, outDur: hard(b) ? 0.01 : 0.2, out: hard(b) ? 'cut' : 'fade' });
      made.push({ t: +t0.toFixed(2), t1: +t1.toFixed(2), text });
    }
  }
  return made;
}

// Dark letters on a bright picture (22 ธ.ค. 2569). White text with a dark edge is right over a person in a room; over a product
// shot on white or pale blue it looks dirty, and a product film sets its words there in the brand's own dark ink. A
// cutaway comes with a small map of how bright it stays (b.lum, measured by render.mjs on its own frames: INK_W × INK_H cells,
// one digit 0–9 each, taken at the cell's darkest moment). Text that lives on cutaways the whole time and stands on
// bright cells is set dark (it.ink, ln.ink = 'dark'); the captions of one cutaway are all one colour, and so are the two lines
// of a headline. b.ink = 'dark' | 'light' decides by hand, settings type.ink = 'light' keeps every text white.
export const INK_W = 18, INK_H = 32;
export function inkOn(box, lum) {   // box = [x0, y0, x1, y1], 0–1
  let n = 0, bright = 0, dark = 0;
  for (let r = 0; r < INK_H; r++) for (let c = 0; c < INK_W; c++) {
    const x = (c + 0.5) / INK_W, y = (r + 0.5) / INK_H;
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
    const v = Number(lum[r * INK_W + c]); n++; if (v >= 6) bright++; if (v <= 3) dark++;
  }
  return n > 0 && bright / n >= 0.8 && dark / n <= 0.06 ? 'dark' : 'light';
}
export function setInk(items, covers, { on = true, capY = 0.755, capHalf = 0.03, H = 1920, W = 1080, dim = [], mixed = null } = {}) {
  const set = [];
  if (!on || !covers.some(d => d.lum || d.ink)) return set;
  // the cutaways a text lives on, or null when the speaker shows for part of its life
  const under = (a, b) => { if (dim.some(([x, y]) => x < b - 0.1 && y > a + 0.1)) return null; const cs = covers.filter(d => d.t0 < b - 0.05 && d.t1 > a + 0.05).sort((x, y) => x.t0 - y.t0); let t = a + 0.05; for (const d of cs) { if (d.t0 > t + 0.05) return null; t = Math.max(t, d.t1); } return cs.length && t >= b - 0.05 ? cs : null; };
  const says = (box, cs) => cs.every(d => (d.ink === 'dark' || d.ink === 'light' ? d.ink : d.lum ? inkOn(box, d.lum) : 'light') === 'dark');
  const groups = new Map();
  items.forEach((it, i) => { if ((it.type !== 'text' && it.type !== 'count') || it.layer === 'behind' || it.box || it.glow || it.stroke || !boxOf(it, H, W)) return; const k = it.g ?? `#${i}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(it); });
  for (const [k, g] of groups) {
    // the headline that comes back for the loop stands on the first picture again
    const t0 = k === 'loop' ? 0 : Math.min(...g.map(it => it.t0 ?? 0)), t1 = k === 'loop' ? 0.5 : Math.max(...g.map(it => it.t1 ?? (it.t0 ?? 0) + 3)), cs = under(t0, t1);
    // on a dark picture for one part of its life and on a bright one for another: one of the two is hard to read whatever its colour
    if (!cs && k !== 'loop' && !dim.some(([x, y]) => x < t1 && y > t0)) { const on = covers.find(d => Math.min(d.t1, t1) - Math.max(d.t0, t0) > 0.4 && g.every(it => says(boxOf(it, H, W), [d]))); if (on) mixed?.push({ t: +t0.toFixed(2), g: k, at: +Math.max(on.t0, t0).toFixed(2) }); }
    if (!cs || !g.every(it => says(boxOf(it, H, W), cs))) continue;
    g.forEach(it => { it.ink = 'dark'; }); set.push({ t: +t0.toFixed(2), g: k });
  }
  for (const cap of items.filter(it => it.type === 'caption')) for (const y of new Set(cap.lines.map(l => l.y ?? capY))) {   // the lines that stand away from the label warning have a picture of their own under them
    const own = cap.lines.filter(l => (l.y ?? capY) === y);
    const widest = d => Math.max(0.2, ...own.filter(l => l.t0 >= d.t0 - 0.05 && l.t0 < d.t1 - 0.05).map(l => Math.min(0.94, estW(l.text, sz(cap, 54), W))));
    const dark = new Set(covers.filter(d => { const w = widest(d); return says([0.5 - w / 2, y - capHalf, 0.5 + w / 2, y + capHalf], [d]); }));
    for (const l of own) { const cs = under(l.t0, l.t1); if (cs && cs.every(d => dark.has(d))) l.ink = 'dark'; }
    for (const d of dark) if (own.some(l => l.ink && l.t0 >= d.t0 - 0.05 && l.t0 < d.t1)) set.push({ t: d.t0, g: 'cap' });
  }
  return set.sort((a, b) => a.t - b.t);
}
// a brand colour made deep enough to read on white: the same hue, darker, until its luminance is lum
export function deepen(hex, lum = 0.2) {
  let c = [1, 3, 5].map(i => parseInt(String(hex).slice(i, i + 2), 16) || 0);
  const L = v => { const [r, g, b] = v.map(x => { const u = x / 255; return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (let i = 0; i < 60 && L(c) > lum; i++) c = c.map(x => x * 0.96);
  return '#' + c.map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
}
export function keepFaces(items, heads, floor, H = 1920, W = 1080) {
  const res = { moved: 0, dropped: [] };
  if (!heads?.some(h => h.faces?.length)) return res;
  const groups = new Map();
  items.forEach((it, i) => { if (it.type === 'caption' || it.full || it.g === 'warn' || it.g === 'loop' || it.layer === 'behind' || !boxOf(it, H, W)) return; const k = it.g ?? `#${i}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(it); });   // the label warning is never moved or left out · the headline that comes back for the loop belongs to the first frame, which melts in under it
  const drop = new Set();
  for (const g of groups.values()) {
    const t0 = Math.min(...g.map(it => it.t0 ?? 0)), t1 = Math.max(...g.map(it => it.t1 ?? (it.t0 ?? 0) + 3));
    const faces = heads.filter(h => h.t >= t0 - 0.1 && h.t <= t1 + 0.1).flatMap(h => h.faces || []);
    if (!faces.length) continue;
    const bs = g.map(it => boxOf(it, H, W)), box = [Math.min(...bs.map(b => b[0])), Math.min(...bs.map(b => b[1])), Math.max(...bs.map(b => b[2])), Math.max(...bs.map(b => b[3]))];
    const over = faces.filter(f => hit(box, f));
    if (!over.length) continue;
    const clear = dy => { const b = [box[0], box[1] + dy, box[2], box[3] + dy]; return b[1] >= 0.055 && b[3] <= floor && !faces.some(f => hit(b, f)); };
    const down = Math.max(...over.map(f => f[3])) + 0.012 - box[1], up = Math.min(...over.map(f => f[1])) - 0.012 - box[3];
    const dy = [down, up].filter(clear).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
    if (dy === undefined) { g.forEach(it => drop.add(it)); res.dropped.push(String(g[0].text ?? g[0].name ?? g[0].g ?? g[0].type)); continue; }
    g.forEach(it => { it.y = +(it.y + dy).toFixed(4); });
    res.moved++;
  }
  for (let i = items.length - 1; i >= 0; i--) if (drop.has(items[i])) items.splice(i, 1);
  return res;
}

// When the captions step aside for a big word (captions.yield). A word that comes and goes takes its own time. One that is held
// (the headline pair, up to 9 s) would leave the speech without words for all that time, so there only the caption line
// that says the same thing gives way, and the next line is back under the headline (22 ธ.ค. 2569). A later line under the
// same headline gives way too when it says little else ("มีอะไรบ้าง" over "มีอะไรบ้างนะคะ"): nobody reads one thing twice.
// Returns the stretches without captions: [[t0, t1], …]
const plainText = s => String(s ?? '').replace(/[\s*·.,!?“”"'’‘]/g, '').toLowerCase();
// A caption belongs to its picture as well. Speech starts a few frames after a cut, so the old line used to hang over the
// new picture for those frames, and the two lines then melted into each other: a flicker at every cut (22 ธ.ค. 2569).
// Where the picture changes in one frame the text does too: the line that starts right after the change (up to `after`
// seconds, or a hair before it) comes in with the new picture, whole (cutIn), and the line before it is held to the
// change and is gone with the old picture (cutOut). A line that runs on over the change is left alone.
export function linesAtChanges(lines, edges) {
  const L = lines.map(l => ({ ...l }));
  for (const { t: x, after } of [...edges].sort((a, b) => a.t - b.t)) {
    if (!(x > 0.05)) continue;
    const i = L.findIndex(l => l.t0 >= x - 0.1 && l.t0 <= x + after && l.t1 > x + 0.2), prev = i >= 0 ? L[i - 1] : L.filter(l => l.t0 < x - 0.1).at(-1);
    if (i >= 0) { L[i].t0 = +x.toFixed(3); L[i].cutIn = true; }
    if (prev && prev.t0 < x - 0.2 && prev.t1 >= x - 0.35 && (prev.t1 <= x + 0.15 || i >= 0)) { prev.t1 = +x.toFixed(3); prev.cutOut = true; }
  }
  return L;
}

export function yieldTo(h, lines, held) {
  if (!held) return [[+(h.t - 0.05).toFixed(3), +(h.t1 + 0.25).toFixed(3)]];
  const w = plainText(h.word);
  return lines.filter(x => { const p = plainText(x.text); return w && p.includes(w) && x.t0 < h.t1 - 0.2 && x.t1 > h.t + 0.1 && ((h.t >= x.t0 - 0.4 && h.t < x.t1) || glyphs(w) >= 0.6 * glyphs(p)); })
    .map(l => [+(Math.min(l.t0, l.t0 < h.t ? h.t : l.t0) - 0.05).toFixed(3), +Math.min(l.t1, h.t1 + 0.25).toFixed(3)]);
}

// node helper: read the library from disk
export async function loadLibrary(dir) {
  const { readFile } = await import('node:fs/promises');
  const j = async f => JSON.parse(await readFile(`${dir}/${f}`, 'utf8'));
  return { looks: (await j('looks.json')).looks, presets: await j('presets.json'), keywords: await j('keywords.json'), settings: await j('settings.default.json') };
}
export { normalise };

// DK-108 Plus edits: small changes to a finished design, without designing the clip again.
// A design (plan) is made once from a seed. An edit never re-rolls it: it changes only the pieces it names, so
// everything else stays frame-for-frame the same and the renderer can redo just the seconds that changed.
// Isomorphic (no fs): the renderer, the command line and the web edit page all use this file.
//
// edits.json  (every key optional; a piece is named by its group id from the timeline, or by its time in seconds)
// {
//   "v": 1,
//   "drop":  ["h3", 12.9],                       remove a big word / number / product picture (its accents and sound go too)
//   "text":  { "h1": "คำใหม่" },                 change the words a piece shows (captions are DK-103's: change them there)
//   "look":  { "h2": "hero-sticker" },           give a piece another look from the library (same category)
//   "move":  { "h4": 17.2 },                     start a piece at another time
//   "add":   [{ "t": 20, "t1": 22.5, "word": "ครบ จบ", "look": "hero-center" }],
//   "cuts":  { "6.6": "cut-whip" },              camera move at a cut ("cut-none" = plain cut)
//   "captions": { "style": "cap-karaoke", "size": 54, "y": 0.86, "on": true },
//   "trim":  [0.4, 33.0],                        keep only this part of the clip
//   "set":   { "density": 0.4 },                 any setting (docs/settings.md): this one DOES redesign the whole clip
//   "notes": [{ "t": 12.9, "from": "tom", "text": "คำนี้ไม่เอา" }]     the review comments this edit answers (kept for the record)
// }
// From a chat message: a line `dk09-edit {...}` (the web edit page gives this line to copy).
import { RECIPES, rng, headsOf, cleanCuts, buildSfx, isLightColor, DEF_HEAD } from './stylist.mjs';

export function parseEditLine(text) {
  const m = /dk09-edit\s*=?\s*(\{.*\})/s.exec(text || '');
  if (!m) return null;
  let depth = 0, end = -1, str = false;
  const s = m[1];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (str) { if (ch === '\\') i++; else if (ch === '"') str = false; continue; }
    if (ch === '"') str = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) { end = i; break; }
  }
  return JSON.parse(s.slice(0, end + 1));
}
export const isEmpty = e => !e || !['drop', 'text', 'look', 'move', 'add', 'cuts', 'captions', 'trim', 'set'].some(k => e[k] != null && (Array.isArray(e[k]) ? e[k].length : typeof e[k] === 'object' ? Object.keys(e[k]).length : true));

const KIND = { hero: 'hero', number: 'number', product: 'product', fx: 'fx' };
const catOf = id => ({ 'hero-': 'hero', 'num-': 'number', 'prod-': 'product', 'title-': 'title', 'cap-': 'caption', 'tag-': 'nametag', 'cut-': 'cut', 'acc-': 'accent', 'fx-': 'fx', 'line-': 'line' }[Object.keys({ 'hero-': 1, 'num-': 1, 'prod-': 1, 'title-': 1, 'cap-': 1, 'tag-': 1, 'cut-': 1, 'acc-': 1, 'fx-': 1, 'line-': 1 }).find(p => id.startsWith(p))] ?? null);

// what is in the clip, as pins on a timeline (what the edit page draws, and what an AI reads before answering a review comment)
export function timelineOf(plan, lib) {
  const st = plan.style || {};
  const looksOf = cat => (lib?.looks || []).filter(l => l.cat === cat && !l.off).map(l => l.id);
  const pins = (st.heroes || []).map(h => ({ g: h.g, kind: h.kind ?? (h.look.startsWith('prod-') ? 'product' : h.look.startsWith('fx-') ? 'fx' : 'hero'), t: h.t, t1: h.t1 ?? null, word: h.word, look: h.look, ...(h.accent ? { accent: h.accent } : {}) }))
    .filter(p => p.g).sort((a, b) => a.t - b.t);
  const cap = plan.items.find(it => it.type === 'caption');
  return {
    v: 1, duration: plan.duration, fps: plan.fps, seed: st.seed, mood: st.mood, palette: st.palette, trim: plan.trim ?? null,
    title: st.title ? { g: 'title', look: st.title, t: 0, t1: plan.items.find(it => it.g === 'title')?.t1 ?? null } : null,
    nameTag: st.nameTag ? { g: 'tag', look: st.nameTag, t: plan.items.find(it => it.g === 'tag')?.t0 ?? null } : null,
    nameTags: plan.items.filter(it => it.type === 'nametag').map(it => ({ g: it.g, name: it.name, t: it.t0, t1: it.t1 })),
    captions: cap ? { g: 'cap', style: 'cap-' + cap.style, size: cap.size, y: cap.y } : null,
    pins, cuts: (plan.cuts || []).map(c => ({ t: c.t, fx: 'cut-' + c.fx })),
    lines: (cap?.lines || []).map(l => ({ t0: l.t0, t1: l.t1, text: l.text })),
    choices: { hero: looksOf('hero'), number: looksOf('number'), product: looksOf('product'), caption: looksOf('caption'), cut: looksOf('cut') },
  };
}

// a group id ("h3") or a time in seconds → the pin it means
function find(plan, key) {
  const hs = plan.style.heroes;
  if (typeof key === 'string' && isNaN(Number(key))) return hs.find(h => h.g === key) ?? null;
  const t = Number(key);
  return hs.filter(h => h.g && Math.abs(h.t - t) <= 0.6).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0] ?? null;
}
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// the items of one piece, from a look's recipe (the same recipes the designer uses)
function build(plan, job, lib, pin, lookId, n) {
  const look = lib.looks.find(l => l.id === lookId);
  if (!look || typeof RECIPES[lookId] !== 'function') return { error: `ไม่มีแบบ ${lookId}` };
  if (pin.kind && pin.kind !== 'fx' && KIND[pin.kind] && look.cat !== KIND[pin.kind] && !(pin.kind === 'number' && look.cat === 'hero') && !(pin.kind === 'hero' && look.cat === 'number' && pin.count))
    return { error: `${lookId} เป็นแบบของหมวด ${look.cat} ใช้กับ ${pin.g} (${pin.kind}) ไม่ได้` };
  const W = plan.width, H = plan.height, dur = plan.duration;
  const { headAt } = headsOf(job, cleanCuts(job, dur), dur);
  const head = headAt(pin.t + 0.1), R = rng(hashStr(`${plan.style.seed}|${pin.g}|${lookId}|${n}`));
  const side = pin.side ?? (head && head.x < 0.42 ? 'right' : head && head.x > 0.58 ? 'left' : R.pick(['left', 'right']));
  const c = { word: pin.word, t0: pin.t, t1: pin.t1 ?? pin.t + 2, head: head ?? DEF_HEAD, side, R, S: plan.settings, W, H, outFx: R.pick(['fade', 'up', 'blur', 'down']), kicker: null,
    count: pin.count, products: pin.products || [], light: name => isLightColor(name, plan.colors), neg: pin.neg, negObj: pin.negObj };
  if (look.needs?.includes('cutout') && !job.cutout) return { error: `${lookId} ต้องมีการตัดตัวคน (คลิปนี้ไม่มี)` };
  if (look.cat === 'number' && !pin.count) return { error: `${lookId} ใช้กับตัวเลขเท่านั้น` };
  if (look.cat === 'product' && !c.products.length) return { error: `${lookId} ใช้กับภาพสินค้าเท่านั้น` };
  const r = RECIPES[lookId](c);
  if (!r) return { error: `${lookId} ใช้กับ "${pin.word}" ตรงนี้ไม่ได้ (คำสั้นเกินไปสำหรับแบบหลังตัวคน หรือไม่มีที่วาง)` };
  return { items: r.items.map(it => ({ ...it, g: pin.g })) };
}

// plan + edits → a new plan (the old one is not touched). job = what the plan was designed from (heads, cuts, cutout).
export function applyEdits(plan0, edits, { lib, job }) {
  const plan = structuredClone(plan0), errors = [], done = [];
  if (isEmpty(edits)) return { plan, errors, done };
  const pin = key => { const p = find(plan, key); if (!p) errors.push(`ไม่พบชิ้นที่ ${key} (ดูรายการด้วย ./dk108plus edit … --timeline)`); return p; };
  const keep = fn => { plan.items = plan.items.filter(fn); };
  const r3 = v => +Number(v).toFixed(3);

  for (const key of edits.drop || []) {
    const p = pin(key); if (!p) continue;
    if (p.kind === 'fx' || p.g.startsWith('x')) { plan.fx = (plan.fx || []).filter(f => f.g !== p.g); plan.calm = (plan.fx || []).map(f => [f.t0, f.t1]); const cap = plan.items.find(it => it.type === 'caption'); if (cap) cap.mute = plan.calm; }
    keep(it => it.g !== p.g);
    plan.style.heroes = plan.style.heroes.filter(h => h !== p);
    done.push(`ลบ ${p.g} "${p.word}"`);
  }
  for (const [key, text] of Object.entries(edits.text || {})) {
    const p = pin(key); if (!p) continue;
    const t = String(text).trim();
    if (!t) { errors.push(`ข้อความของ ${p.g} ว่าง (ใช้ drop ถ้าจะลบ)`); continue; }
    let n = 0;
    for (const it of plan.items) {
      if (it.g !== p.g || it.acc) continue;
      if (it.type === 'text' && it.text === p.word) { it.text = t; n++; }
      else if (it.type === 'count') { Object.assign(it, { type: 'text', text: t, anim: it.anim ?? 'pop' }); delete it.to; delete it.from; delete it.countDur; delete it.suffix; n++; }
    }
    for (const it of plan.items) if (it.g === p.g && it.type === 'ring') it.text = (t + ' · ').repeat(t.length > 8 ? 2 : 3);
    if (!n) { errors.push(`${p.g} ไม่มีตัวหนังสือให้แก้ (${p.look})`); continue; }
    done.push(`${p.g}: "${p.word}" → "${t}"`); p.word = t; delete p.count;
  }
  let n = 0;
  for (const [key, lookId] of Object.entries(edits.look || {})) {
    const p = pin(key); if (!p) continue;
    const id = String(lookId), b = build(plan, job, lib, p, id, n++);
    if (b.error) { errors.push(b.error); continue; }
    keep(it => it.g !== p.g);
    plan.items.push(...b.items);
    done.push(`${p.g} "${p.word}": ${p.look} → ${id}`); p.look = id; delete p.accent;
  }
  for (const [key, to] of Object.entries(edits.move || {})) {
    const p = pin(key); if (!p) continue;
    const d = Number(to) - p.t;
    if (!Number.isFinite(d) || Number(to) < 0 || Number(to) > plan.duration - 0.3) { errors.push(`ย้าย ${p.g} ไป ${to} วิ ไม่ได้ (คลิปยาว ${plan.duration} วิ)`); continue; }
    for (const it of plan.items) if (it.g === p.g) { it.t0 = r3(it.t0 + d); if (it.t1 != null) it.t1 = r3(Math.min(plan.duration, it.t1 + d)); }
    done.push(`${p.g} "${p.word}": ${p.t} → ${r3(to)} วิ`); p.t = r3(to); if (p.t1 != null) p.t1 = r3(Math.min(plan.duration, p.t1 + d));
  }
  (edits.add || []).forEach((a, k) => {
    if (!a?.word || !Number.isFinite(Number(a.t))) { errors.push('add ต้องมี t และ word'); return; }
    const p = { g: `a${k}`, kind: 'hero', t: r3(a.t), t1: r3(Math.min(plan.duration, a.t1 ?? Number(a.t) + 2.2)), word: String(a.word), look: a.look ?? 'hero-center' };
    const m = /^(\d[\d,]*)\s*(\S.*)?$/.exec(p.word);
    if (catOf(p.look) === 'number' && m) p.count = { to: Number(m[1].replace(/,/g, '')), suffix: m[2] ?? '', t: p.t };
    const b = build(plan, job, lib, p, p.look, k);
    if (b.error) { errors.push(b.error); return; }
    keep(it => it.g !== p.g); plan.items.push(...b.items);
    plan.style.heroes = [...plan.style.heroes.filter(h => h.g !== p.g), p];
    done.push(`เพิ่ม "${p.word}" ที่ ${p.t} วิ (${p.look})`);
  });
  for (const [t, fx] of Object.entries(edits.cuts || {})) {
    const c = (plan.cuts || []).filter(x => Math.abs(x.t - Number(t)) <= 0.25).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
    const id = String(fx).startsWith('cut-') ? String(fx) : 'cut-' + fx;
    if (!c) { errors.push(`ไม่มีคัทที่ ${t} วิ`); continue; }
    if (!lib.looks.some(l => l.id === id)) { errors.push(`ไม่มีแบบ ${id}`); continue; }
    done.push(`คัท ${c.t} วิ: cut-${c.fx} → ${id}`); c.fx = id.replace(/^cut-/, '');
  }
  if (edits.captions) {
    const cap = plan.items.find(it => it.type === 'caption'), e = edits.captions;
    if (e.on === false) { keep(it => it.type !== 'caption'); plan.style.captions = null; done.push('ปิดซับ'); }
    else if (!cap) errors.push('คลิปนี้ไม่มีซับให้แก้ (เปิดด้วย set: {"captions": {"on": true}})');
    else {
      if (e.style) { const id = String(e.style).startsWith('cap-') ? e.style : 'cap-' + e.style; if (lib.looks.some(l => l.id === id)) { cap.style = id.replace(/^cap-/, ''); plan.style.captions = id; done.push(`ซับ → ${id}`); } else errors.push(`ไม่มีแบบซับ ${id}`); }
      for (const k of ['size', 'y', 'maxChars']) if (e[k] != null) { cap[k] = Number(e[k]); done.push(`ซับ ${k} = ${e[k]}`); }
    }
  }
  if (edits.trim) {
    const [a, b] = edits.trim.map(Number);
    if (!(a >= 0 && b > a + 1 && b <= plan.duration + 0.05)) errors.push(`trim [${edits.trim}] ไม่อยู่ในคลิป (0–${plan.duration} วิ)`);
    else { plan.trim = [r3(a), r3(Math.min(b, plan.duration))]; done.push(`ตัดหัวท้าย เหลือ ${plan.trim[0]}–${plan.trim[1]} วิ`); }
  }
  plan.style.heroes.sort((a, b) => a.t - b.t);
  if (plan.sfxOpts?.on) plan.sfx = buildSfx(plan);
  plan.edited = true;
  return { plan, errors, done };
}

// ---------- which seconds of the picture does a change touch? ----------
// One signature per segment of `seg` frames: everything that can change a pixel in it. Two plans with the same
// signature for a segment draw the same frames there, so the renderer keeps the ones it has.
const strip = it => { const o = {}; for (const k of Object.keys(it).sort()) if (!k.startsWith('_') && k !== 'g' && k !== 'acc') o[k] = it[k]; return o; };
export function segSigs(plan, seg = 30) {
  const fps = plan.fps ?? 30, n = Math.ceil(Math.round(plan.duration * fps) / seg);
  const global = JSON.stringify([plan.width, plan.height, fps, plan.colors, plan.grain, plan.vignette, plan.scrim, plan.scrimSize, plan.drift, plan.punchIn, plan.cutStrength, plan.cutout, plan.video, plan.maskSmooth, plan.maskFeather, plan.type]);   // type = every text size × scale: left out, a new scale kept the old picture
  const cuts = (plan.cuts || []).map(c => (typeof c === 'number' ? { t: c, fx: 'cut' } : c));
  const items = plan.items.map(it => ({ it, js: it.type === 'caption' ? null : JSON.stringify(strip(it)) }));
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = (k * seg) / fps, b = ((k + 1) * seg) / fps, parts = [global];
    // the camera: how many cuts came before (every other shot is punched in), and the cuts near enough to move it here
    parts.push(cuts.filter(c => c.t <= a).length, JSON.stringify(cuts.filter(c => c.t > a - 1 && c.t < b + 0.5)));
    parts.push(JSON.stringify((plan.backdrops || []).filter(d => d.t0 < b + 0.1 && d.t1 + 0.4 > a)));   // inserts behind the person
    if (plan.loop && plan.loop.t0 < b) parts.push(JSON.stringify([plan.loop.t0, plan.loop.xf]));          // the loop ending
    parts.push(JSON.stringify((plan.calm || []).filter(([x, y]) => x < b + 0.1 && y > a - 0.1)), JSON.stringify((plan.fx || []).filter(f => f.t0 < b + 0.3 && f.t1 > a - 0.3).map(f => [f.id, f.t0, f.t1, f.params])));
    for (const { it, js } of items) {
      if (it.type === 'caption') {
        const { lines, ...rest } = strip(it);
        parts.push(JSON.stringify(rest), JSON.stringify((lines || []).filter(l => l.t0 < b + 0.5 && l.t1 > a - 0.6)));
      } else if ((it.t0 ?? 0) - 0.15 < b && (it.t1 ?? 1e9) + 0.6 > a) parts.push(js);
    }
    out.push(hashStr(parts.join('\u0001')).toString(16) + hashStr(parts.join('\u0002') + 'x').toString(16));
  }
  return out;
}
// segments to draw again, and (for a trimmed clip) which frames go out: [{k, from, to, redo}] in clip frames
export function segPlan(plan, oldSigs, seg = 30) {
  const fps = plan.fps ?? 30, total = Math.round(plan.duration * fps), sigs = segSigs(plan, seg);
  const fa = plan.trim ? Math.round(plan.trim[0] * fps) : 0, fb = plan.trim ? Math.min(total, Math.round(plan.trim[1] * fps)) : total;
  const list = [];
  for (let k = 0; k < sigs.length; k++) {
    const k0 = k * seg, k1 = Math.min(total, k0 + seg), from = Math.max(k0, fa), to = Math.min(k1, fb);
    if (to <= from) continue;
    const whole = from === k0 && to === k1;
    list.push({ k, from, to, whole, sig: sigs[k], redo: !oldSigs || oldSigs[k] !== sigs[k] });
  }
  return { sigs, list, frames: [fa, fb] };
}

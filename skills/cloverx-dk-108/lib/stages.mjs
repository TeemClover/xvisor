// Motion scenes, from the sheet to the plan (24 ธ.ค. 2569; the drawing is engine/scenes.js, the thinking lib/scenes.mjs, the guide
// docs/scenes.md). sceneIn: one entry of "scenes" in the direction sheet → a scene in clip seconds (every moment is a word that is
// said) · stagesOf: those scenes → backdrops of the plan, with where the speaker stands in the card. Pure logic, no files.
import { normalise } from './director.mjs';

export const KINDS = ['count', 'list', 'steps', 'compare', 'flip', 'product', 'photos', 'say'];
export const KIND_TH = { count: 'ตัวเลขวิ่ง', list: 'รายการติ๊กทีละข้อ', steps: 'ขั้นตอน 1 2 3', compare: 'เทียบสองอย่าง', flip: 'ขีดฆ่าแล้วขึ้นคำใหม่', product: 'สินค้าลอยเด่น', photos: 'รูปของเราเอง', say: 'คำพูดขึ้นทีละคำ' };
const IN = 0.5, OUT = 0.4;      // the same as engine/scenes.js
const READ = 1.5;               // s the last thing on the stage stays
export const LEAST = 1.8;       // s: shorter than this nobody reads it
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r3 = x => +x.toFixed(3);
const plain = s => String(s ?? '').replace(/[\s*.,!?…“”"'’‘()]/g, '').toLowerCase();

// ---------- 1. one entry of the sheet ----------
const COPY = ['kind', 'head', 'small', 'tone', 'unit', 'from', 'person', 'phone', 'marks', 'hot', 'dots'];
export function sceneIn(x, { what, find, until, problems, lines }) {
  if (!KINDS.includes(x.kind)) { problems.push(`${what}: kind "${x.kind ?? ''}" ไม่มี (ใช้ได้: ${KINDS.join(' ')})`); return null; }
  const t = find(what, x.at); if (t == null) return null;
  let t1 = x.until != null ? find(what + ' (จบ)', x.until, { end: true, after: t }) : x.for != null ? r3(t + Number(x.for)) : null;
  if (t1 == null) { problems.push(`${what}: บอกความยาวด้วย "for" (วินาที) หรือ "until" (คำที่พูดจบ)`); return null; }
  if (t1 - t < LEAST) { problems.push(`${what}: ยาวแค่ ${(t1 - t).toFixed(1)} วิ (อย่างน้อย ${LEAST})`); return null; }
  const s = Object.fromEntries(COPY.filter(k => x[k] != null).map(k => [k, x[k]])), raw = x.items || [];
  const need = { list: 2, steps: 2, compare: 2, flip: 2, photos: 1 }[x.kind];
  if (need && raw.length < need) { problems.push(`${what}: ${x.kind} ต้องมี items อย่างน้อย ${need} ข้อ`); return null; }
  if (raw.length > 6 || (['compare', 'flip'].includes(x.kind) && raw.length !== 2) || (x.kind === 'photos' && raw.length > 3)) { problems.push(`${what}: items มากไป (list steps ไม่เกิน 6 · photos ไม่เกิน 3 · compare flip = 2)`); return null; }
  if (raw.length) {
    let last = r3(t + IN * 0.8);
    s.items = raw.map((it, k) => {
      const at = it.at != null ? find(`${what} ข้อย่อย ${k + 1}`, it.at, { after: t }) : null;
      last = r3(Math.max(last + (k && at == null ? 0.35 : 0), at ?? 0));
      if (last < t1 + 0.3) t1 = r3(Math.max(t1, last + READ));   // the last thing that comes in is read before the stage goes
      if (x.kind !== 'photos' && !it.text) problems.push(`${what} ข้อย่อย ${k + 1}: ไม่มี text`);
      if (last > t1 - 0.5) problems.push(`${what} ข้อย่อย ${k + 1}: "${it.text ?? it.image}" ขึ้นก่อนฉากจบแค่ ${Math.max(0, t1 - last).toFixed(1)} วิ`);
      return { at: last, ...(it.text != null ? { text: String(it.text) } : {}), ...(Number.isFinite(it.n) ? { n: it.n } : {}), ...(it.unit ? { unit: it.unit } : {}), ...(it.image ? { image: it.image } : {}), ...(it.bad ? { bad: true } : {}) };
    });
  }
  if (x.kind === 'count') {
    if (!Number.isFinite(x.n)) { problems.push(`${what}: count ต้องมี n (ตัวเลขที่พูด)`); return null; }
    s.n = x.n; const at = x.when != null ? find(`${what} (when)`, x.when, { after: t - 0.05 }) : null; s.at = r3(Math.max(t + IN * 0.8, at ?? 0));
    if (s.at > t1 - 1) problems.push(`${what}: เลขขึ้นก่อนฉากจบไม่ถึง 1 วิ`);
  }
  if (x.kind === 'product') { if (!x.image) { problems.push(`${what}: product ต้องมี image`); return null; } s.image = x.image; s.at = r3(t + IN * 0.7); }
  if (x.kind === 'say') {
    const words = normalise(lines).flatMap(l => [...l.words, { w: ' ', t: l.t1, gap: true }]).filter(w => w.t >= t - 0.03 && w.t < t1 - 0.35), key = [x.key ?? []].flat().map(plain).filter(Boolean);
    while (words.length && !words[0].w.trim()) words.shift(); while (words.length && !words.at(-1).w.trim()) words.pop();
    if (words.length < 2) { problems.push(`${what}: ช่วงนี้แทบไม่มีคำพูด`); return null; }
    s.words = words.map(w => ({ w: w.gap ? ' ' : w.w, t: r3(w.t), ...(plain(w.w) && (key.some(k => k.includes(plain(w.w)) || plain(w.w).includes(k)) || (!key.length && (w.k || /\d/.test(w.w)))) ? { k: true } : {}) }));
    if (s.words.map(w => w.w).join('').length > 90) problems.push(`${what}: say ยาวเกินไป (ไม่เกินราว 90 ตัวอักษร) ให้จบเร็วขึ้น`);
  }
  return { t, t1, ...s };
}

// ---------- 2. on the plan ----------
// the seconds at which something new appears on the stage: pops, and changes of the picture
export function revealsOf(s) { return [...new Set([...(s.items || []).map(i => i.at), ...(['count', 'product'].includes(s.kind) ? [s.at] : []), ...(s.kind === 'say' ? s.words.filter((w, i) => !i || w.k).map(w => w.t) : [])].filter(Number.isFinite).map(r3))].sort((a, b) => a - b); }
const CARD = 930, CAP = 1385;   // px of 1920: the card's upper edge, where the captions begin (the chin stays above them)
export function stagesOf(raw, { shots = [0], headAt = () => null, fps = 30, end = Infinity, taken = [], tone } = {}) {
  const list = [], skipped = [], frame = x => r3(Math.round(x * fps) / fps);
  for (const s of raw.filter(s => Number.isFinite(s?.t)).sort((a, b) => a.t - b.t)) {
    const prev = list.at(-1), t0 = Math.max(frame(Math.max(0, s.t)), prev?.t1 ?? 0), t1 = frame(Math.min(s.t1, end));
    if (t1 - t0 < LEAST - 0.3) { skipped.push({ t: s.t, why: 'short' }); continue; }
    if (taken.some(d => d.t0 < t1 && d.t1 > t0)) { skipped.push({ t: s.t, why: 'insert' }); continue; }
    const { t, t1: _, ...scene } = s;
    list.push({ as: 'cover', t0, t1, inDur: 0, outDur: 0, file: `motion:${scene.kind}${scene.image ? ' ' + scene.image : ''}`, scene: { ...scene, ...(scene.tone ?? tone ? { tone: scene.tone ?? tone } : {}) } });
  }
  // the next scene comes about a second after this one: the speaker stays in the card and only the stage changes. Up to the whole
  // frame and down again within a second is a jolt
  list.forEach((d, i) => { const nx = list[i + 1]; if (nx && nx.t0 - d.t1 < 1.1 && (d.scene.person === false) === (nx.scene.person === false) && !taken.some(x => x.t0 < nx.t0 && x.t1 > d.t1)) { d.t1 = nx.t0; d.hold1 = nx.hold0 = true; } });
  // where the speaker stands, shot by shot: the head just under the card's edge, the chin above the captions
  for (const d of list) {
    d.frames = [d.t0, ...shots.filter(c => c > d.t0 + 0.02 && c < d.t1 - 0.02)].map((v, i, a) => {
      const h = headAt(v + 0.05) ?? { x: 0.5, y: 0.3, top: 0.17 }, till = Math.min(a[i + 1] ?? d.t1, d.t1) - 0.05, chin = p => p.top + 2 * ((p.y ?? p.top + 0.12) - p.top);
      let low = chin(h); for (let u = v + 0.3; u < till; u += 0.3) { const p = headAt(u); if (p) low = Math.max(low, chin(p)); }   // the lowest the chin gets in this shot: people nod
      const tall = Math.max(0.08, low - h.top); return { t: frame(v), x: +h.x.toFixed(4), top: +Math.max(0, h.top).toFixed(4), z: +clamp((CAP - CARD - 64) / (tall * 1920), 0.68, 1).toFixed(3) }; });
    d.w = Math.min(1000, Math.floor(1080 * Math.min(...d.frames.map(f => f.z))));
  }
  for (let i = 0; i < list.length;) { let j = i; while (list[j].hold1) j++; const w = Math.min(...list.slice(i, j + 1).map(d => d.w)); for (; i <= j; i++) list[i].w = w; }   // one width through a chain
  return { list, skipped };
}

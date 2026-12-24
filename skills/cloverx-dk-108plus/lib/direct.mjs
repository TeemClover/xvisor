// The direction sheet of one clip (22 ธ.ค. 2569): <project>/dk09/<EP>.json
// What a person decides about a clip, written down once: its headlines, its parts ("ชิ้นที่ 1 จาก 3"), the product shots that
// go over the voice, the label warning, and the settings. Every moment is given by WHAT IS SAID, not by a clock time, so the
// sheet still fits after the clip has been cut again, and a new draft starts from the last one instead of from zero.
//
//  { "set": { "mood": "duo", "captions": { "size": 66 } },              settings (docs/settings.md); --set on the command line wins
//    "chapters":  [{ "at": "ในนี้ก็จะมี", "n": 1, "of": 3, "name": "Protein HMB" }],
//    "headlines": [{ "at": 0, "to": "ขนาดนั้น", "big": "ต้องกินหลายกระปุก", "small": "จริงเหรอ" }],
//    "inserts":   [{ "file": "inserts/box.mp4", "ss": 289, "at": "ทั้งหมดทานได้", "for": 3, "zoom": 1.4, "to": [1.7, 0.5, 0.4], "rate": 0.5 }],
//    "labels":    [{ "at": "วิตามิน B", "text": "วิตามิน B", "x": 0.08, "y": 0.2 }],        words beside the thing in the picture
//    "spots":     [{ "at": "กีวีสีทอง", "x": 0.4, "y": 0.44, "w": 0.7, "h": 0.03 }],   the light on the line that is being said, the rest goes dim
//    "scenes":    [{ "at": "10 ซอง", "for": 4, "kind": "count", "n": 7, "unit": "ซอง", "head": "กินได้จริง" }],   the speaker in a card, what is said drawn above (docs/scenes.md)
//    "warning":   { "at": "ไม่ต้องคิดเยอะ", "secs": 5 } }
// An insert may be several shots at once: "panels": [{ "file", "ss", "zoom", "fx", "fy", "at" }] instead of "file" (lib/window.mjs panelsOf).
//
// A moment ("at", "to"): seconds (12.4) · "m:ss.s" · words that are said ("ทั้งหมดทานได้": where they start, in "to" where they
// end) · "words#2" = the second time they are said · "words+0.4" / "words-0.2" = a little later or earlier.
// Pure logic, no files: render.mjs reads the sheet, tools/direct.mjs starts one, tools/selftest.mjs tests this.
import { normalise } from './director.mjs';
import { sceneIn, KIND_TH } from './stages.mjs';

const plain = s => String(s ?? '').replace(/[\s*.,!?…“”"'’‘()]/g, '').toLowerCase();
const r3 = x => +x.toFixed(3);

// every letter that is said, with the time of its word: a phrase is found across line breaks, spaces and punctuation
export function spoken(lines) {
  let text = '';
  const start = [], stop = [];
  const words = normalise(lines || []).flatMap(l => l.words.filter(w => plain(w.w)).map((w, i, a) => ({ w: plain(w.w), t0: w.t, t1: a[i + 1]?.t ?? l.t1 })));
  for (const [k, w] of words.entries()) {
    const end = Math.min(w.t1, words[k + 1]?.t0 ?? w.t1);
    for (let i = 0; i < w.w.length; i++) { start.push(w.t0 + ((end - w.t0) * i) / w.w.length); stop.push(w.t0 + ((end - w.t0) * (i + 1)) / w.w.length); }
    text += w.w;
  }
  return { text, start, stop };
}

const clock = v => (/^\d+(:\d{1,2})+(\.\d+)?$/.test(v) ? v.split(':').reduce((a, x) => a * 60 + Number(x), 0) : null);

// a moment → seconds, or null when the words are not said. end = true: where the words end instead of where they start.
// after = seconds the search starts from ("to" is looked for after "at"); words with #n always count from the start of the clip
export function moment(v, S, { end = false, after = 0 } = {}) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim(), shift = 0, nth = 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const c = clock(s); if (c != null) return c;
  // "Omega-3" ends the way a shift does, but it is a name: a number tied to a Latin word by a hyphen, and said just so, is part of the words
  const sh = /([+-]\d+(?:\.\d+)?)$/.exec(s); if (sh && !(/[A-Za-z]-\d+$/.test(s) && S.text.includes(plain(s)))) { shift = Number(sh[1]); s = s.slice(0, sh.index).trim(); }
  const no = /#(\d+)$/.exec(s); if (no) { nth = Number(no[1]); s = s.slice(0, no.index).trim(); }
  const want = plain(s); if (!want) return null;
  let i = -1;
  if (nth) for (let k = 0; k < nth; k++) { i = S.text.indexOf(want, i + 1); if (i < 0) return null; }
  else { i = S.text.indexOf(want); while (i >= 0 && S.start[i] < after - 0.05) i = S.text.indexOf(want, i + 1); }
  if (i < 0) return null;
  return r3((end ? S.stop[i + want.length - 1] : S.start[i]) + shift);
}

const KEYS = ['set', 'chapters', 'headlines', 'inserts', 'labels', 'spots', 'days', 'scenes', 'warning', 'note'];
const SHOT = ['zoom', 'fx', 'fy', 'to', 'ease', 'rate', 'ss', 'push', 'as', 'fade', 'span', 'ink', 'layout', 'gap'];
const PANEL = ['file', 'ss', 'zoom', 'fx', 'fy', 'rate'];
const some = (x, keys) => Object.fromEntries(keys.filter(k => x[k] != null).map(k => [k, x[k]]));
// the sheet + what is said → { settings, headlines, chapters, behind, warning, problems, moments }
// problems = lines a person must read: words that are not in the clip, an insert with no length, a misspelt key
export function direct(sheet, lines, duration = Infinity) {
  const S = spoken(lines), problems = [], moments = [];
  const out = { settings: sheet?.set && typeof sheet.set === 'object' ? sheet.set : {}, headlines: [], chapters: [], behind: [], labels: [], spots: [], days: [], scenes: [], warning: null, problems, moments };
  for (const k of Object.keys(sheet || {})) if (!KEYS.includes(k) && !k.startsWith('_')) problems.push(`ไม่รู้จักหัวข้อ "${k}" (ใช้ได้: ${KEYS.join(' ')})`);
  const find = (what, v, opt) => { const t = moment(v, S, opt); if (t == null) problems.push(`${what}: ไม่พบคำว่า "${v}" ในคลิป`); else if (t > duration) { problems.push(`${what}: ${t} วิ เกินความยาวคลิป`); return null; } return t; };
  const until = (what, x, t) => (x.to != null && !Array.isArray(x.to) && typeof x.to !== 'object' ? find(what + ' (จบ)', x.to, { end: true, after: t }) : x.for != null ? r3(t + Number(x.for)) : null);
  for (const [i, c] of (sheet?.chapters || []).entries()) {
    const what = `chapters ข้อ ${i + 1}`;
    if (!c.name) { problems.push(`${what}: ไม่มี name`); continue; }
    const t = find(what, c.at); if (t == null) continue;
    const t1 = until(what, c, t);
    out.chapters.push({ t, ...(t1 != null ? { t1 } : {}), n: c.n ?? null, of: c.of ?? null, name: String(c.name), ...(c.color ? { color: c.color } : {}), ...(c.unit ? { unit: c.unit } : {}), ...(c.small ? { small: c.small } : {}) });
    moments.push({ t, what: `ช่วง ${c.n ?? ''} ${c.name}`.replace(/\s+/g, ' ') });
  }
  for (const [i, h] of (sheet?.headlines || []).entries()) {
    const what = `headlines ข้อ ${i + 1}`;
    if (!h.big) { problems.push(`${what}: ไม่มี big`); continue; }
    const t = find(what, h.at); if (t == null) continue;
    const t1 = until(what, h, t);
    if (t1 != null && t1 <= t + 0.6) problems.push(`${what}: "${h.big}" อยู่บนจอแค่ ${(t1 - t).toFixed(1)} วิ`);
    out.headlines.push({ t, ...(t1 != null ? { t1 } : {}), big: String(h.big), ...(h.small != null ? { small: String(h.small) } : {}), ...(h.place != null ? { at: h.place } : {}), ...(h.look ? { look: h.look } : {}) });
    moments.push({ t, t1, what: `หัวคู่ "${h.small ? h.small + ' / ' : ''}${h.big}"` });
  }
  for (const [i, b] of (sheet?.inserts || []).entries()) {
    const what = `inserts ข้อ ${i + 1}`;
    const many = Array.isArray(b.panels) ? b.panels : null;
    if (!b.file && !many) { problems.push(`${what}: ไม่มี file`); continue; }
    if (many && (many.length < 2 || many.length > 4 || many.some(p => !p?.file))) { problems.push(`${what}: panels ต้องมี 2–4 ช่อง ทุกช่องมี file`); continue; }
    const t = find(what, b.at); if (t == null) continue;
    // "to" in an insert is where the window glides to; the time it ends is "for" (seconds) or "until" (words)
    const t1 = b.until != null ? find(what + ' (จบ)', b.until, { end: true, after: t }) : b.for != null ? r3(t + Number(b.for)) : null;
    if (t1 == null) { problems.push(`${what}: บอกความยาวด้วย "for" (วินาที) หรือ "until" (คำที่พูดจบ)`); continue; }
    if (t1 - t < 0.3) { problems.push(`${what}: ยาวแค่ ${(t1 - t).toFixed(2)} วิ`); continue; }
    // a panel with its own "at" is empty until its words are said
    const panels = many?.map((p, k) => { const x = p.at != null ? find(`${what} ช่องที่ ${k + 1}`, p.at, { after: t }) : null; return { ...some(p, PANEL), ...(x != null && x > t ? { t: r3(x - t) } : {}) }; });
    out.behind.push({ ...(panels ? { panels } : { file: b.file }), t, dur: r3(t1 - t), as: 'cover', fade: 0, span: true, ...some(b, SHOT), ...(b.captions === false ? { quiet: true } : {}) });
    moments.push({ t, t1, what: `ภาพ ${panels ? `${panels.length} ช่อง: ` : ''}${(panels ?? [b]).map(p => `${String(p.file).split('/').at(-1)}${p.ss != null ? ` #${p.ss}` : ''}`).join(' + ')}` });
  }
  for (const [i, l] of (sheet?.labels || []).entries()) {
    const what = `labels ข้อ ${i + 1}`;
    if (!l.text) { problems.push(`${what}: ไม่มี text`); continue; }
    const t = find(what, l.at); if (t == null) continue;
    const t1 = until(what, l, t);
    out.labels.push({ t, ...(t1 != null ? { t1 } : {}), text: String(l.text), ...some(l, ['n', 'x', 'y', 'size', 'anchor', 'ink']) });
    moments.push({ t, t1, what: `คำชี้ "${l.n != null ? l.n + ' ' : ''}${l.text}"` });
  }
  // a drawing of N packs, one for each day: the groups come in as they are said ("14 วันไม่มี" … "อีก 14 วันมี")
  for (const [i, d] of (sheet?.days || []).entries()) {
    const what = `days ข้อ ${i + 1}`, sets = Array.isArray(d.sets) ? d.sets : [];
    if (!sets.length) { problems.push(`${what}: ไม่มี sets (กลุ่มของซอง เช่น [{ "at": "14 วันจะไม่มี", "from": 1, "every": 2 }])`); continue; }
    const t = find(what, d.at ?? sets[0].at); if (t == null) continue;
    const t1 = until(what, d, t), groups = sets.map((s, k) => ({ t: (s.at != null ? find(`${what} กลุ่มที่ ${k + 1}`, s.at, { after: t }) : null) ?? t, ...some(s, ['from', 'every', 'stick']) }));
    out.days.push({ t, ...(t1 != null ? { t1 } : {}), ...some(d, ['n', 'cols', 'x', 'y', 'w']), sets: groups });
    moments.push({ t, t1, what: `ตาราง ${d.n ?? 28} ซอง ขึ้นทีละกลุ่ม ${groups.length} กลุ่ม` });
  }
  for (const [i, s] of (sheet?.spots || []).entries()) {
    const what = `spots ข้อ ${i + 1}`;
    if (!(s.w > 0) || !(s.h > 0)) { problems.push(`${what}: ต้องมี w กับ h (ขนาดช่องที่สว่าง เป็นส่วนของจอ 0–1)`); continue; }
    const t = find(what, s.at); if (t == null) continue;
    const t1 = until(what, s, t);
    out.spots.push({ t, ...(t1 != null ? { t1 } : {}), ...some(s, ['x', 'y', 'w', 'h', 'dim']) });
    moments.push({ t, t1, what: `ไฟส่อง (${s.x ?? 0.5}, ${s.y ?? 0.5})` });
  }
  // a motion scene: the speaker goes down into a card and what is said is drawn above (lib/stages.mjs, docs/scenes.md)
  for (const [i, x] of (sheet?.scenes || []).entries()) {
    const what = `scenes ข้อ ${i + 1}`, s = sceneIn(x, { what, find, problems, lines }); if (!s) continue;
    for (const o of out.scenes) if (o.t < s.t1 - 0.05 && o.t1 > s.t + 0.05) problems.push(`${what}: ทับกับฉากที่ ${o.t} วิ`);
    for (const h of out.headlines) if (h.t < s.t1 && (h.t1 ?? h.t + 2) > s.t) problems.push(`${what}: ทับกับหัวคู่ "${h.big}" ที่ ${h.t} วิ (ฉากมีหัวเรื่องของตัวเองที่ head)`);
    for (const b of out.behind) if (b.t < s.t1 && b.t + b.dur > s.t) problems.push(`${what}: ทับกับภาพแทรกที่ ${b.t} วิ`);
    out.scenes.push(s); moments.push({ t: s.t, t1: s.t1, what: `ฉาก ${KIND_TH[s.kind]}${s.head ? ` "${s.head}"` : ''}` });
  }
  const w = sheet?.warning;
  if (w) {
    const t = w === true || w.at == null ? null : find('warning', w.at);
    out.warning = { ...(t != null ? { t } : {}), ...(w.secs ? { secs: Number(w.secs) } : {}), ...(w.y != null ? { y: w.y } : {}), ...(w.x != null ? { x: w.x } : {}), ...(w.lines ? { lines: w.lines } : {}) };
    if (t != null) moments.push({ t, t1: r3(t + (w.secs ?? 5)), what: 'คำเตือนบนฉลาก' });
  }
  moments.sort((a, b) => a.t - b.t);
  return out;
}

// a new sheet to fill in: every line that is said with its time (copy words from here), and the products named, as parts
export function starter(lines, title = '') {
  const L = normalise(lines || []);
  const at = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  return { _อ่านก่อน: 'at / to / until = คำที่พูดในคลิป (ลอกจาก _คำพูด) หรือวินาที · docs/direct.md', _ชื่อคลิป: title, set: { mood: 'duo' }, chapters: [], headlines: [], inserts: [], labels: [], _คำพูด: L.map(l => `${at(l.t0)}  ${l.text}`) };
}

// The scene planner (24 ธ.ค. 2569, ทีม: "ลัคกี้ต้องช่วยคิดซีน ถ้าเขาอัดคลิปพูดนิ่ง ๆ มา ... hook 3 วิแรกต้องคม").
// Reads a clip in which somebody only talks and answers three questions:
//   1. do the first 3 seconds stop the thumb, and which sentence of this very clip would do it better
//   2. where is the picture still for too long, and what can be drawn there from the words that are said (scenes of the sheet)
//   3. what is worth filming more, each with the choice A) film it (what, how, why better) · B) do not (what is drawn instead)
// It only drafts: the AI that runs the skill reads the clip, rewrites the head lines and throws out what does not help
// (docs/scenes.md). Nothing is invented here: words and numbers on the stage are the ones that are said. Pure logic, no files.
import { normalise, findMoments } from './director.mjs';
import { isQuestion } from './story.mjs';
import { spoken, moment } from './direct.mjs';
import { LEAST, KIND_TH } from './stages.mjs';

const r1 = x => +x.toFixed(1), r3 = x => +x.toFixed(3), glyphs = s => [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)].length;
const plain = s => String(s ?? '').replace(/[\s*.,!?…“”"'’‘()]/g, '').toLowerCase();
export const GAP = 2.2, SHARE = 0.5, LONGEST = 7, HOOK = 3, CHAIN = 10;   // s between two scenes · most of the clip they may fill · s of one scene · s of the opening · s of scenes one after another on the same stage

// ---------- sentences ----------
const JOIN = /^(แต่|เพราะฉะนั้น|เพราะ|ทีนี้|แล้วก็|แล้ว|ถ้า|ก็คือ|คือ|ส่วน|สมมติ|พูดง่าย|ดังนั้น|อย่าง|จากนั้น|สุดท้าย)/, TAIL = /(ครับ|ค่ะ|คะ|ไหม|มั้ย|อะไร|เลย|นัก|แหละ)$/;
export function sentencesOf(lines) {
  const out = []; let now = null;
  for (const l of normalise(lines).filter(l => plain(l.text))) {
    const long = now ? now.t1 - now.t0 : 0, cut = now && (l.t0 - now.t1 > 0.45 || (long >= 1.4 && JOIN.test(l.text.trim())) || (long >= 1.6 && TAIL.test(now.text.trim())) || long > 5.5);
    if (!now || cut) { now = { t0: l.t0, t1: l.t1, text: l.text.trim(), lines: [l] }; out.push(now); } else { now.t1 = l.t1; now.text += ' ' + l.text.trim(); now.lines.push(l); }
  }
  return out.map(s => ({ ...s, t0: s.lines[0].words.find(w => w.w.trim())?.t ?? s.t0 }));
}

// ---------- 1. the opening ----------
const GREET = /^(สวัสดี|หวัดดี|ฮัลโหล|ยินดีต้อนรับ)|(วันนี้|คลิปนี้|ในคลิปนี้).{0,14}(จะมา|มาแนะนำ|มารีวิว|มาแชร์|มาเล่า|จะพา|พามา|จะแนะนำ)|^(ผม|ดิฉัน|หนู|เรา)?ชื่อ/;
const SLOW = /^(ตัวผม|ตัวเอง|อีกตัว|ก็คือ|คือ|เอ่อ|อ่า|ส่วนตัว|จริงๆ แล้ว|ก็|แล้วก็|โอเค|นะครับ|ตอนที่|ทีนี้)/, LEAN = /^(อย่างนี้|แบบนี้|ตรงนี้|อันนี้|แต่|เพราะ|แล้วก็|ก็|หรือ|ซึ่ง|ที่|และ|กับ|มันก็|นั้น|เขา)/, HANG = /(ว่า|คือ|ที่|เพราะ|และ|หรือ|แต่|กับ|ก็|ถ้า|เป็น|ให้|ของ|ตัว|พวก|จะ|เรา|นะ|แล้ว|แบบ|ประมาณ|เกือบ|ราว|พอ|อยาก|ซอง)$/;
const PULL = [
  [/(ไหม|มั้ย|ทำไม|เพราะอะไร|เท่าไหร่|เท่าไร|ยังไง|รู้ไหม|เคยไหม)/, 3, 'คำถาม คนอยากรู้คำตอบ'],
  [/(\d[\d,.]*|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน)\s*(วัน|เดือน|ปี|ซอง|กิโล|%|เปอร์เซ็นต์|ชั่วโมง|นาที|ครั้ง|บาท|แคล|กรัม|คน|ก้าว|มื้อ|เหตุผล|ข้อ|อย่าง|แบรนด์|ยี่ห้อ|คืน|เท่า)|\d+\s*(ได้|เหลือ|เป็น)\s*\d+/, 3, 'มีตัวเลขชัด'],
  [/(ไม่มีทาง|ไม่คุ้ม|ไม่จริง|ไม่ใช่|อย่า(?!ง)|ห้าม|เลิก|ผิด|ไม่จำเป็น|ไม่ต้อง)/, 3, 'ขัดกับที่คนเชื่อ'],
  [/(ไม่ค่อยได้ผล|ไม่ได้ผล|หิว|เหนื่อย|นอนไม่หลับ|ไม่ง่าย|ไม่สำเร็จ|กลัว|พลาด|เสียดาย|ปัญหา)/, 2, 'ตรงกับเรื่องที่คนดูเจออยู่'],
  [/(ความลับ|เคล็ดลับ|พูดตรง|บอกเลย|จริงๆ|ที่สุด|ครั้งแรก|ไม่เคย)/, 1.5, 'ฟังแล้วอยากฟังต่อ'],
  [/(คุณ|ใครที่|ถ้าใคร|หลายคน|ทุกคน)/, 1.2, 'พูดกับคนดูตรง ๆ'],
];
export function pullOf(text) {
  const t = text.trim(), why = []; let score = 0;
  for (const [re, p, w] of PULL) if (re.test(t)) { score += p; why.push(w); }
  if (GREET.test(t)) score -= 4; else if (SLOW.test(t)) score -= 2.2;
  if (LEAN.test(t)) score -= 0.7; if (/(นะครับ|นะคะ|ครับ|ค่ะ)\s+\S/.test(t)) score -= 1.5; if (HANG.test(t)) score -= 3;
  return { score: r1(score), why };
}
// one or a few caption lines in a row that make a sentence of 1–4 seconds: the pieces an opening can be made of
function pieces(lines) {
  const L = normalise(lines).filter(l => plain(l.text)), out = [];
  for (let i = 0; i < L.length; i++) for (let j = i; j < Math.min(L.length, i + 4); j++) {
    if (j > i && L[j].t0 - L[j - 1].t1 > 0.5) break;
    const t0 = L[i].words.find(w => w.w.trim())?.t ?? L[i].t0, t1 = L[j].t1, text = L.slice(i, j + 1).map(l => l.text.trim()).join(' ');
    if (t1 - t0 < 0.9 || t1 - t0 > 4) continue;
    const p = pullOf(text); out.push({ t0: r3(t0), t1: r3(t1), text, ...p, score: r1(p.score - Math.max(0, t1 - t0 - 3) * 0.8) });
  }
  return out;
}
export function hookOf(lines, { cuts = [], inserts = [], title = null, scenes = [], brand } = {}) {
  const P = pieces(lines), first = normalise(lines).find(l => plain(l.text)), word = first?.words.find(w => w.w.trim())?.t ?? 0;
  const said = normalise(lines).filter(l => l.t0 < HOOK).map(l => l.text.trim()).join(' '), own = pullOf(said), greet = GREET.test(said), slow = SLOW.test(said);
  const seen = Math.min(...[...cuts.filter(t => t > 0.1), ...inserts.map(i => i.t0), ...scenes.map(s => s.t)].filter(Number.isFinite), Infinity);
  const parts = { word: word <= 0.3 ? 20 : word <= 0.8 ? 10 : 0, line: Math.max(0, Math.min(40, Math.round((own.score + (greet || slow ? 0 : 1)) * 7))), picture: seen <= HOOK ? 20 : seen <= 4.5 ? 10 : 0, text: title ? 20 : 0 };
  const better = []; for (const p of P.filter(p => p.t0 > 0.6 && p.score >= 2.5).sort((a, b) => b.score - a.score || (a.t1 - a.t0) - (b.t1 - b.t0))) { if (better.length < 3 && !better.some(b => b.t0 < p.t1 && b.t1 > p.t0)) better.push(p); }
  const problems = [...(word > 0.5 ? [`เสียงพูดเริ่มที่ ${r1(word)} วิ ตัดช่วงเงียบหัวคลิปออก`] : []), ...(greet ? ['เปิดด้วยคำทักทายหรือแนะนำตัว คนเลื่อนผ่านก่อนถึงเรื่อง'] : slow ? ['เปิดด้วยคำเกริ่น ยังไม่ถึงเรื่องใน 3 วิแรก'] : own.score < 2 ? ['3 วิแรกยังไม่มีคำถาม ตัวเลข หรือเรื่องที่ขัดกับที่คนเชื่อ'] : []), ...(seen > HOOK ? [`ภาพไม่เปลี่ยนเลยจนถึง ${Number.isFinite(seen) ? r1(seen) + ' วิ' : 'จบคลิป'}`] : []), ...(title ? [] : ['ไม่มีตัวหนังสือบนจอตั้งแต่เฟรมแรก คนที่ปิดเสียงดูไม่รู้ว่าเรื่องอะไร'])];
  return { score: Object.values(parts).reduce((a, b) => a + b, 0), parts, said, why: own.why, better, problems };
}

// ---------- 2. scenes ----------
// words as they are said at t, long enough to be found again: what goes into "at" of the sheet (seconds when it cannot be done)
export function wordsAt(lines, S, t, { end = false } = {}) {
  const W = normalise(lines).flatMap(l => l.words.map((w, i, a) => ({ w: w.w, t: w.t, t1: a[i + 1]?.t ?? l.t1 }))), i = end ? W.findLastIndex(w => w.w.trim() && w.t1 <= t + 0.06) : W.findIndex(w => w.w.trim() && w.t >= t - 0.06);
  if (i < 0) return r1(t);
  for (let n = 1; n <= 9; n++) {
    const s = (end ? W.slice(Math.max(0, i - n + 1), i + 1) : W.slice(i, i + n)).map(w => w.w).join('').trim(); if (glyphs(s) < 5) continue;
    for (const v of [s, s + '#2', s + '#3']) { const m = moment(v, S, { end }); if (m != null && Math.abs(m - t) < 0.12) return v; }
  }
  return r1(t);
}
const tidyHead = s => s.replace(/\s+/g, ' ').replace(/^(แต่ถามว่า|เพราะฉะนั้น(คือ)?|ก็ต้องบอกเลยว่า|แต่|เพราะ|แล้วก็|ก็คือ|ก็|คือ|ที่|มันก็คือ|ทีนี้|นะครับ)\s*/, '').replace(/\s*(นะครับ|นะคะ|ครับ|ค่ะ|คะ|นะ|แหละ|เนี่ย|บ้างแหละ|เลย)+$/, '').trim();
const SAME = [/(\S.*?)\s*บ้าง(แหละ)?$/, /^(?:ก็คือ|แล้วก็|แต่|ก็|คือ|เรา|ให้เรา)*\s*(ได้\S.+)$/, /^(?:แล้วก็|ก็|คือ)*\s*(มี\S.+)$/, /^(?:แล้วก็|ก็)*\s*(ไม่ต้อง\S.+)$/, /^(\S.*?ขึ้น)$/, /^(?:แล้วก็|ก็)*\s*(ลด\S.+)$/, /^(?:แล้วก็|ก็)*\s*(ช่วย\S.+)$/];
const STEP = /(ขั้นแรก|อย่างแรก|อันดับแรก|ข้อแรก|แรกสุด|เริ่มจาก|ข้อหนึ่ง)/, NEXT = /(ต่อมา|จากนั้น|อย่างที่สอง|ข้อสอง|ข้อที่สอง|อย่างที่สาม|ข้อสาม|ขั้นต่อไป|สุดท้าย)/;
const UNIT = 'วัน|เดือน|ปี|ซอง|กิโลกรัม|กิโล|กก\\.|เปอร์เซ็นต์|%|ชั่วโมง|นาที|ครั้ง|แก้ว|บาท|แคลอรี|แคล|กรัม|คน|รอบ|สัปดาห์|อาทิตย์|ก้าว|มื้อ|ชิ้น|กล่อง|เหตุผล|ข้อ|อย่าง|เม็ด|สูตร|คลิป|แบรนด์|ยี่ห้อ|คืน|เท่า|จาน';
const NUM = 'หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ';
const num = s => (/^\d/.test(s) ? Number(s.replace(/,/g, '')) : NUM.split('|').indexOf(s) + 1);

// every scene the words could carry: { t0, t1, w (how well), kind, make() → an entry of the sheet }
function ideas(lines, kw, { brand, pictures } = {}) {
  const L = normalise(lines).filter(l => plain(l.text)), S = spoken(lines), at = t => wordsAt(lines, S, t), to = t => wordsAt(lines, S, t, { end: true }), out = [], sents = sentencesOf(lines);
  const time = (l, off) => { let a = 0; for (const w of l.words) { if (off < a + w.w.length) return w.t; a += w.w.length; } return l.t1; };
  L.forEach((l, i) => {
    const two = l.text + (L[i + 1] && L[i + 1].t0 - l.t1 < 0.4 ? ' ' + L[i + 1].text : ''), end = k => L[Math.min(L.length - 1, i + k)].t1;
    // "จาก 80 กิโล เหลือ 72 กิโล"
    const ft = new RegExp(`จาก\\s*(\\d[\\d,.]*)\\s*(${UNIT})?.{0,14}?(เป็น|เหลือ|มา|ถึง)\\s*(\\d[\\d,.]*)\\s*(${UNIT})?`).exec(two);
    if (ft && ft.index < l.text.length) { const n = num(ft[4]), last = time(l, l.text.indexOf(ft[4])) ; out.push({ t0: l.t0, t1: Math.max(end(1), l.t0 + 3), w: 6, kind: 'count', make: () => ({ kind: 'count', from: num(ft[1]), n, unit: ft[5] ?? ft[2] ?? '', when: S.text.includes(plain(ft[4])) ? ft[4] : at(last) }) }); return; }
    // "กิน 10 ได้ 7"
    const ab = /(\S{2,10}?)\s*(\d[\d.]*)\s*(ได้|เหลือ|เป็น)\s*(\d[\d.]*)(?!\s*\d)/.exec(l.text);
    if (ab) { out.push({ t0: l.t0, t1: Math.max(end(1), l.t0 + 3), w: 6.5, kind: 'compare', make: () => ({ kind: 'compare', hot: 1, items: [{ text: ab[1].trim(), n: Number(ab[2]) }, { at: at(time(l, l.text.indexOf(ab[3], ab.index))), text: ab[3], n: Number(ab[4]) }] }) }); return; }
    const m = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?|${NUM})\\s*(กว่า)?\\s*(${UNIT})`).exec(two);
    if (m && m.index < l.text.length && !(num(m[1]) === 1) && !/(ที่|\d\s*[-–])\s*$/.test(two.slice(0, m.index))) {
      const t = time(l, m.index), t1 = Math.min(Math.max(end(1), t + 2.6), t + 5), n = num(m[1]);
      out.push({ t0: Math.max(l.t0, t - 0.6), t1, w: /^\d/.test(m[1]) ? 5 : 4, kind: 'count', make: () => ({ kind: 'count', n, unit: (m[2] ?? '') + m[3], when: at(t), ...(/วัน|ซอง|เม็ด|ครั้ง/.test(m[3]) && n > 4 && n <= 60 && !m[2] ? { dots: true } : {}) }) });
    }
  });
  // "ไม่ใช่ X แต่เป็น Y" · a question that is answered with no
  const all = L.map(l => l.text).join(' ');
  for (const s of sents) {
    const f = /(ไม่ใช่|ไม่ได้|ไม่เอา)\s*(\S.{1,24}?)\s*(แต่(?:เป็น|คือ|อยู่ที่|ต้อง)?)\s*(\S.{1,26})$/.exec(tidyHead(s.text));
    if (f && all.includes(f[2])) out.push({ t0: s.t0, t1: s.t1 + 0.3, w: 6, kind: 'flip', make: () => ({ kind: 'flip', items: [{ text: f[2].trim() }, { at: f[4].trim().slice(0, 14).trim(), text: tidyHead(f[4]) }] }) });
  }
  // things named one after another with the same words around them
  for (const re of SAME) {
    let run = []; const flush = () => {
      const U = run.filter((x, i, a) => a.findIndex(y => plain(y.text) === plain(x.text)) === i);
      if (U.length >= 2 && U.at(-1).l.t1 - U[0].l.t0 <= 9 && U.every(x => glyphs(x.text) <= 24)) out.push({ t0: Math.max(0, U[0].l.t0 - 0.5), t1: U.at(-1).l.t1 + 0.6, w: 4.5 + U.length, kind: 'list', make: () => ({ kind: 'list', items: U.slice(0, 5).map(x => ({ at: at(x.t), text: x.text })) }) });
      run = [];
    };
    for (const l of L) { const x = re.exec(tidyHead(l.text) + (/บ้าง/.test(l.text) ? ' บ้าง' : '')), bits = x ? tidyHead(x[1]).split(/\s+(?=มี)/).map(b => tidyHead(b.replace(/^(มีการ|มีตัว|มี)\s*/, ''))).filter(b => glyphs(b) >= 3) : []; if (bits.length) { if (run.length && l.t0 - run.at(-1).l.t1 > 2.4) flush(); run.push(...bits.map(text => ({ l, text, t: time(l, Math.max(0, l.text.indexOf(text))) }))); } }
    flush();
  }
  // first … then … last
  const st = L.filter(l => STEP.test(l.text) || NEXT.test(l.text));
  if (st.length >= 2 && STEP.test(st[0].text)) out.push({ t0: st[0].t0, t1: Math.min(st.at(-1).t1 + 1.5, st[0].t0 + 12), w: 7, kind: 'steps', make: () => ({ kind: 'steps', items: st.slice(0, 5).map(l => ({ at: at(l.t0), text: tidyHead(l.text.replace(STEP, '').replace(NEXT, '')) || l.text })) }) });
  // a product that is named: its own picture
  const M = findMoments(lines, kw, { brand }).moments;
  for (const m of M) for (const p of (m.products || []).filter(p => !p.generic && p.image && (!pictures || pictures.has(p.image))).slice(0, 1)) out.push({ t0: Math.max(0, p.t - 0.35), t1: p.t + 3, w: 3.6, kind: 'product', id: p.id, make: () => ({ kind: 'product', image: p.image, head: p.label }) });
  // the sentence itself, when it is worth reading
  for (const p of pieces(lines)) if (p.score >= 2.2 && p.t1 - p.t0 >= 1.5 && glyphs(p.text) <= 48) { const t1 = p.t1 + 0.7; out.push({ t0: p.t0, t1, w: 1.2 + p.score * 0.6 - (isQuestion(p.text) ? 0 : 0.4), kind: 'say', make: () => ({ kind: 'say' }), said: p.text }); }
  return out.filter(o => o.t1 - o.t0 >= LEAST - 0.2).map(o => ({ ...o, t1: Math.min(o.t1, o.t0 + LONGEST + (o.kind === 'steps' ? 5 : o.kind === 'list' ? 2 : 0)), at, to }));
}

const headFor = (sents, idea, made = {}) => {   // a head line of words that were said: the sentence the scene stands in, cut to its core
  const s = sents.find(x => idea.t0 >= x.t0 - 0.3 && idea.t0 < x.t1) ?? sents.findLast(x => x.t0 <= idea.t0); if (!s) return '';
  const near = [...s.lines].filter(l => l.t0 <= idea.t0 + 0.4).slice(-2).map(l => tidyHead(l.text)).filter(x => glyphs(x) >= 5 && glyphs(x) <= 26 && !HANG.test(x) && !(made.n != null && made.unit && plain(x).includes(plain(made.unit))));   // the number itself stands below: not twice
  return near[0] ?? '';
};

// job = { lines, duration, cuts, dk103: { inserts } } → { hook, scenes (entries of the sheet), marks, still, shoot, share }
export function planScenes(job, kw, { brand = 'habix', pictures = null, title = null, taken = [] } = {}) {
  const dur = job.duration, lines = job.lines || [], sents = sentencesOf(lines), ins = (job.dk103?.inserts || []).map(i => ({ t0: i.t0, t1: i.t0 + i.dur })), busy = [...ins, ...taken];
  const end = dur - 2, cuts = (job.cuts || []).filter(t => t > 0.1 && t < dur - 0.2), pool = ideas(lines, kw, { brand, pictures }), got = [];
  const len = () => got.reduce((a, g) => a + g.t1 - g.t0, 0), free = (a, b) => b <= end && !busy.some(x => x.t0 < b + 0.4 && x.t1 > a - 0.4) && !got.some(g => g.t0 < b + GAP && g.t1 > a - GAP && !joins(g, a, b));
  // about a second apart: the stage stays up and only the picture on it changes (lib/stages.mjs), so two may follow each other, not three
  const near = (x, y) => x >= -0.02 && x < 1 && y <= CHAIN, joins = (g, a, b) => (near(a - g.t1, b - g.t0) || near(g.t0 - b, g.t1 - a)) && !got.some(o => o !== g && o.t0 < g.t1 + 1.1 && o.t1 > g.t0 - 1.1);
  const usable = i => i.t0 >= 0.9 && free(i.t0, i.t1) && len() + i.t1 - i.t0 <= SHARE * dur && !(i.kind === 'product' && got.some(g => g.id === i.id)) && !(i.kind === 'say' && got.filter(g => g.kind === 'say').length >= Math.max(2, Math.ceil(dur / 16))) && !got.some(g => g.kind === i.kind && !['say', 'product'].includes(i.kind) && Math.abs(g.t0 - i.t0) < 6);
  // the first one first: the picture has to change inside the opening. Then the rest, the best first
  const early = pool.filter(i => i.t0 >= 0.9 && i.t0 <= HOOK + 0.6 && usable(i)).sort((a, b) => b.w - a.w)[0]; if (early && !ins.some(x => x.t0 <= HOOK) && !cuts.some(c => c <= HOOK)) got.push(early);
  for (const i of [...pool].sort((a, b) => b.w - a.w)) if (usable(i)) got.push(i);
  // still a long look at one picture: the best sentence in there goes up word by word
  const stillOf = () => { const M = [0, ...cuts, ...busy.flatMap(b => [b.t0, b.t1]), ...got.flatMap(g => [g.t0, g.t1]), dur].filter(t => t >= 0 && t <= dur).sort((a, b) => a - b); return M.slice(1).map((t, i) => ({ t0: M[i], t1: t })).filter(x => x.t1 - x.t0 > 6); };
  const S = spoken(lines), at = t => wordsAt(lines, S, t), more = pieces(lines).filter(p => p.score >= -1 && p.t1 - p.t0 >= 1.5 && glyphs(p.text) <= 48).sort((a, b) => b.score - a.score);
  for (const x of stillOf()) { const p = more.find(p => p.t0 >= x.t0 + 0.8 && p.t1 + 0.7 <= x.t1 + 0.4 && usable({ kind: 'say', t0: p.t0, t1: p.t1 + 0.7 })); if (p) got.push({ kind: 'say', t0: p.t0, t1: p.t1 + 0.7, at, make: () => ({ kind: 'say' }) }); }
  got.sort((a, b) => a.t0 - b.t0);
  const scenes = got.map(g => { const s = g.make(), head = s.head ?? (['say', 'flip'].includes(g.kind) ? '' : headFor(sents, g, s)); return { at: g.at(g.t0), for: r1(g.t1 - g.t0), ...s, ...(head && !(s.items || []).some(i => plain(i.text) === plain(head)) ? { head } : {}) }; });
  const still = stillOf().map(x => ({ t0: r1(x.t0), t1: r1(x.t1) }));
  return { hook: hookOf(lines, { cuts, inserts: ins, title, scenes: got.map(g => ({ t: g.t0 })) }), before: hookOf(lines, { cuts, inserts: ins, title }).score, scenes, marks: got.map(g => ({ t0: r1(g.t0), t1: r1(g.t1), kind: g.kind })), still, shoot: shootOf(lines, sents).map(x => { const g = got.find(g => x.t > g.t0 - 3 && x.t < g.t1 + 1.5); return g ? { ...x, instead: KIND_TH[g.kind], drawn: r1(g.t0) } : x; }), share: r3(len() / dur) };
}

// ---------- 3. what is worth filming ----------
const ACTS = [
  { id: 'mix', re: /(ชง|เขย่า|ละลาย|เชค)/, what: 'มือเทผงลงแก้วแล้วเขย่าหรือคน', how: 'วางมือถือนิ่งที่ขอบโต๊ะ ใกล้แก้วประมาณหนึ่งฝ่ามือ แสงเข้าจากด้านข้าง', secs: 5, good: 'เห็นของจริงขยับ คนดูเชื่อว่าใช้จริง และภาพไหลลื่นกว่าคนพูดเฉย ๆ', kind: 'product' },
  { id: 'open', re: /(ฉีก|แกะ|ซอง|เม็ด|แคปซูล)/, what: 'ฉีกซองแล้วเทออกมาให้เห็นข้างใน', how: 'ถ่ายลงจากด้านบนตรง ๆ พื้นเรียบสีเดียว มือเข้าออกจากขอบภาพ', secs: 4, good: 'คนดูเห็นขนาดและของข้างในจริง ไม่ต้องนึกเอง', kind: 'product' },
  { id: 'eat', re: /(กิน|ทาน|ดื่ม|มื้อ|อาหาร|ข้าว|ผัก)/, what: 'จานหรือแก้วของมื้อนั้นจริง ๆ แล้วตักหรือยกขึ้นกิน', how: 'ถ่ายเฉียงลงประมาณ 45 องศา ให้เห็นมือกับจาน ไม่ต้องเห็นหน้า', secs: 4, good: 'ภาพอาหารจริงหยุดนิ้วได้ดี และทำให้เรื่องที่พูดเป็นเรื่องใกล้ตัว', kind: 'list' },
  { id: 'move', re: /(ออกกำลัง|ฟิตเนส|เข้าเวท|เล่นเวท|คาร์ดิโอ|วิ่ง|เดิน|ยิม|ขยับ)/, what: 'ตัวเองเดินหรือออกกำลังกายช่วงสั้น ๆ', how: 'พิงมือถือกับขวดน้ำที่พื้น ถอยให้เห็นเต็มตัว แล้วทำท่าเดียวซ้ำ', secs: 6, good: 'ตัดสลับกับตอนพูดแล้วคลิปมีชีวิต คนดูเห็นว่าทำจริงไม่ใช่แค่พูด', kind: 'steps' },
  { id: 'sleep', re: /(นอน|หลับ|ตื่น|Deep Sleep)/i, what: 'ปิดไฟหัวเตียง หรือเปิดม่านตอนเช้า', how: 'ตั้งมือถือปลายเตียง ถ่ายแค่มือกับแสงที่เปลี่ยน ไม่ต้องเห็นตอนนอน', secs: 4, good: 'แสงที่เปลี่ยนบอกเรื่องพักผ่อนได้ทันทีโดยไม่ต้องอธิบาย', kind: 'list' },
  { id: 'app', re: /(แอป|หน้าจอ|คะแนน|กราฟ|สแกน)/, what: 'อัดหน้าจอแอปตอนเลื่อนดูตัวเลขที่พูดถึง', how: 'ใช้ปุ่มอัดหน้าจอของมือถือ เลื่อนช้า ๆ ปิดแจ้งเตือนก่อน และปิดข้อมูลส่วนตัว', secs: 6, good: 'ตัวเลขจริงของเราเองน่าเชื่อกว่าคำพูด', kind: 'photos' },
  { id: 'band', re: /(สายรัด|แบนด์|Band|ใส่ข้อมือ)/i, what: 'ใส่สายรัดที่ข้อมือ แล้วหมุนข้อมือให้เห็นรอบหนึ่ง', how: 'ใกล้ข้อมือ แสงหน้าต่าง พื้นหลังโล่ง', secs: 4, good: 'เห็นขนาดและสีจริงบนข้อมือคนจริง', kind: 'product' },
  { id: 'past', re: /(เมื่อก่อน|สมัยก่อน|แต่ก่อน|ตอนนั้น|เคยเป็น)/, what: 'รูปเก่าของตัวเองจากช่วงที่เล่า 1–3 รูป (ไม่ต้องถ่ายใหม่)', how: 'เลือกรูปที่เห็นหน้าชัด ใช้เฉพาะรูปของตัวเองหรือที่เจ้าของรูปอนุญาต', secs: 3, good: 'เรื่องเล่ามีหลักฐาน คนดูอยากรู้ว่าเกิดอะไรขึ้นต่อ', kind: 'photos' },
  { id: 'work', re: /(ทำงาน|ออฟฟิศ|ขับรถ|เดินทาง|ประชุม)/, what: 'ภาพตัวเองในที่ทำงานหรือระหว่างเดินทาง', how: 'ให้คนอื่นถือถ่ายข้าง ๆ หรือวางมือถือบนโต๊ะ ห้ามถ่ายตอนขับรถเอง', secs: 5, good: 'คนดูเห็นว่าเป็นชีวิตจริงของเรา ไม่ใช่โฆษณา', kind: 'say' },
];
// the caption line itself, with the ones after and before it while it stays short: whole lines, never half a word
const around = (L, l) => { let i = L.indexOf(L.find(x => x.t0 === l.t0)), j = i; if (i < 0) return l.text.trim(); const say = () => L.slice(i, j + 1).map(x => x.text.trim()).join(' '); while (j + 1 < L.length && glyphs(say() + L[j + 1].text) <= 44) j++; while (i > 0 && glyphs(L[i - 1].text + say()) <= 44) i--; return say(); };
export function shootOf(lines, sents = sentencesOf(lines), most = 3) {
  const S = spoken(lines), L = normalise(lines).filter(l => plain(l.text));
  return ACTS.map(a => { const hits = L.filter(l => a.re.test(l.text)); return { a, hits }; }).filter(x => x.hits.length).map(({ a, hits }) => {
    const l = hits[0], w = l.words.find(w => a.re.test(w.w)) ?? l.words[0], s = sents.find(x => l.t0 >= x.t0 - 0.05 && l.t0 < x.t1);
    return { id: a.id, t: r1(w.t), said: around(s?.lines ?? [l], l), n: hits.length, what: a.what, how: a.how, secs: a.secs, good: a.good, instead: KIND_TH[a.kind], insert: { file: `ถ่ายเพิ่ม/${a.id}.mp4`, at: wordsAt(lines, S, l.t0), for: Math.min(a.secs, 4) } };
  }).sort((a, b) => b.n - a.n || a.t - b.t).slice(0, most).sort((a, b) => a.t - b.t);
}

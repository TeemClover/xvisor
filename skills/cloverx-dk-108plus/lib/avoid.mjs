// avoid.mjs: the seconds of a tape or a product film that must not be seen (a misprinted pack, a claim on a box, an address),
// written down once beside the project and held against every cut.
// 23 ธ.ค. 2569: a sachet misprinted "Protien" was on the list of things not to show, and three moments of it were still in a
// finished clip. A person checks from memory; this does not.
//
//   <project>/avoid.json   [ { "file": "tape",      "from": 212.5, "to": 216,    "why": "ซองพิมพ์ผิด Protien" },
//                            { "file": "box4k.mp4", "from": 317.5, "to": 317.93, "why": "คำพิมพ์ผิดทะลุซองขาว" } ]
//   file   "tape" = the talk itself, by the times of the tape (as in edl.py) · or the name of a cutaway's file, by its own times
//   ok     [ "#244.16" ] = shots a person has looked at (the thing is outside their frame), each by the second it starts at in its
//          source: a shot's number changes with every re-cut, that second does not. Another window (zoom, crop) = look again
//
// Used by ./dk108plus direct (before anything is drawn) and ./dk108plus check (on the finished file). It knows seconds, not pictures:
// it says where to look, it does not see the misprint itself.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';

export const AVOID_FILE = 'avoid.json';
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null), r2 = v => +v.toFixed(2);
const key = f => { const n = basename(String(f)).toLowerCase(); return /^tape(\.\w+)?$/.test(n) ? 'tape' : n; };   // DK-103 keeps the talk at src/tape.mp4

// the file as it was written → { list, problems }: a line that cannot be read is said out loud, never skipped quietly
export function readAvoid(raw) {
  const problems = [], list = [];
  if (raw == null) return { list, problems };
  if (!Array.isArray(raw)) return { list, problems: [`${AVOID_FILE}: ต้องเป็นรายการ [ { "file", "from", "to", "why" } ]`] };
  raw.forEach((x, i) => {
    const what = `${AVOID_FILE} ข้อ ${i + 1}`, from = num(x?.from), to = num(x?.to);
    if (!x?.file || from == null || to == null) { problems.push(`${what}: ต้องมี file, from, to (วินาที)`); return; }
    if (to <= from) { problems.push(`${what}: to ต้องมากกว่า from`); return; }
    if (!x.why) problems.push(`${what}: เขียน why ด้วย คนถัดไปจะได้รู้ว่าห้ามเพราะอะไร`);
    list.push({ file: key(x.file), from, to, why: String(x.why ?? 'ห้ามโชว์'), ...(Array.isArray(x.ok) ? { ok: x.ok.map(String) } : {}) });
  });
  return { list, problems };
}

// what of every source is on screen, and when: [{ t0, t1, file, a, b, slot? }] (t = seconds of the clip, a and b = seconds of the source)
//   pieces  DK-103's timeline.pieces: { slot, o0, o1, a, b } of the tape
//   covers  the cutaways: { t, dur, file, ss, rate } or { t, dur, panels: [{ file, ss, rate, t }] } · as "card": the tape stays in view
export function onScreen({ pieces = [], covers = [] } = {}) {
  const full = covers.filter(c => c.as !== 'card').map(c => [c.t, c.t + c.dur]).sort((x, y) => x[0] - y[0]), out = [];
  for (const p of pieces) {
    if (![p.o0, p.o1, p.a, p.b].every(Number.isFinite) || p.o1 <= p.o0) continue;
    let free = [[p.o0, p.o1]];
    for (const [x, y] of full) free = free.flatMap(([u, v]) => (y <= u || x >= v ? [[u, v]] : [[u, x], [y, v]].filter(([m, n]) => n - m > 0.001)));
    const k = (p.b - p.a) / (p.o1 - p.o0);
    for (const [u, v] of free) out.push({ t0: u, t1: v, file: 'tape', a: p.a + (u - p.o0) * k, b: p.a + (v - p.o0) * k, slot: p.slot ?? null, id: `#${r2(p.a)}` });
  }
  for (const c of covers) for (const p of c.panels ?? [c]) {
    if (!p.file || c.unknown) continue;   // an insert DK-103 cut in: its file is known, which seconds of it are not
    const t0 = c.t + (c.panels ? p.t ?? 0 : 0), t1 = c.t + c.dur, ss = p.ss ?? c.ss ?? 0, rate = p.rate ?? c.rate ?? 1;
    if (t1 > t0) out.push({ t0, t1, file: key(p.file), a: ss, b: ss + (t1 - t0) * rate, slot: null, id: `#${r2(ss)}` });
  }
  return out.sort((x, y) => x.t0 - y.t0);
}

// where the two meet, in seconds of the clip. Less than one frame is not seen
export function avoidHits(list, shown, { frame = 1 / 30 } = {}) {
  const hits = [];
  for (const s of shown) for (const x of list) {
    if (x.file !== s.file || x.ok?.includes(s.id)) continue;
    const a = Math.max(x.from, s.a), b = Math.min(x.to, s.b), k = (s.t1 - s.t0) / (s.b - s.a);
    if (!(b - a > 0) || (b - a) * k < frame * 0.9) continue;
    const t = r2(s.t0 + (a - s.a) * k), t1 = r2(s.t0 + (b - s.a) * k), last = hits.at(-1);
    if (last && last.why === x.why && last.file === x.file && t - last.t1 < 0.1) { last.t1 = Math.max(last.t1, t1); continue; }
    hits.push({ t, t1, file: x.file, from: r2(a), to: r2(b), why: x.why, slot: s.slot, id: s.id });
  }
  return hits.sort((x, y) => x.t - y.t);
}

// the list beside a project held against one cut of it → { list, problems, hits } · null: the project keeps no list
export async function avoidIn(project, ep, covers = []) {
  const f = join(project, AVOID_FILE);
  if (!existsSync(f)) return null;
  let raw; try { raw = JSON.parse(await readFile(f, 'utf8')); } catch (e) { return { list: [], hits: [], problems: [`อ่าน ${AVOID_FILE} ไม่ได้: ${e.message}`] }; }
  const { list, problems } = readAvoid(raw), tl = await readFile(join(project, 'build', ep, 'timeline.json'), 'utf8').then(JSON.parse).catch(() => null);
  const cut = (tl?.inserts ?? []).filter(i => !/^behind/.test(i.fit ?? '')).map(i => ({ t: i.t0, dur: i.dur, file: i.file, ...(i.ss != null ? { ss: i.ss } : { unknown: true }), ...(/card/.test(i.fit ?? '') ? { as: 'card' } : {}) }));
  return { list, problems, hits: avoidHits(list, onScreen({ pieces: tl?.pieces ?? [], covers: [...cut, ...covers] })) };
}
export const avoidSay = h => `${h.file === 'tape' ? 'เทป' : h.file} วินาที ${h.from}–${h.to} จดไว้ว่าห้ามโชว์: ${h.why}`;
export const avoidFix = h => `เปิดดูวินาทีนี้ เห็นจริง = เปลี่ยนช่วงหรือซูมให้พ้นกรอบ · ไม่เห็น = ใส่ "ok": ["${h.id}"] ในบรรทัดนั้นของ ${AVOID_FILE}`;

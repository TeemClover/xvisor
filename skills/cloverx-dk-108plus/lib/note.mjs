// DK-108 Plus → review room: the Editor Note of one finished clip, drafted from what the cut really holds.
// The team's rule (3 Dec 2026): every clip sent for review carries an Editor Note with five parts
//   look    moments to watch or decide on, each with a time in the clip
//   insert  inserts the maker asks for
//   ending  why the clip ends where it does
//   words   words to be careful with
//   wrong   what is known to be wrong
// Every line comes from data of the cut: DK-103's timeline (what is said when, shots, inserts, the ending), DK-108 Plus's
// plan (title, big words, whole-frame scenes, camera moves), the risk list (rv risk) and the maker's own check= /
// risk= notes in edl.py. A part with no data is left out: nothing is made up, and a person reads the draft before
// it is sent. The result is exactly the `editor_note` argument of the connector tools add_content_draft and
// set_editor_note (cleanEditor in src/tomcontent/model.ts of the office repo keeps it as it is):
//   { look: [{ t: "0:05.2", text }], insert: [{ t?, text }], ending: "…", words: [{ t?, text }], wrong: [{ t?, text }] }
// Pure logic, no files (lib/notefiles.mjs reads and writes, tools/note.mjs is the command, tools/selftest.mjs tests this).
import { normalise, findMoments } from './director.mjs';
import { isOpen, OPEN_ENDS } from './autoedl.mjs';

// the review room's own limits (EDITOR_ITEMS, EDITOR_TEXT_MAX, EDITOR_ENDING_MAX) · look: how many moments a draft names
export const LIMITS = { items: 8, text: 200, ending: 300, look: 6 };
export const PARTS = [['look', 'ช่วงที่อยากให้ดู / ตัดสินใจ'], ['insert', 'Insert ที่อยากขอ'], ['ending', 'เหตุผลที่ตัดจบ'], ['words', 'คำที่ต้องระวัง'], ['wrong', 'จุดที่ผิด']];
const LISTS = ['look', 'insert', 'words', 'wrong'];
const LEVEL = { red: 'แดง', amber: 'ส้ม', yellow: 'เหลือง' }, ORDER = { red: 0, amber: 1, yellow: 2 };
const LONG_SHOT = 12;   // seconds on one camera angle before a draft asks for an insert (Auto-EDL's longest shot)
const MARK = /[ัิ-ฺ็-๎]/;   // Thai marks that sit on the letter before them
const TIME = /^\d+(:\d{1,2}){0,2}(\.\d+)?$/;

const chars = s => [...s].length;
export const tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim();
// one line of at most `max` characters; a longer one ends in … (never between a letter and its mark)
export function fit(s, max = LIMITS.text) {
  const t = tidy(s), a = [...t];
  if (a.length <= max) return t;
  let cut = max - 1;
  while (cut > 1 && MARK.test(a[cut])) cut--;
  return a.slice(0, cut).join('').trimEnd() + '…';
}
// seconds → the time the review room reads ("0:05", "1:02.4"): tenths of a second, like its own cleanTime
export function clock(t) {
  const d = Math.max(0, Math.round(t * 10)), m = Math.floor(d / 600), s = Math.floor((d % 600) / 10), f = d % 10;
  return `${m}:${String(s).padStart(2, '0')}${f ? '.' + f : ''}`;
}
export const secs = t => (typeof t === 'number' ? t : String(t).trim().split(':').reduce((a, p) => a * 60 + Number(p), 0));
const q = (s, max = 46) => `“${fit(s, max)}”`;
// the order the review room keeps a list in: by time, lines without a time last (a stable sort, like cleanEditor's)
const byTime = list => [...list].sort((a, b) => (a.t == null ? Infinity : secs(a.t)) - (b.t == null ? Infinity : secs(b.t)));
const bare = s => tidy(s).replace(/[\s·*.,'"‘’“”]/g, '');

// "a · b 'c · d' · e" → ["a", "b 'c · d'", "e"]: the dot that separates items, never one inside a quotation
export function splitItems(text) {
  const t = tidy(text), out = [];
  let cur = '', open = null;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (open) { if (ch === open) open = null; } else if (ch === '‘') open = '’'; else if (ch === '“') open = '”'; else if (ch === '"') open = '"';
    else if (ch === "'" && (i === 0 || /[\s(]/.test(t[i - 1]))) open = "'";   // an apostrophe inside a word opens nothing
    if (!open && ch === '·' && t[i - 1] === ' ' && t[i + 1] === ' ') { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return (open ? t.split(/\s+·\s+/) : out).map(tidy).filter(Boolean);   // a quotation never closed: fall back to every dot
}

// a maker's note ("a · b · c") → its items; where an item quotes words of the clip, the time those words are said
function makerItems(text, { lines, tags = [], title, off }) {
  const all = lines.map(l => bare(l.text)), joined = all.join(''), starts = [];
  let n = 0;
  for (const s of all) { starts.push(n); n += s.length; }
  return splitItems(text).map(item => {
    let t = null;
    for (const m of item.matchAll(/['‘“"]([^'’”"]{2,})['’”"]/g)) {
      const frag = bare(m[1]);
      if ([...frag].length < 4) continue;   // "กัส" would match inside other words
      const at = joined.indexOf(frag);
      if (at >= 0) { t = lines[starts.findLastIndex(x => x <= at)].t0; break; }
      const tg = tags.find(x => bare(x.text).includes(frag));
      if (tg) { t = tg.t; break; }
      if (title && bare(title).includes(frag)) { t = off; break; }
    }
    return { t, text: item };
  });
}

// job  = what the clip was designed from (lib/dk103.mjs fromDk103, or a job.json): title, nameTag, lines, cuts, loop, body, dk103
// plan = the design that was rendered (after edits): cuts with their camera move, fx scenes, style.heroes, trim
// risk = null when no risk check has run · [] when it ran and found nothing · [{ level, label, word, where, t, fix }]
// meta = the clip's own notes in edl.py: { check, risk, pieces: [{ cont }] } · cfg = project.json · render = { fxFailed, editErrors }
export function draftNote({ job, plan = null, lib = null, risk = null, meta = null, cfg = null, render = null, maxLook = LIMITS.look } = {}) {
  const total = plan?.duration ?? job.duration ?? 0;
  const off = plan?.trim ? plan.trim[0] : 0, end = plan?.trim ? Math.min(plan.trim[1], total) : total, dur = end - off;
  const inClip = t => t >= off - 0.05 && t < end - 0.05;
  const T = t => clock(Math.max(0, t - off));
  const lines = normalise(job.lines || []).map(l => ({ t0: l.t0, t1: l.t1, text: tidy(String(l.text ?? '').replace(/\*/g, '')) })).filter(l => l.text && l.t1 > off + 0.05 && l.t0 < end - 0.05);
  const dk = job.dk103 || {};
  const lookName = id => lib?.looks?.find(l => l.id === id)?.name ?? null;
  // the words said from line i on: enough of them to recognise the moment
  const phrase = (i, min = 16, max = 46) => {
    let s = '';
    for (let k = i; k >= 0 && k < lines.length && k < i + 3 && chars(s) < min; k++) { if (k > i && lines[k].t0 - lines[k - 1].t1 > 1) break; s = tidy(s + ' ' + lines[k].text); }
    return fit(s, max);
  };
  const lineAt = t => { const k = lines.findIndex(l => l.t1 > t + 0.05); return k < 0 ? lines.length - 1 : k; };   // the line being said at t, or the next one
  const said = t => (lines.length ? phrase(lineAt(t)) : '');
  // the last words of the clip, and where they start
  const closing = (() => {
    if (!lines.length) return null;
    let s = '', first = lines.length - 1;
    for (let k = lines.length - 1; k >= 0 && k > lines.length - 4 && chars(s) < 20; k--) { if (k < lines.length - 1 && lines[k + 1].t0 - lines[k].t1 > 1) break; s = tidy(lines[k].text + ' ' + s); first = k; }
    return { text: fit(s, 60), t: lines[first].t0, t1: lines.at(-1).t1, open: isOpen(lines.at(-1).text) ? OPEN_ENDS.filter(w => tidy(lines.at(-1).text).replace(/[\s…]+$/, '').endsWith(w)).sort((a, b) => b.length - a.length)[0] : null };
  })();

  const titleText = job.title ? tidy([job.title.lead, job.title.key].filter(Boolean).join(' ').replace(/\*/g, '')) : '';
  const titleOn = !!titleText && (plan ? !!plan.style?.title : true) && off < 0.5;
  const tagsOn = (plan ? !!plan.style?.nameTag : true);
  const tags = tagsOn ? (job.nameTags?.length ? job.nameTags : job.nameTag ? [job.nameTag] : []).filter(t => t?.name && inClip(t.t0 ?? 0))
    .map(t => ({ t: t.t0 ?? 0, name: t.name, text: [t.name, t.role].filter(Boolean).join(' ') })).sort((a, b) => a.t - b.t) : [];
  const checks = meta?.check ? makerItems(meta.check, { lines, tags, title: titleOn ? titleText : '', off }) : [];

  // ---------- look: the hook, what the maker wants checked, scenes, the ending, then inserts / cuts / numbers / pictures ----------
  const cuts = (plan?.cuts ?? (job.cuts || []).map(t => ({ t }))).map(c => (typeof c === 'number' ? { t: c } : c)).filter(c => inClip(c.t) && c.t - off > 0.3 && end - c.t > 0.3).sort((a, b) => a.t - b.t);
  const ins = (dk.inserts || []).filter(i => inClip(i.t0)).sort((a, b) => a.t0 - b.t0);
  const insEdge = t => ins.some(i => Math.abs(t - i.t0) < 0.08 || Math.abs(t - (i.t0 + i.dur)) < 0.08);
  const fx = (plan?.fx || []).filter(f => inClip(f.t0)).sort((a, b) => a.t0 - b.t0);
  const heroes = (plan?.style?.heroes || []).filter(h => inClip(h.t)).sort((a, b) => a.t - b.t).map(h => ({ ...h, kind: h.kind ?? (h.look?.startsWith('prod-') ? 'product' : h.look?.startsWith('fx-') ? 'fx' : 'hero'),
    behind: (plan.items || []).some(it => it.g === h.g && it.layer === 'behind' && (it.type === 'text' || it.type === 'count')) }));

  const hook = titleOn || lines.length ? { t: off, text: 'ฮุค: ' + [titleOn ? `หัวเรื่อง ${q(titleText)}` : '', lines.length ? `${titleOn ? 'ขึ้นพร้อม' : ''}ประโยคเปิด ${q(phrase(0, 24, 50), 50)}` : ''].filter(Boolean).join(' ') } : null;
  const pools = {
    check: checks.filter(c => c.t != null).map(c => ({ t: c.t, text: 'ให้ตรวจ: ' + c.text, src: c })),
    fx: fx.map(f => ({ t: f.t0, text: `ฉากพิเศษทั้งเฟรม ${q(lookName(f.id) ?? f.id)} (${f.id}) ${(f.t1 - f.t0).toFixed(1)} วิ${f.params?.on ? ` ตรงคำ ${q(f.params.on, 30)}` : ''} ดูว่าไม่บังหน้าและสินค้า` })),
    end: closing && dur - (closing.t - off) > 0.2 ? [{ t: closing.t, text: `ประโยคปิด ${q(closing.text, 60)}${job.loop && !dk.end ? ' แล้ววนกลับต้นคลิป ดูรอยต่อภาพและเสียง' : dk.end ? ' ก่อนฉากปิดท้าย' : ''}` }] : [],
    insert: [],
    // with DK-103's own list a cut here is a new shot; without it a cut may be the edge of an insert, so it is only called a cut.
    // Two cuts within a third of a second are one moment (an insert ends as the next shot starts): the later one stands for both.
    cut: cuts.filter((c, k, all) => !insEdge(c.t) && !(all[k + 1] && all[k + 1].t - c.t < 0.34 && !insEdge(all[k + 1].t)))
      .map(c => { const name = c.fx ? lookName('cut-' + c.fx) : null; return { t: c.t, text: `${job.dk103 ? 'คัทต่อช็อต' : 'คัท'}${name ? ` (ท่ากล้อง ${name})` : ''}${lines.length ? ` ต่อด้วย ${q(said(c.t), 40)}` : ''}` }; }),
    number: heroes.filter(h => h.kind === 'number').map(h => ({ t: h.t, text: `ตัวเลขบนจอ ${q(h.word, 30)}${h.count ? ' แบบนับขึ้น' : ''}${h.behind ? ' อยู่หลังตัวคน' : ''} ตรวจว่าตรงกับเสียงพูด` })),
    // a clip of several people: the names in one line, so the reviewer checks each name is on the right person
    tags: tags.length > 1 ? [{ t: tags[0].t, text: fit(`ป้ายชื่อ ${tags.length} คน: ${tags.map(x => `${x.name} ${T(x.t)}`).join(' · ')} ตรวจว่าชื่อตรงกับคนที่พูดตอนนั้น`, 200) }] : [],
    product: heroes.filter(h => h.kind === 'product').map(h => ({ t: h.t, text: `ภาพสินค้า ${q(h.word, 30)} ขึ้นจอ ตรวจว่าตรงกับสินค้าที่พูดถึง` })),
    behind: heroes.filter(h => h.kind === 'hero' && h.behind).map(h => ({ t: h.t, text: `คำใหญ่ ${q(h.word, 30)} อยู่หลังตัวคน ดูว่าอ่านออก` })),
    hero: heroes.filter(h => h.kind === 'hero' && !h.behind).map(h => ({ t: h.t, text: `คำใหญ่ ${q(h.word, 30)}${lookName(h.look) ? ` (แบบ ${lookName(h.look)})` : ''}` })),
  };
  // pictures that follow each other without a gap are one run (a BF/AF sequence is five lines otherwise)
  for (const i of ins) {
    const last = pools.insert.at(-1), name = String(i.file ?? '').split('/').pop();
    if (last && Math.abs(last.b - i.t0) < 0.12) { last.b = i.t0 + i.dur; last.names.push(name); } else pools.insert.push({ t: i.t0, b: i.t0 + i.dur, names: [name] });
  }
  for (const r of pools.insert) r.text = `ภาพแทรก ${r.names.length > 1 ? `${r.names.length} ชิ้นต่อกัน (${r.names[0]} … ${r.names.at(-1)})` : r.names[0]} ${(r.b - r.t).toFixed(1)} วิ${lines.length ? ` ทับเสียงพูด ${q(said(r.t), 36)}` : ''} ดูว่าตรงกับที่พูด`;
  // a look that plays with the background on a shot that did not pass the check (it was locked in, or the check was off):
  // the first thing after the hook for the reviewer to look at
  const WHY = { flick: 'ขอบตัวคนสั่น', soft: 'ตัดตัวคนไม่ขาด', move: 'พื้นหลังขยับ' };
  pools.bg = (plan?.style?.bg?.used || []).filter(u => u.state !== 'ok' && inClip(u.t)).sort((a, b) => a.t - b.t)
    .map(u => ({ t: u.t, text: `แบบเล่นกับพื้นหลัง ${q(lookName(u.look) ?? u.look, 30)}: ${u.state === 'risky' ? `ช็อตนี้วัดได้ว่า${u.why.map(w => WHY[w] ?? w).join(' และ')}` : 'ช็อตนี้ยังไม่ได้วัดพื้นหลัง'} ดูขอบตัวคนและพื้นหลังช่วงนี้` }));
  const look = [];
  const take = (list, n = 1) => { while (n-- > 0 && list.length && look.length < maxLook) look.push(list.shift()); };
  if (hook) look.push(hook);
  take(pools.bg, 2); take(pools.check, 2); take(pools.tags, 1); take(pools.fx, 2); take(pools.end, 1);
  const turn = ['insert', 'cut', 'number', 'product', 'behind', 'fx'];   // one of each in turn, so a draft is not six cuts
  while (look.length < maxLook && turn.some(k => pools[k].length)) for (const k of turn) take(pools[k]);
  if (look.length < 3) take(pools.hero, 3 - look.length);   // a clip with no cut and no scene: name its big words rather than say nothing

  // ---------- insert: a long stretch on one camera angle is where the maker would ask for pictures ----------
  const insert = [];
  const speechEnd = Math.min(end, job.body ?? end);
  const marks = [...new Set([off, speechEnd, ...cuts.map(c => c.t), ...fx.flatMap(f => [f.t0, f.t1]), ...ins.flatMap(i => [i.t0, i.t0 + i.dur])].filter(t => t >= off && t <= speechEnd))].sort((a, b) => a - b);
  const long = marks.slice(1).map((b, k) => ({ a: marks[k], b })).filter(s => s.b - s.a > LONG_SHOT && lines.some(l => l.t0 < s.b && l.t1 > s.a)).sort((p, r) => (r.b - r.a) - (p.b - p.a)).slice(0, 2);
  for (const s of long) {
    const kw = lib?.keywords, here = (job.lines || []).filter(l => l.t0 < s.b && l.t1 > s.a);
    const prods = kw ? [...new Set(findMoments(here, kw, { brand: job.brand ?? 'habix' }).moments.flatMap(m => (m.products || []).filter(p => !p.generic).map(p => p.label)))] : [];
    insert.push({ t: s.a, text: `ภาพมุมเดียวยาว ${Math.round(s.b - s.a)} วิ (${T(s.a)}–${T(s.b)}) ไม่มีภาพแทรก ขอภาพหรือคลิปประกอบช่วงนี้ถ้ามี${prods.length ? ` · ช่วงนี้พูดถึง ${prods.slice(0, 4).join(', ')}` : ''}` });
  }

  // ---------- ending ----------
  let ending = '';
  if (closing) {
    const cardSecs = dk.end ? Math.max(0, total - (job.body ?? total)) : 0, cardTitle = dk.end ? tidy(String(dk.end.title ?? '').replace(/\*/g, '')) : '';
    const bits = [`จบที่ประโยค ${q(closing.text, 60)} (${T(closing.t)}–${T(closing.t1)})`];
    if (plan?.trim && end < total - 0.3) bits.push(`ตัดท้ายออก ${(total - end).toFixed(1)} วิ ด้วย trim`);
    else if (dk.end) bits.push(`ต่อด้วยฉากปิดท้าย${cardTitle ? ` ${q(cardTitle, 50)}` : ''}${cardSecs ? ` ${cardSecs.toFixed(1)} วิ` : ''}`);
    else if (job.loop) bits.push(`ไม่มีฉากปิด ตั้งใจให้คลิปวนกลับไป${lines.length > 1 ? `ประโยคเปิด ${q(phrase(0, 24, 50), 50)}` : 'ต้นคลิป'} ทันที (ตอนจบแบบ loop ของ DK-103)`);
    bits.push(closing.open ? `ประโยคสุดท้ายลงท้ายด้วยคำเชื่อม “${closing.open}” ฟังเหมือนยังพูดไม่จบ ให้ตัดสินใจ` : 'ประโยคสุดท้ายไม่ค้างที่คำเชื่อม');
    bits.push(`ยาวรวม ${dur.toFixed(1)} วิ`);
    ending = fit(bits.join(' · '), LIMITS.ending);
  }

  // ---------- words: the risk list, red first, and what the maker wrote about risk ----------
  const hits = (risk || []).filter(h => h.t == null || inClip(h.t)).sort((a, b) => (ORDER[a.level] ?? 3) - (ORDER[b.level] ?? 3) || (a.t ?? -1) - (b.t ?? -1));
  const big = w => heroes.some(h => h.kind !== 'fx' && h.word && w && (bare(h.word).includes(bare(w)) || bare(w).includes(bare(h.word))));
  // one line per rule: its words with the time each is said (five of them at most, then a count), and what the rule says to do
  const groups = new Map();
  for (const h of hits) { const k = `${h.level}|${h.rule ?? h.label}`; if (!groups.has(k)) groups.set(k, { level: h.level, label: tidy(h.label), fix: tidy(h.fix ?? ''), hits: [] }); groups.get(k).hits.push(h); }
  const groupLine = g => {
    const list = [...g.hits].sort((a, b) => (a.t ?? -1) - (b.t ?? -1)), first = list.find(h => h.t != null);
    const said = list.slice(0, 5).map(h => `${q(h.word, 30)}${h.t != null ? ` ${T(h.t)}` : ''}${h.where && !/^ซับ/.test(h.where) ? ` (${h.where})` : ''}${big(h.word) ? ' (ขึ้นเป็นคำใหญ่บนจอ)' : ''}`).join(' · ');
    const head = `${LEVEL[g.level] ?? g.level} · ${g.label}: ${said}${list.length > 5 ? ` · อีก ${list.length - 5} คำ` : ''}`;
    return { ...(first ? { t: first.t } : {}), level: g.level, text: g.fix && chars(head) + chars(g.fix) + 3 <= LIMITS.text ? `${head} → ${g.fix}` : head };
  };
  const lineOf = lvl => [...groups.values()].filter(g => (lvl === 'red') === (g.level === 'red')).map(groupLine);
  const makerRisk = meta?.risk ? splitItems(meta.risk).map(x => ({ text: 'คนตัดจดไว้: ' + x })) : [];
  let words = [...lineOf('red'), ...makerRisk, ...lineOf('rest')];
  if (risk == null) words.push({ text: 'ยังไม่ได้ตรวจคำเสี่ยงของคลิปนี้ (ไม่มีผล rv risk ของ DK-103 และไม่พบรายการคำเสี่ยงในเครื่อง) ต้องให้คนอ่านซับทั้งคลิปก่อนปล่อย' });

  // ---------- wrong: what the maker already knows is off, and what the build itself says ----------
  let wrong = [...pools.check.map(c => ({ t: c.t, text: c.src.text })), ...checks.filter(c => c.t == null).map(c => ({ text: c.text }))];
  for (const f of render?.fxFailed || []) wrong.push({ ...(f.t0 != null && inClip(f.t0) ? { t: f.t0 } : {}), text: `ฉากพิเศษ ${f.id} เรนเดอร์ไม่ผ่าน ช่วงนั้นเป็นตัวหนังสือปกติแทน` });
  for (const e of render?.editErrors || []) wrong.push({ text: 'การแก้ที่สั่งไว้ทำไม่ได้: ' + e });
  (dk.pieces || []).forEach((p, k, all) => {
    // a shot that stops on a connector, when the maker did not say the next shot finishes the sentence (DK-103 warns the same way)
    if (p.q || k === all.length - 1 || !meta?.pieces || meta.pieces[k]?.cont || p.o1 == null) return;
    const last = lines.filter(l => l.t0 >= p.o0 - 0.05 && l.t0 < p.o1 - 0.05).at(-1);
    if (last && isOpen(last.text)) wrong.push({ t: last.t0, text: `ช็อตที่ ${k + 1} จบกลางประโยค ${q(last.text, 40)} (ลงท้ายด้วยคำเชื่อม) ตรวจว่าตั้งใจ` });
  });
  if (cfg && !plan?.trim) {
    const lo = Number(cfg.len_min ?? 45), hi = Number(cfg.len_max ?? 60);
    if (dur < lo || dur > hi) wrong.push({ text: `ความยาว ${dur.toFixed(1)} วิ อยู่นอกช่วง ${lo}–${hi} วิ ที่โปรเจกต์ตั้งไว้` });
  }

  // ---------- the note: only the parts that have something, each within the room's limits ----------
  const left = {};
  const cap = (list, key, more) => {
    if (list.length <= LIMITS.items) return list;
    left[key] = list.length - (LIMITS.items - 1);
    return [...list.slice(0, LIMITS.items - 1), { text: `อีก ${left[key]} ข้อไม่ได้ใส่ (เกิน ${LIMITS.items} ข้อ) ${more}` }];
  };
  words = cap(words, 'words', 'ดูครบใน build/risk.json และ risk= ใน edl.py');
  wrong = cap(wrong, 'wrong', 'ดูครบใน check= ของตอนนี้ใน edl.py');
  const point = p => ({ ...(p.t != null ? { t: T(p.t) } : {}), text: fit(p.text) });
  const note = {};
  if (look.length) note.look = byTime(look.map(point));
  if (insert.length) note.insert = byTime(insert.map(point));
  if (ending) note.ending = ending;
  if (words.length) note.words = byTime(words.map(point));
  if (wrong.length) note.wrong = byTime(wrong.map(point));
  return { note: Object.keys(note).length ? note : null, info: { duration: +dur.toFixed(2), title: titleText, left, unused: Object.fromEntries(Object.entries(pools).filter(([k, v]) => k !== 'hero' && v.length).map(([k, v]) => [k, v.length])) } };
}

// what the review room would refuse or change: an empty list = cleanEditor takes the note exactly as it is
export function checkNote(note) {
  const bad = [];
  if (!note || typeof note !== 'object' || Array.isArray(note)) return ['Editor Note ต้องเป็น object'];
  const keys = PARTS.map(p => p[0]);
  for (const k of Object.keys(note)) if (!keys.includes(k)) bad.push(`มีช่อง "${k}" ที่ห้องตรวจไม่รู้จัก`);
  if (note.ending !== undefined) {
    if (typeof note.ending !== 'string' || !note.ending || tidy(note.ending) !== note.ending) bad.push('ending ต้องเป็นข้อความบรรทัดเดียว ไม่ว่าง');
    else if (chars(note.ending) > LIMITS.ending) bad.push(`ending ยาวเกิน ${LIMITS.ending} ตัวอักษร`);
  }
  for (const k of LISTS) {
    const list = note[k];
    if (list === undefined) continue;
    if (!Array.isArray(list) || !list.length) { bad.push(`${k} ต้องเป็นรายการที่มีอย่างน้อย 1 ข้อ (ไม่มีให้เว้นทั้งช่อง)`); continue; }
    if (list.length > LIMITS.items) bad.push(`${k} เกิน ${LIMITS.items} ข้อ`);
    list.forEach((p, i) => {
      const at = `${k} ข้อ ${i + 1}`;
      if (!p || typeof p !== 'object' || Object.keys(p).some(x => x !== 't' && x !== 'text')) return bad.push(`${at}: ต้องเป็น { t, text }`);
      if (typeof p.text !== 'string' || !p.text || tidy(p.text) !== p.text) bad.push(`${at}: text ต้องเป็นข้อความบรรทัดเดียว ไม่ว่าง`);
      else if (chars(p.text) > LIMITS.text) bad.push(`${at}: ยาวเกิน ${LIMITS.text} ตัวอักษร`);
      if (p.t === undefined) { if (k === 'look') bad.push(`${at}: look ต้องมีเวลาทุกข้อ`); return; }
      if (typeof p.t !== 'string' || p.t.length > 10 || !TIME.test(p.t) || secs(p.t) > 3 * 3600) return bad.push(`${at}: เวลา "${p.t}" ไม่ถูก (เช่น 0:12)`);
      if (clock(secs(p.t)) !== p.t) bad.push(`${at}: เวลา "${p.t}" จะถูกเขียนใหม่เป็น ${clock(secs(p.t))}`);
    });
    if (JSON.stringify(byTime(list)) !== JSON.stringify(list)) bad.push(`${k} ต้องเรียงตามเวลา ข้อที่ไม่มีเวลาอยู่ท้าย`);
  }
  if (!keys.some(k => note[k] !== undefined)) bad.push('Editor Note ว่างทุกช่อง');
  return bad;
}

// the draft as a person reads it before saying yes
export function noteText(note) {
  const out = [];
  for (const [key, label] of PARTS) {
    out.push(label);
    const v = note?.[key];
    if (v === undefined) out.push('  (ไม่มีข้อมูล เว้นไว้)');
    else if (typeof v === 'string') out.push('  ' + v);
    else for (const p of v) out.push(`  ${(p.t ?? '–').padEnd(6)} ${p.text}`);
  }
  return out.join('\n');
}
export const noteCount = note => LISTS.reduce((n, k) => n + (note?.[k]?.length ?? 0), 0) + (note?.ending ? 1 : 0);

// DK-108 Plus Auto-EDL: a raw tape that DK-103 has transcribed (rv prep) → episodes → an edl.py DK-103 can build.
// What it decides on its own: where sentences start and end, which stretches the footage ledger says are
// already used (left out), which words the transcript is known to get wrong (fixed), how the tape splits into
// episodes of the right length that end on a finished sentence, which sentence opens each episode, the
// subtitle lines and a draft title. What it leaves to a person: choosing episodes, the final title, the name tag.
// Pure logic, no files: tools/autoedl.mjs reads and writes, tools/selftest.mjs tests this.
import { findMoments } from './director.mjs';

// a shot whose last subtitle ends like this is cut mid-sentence (same list as DK-103 build.py OPEN_ENDS)
export const OPEN_ENDS = ['แล้วก็', 'แล้ว ก็', 'แต่', 'แต่ว่า', 'เพราะ', 'เพราะว่า', 'ว่า', 'ก็คือ', 'คือ', 'และ', 'ที่', 'ของ', 'กับ', 'ให้', 'ถ้า', 'ซึ่ง', 'หรือ', 'ตอนที่'];
// a sentence that starts like this leans on the one before it: never the first thing a viewer hears
const LEANS = ['แล้วก็', 'แล้ว', 'แต่', 'เพราะ', 'ซึ่ง', 'ก็คือ', 'คือ', 'และ', 'หรือ', 'ก็', 'ส่วน', 'โดย', 'เพื่อ', 'จึง', 'ทำให้', 'เช่น', 'อย่างเช่น', 'อันนี้', 'อันนั้น', 'ตัวนี้', 'เขา', 'มัน'];
const GLUE = ['แล้วก็', 'ก็คือ', 'ซึ่ง', 'เพราะ', 'แต่', 'และ', 'หรือ'];   // strong enough to join two transcript segments across a short pause
const FINAL = /(ครับ|ค่ะ|คะ|ครับผม|นะครับ|นะคะ|เลย|ด้วย|เนอะ|แล้ว|เนี่ย)$/;
// endings DK-103 does not flag but that still leave a thought hanging ("ก็จะมีแค่ …", "เรียกว่า …"): the planner joins or drops them
const HANGS = ['แค่', 'จะ', 'ก็', 'เป็น', 'อยู่ที่', 'คือว่า', 'เช่น', 'โดย', 'เพื่อ', 'จาก', 'ใน', 'ทั้ง', 'ตัว', 'เรียกว่า', 'ประมาณ', 'เกือบ', 'ก็จะ', 'แล้วก็คือ', 'มีทั้ง', 'ที่จะ', 'ไม่ใช่', 'หรือว่า'];
const tidy = s => String(s || '').replace(/\s+/g, ' ').trim();
const bare = s => tidy(s).replace(/[\s…]+$/, '');
export const isOpen = text => { const t = bare(text); return OPEN_ENDS.some(w => t.endsWith(w)) && !t.endsWith('กว่า') && !t.endsWith('เวลา'); };
const hangs = text => { const t = bare(text); return isOpen(t) || HANGS.some(w => t.endsWith(w)); };
const leans = text => LEANS.some(w => tidy(text).startsWith(w));
const vis = s => [...s].filter(c => !/[ัิ-ฺ็-๎]/.test(c)).length;   // Thai marks take no column
const mmss = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

// ---------- 1. sentences ----------
// segments: Whisper's [{start, end, text, words: [{word, start, end}]}] (work/transcript/a16.json)
export function toSentences(segments, { maxLen = 14 } = {}) {
  const segs = segments.map(s => ({ a: s.start, b: s.end, text: tidy(s.text), marks: (s.words || []).map(w => [w.start, w.end]) })).filter(s => s.text && s.b > s.a);
  const out = [];
  let cur = null;
  for (const s of segs) {
    if (!cur) { cur = { ...s, marks: [...s.marks] }; continue; }
    const gap = s.a - cur.b, len = s.b - cur.a;
    const join = len <= maxLen + 6 && (hangs(cur.text)                       // "…แล้วก็" must get its ending
      || (len <= maxLen && gap < 0.45 && (GLUE.some(w => s.text.startsWith(w)) && gap < 0.3 ? true : FINAL.test(bare(cur.text)) ? gap < 0.15 : gap < 0.2)));
    if (join) { cur.b = s.b; cur.text = tidy(cur.text + ' ' + s.text); cur.marks.push(...s.marks); } else { out.push(cur); cur = { ...s, marks: [...s.marks] }; }
  }
  if (cur) out.push(cur);
  return out.map((s, i) => ({ i, a: +s.a.toFixed(2), b: +s.b.toFixed(2), text: s.text, voiced: +voiced(s.marks, s.a, s.b).toFixed(2) }));
}
// seconds of speech in [a,b]: pauses over 0.26 s are cut by DK-103, each kept stretch gets a 0.07 s margin
export function voiced(marks, a, b, gap = 0.26, margin = 0.07) {
  let tot = 0, cur = null;
  for (const [s, e] of [...marks].sort((p, q) => p[0] - q[0])) {
    if (e <= a || s >= b) continue;
    const x = Math.max(a, s), y = Math.min(b, e);
    if (cur && x - cur[1] <= gap) cur[1] = Math.max(cur[1], y); else { if (cur) tot += cur[1] - cur[0] + 2 * margin; cur = [x, y]; }
  }
  if (cur) tot += cur[1] - cur[0] + 2 * margin;
  return marks.length ? Math.min(tot, b - a) : (b - a) * 0.85;
}

// ---------- 2. words the transcript is known to get wrong ----------
// fixes = { spots: [{t, wrong, right}], always: [{wrong, right}] } from the footage ledger; spell = brand names as said → as written
export function fixText(text, a, b, fixes = {}, spell = {}) {
  let out = text;
  const applied = [];
  const sub = (wrong, right, why) => {
    if (!wrong || !out.includes(wrong) || right.includes(wrong) && out.includes(right)) return;
    const latin = /[A-Za-z]/.test(right);
    // a name in Latin letters sits apart from the Thai around it: "ทานกัสทุกวัน" → "ทาน G.U.S.+ ทุกวัน"
    out = out.split(wrong).map((part, k, arr) => (k < arr.length - 1 ? part + (latin && /[฀-๿]$/.test(part) ? ' ' : '') + right + (latin && /^[฀-๿]/.test(arr[k + 1]) ? ' ' : '') : part)).join('');
    applied.push({ wrong, right, why });
  };
  for (const f of fixes.spots || []) if (f.t >= a - 1 && f.t <= b + 1) sub(f.wrong, f.right, 'จุดเดิมที่เคยแก้');
  for (const f of fixes.always || []) sub(f.wrong, f.right, 'ผิดแบบนี้แทบทุกครั้งในเทปนี้');
  for (const [wrong, right] of Object.entries(spell).sort((p, q) => q[0].length - p[0].length)) sub(wrong, right, 'ชื่อสินค้าสะกดตามรายการ');
  return { text: tidy(out), applied };
}

// ---------- 3. subtitle lines ----------
const seg = new Intl.Segmenter('th', { granularity: 'word' });
const TH = /[฀-๿]/;
function tokens(text, keep = []) {
  // phrases that must not break across lines: product names, "6 เดือน"
  const units = [];
  let rest = text;
  while (rest) {
    const hit = keep.map(k => ({ k, at: rest.indexOf(k) })).filter(x => x.at >= 0).sort((p, q) => p.at - q.at || q.k.length - p.k.length)[0];
    const head = hit ? rest.slice(0, hit.at) : rest;
    for (const x of seg.segment(head)) { const p = x.segment, last = units.at(-1); if (last && !last.keep && p.trim() && last.w.trim() && !TH.test(p) && !TH.test(last.w)) last.w += p; else units.push({ w: p }); }
    if (!hit) break;
    units.push({ w: hit.k, keep: true }); rest = rest.slice(hit.at + hit.k.length);
  }
  return units;
}
// text → lines of at most `max` visible characters, one phrase a line where the speaker pauses (a space in the
// transcript), short phrases share a line, a long phrase splits between words into even parts
export function subLines(text, { max = 17, keep = [] } = {}) {
  const phrases = [];
  let cur = [];
  for (const u of tokens(tidy(text), keep)) { if (!u.w.trim()) { if (cur.length) phrases.push(cur); cur = []; } else cur.push(u.w); }
  if (cur.length) phrases.push(cur);
  const parts = [];
  for (const ws of phrases) {
    const len = vis(ws.join(''));
    if (len <= max) { parts.push(ws.join('')); continue; }
    const n = Math.ceil(len / max), target = len / n;
    let line = '';
    for (const w of ws) {
      if (line && (vis(line + w) > max || (vis(line) >= target && parts.length % 1 === 0 && vis(line + w) > target + 2))) { parts.push(line); line = w; } else line += w;
    }
    if (line) parts.push(line);
  }
  // short neighbours share a line; a 1–3 letter tail never stands alone
  const lines = [];
  for (const p of parts) {
    const last = lines.at(-1);
    if (last != null && vis(last + ' ' + p) <= max && (vis(p) <= 5 || vis(last) <= 5)) lines[lines.length - 1] = last + ' ' + p; else lines.push(p);
  }
  for (let k = lines.length - 1; k > 0; k--) if (vis(lines[k]) <= 3 && vis(lines[k - 1] + ' ' + lines[k]) <= max + 3) { lines[k - 1] += ' ' + lines[k]; lines.splice(k, 1); }
  return lines;
}

// ---------- 4. episodes ----------
// opts: { min, max, speed, end, factor, used: [{a,b}], reuse, kw, brand, risk: [{level,label,re}], prefix, maxPiece, fixes, spell, name }
// every sentence with what the planners need: proofread or fixed text, used on the ledger, risk words, hanging ends,
// leaning starts, its moment (director) and whether it is a scrap. Shared by plan() and the story planner (lib/story.mjs).
export function prepare(sentencesIn, opts = {}) {
  const { used = [], kw, brand = 'habix', risk = [], fixes = {}, spell = {}, edits = {} } = opts;
  const dropped = new Set((edits.drop || []).map(Number));
  const overlap = s => used.reduce((n, u) => n + Math.max(0, Math.min(s.b, u.b) - Math.max(s.a, u.a)), 0);
  return sentencesIn.map(s0 => {
    const proof = edits.text?.[s0.i];   // proofread by a person or the AI: used as it is
    const fx = proof != null ? { text: tidy(proof), applied: [] } : fixText(s0.text, s0.a, s0.b, fixes, spell);
    const s = { ...s0, raw: s0.text, text: fx.text, applied: fx.applied, proofed: proof != null };
    s.used = overlap(s) / Math.max(0.1, s.b - s.a) >= 0.3;
    s.risk = risk.filter(r => r.re.test(s.text)).map(r => ({ level: r.level, label: r.label }));
    s.open = hangs(s.text); s.leans = leans(s.text);
    s.m = kw ? findMoments([{ text: s.text, t0: s.a, t1: s.b }], kw, { brand }).moments[0] : { score: 0, kinds: [] };
    s.junk = vis(s.text.replace(/\s/g, '')) < 4 || dropped.has(s0.i);
    return s;
  });
}

export function plan(sentencesIn, opts = {}) {
  const { min = 45, max = 60, speed = 1.12, end = 0, factor = 0.93, used = [], reuse = false, kw, brand = 'habix', risk = [], prefix = 'A', maxPiece = 12, fixes = {}, spell = {}, edits = {} } = opts;
  const S = prepare(sentencesIn, opts);
  // lock: [[first, last]] sentence ranges that are already good episodes (kept as they are); scale: [{from, to, f}] corrects
  // the length estimate of a stretch DK-103 measured longer or shorter than expected
  const lockOf = i => (opts.lock || []).findIndex(([x, y]) => i >= x && i <= y);
  for (const s of S) { s.lock = lockOf(s.i); s.scale = (opts.scale || []).find(c => s.i >= c.from && s.i <= c.to)?.f ?? 1; }
  const est = list => factor * list.reduce((n, s) => n + s.voiced * s.scale, 0) / speed + end;
  // runs of free sentences (a long silence on the tape is a new scene)
  const runs = [], starts = new Set((edits.starts || []).map(Number));
  let run = [];
  for (const s of S) {
    if (s.junk) continue;   // a scrap of a word, or a sentence a person took out: the episode carries on across it (a jump cut)
    const free = reuse || !s.used;
    if (free && run.length && (s.a - run.at(-1).b > 20 || starts.has(s.i) || s.lock !== run.at(-1).lock)) { runs.push(run); run = []; }   // a long silence, a person said "new episode here", or the edge of an episode already settled
    if (free) run.push(s); else if (run.length) { runs.push(run); run = []; }
  }
  if (run.length) runs.push(run);

  // the estimate is good to a few percent: aim a little inside the limits so DK-103's real length still fits
  const lo = min + 1, hi = max - 2.5, mid = (min + max) / 2, episodes = [], left = [];
  for (const r of runs) {
    let i = 0;
    if (r[0].lock >= 0) { episodes.push({ run: r, all: [...r] }); continue; }
    while (i < r.length) {
      while (i < r.length - 1 && r[i].leans && !starts.has(r[i].i) && r[i].a - (r[i - 1]?.b ?? -9) > 1.5) { left.push(r[i]); i++; }   // do not open on "แล้วก็…" when what came before is gone (unless a person chose this start)
      let j = i;
      while (j < r.length && est(r.slice(i, j + 1)) < lo) j++;
      if (j >= r.length) {   // what is left is too short for an episode: add it to the one before when that still fits
        const rest = r.slice(i), prev = episodes.at(-1);
        if (prev && prev.run === r && est([...prev.all, ...rest]) <= hi) prev.all.push(...rest);
        else if (i === 0 && starts.size && (starts.has(r[0].i) || starts.has(r.at(-1).i + 1)) && est(rest) >= min * 0.5) episodes.push({ run: r, all: rest });   // cut by hand: keep it
        else left.push(...rest);
        break;
      }
      let best = j, bestScore = -Infinity;
      for (let k = j; k < r.length; k++) {
        const e = est(r.slice(i, k + 1));
        if (e > hi && k > j) break;
        const nx = r[k + 1], tail = r.length - 1 - k;
        let sc = Math.min(2, nx ? nx.a - r[k].b : 2) + (FINAL.test(bare(r[k].text)) ? 0.6 : 0) - (nx?.leans ? 1.2 : 0) - (r[k].open ? 4 : 0) - Math.abs(e - mid) / (max - min) * 0.5;
        if (tail > 0 && est(r.slice(k + 1)) < min * 0.5) sc -= 0.4;   // would strand a short tail
        if (sc > bestScore) { bestScore = sc; best = k; }
      }
      episodes.push({ run: r, all: r.slice(i, best + 1) });
      i = best + 1;
    }
  }

  const prodNames = kw ? kw.products.flatMap(p => [p.label]) : [];
  const out = episodes.map((ep, n) => {
    const all = ep.all;
    while (all.length > 1 && all.at(-1).open) left.push(all.pop());   // never end an episode on "…แล้วก็"
    // the opener: the strongest sentence that stands on its own (a number, a product, a question), moved to the front
    const cand = all.map((s, k) => ({ s, k })).filter(({ s, k }) => !s.leans && !s.open && !s.risk.some(x => x.level === 'red') && s.b - s.a >= 1.2 && s.b - s.a <= 6.5 && s.m.score >= 2.5
      && (k === 0 || k === all.length - 1 || !all[k + 1].leans));
    const hook = cand.sort((p, q) => (q.s.m.score + (q.s.m.kinds.includes('question') ? 1 : 0) - q.k * 0.05) - (p.s.m.score + (p.s.m.kinds.includes('question') ? 1 : 0) - p.k * 0.05))[0] ?? null;
    const order = hook && hook.k > 0 ? [hook.s, ...all.filter(s => s !== hook.s)] : [...all];
    // shots: sentences that follow each other on the tape stay one shot, up to maxPiece seconds; a new shot starts at a real pause
    const pieces = [];
    for (const s of order) {
      const p = pieces.at(-1), prev = p?.sentences.at(-1);
      const follows = prev && s.i === prev.i + 1 && s.a - prev.b < 0.7 && !(hook && hook.k > 0 && prev === hook.s);
      if (follows && (s.b - p.a <= maxPiece || s.a - prev.b < 0.25)) { p.sentences.push(s); p.b = s.b; } else pieces.push({ a: s.a, b: s.b, sentences: [s] });
    }
    let big = 0;
    for (const p of pieces) {
      p.subs = [];
      for (const s of p.sentences) {
        const keep = [...prodNames.filter(x => s.text.includes(x)), ...(s.m.count ? [`${s.m.count.to} ${s.m.count.suffix}`.trim()] : [])];
        for (let ln of subLines(s.text, { keep })) {
          for (const k of keep) if (ln.includes(k) && !ln.includes('*')) ln = ln.replace(k, `*${k}*`);
          const isBig = big < 3 && s.m.word && ln.replace(/\*/g, '').includes(s.m.word) && vis(ln.replace(/\*/g, '')) <= 13 && (s === hook?.s || s.m.score >= 4.5) && !p.subs.some(x => x.s === s && x.big);
          if (isBig) { big++; if (!ln.includes('*')) ln = ln.replace(s.m.word, `*${s.m.word}*`); }
          p.subs.push({ text: ln, big: isBig, s });
        }
      }
      p.subs = p.subs.map(({ text, big: b2 }) => (b2 ? [text, 'B'] : text));
      p.snap = p.b - p.a >= 1.5;
      p.cont = isOpen(String(p.subs.at(-1)?.[0] && Array.isArray(p.subs.at(-1)) ? p.subs.at(-1)[0] : p.subs.at(-1) ?? ''));
    }
    const red = [...new Set(all.flatMap(s => s.risk.filter(x => x.level === 'red').map(x => x.label)))], amber = [...new Set(all.flatMap(s => s.risk.filter(x => x.level !== 'red').map(x => x.label)))];
    const counts = {};
    for (const s of all) for (const p of s.m.products || []) if (!p.generic) counts[p.id] = (counts[p.id] || 0) + 1;
    const product = Object.entries(counts).sort((p, q) => q[1] - p[1])[0]?.[0] ?? null;
    const opener = order[0];
    const name = `${prefix}${String(n + 1).padStart(2, '0')}`;
    const head = edits.titles?.[name] ?? draftTitle(opener, risk, kw?.products.find(p => p.id === product)?.label);
    const applied = all.flatMap(s => s.applied);
    return {
      name, head, titleDraft: !edits.titles?.[name], proofed: all.every(x => x.proofed), sentences: all.map(x => ({ i: x.i, a: x.a, b: x.b, text: x.text, ...(x.raw !== x.text ? { raw: x.raw } : {}) })),
      a: Math.min(...all.map(s => s.a)), b: Math.max(...all.map(s => s.b)), est: +est(all).toFixed(1),
      hook: hook ? { text: hook.s.text, moved: hook.k > 0 } : null, product, pieces: pieces.map(({ a, b, subs, snap, cont, sentences }) => ({ a, b, subs, snap, cont, from: sentences[0].i, to: sentences.at(-1).i })),
      level: red.length ? 'Y' : 'G', risk: [...red.map(x => `แดง: ${x}`), ...amber.map(x => `เหลือง/ส้ม: ${x}`)],
      fixes: [...new Map(applied.map(f => [`${f.wrong}→${f.right}`, f])).values()],
      text: order.map(s => s.text).join(' '), score: +(all.reduce((x, s) => x + s.m.score, 0) / all.length).toFixed(2),
    };
  });
  const usedSecs = S.filter(s => s.used).reduce((n, s) => n + s.b - s.a, 0), total = S.reduce((n, s) => n + s.b - s.a, 0);
  const skip = new Set(edits.skip || []);
  return { episodes: out.filter(e => !skip.has(e.name)), left: left.map(s => ({ a: s.a, b: s.b, text: s.text })), stats: { sentences: S.length, speech: +total.toFixed(0), used: +usedSecs.toFixed(0), free: +(total - usedSecs).toFixed(0), min, max, factor, end } };
}

// two opening lines from the opener's own words; a word of the risk list never goes into a title (titles are our words)
function draftTitle(s, risk, productLabel) {
  const clean = t => tidy(t).replace(/\*/g, '').replace(/\s*(ครับ|ค่ะ|คะ|นะครับ|นะคะ|เนี่ย)+$/, '');
  const m = s?.m ?? {};
  let l1 = '', l2 = '';
  if (m.word && vis(m.word) <= 16) { l2 = m.word; l1 = m.kicker && vis(m.kicker) <= 16 ? m.kicker : ''; }
  const lines = subLines(clean(s?.text ?? ''), { max: 16 });
  if (!l2) { l1 = lines[0] ?? ''; l2 = lines[1] ?? ''; }
  if (!l1) l1 = lines.find(x => !x.includes(l2) && vis(x) >= 4) ?? productLabel ?? '';
  if (!l1 || l1 === l2) l1 = productLabel && productLabel !== l2 ? productLabel : 'เล่าจากผู้ใช้จริง';
  if (!l2) { l2 = l1; l1 = productLabel ?? 'เล่าจากผู้ใช้จริง'; }
  if (risk.some(r => r.re.test(l1 + ' ' + l2))) { l1 = productLabel ?? 'เล่าจากผู้ใช้จริง'; l2 = 'ฟังจากคนใช้เอง'; }
  return [clean(l1), `*${clean(l2)}*`];
}

// DK-103's risk-words.json (Python regex) → rules this planner can test: [{level, label, re}]
export function riskRules(json) {
  const out = [];
  for (const r of json?.rules || []) for (const pat of r.patterns || []) {
    try { out.push({ id: r.id, level: r.level, label: r.label, fix: r.fix ?? '', re: new RegExp(pat.replace(/^\(\?i\)/, ''), pat.startsWith('(?i)') ? 'i' : '') }); } catch { out.skipped = (out.skipped ?? 0) + 1; /* a pattern JavaScript cannot read: DK-103's own `rv risk` still checks it */ }
  }
  return out;
}

// ---------- 5. edl.py ----------
const py = v => JSON.stringify(v);   // a JSON string is a valid Python string
export function toEdlPy(P, { people, who, zcycle = null, endCards = {}, note = '', project = '' } = {}) {
  const END = { gus: 'E_GUS', protein: 'E_HMB', band: 'E_BAND' };
  let s = `# สร้างโดย DK-108 Plus Auto-EDL${note ? ' · ' + note : ''}\n# ร่างจากเครื่อง ยังไม่ผ่านคนตรวจ: แก้ได้ตามกติกา DK-103 ทุกข้อ (ซับตรงเสียง จบประโยค ชื่อสินค้าตามรายการ) · สร้างใหม่ทับไฟล์นี้: ./dk108plus auto ${py(project)}\nfrom edlkit import *\n\n`;
  s += `PEOPLE = {\n${Object.entries(people).map(([k, v]) => `    ${py(k)}: dict(${Object.entries(v).map(([a, b]) => `${a}=${py(b)}`).join(', ')}),`).join('\n')}\n}\n`;
  if (zcycle) s += `ZCYCLE = ${JSON.stringify(zcycle)}\n`;
  s += `GROUPS = [(${py(P.episodes[0]?.name[0] ?? 'A')}, "Auto-EDL · ตัดอัตโนมัติจากเทป", "ร่างจากเครื่อง เลือกตอนที่ใช่จากหน้า เลือกตอน.html แล้วค่อยเรนเดอร์จริง")]\n`;
  for (const e of P.episodes) {
    s += `\n# ---------- ${e.name} · ${e.head.join(' ').replace(/\*/g, '')} (${mmss(e.a)}–${mmss(e.b)}) ประมาณ ${e.est} วิ ----------\n`;
    if (e.hook?.moved) s += `# เปิดด้วย: ${e.hook.text.slice(0, 70)}\n`;
    s += `C(${py(e.name)}, [${e.head.map(py).join(', ')}], [\n`;
    e.pieces.forEach((p, k) => {
      // story mode (lib/story.mjs) says where the name tag goes, the zoom of each shot and where a silence is kept
      const tagHere = p.tag !== undefined ? p.tag : k === (e.hook?.moved ? 1 : 0);
      const flags = [...(p.snap ? [] : ['snap=False']), ...(tagHere && people[who]?.name ? ['tag=True'] : []), ...(p.cont ? ['cont=True'] : []),
        ...(p.z != null ? [`z=${p.z}`] : []), ...(p.tight === false ? ['tight=False'] : [])];
      const subs = p.subs.map(x => (Array.isArray(x) ? `(${py(x[0])}, ${py(x[1])})` : py(x)));
      const rows = [];
      for (let i = 0; i < subs.length; i += 5) rows.push(subs.slice(i, i + 5).join(', '));
      s += `    P(${py(mmss(p.a))}, ${py(mmss(p.b))}, ${py(who)}${flags.length ? ', ' + flags.join(', ') : ''},\n      subs=[${rows.join(',\n            ')}]),\n`;
    });
    const check = [e.proofed ? 'ตัดอัตโนมัติ ซับผ่านการพิสูจน์อักษรแล้ว' : 'ตัดอัตโนมัติ ซับมาจากผลถอดเสียง ยังไม่ได้พิสูจน์อักษร ห้ามปล่อย', ...(e.titleDraft ? ['ชื่อเรื่องเป็นร่าง'] : []), ...(e.fixes.length ? [`แก้คำถอดเทปให้แล้ว: ${e.fixes.map(f => `${f.wrong} → ${f.right}`).join(', ')}`] : [])].join(' · ');
    s += `  ], ${endCards[e.name] ?? END[e.product] ?? 'E_SET'}, title=${py(e.head.join(' ').replace(/\*/g, ''))}${e.kicker != null ? `, kicker=${py(e.kicker)}` : ''}, level=${py(e.level)}${e.risk.length ? `, risk=${py('ตรวจอัตโนมัติพบ ' + e.risk.join(' · '))}` : ''},\n  check=${py(check)})\n`;
  }
  return s;
}
export { mmss, hangs, leans, vis, bare, tidy, FINAL, draftTitle };

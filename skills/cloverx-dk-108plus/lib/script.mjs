// The script of a clip for the review room, drafted before anything is rendered (ทีม, 16 Dec 2026: a clip cut from
// footage starts as a script the reviewer reads and corrects; the connector tool is add_content_script).
// Made from what DK-108 Plus has at that point: the cut list (one clip of DK-103's edl.py: pieces of the tape, each with its
// checked subtitle lines) and the tape's transcript (Whisper segments with a time on every syllable).
//   sources  the camera files the clip takes its words (and its second-angle pictures) from: A, B, C …
//   segs     in the order of the edit: every subtitle line of every piece (in the clip) · what the tape says between
//            two pieces that follow each other closely (cut: true, kept in place) · what is said just before the first
//            piece (edge "pre") and just after the last one (edge "post"), so the ends can be moved
//   boards   only what the cut list itself puts on screen: opening title, name tags, product cards, inserts, end card;
//            each one says which frame of the footage shows it (info.shots), so the command can cut that frame out
//            and the board goes to the room with its picture (pic: true, uploaded by `./dk108plus script-pics`)
//   people   who speaks, when the cut list says so (PEOPLE of edl.py): each part in the clip names its speaker (who)
//   d, warn  with the tape's sound (lib/scriptaudio.mjs): how long each part is in the clip, and what the level says
//            about the cut going into a piece; sec = the section a piece opens, big = the words the cut list makes big
// No word is written here. Parts in the clip are the EDL's own subtitle lines; everything else is the transcript, with
// the corrections the footage ledger already knows (each one is reported; `raw` leaves the transcript untouched).
// Pure logic, no files: lib/scriptfiles.mjs reads them, tools/script.mjs is the command (`./dk108plus script`),
// tools/selftest.mjs (group script) and the office repo's tests/dk09-script.test.ts check it against the room's own code.
import { toSentences, fixText } from './autoedl.mjs';
import { clock, secs } from './note.mjs';
import { cutPlan, clipTime } from './scriptaudio.mjs';

// the review room's limits (src/tomcontent/model.ts: SCRIPT_* and cleanScript). The office repo's test keeps the two equal.
export const LIMITS = { sources: 30, segs: 600, seg: 400, boards: 40, board: 200, text: 20000, name: 160, note: 200, people: 12, person: 60, sec: 30, big: 60, warn: 100 };
// a storyboard picture as the room takes it: a real JPEG of at most 120 KB; 360x640 is the clip's 9:16 frame
export const PIC = { w: 360, h: 640, max: 120000, auto: 12 };
const DAY = 3 * 3600;                                   // cleanTime takes nothing later than three hours
const tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const count = s => [...s].length;                       // the room counts code points
const MARK = /[ัิ-ฺ็-๎]/;       // Thai marks take no column
const vis = s => [...s].filter(c => !MARK.test(c) && c !== ' ').length;
const base = f => String(f ?? '').split(/[\\/]/).pop();
const stem = f => base(f).replace(/\.[^.]+$/, '');
const short = (s, max) => { const g = [...tidy(s)]; return g.length > max ? g.slice(0, max - 1).join('') + '…' : g.join(''); };
const plain = s => tidy(String(s ?? '').replace(/\*/g, ''));
const wseg = new Intl.Segmenter('th', { granularity: 'word' });

// ---------- 1. the tape, syllable by syllable ----------
// Whisper segments [{start, end, text, words: [{word, start, end}]}] → tokens in tape order:
//   w text · s, e seconds on the tape · sp a space stands before it in the transcript (the speaker paused, or a number
//   or a name in Latin letters follows) · ws a word starts here · sent which sentence (lib/autoedl.mjs toSentences)
export function tapeTokens(segments) {
  const sents = toSentences(segments || []), toks = [];
  for (const g of segments || []) {
    if (!tidy(g.text) || !(g.end > g.start)) continue;
    const ws = Array.isArray(g.words) && g.words.length ? g.words : [{ word: g.text, start: g.start, end: g.end }];
    const from = toks.length;
    let sp = true;                                      // a new transcript segment starts after a pause
    for (const w of ws) {
      const raw = String(w.word ?? ''), t = tidy(raw);
      if (/^\s/.test(raw)) sp = true;
      if (!t) { sp = true; continue; }
      toks.push({ w: t, s: Number(w.start), e: Math.max(Number(w.end), Number(w.start)), sp, ws: sp });
      sp = /\s$/.test(raw);
    }
    // where words start inside the segment: a cut is never shown in the middle of a word
    let str = '';
    const at = [];
    for (let k = from; k < toks.length; k++) { if (k > from && toks[k].sp) str += ' '; at.push(str.length); str += toks[k].w; }
    const bounds = new Set([0]);
    let n = 0;
    for (const x of wseg.segment(str)) { n += x.segment.length; bounds.add(n); }
    for (let k = from; k < toks.length; k++) if (bounds.has(at[k - from])) toks[k].ws = true;
  }
  let k = 0;
  for (const t of toks) { while (k + 1 < sents.length && sents[k + 1].a <= t.s + 0.006) k++; t.sent = k; }
  return { toks, sents };
}
const runText = (toks, i, j) => { let s = ''; for (let k = i; k <= j; k++) s += (k > i && toks[k].sp ? ' ' : '') + toks[k].w; return s; };
const ALNUM = /[A-Za-z0-9]/;

// a run of tokens → phrases: a new one where the speaker pauses or a sentence ends; short neighbours share a part,
// a long stretch without a pause splits between words into even parts
export function phrasesOf(toks, i, j, { pause = 0.35, min = 10, max = 44 } = {}) {
  if (j < i) return [];
  const brk = k => {
    const gap = toks[k].s - toks[k - 1].e;
    if (toks[k].sent !== toks[k - 1].sent || gap >= pause) return true;
    // a space the transcript puts around a number or a Latin name is not a pause ("ประมาณ 6 เดือน", "ทาน Core Duo")
    return toks[k].sp && !(gap < 0.15 && (ALNUM.test(toks[k].w[0]) || ALNUM.test(toks[k - 1].w.at(-1))));
  };
  let out = [], a = i;
  for (let k = i + 1; k <= j; k++) if (brk(k)) { out.push([a, k - 1]); a = k; }
  out.push([a, j]);
  const size = ([x, y]) => vis(runText(toks, x, y));
  const near = (p, q) => toks[q[0]].sent === toks[p[1]].sent && toks[q[0]].s - toks[p[1]].e < 0.8;
  for (let n = 0; n < out.length; n++) {                // short → joins what follows it, else what came before
    while (size(out[n]) < min) {
      const nx = out[n + 1], pv = out[n - 1];
      if (nx && near(out[n], nx) && size(out[n]) + size(nx) <= max) { out[n] = [out[n][0], nx[1]]; out.splice(n + 1, 1); }
      else if (pv && near(pv, out[n]) && size(pv) + size(out[n]) <= max) { out[n - 1] = [pv[0], out[n][1]]; out.splice(n, 1); n--; break; }
      else break;
    }
  }
  const split = [];
  for (const [x, y] of out) {
    const total = size([x, y]);
    if (total <= max + 16) { split.push([x, y]); continue; }
    const target = total / Math.ceil(total / max);
    let from = x, acc = 0;
    for (let k = x; k <= y; k++) {
      if (k > from && toks[k].ws && acc >= target && size([k, y]) >= min) { split.push([from, k - 1]); from = k; acc = 0; }
      acc += vis(toks[k].w);
    }
    split.push([from, y]);
  }
  return split.map(([x, y]) => ({ i: x, j: y, text: runText(toks, x, y), t: toks[x].s, e: toks[y].e }));
}

// text longer than the room takes in one part → pieces that end between words
function chunks(text, max = LIMITS.seg) {
  if (count(text) <= max) return [text];
  const out = [];
  let cur = '';
  for (const x of wseg.segment(text)) {
    if (count(cur + x.segment) > max && cur.trim()) { out.push(tidy(cur)); cur = ''; }
    for (const c of x.segment) { if (count(cur) >= max) { out.push(tidy(cur)); cur = ''; } cur += c; }
  }
  if (cur.trim()) out.push(tidy(cur));
  return out;
}

// ---------- 2. the subtitle lines of a piece against the tape ----------
// Which tokens the lines are (so the piece's edges fall between words the way the EDL has them) and when each line is
// said. Longest common subsequence, letter by letter: a misheard word leaves a hole, the words around it still match.
function align(toks, lo, hi, lines) {
  const A = [], B = [];
  for (let k = lo; k <= hi; k++) for (const c of toks[k].w.toLowerCase()) if (c.trim()) A.push([c, k]);
  lines.forEach((l, n) => { for (const c of l.toLowerCase()) if (c.trim()) B.push([c, n]); });
  const n = A.length, m = B.length, none = { times: lines.map(() => null), head: null, tail: null, ratio: 0 };
  if (!n || !m || n * m > 8e6) return none;
  const W = m + 1, D = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) D[i * W + j] = A[i][0] === B[j][0] ? D[(i + 1) * W + j + 1] + 1 : Math.max(D[(i + 1) * W + j], D[i * W + j + 1]);
  const hit = lines.map(() => []), open = lines.map(() => false);   // open: the line's first letter found no match (a name the transcript spelt its own way)
  let i = 0, j = 0, head = null, tail = null, got = 0;
  while (i < n && j < m) {
    if (A[i][0] === B[j][0]) {
      if (!hit[B[j][1]].length && j > 0 && B[j - 1][1] === B[j][1]) open[B[j][1]] = true;
      hit[B[j][1]].push(A[i][1]); got++;
      if (j <= 2 && head === null) head = { k: A[i][1], j };
      if (j >= m - 3) tail = { k: A[i][1], j };
      i++; j++;
    } else if (D[(i + 1) * W + j] >= D[i * W + j + 1]) i++; else j++;
  }
  // a line starts where its letters start; one stray early letter (matched across a hole) does not move it
  // … and a line whose first word found no match starts right after the last matched letter of the line above it
  const times = hit.map((ks, l) => {
    let x = 0;
    while (ks.length - x >= 3 && toks[ks[x + 1]].s - toks[ks[x]].s > 1.5) x++;
    if (!ks.length) return null;
    const before = l ? hit[l - 1].at(-1) : lo - 1;
    return open[l] && before != null && before + 1 < ks[x] && toks[ks[x]].s - toks[before + 1].s < 4 ? toks[before + 1].s : toks[ks[x]].s;
  });
  return { times, head, tail, ratio: got / m };
}

// the tokens of one piece: by time, then moved onto the words of its subtitle lines, never ending inside a word
function pieceRange(toks, p, lines) {
  const mid = t => (t.s + t.e) / 2;
  let lo = toks.findIndex(t => mid(t) >= p.a - 0.02), hi = -1;
  for (let k = toks.length - 1; k >= 0; k--) if (mid(toks[k]) <= p.b + 0.02) { hi = k; break; }
  if (lo < 0 || hi < lo) return { lo: 0, hi: -1, times: lines.map(() => null), ratio: 0 };
  if (!lines.length) return { lo, hi, times: [], ratio: 1 };
  let w0 = lo, w1 = hi;
  while (w0 > 0 && toks[w0 - 1].e >= p.a - 0.6) w0--;
  while (w1 < toks.length - 1 && toks[w1 + 1].s <= p.b + 0.6) w1++;
  const al = align(toks, w0, w1, lines);
  if (al.head) {
    if (al.head.k < lo) lo = al.head.k;                                                     // the first word starts a little before the cut point
    else if (al.head.j === 0 && al.head.k > lo && al.head.k - lo <= 6 && toks[al.head.k].s - p.a <= 0.45) lo = al.head.k;   // the tail of the word before is not in the clip
  }
  if (al.tail) {
    const last = lines.join('').replace(/\s/g, '').length - 1;
    if (al.tail.k > hi) hi = al.tail.k;
    else if (al.tail.j === last && al.tail.k < hi && hi - al.tail.k <= 6 && p.b - toks[al.tail.k].e <= 0.45) hi = al.tail.k;
  }
  while (lo > 0 && !toks[lo].ws && toks[lo].s - toks[lo - 1].e < 0.2) lo--;
  while (hi < toks.length - 1 && !toks[hi + 1].ws && toks[hi + 1].s - toks[hi].e < 0.2) hi++;
  // every line gets a time: its own, else between its neighbours; never before the line above it
  const times = al.times.slice();
  for (let k = 0; k < times.length; k++) {
    if (times[k] !== null) continue;
    const pv = k ? times[k - 1] : p.a;
    let nx = k + 1; while (nx < times.length && times[nx] === null) nx++;
    const end = nx < times.length ? times[nx] : p.b;
    times[k] = pv + (end - pv) / (nx - k + 1) * (k ? 1 : 0);
  }
  for (let k = 0; k < times.length; k++) times[k] = Math.min(p.b, Math.max(p.a, k ? Math.max(times[k], times[k - 1]) : times[k]));
  return { lo, hi, times, ratio: al.ratio };
}

// ---------- 3. the draft ----------
// clip      one clip of edl.py: { name, head, title, kicker, end: {title, sub}|null, pieces: [{ a, b, who, subs, tag, ins, cards, chips, apps }] }
//           a, b = seconds on the tape · subs = lines as written in edl.py ("text" or ["text", "B"])
// segments  the tape's transcript (work/transcript/a16.json → segments)
// map       tape time → camera file: [{ start, end, file, off, what? }] (lib/ledger.mjs tapeMap); file time = tape time + off
// angles    second cameras cut into the picture: [{ dir, file, offset, from?, to? }] (lib/ledger.mjs angleMap)
// cutaways  cutaways.json of the project: { slot: [{ file, at, dur }] } (which insert files are second-angle cut-ins)
// fixes, spell  transcript corrections the ledger knows (lib/ledger.mjs fixesFor) and brand names as said → as written
// audio     the tape's sound { sr, x } (lib/scriptaudio.mjs readWav of work/audio/a16.wav): gives d and warn; without it they are left out
// people    PEOPLE of edl.py: { key: { name, member? } } · a piece's `who` is a key; `q: true` = a question from off screen (speaker not known)
//           a piece may carry `sec`: the name of the section it opens (lib/scriptfiles.mjs reads them from the Auto-EDL plan)
// opts      gap: seconds of skipped tape between two pieces that are still shown as cut (default 30; 0 = none)
//           edge: sentences before the first piece and after the last (default 3) · raw: no transcript corrections
export function draftScript({ clip, segments, map = [], angles = [], cutaways = {}, people = {}, products = {}, cfg = {}, fixes = {}, spell = {}, audio = null, gap = 30, edge = 3, raw = false } = {}) {
  const warn = [], pieces = (clip?.pieces || []).filter(p => Number.isFinite(p.a) && Number.isFinite(p.b) && p.b > p.a);
  if (!pieces.length) return { script: null, info: { warn: [`ตอน ${clip?.name ?? '?'} ไม่มีชิ้นงานใน edl.py`] } };
  const { toks } = tapeTokens(segments);
  if (!toks.length) return { script: null, info: { warn: ['ไม่มีผลถอดเสียงของเทป (work/transcript/a16.json) ให้รัน rv prep ก่อน'] } };

  // where a tape time is in the camera files
  const spans = map.length ? map.map(s => ({ ...s, end: s.end ?? Infinity })) : [{ start: 0, end: Infinity, file: cfg.source ?? 'เทป', off: 0 }];
  const place = t => { const s = spans.find(x => t >= x.start && t < x.end) ?? spans.reduce((a, b) => (Math.abs(b.start - t) < Math.abs(a.start - t) ? b : a)); return { span: s, file: s.file, t: Math.max(0, t + (s.off ?? 0)) }; };

  // every piece: its subtitle lines, its tokens, the time of each line
  const applied = [];
  const fixed = (text, a, b) => { if (raw) return tidy(text); const r = fixText(text, a, b, fixes, spell); applied.push(...r.applied); return r.text; };
  const P = pieces.map((p, n) => {
    const subs = (Array.isArray(p.subs) ? p.subs : []).map(x => ({ raw: String(Array.isArray(x) ? x[0] : x ?? ''), flag: Array.isArray(x) ? x[1] : null })).filter(x => plain(x.raw));
    const lines = subs.map(x => plain(x.raw));
    // a line the cut list makes big ("B"): its starred words, else the whole line
    const bigs = subs.map(x => (x.flag === 'B' ? short([...x.raw.matchAll(/\*([^*]+)\*/g)].map(m => tidy(m[1])).filter(Boolean).join(' ') || plain(x.raw), LIMITS.big) : ''));
    const r = pieceRange(toks, p, lines);
    if (lines.length && r.ratio < 0.5) warn.push(`ชิ้นที่ ${n + 1} (${clock(p.a)}–${clock(p.b)}): ซับใน edl.py ตรงกับผลถอดเสียงของช่วงนี้แค่ ${Math.round(r.ratio * 100)}% เวลาของแต่ละช่วงอาจคลาด ให้เช็กว่าเวลาเริ่ม/จบของชิ้นนี้ถูก`);
    return { ...p, n, lines, bigs, ...r };
  });
  // who speaks: only what the cut list says. A question from off screen has no known speaker.
  const folk = new Map();
  const whoOf = p => {
    const per = typeof p.who === 'string' && !p.q ? people?.[p.who] : null;
    if (!per || !tidy(per.name)) return null;
    if (!folk.has(p.who)) {
      const letter = /^[A-Za-z0-9]/.test(p.who) ? p.who[0].toUpperCase() : 'P';
      let id = letter, k = 1;
      while ([...folk.values()].some(x => x.id === id)) id = letter + (++k);
      folk.set(p.who, { id, name: short(plain(per.name), LIMITS.person), ...(typeof per.member === 'string' && /^[a-z]{2,12}$/.test(per.member) ? { member: per.member } : {}) });
    }
    return folk.get(p.who).id;
  };
  // the sound: where each piece sits in the clip, exactly as DK-103 will cut it
  let timing = null;
  if (audio?.x?.length) { try { timing = cutPlan(audio, pieces, { speed: cfg.speed ?? 1.12, fps: cfg.fps ?? 30 }); } catch { timing = null; } }
  const kept = new Uint8Array(toks.length);
  for (const p of P) for (let k = p.lo; k <= p.hi; k++) kept[k] = 1;
  const spoken = P.filter(p => p.hi >= p.lo);
  const earliest = spoken.reduce((a, b) => (b.lo < a.lo ? b : a), spoken[0] ?? P[0]), latest = spoken.reduce((a, b) => (b.hi > a.hi ? b : a), spoken[0] ?? P[0]);

  // one pass at a given size; the sizes shrink until the room's limits hold (the words in the clip are never dropped)
  function build({ gapSecs, edgeSent, join }) {
    const segs = [], shown = new Uint8Array(toks.length), used = new Map(), ends = { pre: null, post: null };
    const srcOf = t => { const pl = place(t); if (!used.has(pl.file)) used.set(pl.file, { file: pl.file, what: [] }); const u = used.get(pl.file), w = tidy(pl.span.what); if (w && !u.what.includes(w)) u.what.push(w); return pl; };
    const push = (group, part) => {
      // short neighbours of one group share a part when the script would have more parts than the room takes
      const last = segs.at(-1);
      if (join && last && last.group === group && last.file === part.file && count(last.text) + 1 + count(part.text) <= join) { last.text += ' ' + part.text; if (!last.big && part.big) last.big = part.big; if (last.dt != null && part.dt != null) last.dt += part.dt; return; }
      segs.push({ ...part, group });
    };
    const fromTape = (i, j, group, flags) => {
      for (const ph of phrasesOf(toks, i, j)) {
        const text = fixed(ph.text, ph.t, ph.e), pl = srcOf(ph.t);
        for (const c of chunks(text)) push(group, { text: c, tape: ph.t, file: pl.file, t: pl.t, dt: Math.max(0, ph.e - ph.t), ...flags });
      }
      for (let k = i; k <= j; k++) shown[k] = 1;
    };
    const free = k => k >= 0 && k < toks.length && !kept[k] && !shown[k];
    // sentences around an end of the clip: whole ones, at least one, more while they are short, never across a long silence
    const reach = (from, dir) => {
      let k = from, n = 0, chars = 0, sent = null, stop = from - dir;
      while (free(k)) {
        const nb = k - dir;                              // the token nearer the clip
        if (nb >= 0 && nb < toks.length && (dir < 0 ? toks[nb].s - toks[k].e : toks[k].s - toks[nb].e) > 30) break;
        if (toks[k].sent !== sent) { if (sent !== null && (++n >= edgeSent || chars >= 140)) break; sent = toks[k].sent; }
        chars += vis(toks[k].w); stop = k; k += dir;
      }
      return stop;
    };
    P.forEach((p, n) => {
      const prev = P[n - 1];
      if (!prev && edgeSent > 0) {
        // before the first piece of the edit; when those words are in the clip already (an opener lifted from the
        // middle of the stretch), before the earliest piece on the tape instead: still what the clip could start with
        for (const q of [p, earliest]) {
          if (q.hi < q.lo) continue;
          let i = reach(q.lo - 1, -1);
          while (i < q.lo && !toks[i].ws) i++;
          if (i <= q.lo - 1) { fromTape(i, q.lo - 1, 'pre', { edge: 'pre' }); ends.pre = q === p ? 'first' : 'tape'; break; }
        }
      }
      if (prev && gapSecs > 0 && prev.hi >= prev.lo && p.hi >= p.lo && p.lo > prev.hi + 1 && toks[p.lo].s - toks[prev.hi].e <= gapSecs && place(toks[prev.hi].s).file === place(toks[p.lo].s).file) {
        let ok = true;
        for (let k = prev.hi + 1; k < p.lo; k++) if (!free(k)) { ok = false; break; }
        if (ok) fromTape(prev.hi + 1, p.lo - 1, `cut${n}`, { cut: true });
      }
      // a part in the clip: who says it, where it starts in the clip (the first of a piece takes the piece's own start)
      const tp = timing?.pieces[n] ?? null, who = whoOf(p);
      let nth = 0;
      const inClip = (text, tape, pl, big) => { for (const c of chunks(text)) { push(`in${n}`, { text: c, tape, file: pl.file, t: pl.t, piece: n, ...(who ? { who } : {}), ...(tp ? { out: nth ? clipTime(tp, tape) : tp.o0 } : {}), ...(big && c.includes(big) ? { big } : {}), ...(!nth && p.sec ? { sec: short(p.sec, LIMITS.sec) } : {}), ...(!nth && tp?.warn ? { warn: short(tp.warn, LIMITS.warn) } : {}) }); nth++; } };
      if (p.lines.length) p.lines.forEach((line, k) => inClip(line, p.times[k] ?? p.a, srcOf(p.times[k] ?? p.a), p.bigs[k]));
      else if (p.hi >= p.lo) for (const ph of phrasesOf(toks, p.lo, p.hi)) inClip(fixed(ph.text, ph.t, ph.e), ph.t, srcOf(ph.t), '');
    });
    if (edgeSent > 0) for (const q of [P.at(-1), latest]) {
      if (q.hi < q.lo) continue;
      let j = reach(q.hi + 1, 1);
      while (j > q.hi && j < toks.length - 1 && !toks[j + 1].ws && toks[j + 1].s - toks[j].e < 0.2) j--;
      if (j >= q.hi + 1) { fromTape(q.hi + 1, j, 'post', { edge: 'post' }); ends.post = q === P.at(-1) ? 'last' : 'tape'; break; }
    }
    return { segs, used, ends };
  }
  const size = segs => segs.reduce((n, x) => n + x.text.length, 0);
  const inClip = segs => segs.filter(x => !x.cut && !x.edge);
  const steps = [{ gapSecs: gap, edgeSent: edge }, { gapSecs: Math.min(gap, 20), edgeSent: edge }, { gapSecs: Math.min(gap, 8), edgeSent: Math.min(edge, 2) }, { gapSecs: 0, edgeSent: Math.min(edge, 1) }, { gapSecs: 0, edgeSent: 0 }];
  let made = null, level = null;
  for (const join of [0, 34, 60, 120, 240, LIMITS.seg]) {
    for (const st of steps) {
      applied.length = 0;
      const m = build({ ...st, join });
      made = m; level = { ...st, join };
      if (size(m.segs) <= LIMITS.text && m.segs.length <= LIMITS.segs) break;
    }
    if (made.segs.length <= LIMITS.segs) break;
  }
  for (const p of P) if (!p.lines.length) warn.push(p.hi >= p.lo ? `ชิ้นที่ ${p.n + 1} (${clock(p.a)}–${clock(p.b)}) ไม่มี subs ใน edl.py: ใช้ผลถอดเสียงของช่วงนั้นแทน ยังไม่ได้พิสูจน์อักษร` : `ชิ้นที่ ${p.n + 1} (${clock(p.a)}–${clock(p.b)}) ไม่มีคำพูด (ไม่มี subs และผลถอดเสียงว่าง)`);
  const segsAll = made.segs;
  if (!inClip(segsAll).length) return { script: null, info: { warn: [...warn, `ตอน ${clip.name} ไม่มีคำพูดในคลิปเลย (ไม่มี subs และผลถอดเสียงของช่วงที่ตัดว่าง) ส่งสคริปต์ไม่ได้`] } };
  if (size(segsAll) > LIMITS.text || segsAll.length > LIMITS.segs) {
    return { script: null, info: { warn: [...warn, `คำพูดในคลิปอย่างเดียวยาว ${size(inClip(segsAll))} ตัวอักษร ${inClip(segsAll).length} ช่วง เกินที่ห้องตรวจรับ (${LIMITS.text} ตัวอักษร ${LIMITS.segs} ช่วง): แบ่งคลิปเป็นหลายตอนใน edl.py แล้วส่งสคริปต์ทีละตอน`] } };
  }
  if (level.gapSecs < gap || level.edgeSent < edge) warn.push(`สคริปต์ยาวใกล้เพดานของห้องตรวจ: ลดช่วงที่ตัดออกเหลือช่องว่างไม่เกิน ${level.gapSecs} วิ และคำก่อน/หลังคลิปเหลือ ${level.edgeSent} ประโยค`);
  if (level.join) warn.push(`สคริปต์มีช่วงเกิน ${LIMITS.segs}: รวมบรรทัดซับที่ติดกันเป็นช่วงละไม่เกิน ${level.join} ตัวอักษร`);

  // sources: the files the words come from in the order they are first heard, then second cameras that are only seen
  const files = [...made.used.values()];
  const anglesUsed = [];
  const cutFile = f => Object.values(cutaways || {}).flat().find(x => x && x.file === f) ?? null;
  const tapeAt = (p, v) => (typeof v === 'string' && v.includes(':') ? secs(v) : p.a + (Number(v) || 0) * (cfg.speed ?? 1));
  const angleOf = (p, ins) => {
    const c = cutFile(ins.file); if (!c) return null;
    const at = tapeAt(p, c.at ?? ins.at);
    const g = angles.find(x => String(ins.file).startsWith(x.dir) && (x.from == null || (at >= x.from - 0.5 && at < (x.to ?? Infinity) + 0.5)));
    if (g && !anglesUsed.includes(g.file) && !files.some(f => f.file === g.file)) anglesUsed.push(g.file);
    return g ?? null;
  };
  for (const p of P) for (const ins of p.ins || []) if (ins?.file) angleOf(p, ins);
  const all = [...files.map(f => ({ ...f, angle: false })), ...anglesUsed.map(f => ({ file: f, what: [], angle: true }))];
  if (all.length > LIMITS.sources) return { script: null, info: { warn: [...warn, `ตอนนี้ใช้ฟุต ${all.length} ไฟล์ เกินที่ห้องตรวจรับ (${LIMITS.sources})`] } };
  const names = all.map(f => stem(f.file));
  const idOf = new Map();
  const sources = all.map((f, i) => {
    const id = i < 26 ? String.fromCharCode(65 + i) : `S${i + 1}`;
    idOf.set(f.file, id);
    // two files of the same name (two cards, two days): the folder tells them apart
    const twin = names.filter(x => x === names[i]).length > 1, dir = String(f.file).split(/[\\/]/).slice(-2, -1)[0];
    const note = f.angle ? 'มุมที่ 2 · ใช้เป็นภาพตัดสลับ ไม่มีคำพูดจากไฟล์นี้' : tidy(f.what.join(' · ') || cfg.set || '');
    return { id, name: short(twin && dir ? `${dir}/${names[i]}` : names[i], LIMITS.name), ...(note ? { note: short(note, LIMITS.note) } : {}) };
  });
  // d: a part in the clip lasts until the next one starts (the last one until the clip's voice ends), in tenths of a
  // second that add up to the radio edit's own clock; a cut part is as long as it is on the tape
  if (timing) {
    const ins = segsAll.filter(x => !x.cut && !x.edge), tenth = v => Math.round(v * 10);
    let at = 0;
    ins.forEach((x, i) => { const end = Math.max(at + 1, tenth(i + 1 < ins.length ? ins[i + 1].out : timing.total)); x.d = (end - at) / 10; at = end; });
    for (const x of segsAll) if (x.cut && x.dt != null) x.d = Math.max(1, tenth(x.dt)) / 10;
  }
  const segs = segsAll.map(x => ({ src: idOf.get(x.file), text: x.text, ...(x.t <= DAY ? { t: clock(x.t) } : {}), ...(x.cut ? { cut: true } : {}), ...(x.edge ? { edge: x.edge } : {}),
    ...(x.who ? { who: x.who } : {}), ...(x.d != null ? { d: x.d } : {}), ...(x.sec ? { sec: x.sec } : {}), ...(x.big ? { big: x.big } : {}), ...(x.warn ? { warn: x.warn } : {}) }));
  const peopleOut = [...folk.values()].filter(x => segs.some(g => g.who === x.id));

  // storyboard: what the cut list puts on screen, at the part it comes up on
  const segAt = (n, tape) => {
    let hit = -1;
    segsAll.forEach((x, i) => { if (x.piece === n && (hit < 0 || x.tape <= tape + 0.05)) hit = i; });
    return hit;
  };
  const first = segsAll.findIndex(x => !x.cut && !x.edge);
  const B = [];
  // shot = the frame that shows the board: { tape: seconds on the tape } or { file: a picture or clip of the project, at, fit }
  const board = (rank, seg, text, shot = null) => { if (seg >= 0 && tidy(text)) B.push({ rank, seg, text: short(text, LIMITS.board), shot }); };
  const onTape = (p, t) => ({ tape: +Math.min(Math.max(t, p.a), Math.max(p.a, p.b - 0.15)).toFixed(2) });
  const head = (clip.head || []).map(plain).filter(Boolean);
  const opener = first >= 0 ? P[segsAll[first].piece] : null;
  if (head.length) board(0, first, `หัวเรื่องเปิดคลิป: ${head.join(' / ')}${clip.kicker ? ` · บรรทัดเล็ก: ${plain(clip.kicker)}` : ''}`, opener ? onTape(opener, opener.a + 0.5) : null);
  for (const p of P) {
    const per = people?.[p.who] ?? null;
    const tag = p.tag === true ? (per ? [per.name, per.age || per.role || '', per.job || ''] : null) : Array.isArray(p.tag) ? p.tag : null;
    if (tag?.[0]) board(2, segAt(p.n, p.a), `ป้ายชื่อ: ${tag.filter(Boolean).map(plain).join(' · ')}`, onTape(p, p.a + 0.5));
    for (const c of p.cards || []) { const pr = products?.[c?.[0]]; if (pr) board(1, segAt(p.n, tapeAt(p, c[1])), `การ์ดสินค้า: ${[pr[1], pr[2]].filter(Boolean).join(' · ')}`, onTape(p, tapeAt(p, c[1]) + 0.2)); }
    for (const c of p.chips || []) if (c?.[0]) board(3, segAt(p.n, tapeAt(p, c[1])), `ป้ายข้อความ: ${plain(c[0])}`, onTape(p, tapeAt(p, c[1]) + 0.2));
    for (const ins of p.ins || []) {
      if (!ins?.file) continue;
      const at = segAt(p.n, tapeAt(p, cutFile(ins.file)?.at ?? ins.at ?? 0.25)), g = angleOf(p, ins), secsOf = Number(ins.dur ?? cutFile(ins.file)?.dur);
      const dur = Number.isFinite(secsOf) && secsOf > 0 ? ` ${secsOf.toFixed(1)} วิ` : '', name = [ins.file, ins.file2].filter(Boolean).map(base).join(' + ');
      const shot = { file: ins.file, at: Number.isFinite(secsOf) && secsOf > 0 ? +Math.min(0.5, secsOf / 2).toFixed(2) : 0.3, fit: ins.fit === 'panel' ? 'inside' : 'cover' };
      if (g) board(1, at, `ภาพตัดไปมุมที่ 2${dur}: ${stem(g.file)} (ซอส ${idOf.get(g.file)})`, shot);
      else board(1, at, `${/^(BF|AF)\d/i.test(base(ins.file)) ? 'ภาพก่อน–หลัง' : 'ภาพแทรก'}${dur}: ${name}`, shot);
    }
    for (const ap of p.apps || []) if (ap?.img) board(1, segAt(p.n, tapeAt(p, ap.at ?? 0.25)), `หน้าจอแอปในกรอบมือถือ: ${base(ap.img)}${ap.title ? ` · ${plain(ap.title)}` : ''}`, { file: ap.img, at: 0, fit: 'inside' });
  }
  const style = cfg.end_style ?? 'loop';
  if (style !== 'loop' && style !== 'xv' && clip.end?.title) {
    let lastIn = -1; segsAll.forEach((x, i) => { if (!x.cut && !x.edge) lastIn = i; });
    board(4, lastIn, `ฉากปิด: ${plain(String(clip.end.title).replace(/\n/g, ' '))}${clip.end.sub ? ` · ${plain(clip.end.sub)}` : ''}`);
  }
  let boards = B.map((b, i) => ({ ...b, i }));
  if (boards.length > LIMITS.boards) {
    const keep = [...boards].sort((a, b) => a.rank - b.rank || a.i - b.i).slice(0, LIMITS.boards);
    warn.push(`storyboard มี ${boards.length} ภาพ ห้องตรวจรับ ${LIMITS.boards}: เก็บหัวเรื่อง ภาพแทรก และการ์ดสินค้าก่อน ตัดป้ายชื่อ/ป้ายข้อความออก ${boards.length - LIMITS.boards} รายการ`);
    boards = keep;
  }
  boards.sort((a, b) => a.seg - b.seg || a.i - b.i);
  const shots = boards.map(b => b.shot);
  boards = boards.map(b => ({ text: b.text, seg: b.seg }));
  // A clip the cut list puts nothing on: the reviewer still wants to see it. One frame of the main footage wherever
  // the picture changes for good (another camera file, or a jump on the tape), at most PIC.auto of them, spread evenly.
  // They become boards only when the frame could really be cut out (withPics): a line without a picture says nothing.
  let extra = [];
  if (!boards.length) {
    let prev = null;
    for (const p of P) {
      const at = segAt(p.n, p.a); if (at < 0) continue;
      const here = place(p.a);
      if (!prev || prev.file !== here.file || p.a < prev.b - 0.05 || p.a - prev.b > 2) extra.push({ text: `ช็อตจากฟุต ${idOf.get(segsAll[at].file)} ที่ ${clock(segsAll[at].t)}`, seg: at, shot: onTape(p, p.a + 0.5) });
      prev = { file: here.file, b: p.b };
    }
    if (extra.length > PIC.auto) extra = Array.from({ length: PIC.auto }, (_, k) => extra[Math.round(k * (extra.length - 1) / (PIC.auto - 1))]);
  }

  const script = { sources, segs, boards, ...(peopleOut.length ? { people: peopleOut } : {}) };
  if (timing?.endWarn) warn.push(timing.endWarn);
  if (!timing) warn.push('ไม่มีความยาวของแต่ละช่วง (d) และไม่ได้ตรวจรอยตัด: ไม่มีเสียงของเทป (work/audio/a16.wav จาก rv prep)');
  const unknown = P.filter(p => (p.lines.length || p.hi >= p.lo) && !whoOf(p)).length;
  if (unknown) warn.push(`${unknown === P.length ? 'ไม่รู้ว่าใครพูด' : `ไม่รู้ว่าใครพูดใน ${unknown} จาก ${P.length} ชิ้น`}: edl.py ไม่มีชื่อใน PEOPLE สำหรับคนของชิ้นนั้น (หรือเป็นคำถามจากนอกจอ) ให้ถามคนทำคลิปแล้วใส่ใน PEOPLE ไม่เดาเอง`);
  const fixesUsed = [...new Map(applied.map(f => [`${f.wrong}→${f.right}`, f])).values()];
  const preN = segs.filter(x => x.edge === 'pre').length, postN = segs.filter(x => x.edge === 'post').length;
  if (!preN && level.edgeSent > 0) warn.push('ไม่มีคำก่อนเริ่มคลิป: เทปไม่มีคำพูดก่อนช่วงที่ใช้ (หรือเงียบเกิน 30 วิ)');
  if (!postN && level.edgeSent > 0) warn.push('ไม่มีคำหลังจบคลิป: เทปไม่มีคำพูดต่อจากช่วงที่ใช้ (หรือเงียบเกิน 30 วิ)');
  if (made.ends.pre === 'tape') warn.push(`คำก่อนเริ่มคลิปคือคำก่อนช่วงเทปที่ใช้ (${clock(earliest.a)}) ไม่ใช่ก่อนประโยคเปิด: ประโยคเปิดถูกยกมาจากกลางช่วง คำก่อนหน้ามันอยู่ในคลิปอยู่แล้ว`);
  if (made.ends.post === 'tape') warn.push(`คำหลังจบคลิปคือคำต่อจากช่วงเทปที่ใช้ (${clock(latest.b)}) ไม่ใช่ต่อจากประโยคปิด: คำที่พูดต่อจากประโยคปิดอยู่ในคลิปอยู่แล้ว`);
  const bad = checkScript(script);
  if (bad.length) return { script: null, info: { warn: [...warn, ...bad.map(x => `ร่างไม่ผ่านกติกาห้องตรวจ: ${x}`)] } };
  return {
    script,
    info: { name: clip.name, title: plain(clip.title) || head.join(' '), ...scriptCounts(script), chars: size(segs), fixes: fixesUsed, warn, level, shots, extra, timing, total: timing ? +timing.total.toFixed(2) : null,
      from: clock(Math.min(...P.map(p => p.a))), to: clock(Math.max(...P.map(p => p.b))), pieces: P.length },
  };
}

// ---------- 4. the room's own rules, so a draft is taken exactly as written ----------
const TIME = /^\d+(:\d{1,2}){0,2}(\.\d+)?$/;
export const scriptCounts = d => ({
  kept: d.segs.filter(x => !x.cut && !x.edge).length, cut: d.segs.filter(x => x.cut && !x.edge).length, edge: d.segs.filter(x => x.edge).length,
  sources: d.sources.length, boards: (d.boards || []).length,
});
export function checkScript(doc) {
  const bad = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return ['สคริปต์ต้องเป็น { sources, segs, boards }'];
  for (const k of Object.keys(doc)) if (!['sources', 'segs', 'boards', 'people', 'audio'].includes(k)) bad.push(`มีช่อง "${k}" ที่ไฟล์สคริปต์ไม่ใช้ (title, note, clip ใส่ตอนเรียก add_content_script)`);
  const sources = Array.isArray(doc.sources) ? doc.sources : [], segs = Array.isArray(doc.segs) ? doc.segs : [], boards = Array.isArray(doc.boards) ? doc.boards : [];
  if (doc.audio !== undefined && doc.audio !== true) bad.push('audio ใส่เฉพาะ true (มีไฟล์ radio edit)');
  const folk = doc.people === undefined ? [] : Array.isArray(doc.people) ? doc.people : [null];
  if (folk.length > LIMITS.people) bad.push(`people ไม่เกิน ${LIMITS.people} คน`);
  const pids = new Set();
  folk.forEach((p, i) => {
    if (typeof p?.id !== 'string' || !/^[A-Za-z0-9]{1,4}$/.test(p.id) || pids.has(p.id)) bad.push(`people คนที่ ${i + 1}: id ต้องเป็นตัวอักษรหรือตัวเลข 1–4 ตัว และไม่ซ้ำ`); else pids.add(p.id);
    if (typeof p?.name !== 'string' || !p.name || tidy(p.name) !== p.name || count(p.name) > LIMITS.person) bad.push(`people คนที่ ${i + 1}: ชื่อต้องมี และไม่เกิน ${LIMITS.person} ตัวอักษร`);
    if (p?.member !== undefined && (typeof p.member !== 'string' || !/^[a-z]{2,12}$/.test(p.member))) bad.push(`people คนที่ ${i + 1}: member ต้องเป็น member id`);
    for (const k of Object.keys(p ?? {})) if (!['id', 'name', 'member'].includes(k)) bad.push(`people คนที่ ${i + 1}: มีช่อง "${k}" ที่ห้องตรวจไม่รับ`);
  });
  if (!sources.length) bad.push('ต้องมีซอสอย่างน้อย 1 รายการ');
  if (sources.length > LIMITS.sources) bad.push(`ซอสไม่เกิน ${LIMITS.sources} รายการ`);
  const ids = new Set();
  sources.forEach((s, i) => {
    if (typeof s?.id !== 'string' || !/^[A-Za-z0-9]{1,4}$/.test(s.id)) bad.push(`ซอสที่ ${i + 1}: รหัสต้องเป็นตัวอักษรหรือตัวเลข 1–4 ตัว`);
    else if (ids.has(s.id)) bad.push(`รหัสซอส ${s.id} ซ้ำ`); else ids.add(s.id);
    if (typeof s?.name !== 'string' || !tidy(s.name) || tidy(s.name) !== s.name || count(s.name) > LIMITS.name) bad.push(`ซอสที่ ${i + 1}: ชื่อต้องมี และไม่เกิน ${LIMITS.name} ตัวอักษร`);
    if (s?.note !== undefined && (typeof s.note !== 'string' || !s.note || tidy(s.note) !== s.note || count(s.note) > LIMITS.note)) bad.push(`ซอสที่ ${i + 1}: หมายเหตุไม่เกิน ${LIMITS.note} ตัวอักษร`);
  });
  if (!segs.length) bad.push('ต้องมีสคริปต์อย่างน้อย 1 ช่วง');
  if (segs.length > LIMITS.segs) bad.push(`สคริปต์ไม่เกิน ${LIMITS.segs} ช่วง (มี ${segs.length})`);
  segs.forEach((x, i) => {
    const at = `ช่วงที่ ${i + 1}`;
    if (!ids.has(x?.src)) bad.push(`${at}: src "${x?.src}" ไม่อยู่ในซอส`);
    if (typeof x?.text !== 'string' || !x.text || tidy(x.text) !== x.text) bad.push(`${at}: ข้อความว่างหรือมีช่องว่างเกิน`);
    else if (count(x.text) > LIMITS.seg) bad.push(`${at}: ยาวเกิน ${LIMITS.seg} ตัวอักษร`);
    if (x?.t !== undefined && (typeof x.t !== 'string' || x.t.length > 10 || !TIME.test(x.t) || secs(x.t) > DAY || clock(secs(x.t)) !== x.t)) bad.push(`${at}: เวลา "${x.t}" ไม่ถูก (เช่น 1:23)`);
    if (x?.cut !== undefined && x.cut !== true) bad.push(`${at}: cut ใส่เฉพาะ true`);
    if (x?.edge !== undefined && x.edge !== 'pre' && x.edge !== 'post') bad.push(`${at}: edge ต้องเป็น pre หรือ post`);
    if (x?.who !== undefined && !pids.has(x.who)) bad.push(`${at}: who "${x.who}" ไม่อยู่ใน people`);
    if (x?.ai !== undefined && x.ai !== true) bad.push(`${at}: ai ใส่เฉพาะ true`);
    if (x?.d !== undefined && (typeof x.d !== 'number' || !(x.d > 0) || x.d > DAY || Math.abs(x.d * 10 - Math.round(x.d * 10)) > 1e-6)) bad.push(`${at}: d ต้องเป็นวินาที ทศนิยม 1 ตำแหน่ง มากกว่า 0`);
    if (x?.sec !== undefined && (typeof x.sec !== 'string' || !x.sec || tidy(x.sec) !== x.sec || count(x.sec) > LIMITS.sec)) bad.push(`${at}: sec ไม่เกิน ${LIMITS.sec} ตัวอักษร`);
    if (x?.big !== undefined && (typeof x.big !== 'string' || !x.big || count(x.big) > LIMITS.big || !String(x.text ?? '').includes(x.big))) bad.push(`${at}: big ต้องเป็นคำที่อยู่ใน text`);
    if (x?.warn !== undefined && (typeof x.warn !== 'string' || !x.warn || tidy(x.warn) !== x.warn || count(x.warn) > LIMITS.warn)) bad.push(`${at}: warn ไม่เกิน ${LIMITS.warn} ตัวอักษร`);
    for (const k of Object.keys(x ?? {})) if (!['src', 'text', 't', 'cut', 'edge', 'who', 'ai', 'd', 'sec', 'big', 'warn'].includes(k)) bad.push(`${at}: มีช่อง "${k}" ที่ห้องตรวจไม่รับ`);
  });
  if (!segs.some(x => !x?.cut && !x?.edge)) bad.push('ต้องมีช่วงที่อยู่ในคลิปอย่างน้อย 1 ช่วง');
  // the room shows the clip's length and follows the radio edit only when every part in the clip has its d
  const inClip = segs.filter(x => !x?.cut && !x?.edge), timed = inClip.filter(x => x?.d !== undefined).length;
  if (timed && timed !== inClip.length) bad.push(`d ต้องมีครบทุกช่วงที่อยู่ในคลิป (มี ${timed} จาก ${inClip.length})`);
  if (doc.audio === true && !timed) bad.push('audio: true ต้องมี d ครบทุกช่วงที่อยู่ในคลิป');
  const total = segs.reduce((n, x) => n + String(x?.text ?? '').length, 0);
  if (total > LIMITS.text) bad.push(`สคริปต์ยาว ${total} ตัวอักษร เกิน ${LIMITS.text}`);
  if (boards.length > LIMITS.boards) bad.push(`storyboard ไม่เกิน ${LIMITS.boards} ภาพ`);
  boards.forEach((b, i) => {
    const at = `storyboard ภาพที่ ${i + 1}`;
    if (b?.img !== undefined && (typeof b.img !== 'string' || !/^https:\/\//.test(b.img) || b.img.length > 500)) bad.push(`${at}: ลิงก์ภาพต้องเป็น https`);
    if (typeof b?.text !== 'string' || tidy(b.text) !== b.text || count(b.text) > LIMITS.board || (!b.text && !b.img)) bad.push(`${at}: ข้อความต้องมี และไม่เกิน ${LIMITS.board} ตัวอักษร`);
    if (b?.seg !== undefined && (!Number.isInteger(b.seg) || b.seg < 0 || b.seg >= segs.length)) bad.push(`${at}: seg ต้องเป็นลำดับช่วงของสคริปต์`);
    if (b?.pic !== undefined && b.pic !== true) bad.push(`${at}: pic ใส่เฉพาะ true (ภาพนี้จะอัปรูปเข้าห้องตรวจ)`);
    for (const k of Object.keys(b ?? {})) if (!['text', 'img', 'seg', 'pic'].includes(k)) bad.push(`${at}: มีช่อง "${k}" ที่ห้องตรวจไม่รับ`);
  });
  return bad;
}

// ---------- 5. pictures ----------
// The frames to cut out for one draft, in one list: those of its boards first, then those of the main shots.
export const picJobs = info => [...(info.shots || []), ...(info.extra || []).map(x => x.shot)];
// ok = which of those jobs gave a picture (a Set of indexes). Boards with one get pic: true; main shots become boards
// only with one. from[n] = the job whose picture belongs to board n of the script that is sent (null = no picture).
export function withPics(script, info, ok) {
  const n0 = script.boards.length, boards = [], from = [];
  script.boards.forEach((b, i) => { boards.push(ok.has(i) ? { ...b, pic: true } : { ...b }); from.push(ok.has(i) ? i : null); });
  (info.extra || []).forEach((x, j) => { if (ok.has(n0 + j) && boards.length < LIMITS.boards) { boards.push({ text: x.text, seg: x.seg, pic: true }); from.push(n0 + j); } });
  return { script: { ...script, boards }, from };
}

// ---------- 6. the draft as text, for the person who is going to cut the clip ----------
// in the order of the edit: ▶ words in the clip (one line a shot, parts apart by " / ") · ✂ cut out · ◁ ▷ before and after the clip
export function scriptText(doc) {
  const out = [`ซอส: ${doc.sources.map(s => `${s.id} = ${s.name}${s.note ? ` (${s.note})` : ''}`).join(' · ')}`];
  if (doc.people?.length) out.push(`คนพูด: ${doc.people.map(p => `${p.id} = ${p.name}${p.member ? ` (${p.member})` : ''}`).join(' · ')}`);
  const total = doc.segs.filter(x => !x.cut && !x.edge).reduce((n, x) => n + (x.d ?? NaN), 0);
  if (Number.isFinite(total)) out.push(`ความยาวเสียงพูดในคลิป: ${clock(total)} (${total.toFixed(1)} วิ)${doc.audio ? ' · มี radio edit 🔊' : ''}`);
  const kind = x => (x.edge === 'pre' ? '◁ ก่อนเริ่มคลิป' : x.edge === 'post' ? '▷ หลังจบคลิป' : x.cut ? '✂ ตัดออก' : '▶');
  let run = null, zone = '';
  const flush = () => { if (run) out.push(`${run.sec ? `【${run.sec}】 ` : ''}${run.kind} [${run.src}${run.t ? ' ' + run.t : ''}${run.who ? ' · ' + run.who : ''}${run.d ? ` · ${run.d.toFixed(1)} วิ` : ''}] ${run.parts.join(' / ')}${run.warn ? `\n   ⚠ รอยตัดเข้าช่วงนี้: ${run.warn}` : ''}`); run = null; };
  doc.segs.forEach((x, i) => {
    const z = x.edge ? x.edge : 'in', k = kind(x);
    if (z !== zone) { flush(); if (zone === 'in') out.push('──── จบคลิป ────'); if (z === 'in') out.push('──── เริ่มคลิป ────'); zone = z; }
    // a new line where the kind changes, the footage changes, or the tape jumps (a new shot)
    const jump = run && x.t && run.last != null && (secs(x.t) < run.last - 0.05 || secs(x.t) - run.last > 6);
    if (!run || run.kind !== k || run.src !== x.src || jump || run.parts.length >= 8 || x.sec || x.warn || (x.who ?? '') !== run.who) { flush(); run = { kind: k, src: x.src, t: x.t ?? '', parts: [], last: null, from: i, who: x.who ?? '', sec: x.sec ?? '', warn: x.warn ?? '', d: 0 }; }
    run.parts.push(x.big ? x.text.replace(x.big, `«${x.big}»`) : x.text); if (x.t) run.last = secs(x.t); if (x.d) run.d += x.d;
  });
  flush();
  if (zone === 'in') out.push('──── จบคลิป ────');
  if (doc.boards?.length) out.push('storyboard:', ...doc.boards.map((b, i) => `  ${i + 1}. ${b.pic ? '📷 ' : ''}${b.text}${b.seg !== undefined ? ` → ช่วง ${b.seg + 1} “${short(doc.segs[b.seg]?.text ?? '', 24)}”` : ''}`));
  return out.join('\n');
}

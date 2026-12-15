// DK-108 Plus story mode (Auto-EDL --story, mood "interview"): an episode is not a stretch of the tape but a story told in six
// parts, picked from anywhere on the tape (reference: Tom's "ผู้นำที่ดีคือผู้นำที่สร้างผู้นำ", refs/event-ref-1214):
//   ask (the question) → flip (the guest turns it round, optional) → knot (the doubt) → answer → gold (the line to
//   remember) → close (the most sincere line, then the logo).
// Rules from that clip: every shot under ~4 s (a longer sentence becomes wide → close), one held silence of about a second
// right before the answer, close-ups on the doubt, the gold line and the close, nothing that hangs mid-sentence.
// The machine drafts roles and episodes from the words alone; the AI running the skill reads เรื่อง.md and writes
// auto/story.json, which then wins. Pure logic, no files: tools/autoedl.mjs reads and writes, tools/selftest.mjs tests this.
import { prepare, subLines, hangs, leans, vis, bare, tidy, FINAL, draftTitle, isOpen } from './autoedl.mjs';
import { topicWords, normalise } from './director.mjs';

export const ROLES = ['ask', 'flip', 'knot', 'answer', 'gold', 'close'];
export const ROLE_TH = { ask: 'คำถาม', flip: 'พลิก', knot: 'ปม', answer: 'คำตอบ', gold: 'ประโยคทอง', close: 'ประโยคจริงใจ' };
export const ROLE_ICON = { ask: '❓', flip: '↩', knot: '⚡', answer: '💬', gold: '🏆', close: '💗' };

const Q_END = /(ไหม|มั้ย|หรือ|หรือเปล่า|รึเปล่า|หรือยัง|อะไร|ยังไง|อย่างไร|ทำไม|เท่าไหร่|เท่าไร|ใคร|ที่ไหน|เมื่อไหร่|ไง)(ครับ|คะ|ค่ะ|นะครับ|นะคะ|คับ)?$/;
const Q_START = /^(ทำไม|อะไร(ทำให้|คือ)|ยังไง|อยากรู้ว่า|อยากถาม|ขอถาม|แล้ว.{0,14}(อะไร|ยังไง|ทำไม))/;
const Q_ANY = /(อยากรู้ว่า|ทำไมถึง|อะไรทำให้|ยังไงบ้าง|จริงหรือเปล่า|ใช่ไหม)/;
const KNOT = /(ถ้า|แต่ถ้า|จริงหรือ|จริงเหรอ|หรือเปล่า|ไม่ได้|ไม่ใช่|ไม่สำเร็จ|ล้มเหลว|ยาก|ปัญหา|กลัว|เสีย)/;
const ANSWER = /(เพราะ|เหตุผล|สาเหตุ|ตอบ(ได้)?(เลย)?|ที่ผม(มา)?ทำ|ที่มาของ|นั่นคือ|ก็คือ|คำตอบ)/;
const GOLD = /(ที่ดี(คือ|ที่สุด)?|สำคัญที่สุด|ไม่ใช่.{1,24}แต่|ไม่ได้อยู่ที่|ต้อง|คือการ|คือคน|เท่านั้น|ทุกคน)/;
const CLOSE = /(ผมรู้สึก|ผมคิดว่า|ผมเชื่อ|สำหรับผม|ผมว่า|อาจจะไม่ใช่|ผมอยากให้|อยากฝาก|สุดท้าย|ขอบคุณ|ผมยอมรับ|ผมเลือก)/;
const strip = t => bare(t).replace(/\s*(ครับผม|ครับ|ค่ะ|คะ|นะครับ|นะคะ|คับ)+$/, '');
export const isQuestion = t => t.includes('?') || Q_END.test(strip(t)) || Q_START.test(tidy(t)) || Q_ANY.test(tidy(t));

// how well a sentence fits each role (0 = not at all); topics = what the speaker keeps coming back to
export function roleScores(s, topics = []) {
  const t = tidy(s.text), len = s.b - s.a, hits = topics.filter(w => t.includes(w)).length, q = isQuestion(t);
  const sc = { ask: 0, flip: 0, knot: 0, answer: 0, gold: 0, close: 0 };
  if (q) { sc.ask = 2 + hits; sc.flip = Q_START.test(t) ? 2 : 1; }
  if (KNOT.test(t)) sc.knot = 1.5 + hits + (q ? 1 : 0);
  if (ANSWER.test(t)) sc.answer = 2 + hits;
  else if (!q && hits) sc.answer = 1 + hits * 0.5;
  if (!q && len <= 4.6 && (GOLD.test(t) || hits >= 2)) sc.gold = 1.5 + hits + (GOLD.test(t) ? 1.5 : 0) - Math.max(0, len - 3.5);
  if (!q && CLOSE.test(t)) sc.close = 2 + hits * 0.5 + (FINAL.test(strip(t)) ? 0.5 : 0);
  if (s.open || s.junk) for (const k of Object.keys(sc)) sc[k] = 0;   // a sentence that hangs never stands for a part
  if (s.leans) { sc.ask = 0; sc.gold *= 0.5; }
  return sc;
}
export const bestRole = sc => Object.entries(sc).sort((a, b) => b[1] - a[1])[0];

// opts: everything prepare() takes, plus { min, max, speed, factor, end, reuse, prefix, words: [[start, end]], zcycle, story }
// story (auto/story.json, written by the AI): { episodes: [{ name?, title?: [lead, key, sub?], lines: [[i, role], …], pause?: false }] }
export function planStory(sentencesIn, opts = {}) {
  const { min = 45, max = 60, speed = 1.12, factor = 0.93, end = 0, reuse = false, prefix = 'S', risk = [], kw } = opts;
  const S = prepare(sentencesIn, opts);
  const byI = new Map(S.map(s => [s.i, s]));
  const free = S.filter(s => !s.junk && (reuse || !s.used));
  const topics = topicWords(normalise(free.map(s => ({ text: s.text, t0: s.a, t1: s.b }))));
  for (const s of S) { s.sc = roleScores(s, topics); [s.role, s.roleScore] = bestRole(s.sc); if (!s.roleScore) s.role = null; }
  const est = list => (factor * list.reduce((n, s) => n + s.voiced, 0)) / speed + end;

  // ---- the draft: one episode per gold line, its other parts from the same part of the tape ----
  const taken = new Set(), drafts = [];
  const golds = free.filter(s => s.sc.gold > 0).sort((a, b) => b.sc.gold - a.sc.gold);
  for (const g of golds) {
    if (taken.has(g.i)) continue;
    const win = free.filter(s => !taken.has(s.i) && s !== g && s.a >= g.a - 240 && s.b <= g.b + 120);
    const best = (list, role, near) => list.filter(s => s.sc[role] > 0).sort((a, b) => (b.sc[role] - Math.abs(b.a - near) / 120) - (a.sc[role] - Math.abs(a.a - near) / 120))[0] ?? null;
    const ask = best(win.filter(s => s.b <= g.a), 'ask', g.a);
    const flip = ask ? best(win.filter(s => s !== ask && s.a > ask.b && s.a - ask.b < 30 && s.b <= g.a && isQuestion(s.text)), 'flip', ask.b) : null;
    const after = ask ?? flip;
    const knot = best(win.filter(s => s !== ask && s !== flip && (!after || s.a > after.b) && s.b <= g.a), 'knot', g.a);
    const close = best(win.filter(s => s.a > g.b && !isQuestion(s.text)), 'close', g.b);
    const fixed = [ask, flip, knot, g, close].filter(Boolean);
    // the answer: the best answer line before the gold line, then its neighbours on the tape until the length fits
    const pool = win.filter(s => !fixed.includes(s) && s.b <= g.a && (!after || s.a > after.b) && (!knot || s.a > knot.b) && !isQuestion(s.text));
    const seed = best(pool, 'answer', g.a) ?? pool.at(-1) ?? null;
    const answer = seed ? [seed] : [];
    const room = () => est([...fixed, ...answer]) < (min + max) / 2;
    for (let step = 1; seed && room() && step < 40; step++) {
      const next = pool.find(s => s.i === answer.at(-1).i + 1), prev = pool.find(s => s.i === answer[0].i - 1);
      if (next && !next.open) answer.push(next); else if (prev && !prev.leans) answer.unshift(prev); else if (next) answer.push(next); else if (prev) answer.unshift(prev); else break;
    }
    while (answer.length > 1 && est([...fixed, ...answer]) > max - 2) answer.splice(answer[0] === seed ? answer.length - 1 : 0, 1);   // too long: drop from the far end
    const lines = [ask && [ask.i, 'ask'], flip && [flip.i, 'flip'], knot && [knot.i, 'knot'], ...answer.map(s => [s.i, 'answer']), [g.i, 'gold'], close && [close.i, 'close']].filter(Boolean);
    const len = est(lines.map(([i]) => byI.get(i)));
    if (len < min * 0.75 || !answer.length) continue;   // not enough around this line for a story
    for (const [i] of lines) taken.add(i);
    drafts.push({ lines, pause: true, by: 'draft' });
  }

  // ---- the AI's story wins; a name it gave stays ----
  const chosen = opts.story?.episodes?.length ? opts.story.episodes : drafts;
  const problems = [], seen = new Set();
  const episodes = chosen.map((st, n) => {
    const name = st.name ?? `${prefix}${String(n + 1).padStart(2, '0')}`;
    const lines = (st.lines || []).map(([i, role]) => ({ i, s: byI.get(Number(i)), role })).filter(x => {
      if (!x.s) { problems.push(`${name}: ไม่มีประโยคเลข ${x.i}`); return false; }
      if (!ROLES.includes(x.role)) { problems.push(`${name}: [${x.s.i}] หน้าที่ "${x.role}" ไม่รู้จัก (ใช้ ${ROLES.join(' ')})`); return false; }
      if (seen.has(x.s.i)) problems.push(`${name}: [${x.s.i}] ใช้ซ้ำในตอนอื่นแล้ว`);
      if (x.s.used && !reuse) problems.push(`${name}: [${x.s.i}] คลังฟุตบอกว่าใช้ไปแล้ว (ใส่ --reuse ถ้าตั้งใจ)`);
      seen.add(x.s.i);
      return true;
    });
    // order: the parts in story order, lines of one part in the order the AI or the draft gave them
    const rank = r => ROLES.indexOf(r);
    for (let k = 1; k < lines.length; k++) if (rank(lines[k].role) < rank(lines[k - 1].role)) problems.push(`${name}: ${ROLE_TH[lines[k].role]} [${lines[k].s.i}] มาหลัง ${ROLE_TH[lines[k - 1].role]} (ปกติ ถาม → พลิก → ปม → คำตอบ → ประโยคทอง → ประโยคจริงใจ)`);
    if (!lines.some(x => x.role === 'gold')) problems.push(`${name}: ไม่มีประโยคทอง`);
    if (!lines.some(x => x.role === 'answer')) problems.push(`${name}: ไม่มีคำตอบ`);
    const last = lines.at(-1)?.s;
    if (last && isOpen(last.text)) problems.push(`${name}: จบที่ประโยคค้าง [${last.i}]`);
    return buildEpisode(name, st, lines, { ...opts, S, topics, est, risk, kw, problems });
  });
  for (const e of episodes) { const len = e.est; if (len < min - 3 || len > max + 3) problems.push(`${e.name}: ยาวประมาณ ${len} วิ (เป้า ${min}–${max})`); }
  const stats = { sentences: S.length, free: free.length, topics, drafts: drafts.length, from: opts.story?.episodes?.length ? 'story.json' : 'draft' };
  return { episodes, drafts, problems, topics, sentences: S, stats };
}

// one episode in the shape toEdlPy() writes (same as plan()): pieces with subtitles, plus zoom, held silence and the title
function buildEpisode(name, st, lines, o) {
  const { S, topics, est, words = [], zcycle, maxShot = 4.2 } = o;
  const zs = zcycle?.length ? zcycle : [1.0, 1.1, 1.04, 1.14], zWide = Math.min(...zs), zClose = Math.max(...zs);
  const CLOSE_UP = new Set(['knot', 'gold', 'close']);
  const prevOnTape = s => S.filter(x => x.b <= s.a + 0.01).sort((a, b) => b.b - a.b)[0];
  const pieces = [], notes = [];
  let paused = st.pause === false, tagged = false;
  // a word boundary near the middle of a long sentence, where the speaker breathes (the widest gap between words)
  const splitAt = s => {   // s: {a, b, text} (a sentence or a part of one)
    const inside = words.filter(([a, b]) => a >= s.a - 0.05 && b <= s.b + 0.05);
    let best = null;
    for (let k = 0; k < inside.length - 1; k++) {
      const t = (inside[k][1] + inside[k + 1][0]) / 2, gap = inside[k + 1][0] - inside[k][1];
      if (t - s.a < 1.3 || s.b - t < 1.3) continue;
      const sc = gap - Math.abs(t - (s.a + s.b) / 2) * 0.08;
      if (!best || sc > best.sc) best = { t, sc, k };
    }
    if (!best) return null;
    // the text goes with the time: cut it at the word boundary nearest the share of speech said before the split
    // a space in the transcript (where the speaker paused) near that share wins over a plain word boundary
    const share = (best.k + 1) / inside.length, ws = [...new Intl.Segmenter('th', { granularity: 'word' }).segment(s.text)].map(x => x.segment);
    const total = Math.max(1, vis(s.text)), at = [];
    let acc = '';
    for (let k = 0; k < ws.length - 1; k++) { acc += ws[k]; at.push({ k: k + 1, f: vis(acc) / total, space: !ws[k].trim() || !ws[k + 1].trim() }); }
    const near = list => list.sort((p, q) => Math.abs(p.f - share) - Math.abs(q.f - share))[0];
    const sp = near(at.filter(x => x.space && Math.abs(x.f - share) <= 0.22)), cut = (sp ?? near([...at]))?.k ?? 0;
    const head = tidy(ws.slice(0, cut).join('')), tail = tidy(ws.slice(cut).join(''));
    return head && tail && !hangs(tail) ? { t: +best.t.toFixed(2), head, tail } : null;
  };
  const mark = (text, role) => {
    if (role !== 'gold' && role !== 'ask' && role !== 'knot') return text;
    const w = topics.find(x => text.includes(x));
    return w ? text.replace(w, `*${w}*`) : text;
  };
  const subsOf = (text, role) => subLines(text).map(ln => mark(ln, role));
  lines.forEach(({ s, role }, k) => {
    // the one held silence: right before the answer, from the quiet on the tape before that sentence
    if (!paused && role === 'answer') {
      paused = true;
      const before = prevOnTape(s), gap = before ? s.a - before.b : 1.5;
      // the quiet right before the answer; else the nearest quiet stretch of the tape within 30 s (the speaker listening)
      const quiet = gap >= 1.0 ? { a: s.a - Math.min(1.3, gap - 0.1), b: s.a - 0.02 }
        : S.map((x, k) => ({ a: S[k - 1]?.b ?? -9, b: x.a })).filter(q => q.b - q.a >= 1.1 && Math.abs(q.b - s.a) <= 30).sort((p, q) => Math.abs(p.b - s.a) - Math.abs(q.b - s.a)).map(q => ({ a: q.b - Math.min(1.3, q.b - q.a - 0.1), b: q.b - 0.02 }))[0];
      if (quiet) pieces.push({ a: +quiet.a.toFixed(2), b: +quiet.b.toFixed(2), subs: [], tight: false, snap: false, z: zClose, beat: true, from: s.i, to: s.i, role: 'beat' });
      else notes.push(`ไม่มีช่วงเงียบบนเทปใกล้คำตอบ [${s.i}] ตอนนี้จึงไม่มีจังหวะหยุด`);
    }
    const tag = !tagged && role !== 'ask' && role !== 'flip';
    if (tag) tagged = true;
    // a long sentence becomes several shots, wide and close in turn, split where the speaker breathes
    let parts = [{ a: s.a, b: s.b, text: s.text }];
    for (let guard = 0; guard < 6; guard++) {
      const k = parts.findIndex(x => x.b - x.a > maxShot);
      if (k < 0) break;
      const sp = splitAt(parts[k]);
      if (!sp) break;
      parts.splice(k, 1, { a: parts[k].a, b: sp.t, text: sp.head }, { a: sp.t, b: parts[k].b, text: sp.tail });
    }
    if (parts.some(x => x.b - x.a > maxShot)) notes.push(`[${s.i}] มีช่วงยาวเกิน ${maxShot} วิ ที่หาจุดแบ่งไม่ได้`);
    parts.forEach((x, j) => pieces.push({ a: +x.a.toFixed(2), b: +x.b.toFixed(2), subs: subsOf(x.text, role), from: s.i, to: s.i, role,
      z: parts.length > 1 ? (j % 2 ? zClose : zWide) : CLOSE_UP.has(role) ? zClose : undefined, ...(j < parts.length - 1 ? { cont: true } : {}), ...(j === 0 ? { tag } : {}) }));
  });
  for (const p of pieces) p.snap = p.snap ?? (p.b - p.a >= 1.5);
  const all = lines.map(x => x.s);
  // the title: the question, in up to three lines (lead, the boxed key, the line under it); the gold line when there is no question
  const ask = lines.find(x => x.role === 'ask')?.s ?? lines.find(x => x.role === 'flip')?.s;
  let head, kicker = '';
  if (st.title?.length) { head = [st.title[0] ?? '', `*${String(st.title[1] ?? '').replace(/\*/g, '')}*`]; kicker = st.title[2] ?? ''; }
  else if (ask) {
    const ls = subLines(strip(ask.text), { max: 14 });
    head = ls.length >= 2 ? [ls[0], `*${ls[1]}*`] : ['', `*${ls[0] ?? ''}*`]; kicker = ls.slice(2).join(' ');
  } else head = draftTitle(lines.find(x => x.role === 'gold')?.s ?? all[0], o.risk || []);
  // a word of the risk list never goes into a title (DK-103: titles are our words): the gold line's words instead, and say so
  const riskyIn = t => (o.risk || []).filter(r => r.re.test(t)).map(r => r.label);
  const bad = riskyIn(head.join(' ') + ' ' + kicker);
  if (bad.length) {
    head = draftTitle(lines.find(x => x.role === 'gold')?.s ?? null, o.risk || []); kicker = '';
    if (head[0] === head[1].replace(/\*/g, '')) head[0] = '';
    o.problems?.push(`${name}: ชื่อเรื่องมีคำในรายการคำเสี่ยง (${[...new Set(bad)].join(', ')}) ระบบใช้ "${head.join(' ').replace(/\*/g, '')}" แทน ตั้ง title ใหม่ใน story.json`);
  }
  const red = [...new Set(all.flatMap(s => s.risk.filter(x => x.level === 'red').map(x => x.label)))], amber = [...new Set(all.flatMap(s => s.risk.filter(x => x.level !== 'red').map(x => x.label)))];
  const applied = all.flatMap(s => s.applied);
  return {
    name, head, kicker, titleDraft: !st.title, proofed: all.every(x => x.proofed), by: st.by ?? 'story.json',
    story: lines.map(({ s, role }) => ({ i: s.i, role, a: s.a, b: s.b, text: s.text })),
    sentences: all.map(x => ({ i: x.i, a: x.a, b: x.b, text: x.text, ...(x.raw !== x.text ? { raw: x.raw } : {}) })),
    a: Math.min(...all.map(s => s.a)), b: Math.max(...all.map(s => s.b)),
    est: +(est(all) + pieces.filter(p => p.beat).reduce((n, p) => n + (p.b - p.a) / (o.speed ?? 1.12), 0)).toFixed(1),
    hook: null, product: null, pieces, notes,
    level: red.length ? 'Y' : 'G', risk: [...red.map(x => `แดง: ${x}`), ...amber.map(x => `เหลือง/ส้ม: ${x}`)],
    fixes: [...new Map(applied.map(f => [`${f.wrong}→${f.right}`, f])).values()],
    text: all.map(s => s.text).join(' '), score: 0,
  };
}
export { strip as stripEnd };

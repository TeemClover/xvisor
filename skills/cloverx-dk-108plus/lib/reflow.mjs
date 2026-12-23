// DK-108 Plus caption re-flow: where a caption line ends.
// Captions used to be cut every ~18 characters, wherever that fell ("นวัตกรรมของ Set / Routine", "ใหม่ / ที่สุด",
// "วันนี้จะกินกระปุก / ไหน"). A line that ends in the middle of a thought makes the viewer re-read, and a viewer who
// re-reads stops watching (ทีม, 16 ธ.ค. 2569). Here the speech is laid out again, phrase by phrase:
//   · a line never ends on a word that leans on the next one (ที่ ของ ใน การ ความ ผู้ ให้ ไม่ …)
//   · a line never starts with a word that leans on the one before (ที่สุด ครับ นะ เลย ไหน อยู่ …)
//   · names in Latin letters, a number with its unit and a marked key phrase stay in one piece
//   · a pause in the speech, or a space the transcript has, is the best place to break
//   · no one-word leftovers, lines of about the same length
// Words and their times are never changed: only where the lines break. Isomorphic (the web preview runs it too).

const TH = /[฀-๿]/;
const seg = new Intl.Segmenter('th', { granularity: 'word' });
const glyphs = s => [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)].length;

// words that pull the NEXT word to them: a line must not end here
// (left out on purpose: ว่า and คือ end a line like a colon does · ตอน ทำ มา ไป are as often the end of a word or a clause)
export const LEAN_FWD = new Set(['มัน', 'ที่', 'ของ', 'ใน', 'และ', 'แต่', 'ก็', 'จะ', 'ไม่', 'การ', 'ความ', 'ผู้', 'นัก', 'ให้', 'เพื่อ', 'จาก', 'โดย', 'กับ', 'ซึ่ง', 'หรือ', 'เพราะ', 'ถ้า', 'เมื่อ', 'แล้วก็',
  'เป็น', 'มี', 'ได้แก่', 'อย่าง', 'แบบ', 'เกือบ', 'ประมาณ', 'อีก', 'ทุก', 'แต่ละ', 'ต้อง', 'อยาก', 'ยัง', 'กำลัง', 'เคย', 'ถึง', 'ตาม', 'น่า', 'เอา', 'คุณ', 'พี่', 'น้อง', 'เพียง', 'แค่', 'ทั้ง', 'ไม่ได้']);
// words that hang on the word BEFORE: a line must not start here
// (แล้ว is left out: "กินแล้ว" ends a clause, "แล้วก็เอา…" starts one. "แล้ว" + "ก็" is glued into one forward-leaning unit below)
export const LEAN_BACK = new Set(['บ้าง', 'ที่สุด', 'ครับ', 'ค่ะ', 'คะ', 'นะ', 'เลย', 'ด้วย', 'แหละ', 'เนี่ย', 'อะ', 'น่ะ', 'ไหน', 'ไหม', 'อยู่', 'ไว้', 'ขึ้น', 'ลง', 'กัน', 'มาก', 'ๆ', 'เอง', 'จัง', 'สิ', 'ล่ะ', 'หรอก', 'เหรอ', 'มั้ย', 'ได้', 'นี้', 'นั้น', 'นี่', 'เดียว', 'เดียวกัน', 'เท่านั้น', 'ไป']);
// pairs the dictionary splits that read as one word: glued when they come with no space between
const PAIRS = new Set(['เฉพาะ|เจาะจง', 'แล้ว|ก็', 'ไม่|ได้', 'ขั้น|ตอน', 'ลง|ไป', 'ขึ้น|มา', 'ออก|มา', 'เข้า|ไป', 'เข้า|มา', 'ออก|ไป', 'นี่|แหละ', 'ผู้|บริโภค', 'แต่|ละ', 'ที่|สุด', 'เพียง|แค่', 'ก็|คือ', 'ก็|เลย', 'เพราะ|ว่า', 'ถ้า|หาก', 'อะ|ไร']);
// what a brand name is the name of: the two are read together ("เป็นซอง Daily", "ตัว G.U.S.+"), never one line each
const NAMED = new Set(['ซอง', 'ตัว', 'กล่อง', 'รุ่น', 'แบรนด์', 'สูตร', 'แอป', 'ชื่อ', 'ยี่ห้อ', 'ขวด', 'ถุง']);
const CLAUSE = new Set(['แล้ว', 'แต่', 'และ', 'เพราะ', 'ถ้า', 'ซึ่ง', 'หรือ', 'เมื่อ', 'พอ', 'ส่วน', 'ดังนั้น']);   // words a new clause opens with
const ENDS = new Set(['ครับ', 'ค่ะ', 'คะ', 'นะครับ', 'นะคะ', 'เลยครับ', 'เลยค่ะ']);
const isLatin = s => /^[A-Za-z0-9.+&'%-]+$/.test(s);
const isNum = s => /^[\d.,]+$/.test(s);

// lines [{text, t0, t1, words:[{w, t, k}]}] → units that must not be split: { text, t, t1, key, n (letters), gapAfter, spaceAfter, first, last }
export function unitsOf(lines) {
  const words = [];
  lines.forEach((l, li) => {
    const ws = l.words?.length ? l.words : [{ w: l.text ?? '', t: l.t0, k: false }];
    ws.forEach((w, wi) => {
      // a word from the tape may hold several Thai words ("ขั้นตอนการ"): cut it at the dictionary's word ends, times spread by letters
      const parts = [...seg.segment(w.w)].map(x => x.segment), end = ws[wi + 1]?.t ?? l.t1, total = w.w.length || 1;
      let at = 0;
      for (const p of parts) { words.push({ w: p, t: w.t + ((end - w.t) * at) / total, k: !!w.k, line: li, lineEnd: l.t1 }); at += p.length; }
    });
    // where the old layout ended a line. It may have been a phrase edge (DK-103's lines are) or just the 18th letter
    // (a machine's): a weak hint, and no space is shown there between two Thai words
    while (words.length && !words.at(-1).w.trim() && words.at(-1).line === li) words.pop();
    if (words.length) words.push({ w: ' ', t: l.t1, k: false, line: li, lineEnd: l.t1, soft: true });
  });
  const spoken = new Map(); for (const w of words) if (w.w.trim()) spoken.set(w.line, (spoken.get(w.line) ?? 0) + 1);
  const alone = new Set([...spoken].filter(([, n]) => n === 1).map(([l]) => l));
  const units = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i], u = units.at(-1);
    if (!w.w.trim()) {
      if (!u) continue;
      if (!w.soft) { u.spaceAfter = true; u.said = true; continue; }
      const nx = words.slice(i + 1).find(x => x.w.trim());
      u.edge = true;
      if (nx && !(TH.test(u.parts.at(-1)) && TH.test(nx.w) && nx.t - w.t < 0.2)) u.spaceAfter = true;   // Latin, a number or a pause: the words need the space
      else if (nx && (CLAUSE.has(nx.w) || ENDS.has(u.parts.at(-1)))) u.spaceAfter = true;                 // a new clause: "เลือกเซ็ตนี้ แล้วแต่ละวัน"
      else if (nx && (alone.has(w.line) || alone.has(nx.line))) u.spaceAfter = true;                      // one word that had a line to itself is a beat of its own: "ฉีก ชง"
      continue;
    }
    const prev = u?.parts.at(-1);
    const glue = u && !u.spaceAfter
      ? ((isLatin(prev) && isLatin(w.w)) || (u.key && w.k) || w.w === 'ๆ' || (PAIRS.has(`${prev}|${w.w}`) && u.parts.length === 1))   // "Set" + "Routine" split by the dictionary, a key phrase, a repeat mark, a split word
      : u && ((u.key && w.k && glyphs(u.text + w.w) <= 16)                                   // a key phrase said with a space inside ("10 SKU", "28 วัน")
        || (isLatin(prev) && isLatin(w.w) && /^[A-Z0-9]/.test(prev) && /^[A-Z0-9]/.test(w.w) && glyphs(u.text + w.w) <= 18)   // "Set Routine", "Core Duo", "Habit Tracker"
        || (prev === 'วิตามิน' && /^[A-K]\d{0,2}$/.test(w.w))                                 // the letter is the vitamin's name: "วิตามิน C", "วิตามิน D3"
        || (isNum(prev) && !isNum(w.w) && glyphs(w.w) <= 6 && !LEAN_FWD.has(w.w) && !CLAUSE.has(w.w)));                                // a number and its unit ("28 วัน", "1 ซอง", "3 SKU")
    if (glue) { u.sp.push(u.spaceAfter); u.text += (u.spaceAfter ? ' ' : '') + w.w; u.parts.push(w.w); u.words.push(w); u.key = u.key || w.k; u.spaceAfter = false; u.said = false; u.edge = false; u.lineEnd = w.lineEnd; continue; }
    units.push({ text: w.w, parts: [w.w], words: [w], sp: [false], t: w.t, key: !!w.k, spaceAfter: false, said: false, edge: false, lineEnd: w.lineEnd });
  }
  units.forEach((u, i) => {
    const nx = units[i + 1];
    u.n = glyphs(u.text);
    u.t1 = nx ? Math.min(nx.t, u.lineEnd) : u.lineEnd;
    u.gapAfter = nx ? Math.max(0, nx.t - u.lineEnd) : 9;   // silence between the end of this unit's line and the next word
    // a glued pair counts as its own word ("แล้วก็" leans forward, "ที่สุด" leans back)
    const whole = u.parts.join(''), known = LEAN_BACK.has(whole) || LEAN_FWD.has(whole), tail = u.parts.filter(x => x !== 'ๆ').at(-1) ?? u.parts.at(-1);   // "เกือบ ๆ" leans the way "เกือบ" does
    u.first = known ? whole : u.parts[0]; u.last = known ? whole : tail;
    if (/ๆ$/.test(u.parts.at(-1)) && nx) u.spaceAfter = true;   // a space always follows the repeat mark
  });
  return units;
}

// a line never runs on over a cut: the picture changes, and what is said may be another sentence ("Core Duo / ฉีก", 22 ธ.ค. 2569)
const markCuts = (units, cuts, views) => units.forEach((u, i) => { const nx = units[i + 1]; u.cutAfter = !!nx && (cuts || []).some(c => c > u.t + 0.02 && c <= nx.t + 0.08); u.viewAfter = !!nx && (views || []).some(c => Math.abs(c - nx.t) <= 0.1); });

// how bad is it to end a line after unit i (0 = a natural place)
function breakCost(units, i) {
  const u = units[i], nx = units[i + 1];
  if (!nx) return 0;
  let c = 0;
  if (u.cutAfter) return -8;                               // the shot ends: the line ends with it
  if (u.gapAfter >= 0.28) return -6;                       // the speaker stops: the line ends with them
  // a cutaway comes in (or goes) on the very next word: the line changes with the picture when it can ("…เนี่ย / ลอง RoutineX"), but it need not
  if (u.viewAfter && !LEAN_FWD.has(u.last) && !LEAN_BACK.has(nx.first)) return -7;
  if (LEAN_BACK.has(nx.first)) c += 60;                    // "ใหม่ / ที่สุด", "กระปุก / ไหน", "เห็น / อยู่"
  if (NAMED.has(u.last) && isLatin(nx.first)) c += 40;     // "เราจัดเป็นซอง / Daily แบบนี้"
  if (LEAN_FWD.has(u.last)) c += 45;                       // "ขั้นตอนใน / การหา…", "ที่คุณ / เห็น"
  if (isNum(u.last)) c += 40;                              // a number waits for what it counts
  if (u.key && nx.key) c += 30;
  if (ENDS.has(u.last) && !LEAN_BACK.has(nx.first)) c -= 9;   // "…นะครับ" closes a thought
  if (u.said) c -= 4;                                      // a space the transcript has: a phrase edge
  else if (u.edge) c -= 1;                                 // where the old layout broke: a weak hint
  else if (!u.spaceAfter) c += 6;                          // no space at all: inside a run of words
  return c;
}

// lay the units out in lines of at most `max` letters (a key phrase counts wider), about `target` long
export function reflow(lines, opts = {}) {
  const max = opts.max ?? 20, target = opts.target ?? Math.round(max * 0.65), keyScale = opts.keyScale ?? 1.22, minLen = opts.min ?? 5;
  const units = unitsOf(lines), n = units.length;
  if (!n) return [];
  markCuts(units, opts.cuts, opts.views);
  const wid = u => u.n * (u.key ? keyScale : 1);
  // width of units a..b on one line (spaces where the transcript has them)
  const W = (a, b) => { let w = 0; for (let k = a; k <= b; k++) w += wid(units[k]) + (k < b && (units[k].spaceAfter || units[k].key !== units[k + 1].key) ? 0.6 : 0); return w; };
  const best = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let b = 0; b < n; b++) {
    for (let a = b; a >= 0; a--) {
      if (best[a] === Infinity) continue;
      const w = W(a, b);
      if (w > max && a < b) break;                          // too wide (a single unit wider than the line stays whole)
      // a breath inside the line: allowed for a short aside ("ฟังดี ๆ นะครับ"), costly otherwise
      let inside = 0;
      for (let k = a; k < b; k++) if (units[k].cutAfter) inside += 400; else if (units[k].gapAfter >= 0.28) inside += units[k].gapAfter >= 0.5 ? 400 : 25;
      const short = w < minLen && !(a === b && units[a].key) ? (minLen - w) * 14 : 0;   // a leftover word alone on a line
      const cost = best[a] + Math.pow((w - target) / target, 2) * 10 + short + inside + (b < n - 1 ? breakCost(units, b) : 0);
      if (cost < best[b + 1]) { best[b + 1] = cost; from[b + 1] = a; }
    }
  }
  const cuts = [];
  for (let e = n; e > 0; e = from[e]) cuts.unshift([from[e], e - 1]);
  return cuts.map(([a, b], i) => {
    const us = units.slice(a, b + 1), nxt = cuts[i + 1] ? units[cuts[i + 1][0]] : null;
    const words = [];
    us.forEach((u, k) => {
      // a unit's own words, with the spaces the transcript has inside it ("Set Routine", "28 วัน"); a key phrase is key throughout
      u.words.forEach((w, j) => { if (u.sp[j]) words.push({ w: ' ', t: +w.t.toFixed(3), k: u.key }); words.push({ w: w.w, t: +w.t.toFixed(3), k: u.key }); });
      // between units: the transcript's own space, and always one between a key phrase and plain words (it reads as a beat)
      if (k < us.length - 1 && (u.spaceAfter || u.key !== us[k + 1].key)) words.push({ w: ' ', t: +us[k + 1].t.toFixed(3), k: false });
    });
    const t0 = +us[0].t.toFixed(3), end = us.at(-1).t1;
    return { text: words.map(w => w.w).join(''), t0, t1: +(nxt && nxt.t - end < 0.28 ? nxt.t : end).toFixed(3), words };
  });
}

// the lines as they were, for a before / after print-out
export const linesText = lines => lines.map(l => (l.text ?? (l.words || []).map(w => w.w).join('')).trim());

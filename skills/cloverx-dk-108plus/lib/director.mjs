// DK-108 Plus director: reads what is said (caption lines with word times) and decides WHERE something should happen:
// which moments get a big word, which numbers count up, which product names bring a picture.
// It does not choose looks (that is the stylist) — it only finds moments and what kind they are.

const seg = new Intl.Segmenter('th', { granularity: 'word' });
const TH = /[\u0E00-\u0E7F]/;
// Thai word split, but Latin runs stay whole ("G.U.S.+", "Core", "180")
const thWords = s => [...seg.segment(s)].map(x => x.segment).reduce((out, p) => {
  const last = out.at(-1);
  if (last && p.trim() && last.trim() && !TH.test(p) && !TH.test(last)) out[out.length - 1] = last + p; else out.push(p);
  return out;
}, []);
const clean = s => s.replace(/\*/g, '');
// width of a line of text in em (Kanit Black, measured in Chrome): Thai marks take no room, dots and spaces little
export function emW(text) {
  let w = 0;
  for (const ch of text) {
    if (/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/.test(ch)) continue;
    w += /[\u0E01-\u0E2E]/.test(ch) ? 0.63 : /[\u0E32\u0E33]/.test(ch) ? 0.45 : ch === '\u0E30' ? 0.31 : ch === '\u0E41' ? 0.55 : /[\u0E40-\u0E44]/.test(ch) ? 0.33 : ch === '\u0E46' ? 0.65
      : /[A-Z]/.test(ch) ? 0.63 : /[a-z]/.test(ch) ? 0.55 : /[0-9]/.test(ch) ? 0.54 : ch === ' ' ? 0.18 : /[.,:;'!|]/.test(ch) ? 0.2 : 0.43;
  }
  return w;
}
const len = s => [...clean(s)].length;

// lines: [{text?, t0, t1, words?: [{w, t, k}], big?, key?}] → same lines, every one with words + times
// DK-103 hands over words already split, and a Latin name can arrive in pieces ("G" + ".U.S.+", "40" + "-" + "50"):
// pieces with no Thai and no space between them are one word (time of the first piece, key if any piece is)
export function joinLatin(words) {
  const out = [];
  for (const w of words) {
    const last = out.at(-1);
    if (last && w.w.trim() && last.w.trim() && !/\s/.test(w.w) && !/\s$/.test(last.w) && !TH.test(w.w) && !TH.test(last.w)) { last.w += w.w; last.k = last.k || !!w.k; }
    else out.push({ ...w });
  }
  return out;
}
export function normalise(lines) {
  return lines.map(l => {
    if (l.words?.length) { const words = joinLatin(l.words); return { ...l, words, text: words.map(w => w.w).join('') }; }
    // "*key*" marks in text → k flags; times spread by character count
    const parts = [];
    let k = false;
    for (const chunk of (l.text || '').split(/(\*)/)) { if (chunk === '*') { k = !k; continue; } for (const w of thWords(chunk)) parts.push({ w, k: k || (l.key ? l.key.includes(w.trim()) && !!w.trim() : false) }); }
    const total = parts.reduce((a, p) => a + p.w.length, 0) || 1;
    let acc = 0;
    const words = parts.map(p => { const t = l.t0 + (l.t1 - l.t0) * acc / total; acc += p.w.length; return { w: p.w, t: +t.toFixed(3), k: p.k }; });
    return { ...l, text: clean(l.text || ''), words };
  });
}

// character offset → time of the word that holds it
function timeAt(line, offset) {
  let acc = 0;
  for (const w of line.words) { if (offset < acc + w.w.length) return w.t; acc += w.w.length; }
  return line.words.at(-1)?.t ?? line.t0;
}

function keyPhrase(line) {
  // longest run of k-flagged words (spaces inside a run are kept)
  let best = null, cur = null;
  line.words.forEach((w, i) => {
    if (w.k || (cur && !w.w.trim() && line.words[i + 1]?.k)) { if (!cur) cur = { text: '', t: w.t }; cur.text += w.w; }
    else if (cur) { if (!best || len(cur.text) > len(best.text)) best = cur; cur = null; }
  });
  if (cur && (!best || len(cur.text) > len(best.text))) best = cur;
  if (best) best.text = best.text.trim();
  return best?.text ? best : null;
}

// Topic words (opts.topics, mood "interview"): what the speaker keeps coming back to ("ความสำเร็จ", "ผู้นำ", "เดินตาม").
// A run of 1–3 words said in at least two lines of the clip, not starting or ending on a filler, with no digits; a longer
// run that is said as often wins over the words inside it. Up to 8, most said (× length) first.
const FILL = new Set(['ก็', 'คือ', 'แล้ว', 'ที่', 'ว่า', 'เนี่ย', 'นะ', 'ครับ', 'ค่ะ', 'คะ', 'จะ', 'ได้', 'มา', 'ไป', 'อยู่', 'เป็น', 'ซึ่ง', 'อัน', 'ตัว',
  'นี้', 'นั้น', 'ผม', 'เรา', 'เขา', 'มี', 'ไม่', 'ให้', 'กับ', 'ของ', 'ใน', 'และ', 'แต่', 'หรือ', 'เลย', 'มาก', 'คน', 'การ', 'ความ', 'อะไร', 'ยังไง',
  'แบบ', 'ทำ', 'กัน', 'ก่อน', 'อีก', 'ด้วย', 'จริง', 'เอง', 'ๆ', 'บ้าง', 'ถึง', 'นี่', 'นึง', 'หนึ่ง', 'สิ่ง', 'ต้อง', 'จาก', 'ไหม', 'มั้ย', 'อ่ะ', 'อะ', 'เขา',
  'คุณ', 'พี่', 'น้อง', 'เค้า', 'ตอน', 'วัน', 'นี', 'ละ', 'สิ', 'เรื่อง', 'ทุก', 'อย่าง', 'แค่', 'กว่า', 'ยัง', 'เคย', 'ไว้', 'ออก', 'เข้า', 'ขึ้น', 'ลง',
  'มัน', 'กิน', 'ทาน', 'ประมาณ', 'ทั้ง', 'บาง', 'ช่วย', 'เยอะ', 'เรียก', 'เล่น', 'ด้าน', 'เว้น', 'แถว', 'ซอง', 'ใช้', 'ดู', 'รู้', 'บอก', 'พูด', 'คิด', 'เห็น',
  'รู้สึก', 'เพราะ', 'เพราะฉะนั้น', 'อยาก', 'ถ้า', 'ว่า', 'แบบนี้', 'ตรงนี้', 'อันนี้', 'ตัวนี้', 'จริงๆ', 'เวลา', 'เหมือน', 'เหมือนกัน', 'นะครับ', 'ทีนี้', 'ส่วน',
  'สามารถ', 'เช่นเดียวกัน', 'มากๆ', 'สุดๆ', 'แน่นอน', 'นะคะ', 'ค่ะ', 'เลยนะ', 'อย่างนี้', 'แบบนี้นะ', 'ทุกๆ', 'หลายๆ', 'เยอะมาก']);
const LEAD_OK = new Set(['ความ', 'การ', 'ผู้', 'คน']);
const INTENS = new Set(['มากๆ', 'สุดๆ', 'จริงๆ', 'แน่นอน', 'ที่สุด', 'เลย', 'มาก', 'สุด']);   // "ความสำเร็จ", "ผู้นำ", "คนตาม" start on these
export function topicWords(lines, max = 8) {
  const seen = new Map();
  lines.forEach((l, i) => {
    const ws = thWords(clean(l.text || '')).map(w => w.trim()).filter(Boolean);
    const here = new Set();
    for (let a = 0; a < ws.length; a++) for (let n = 1; n <= 3 && a + n <= ws.length; n++) {
      const run = ws.slice(a, a + n), text = run.join('');
      if ((FILL.has(run[0]) && !(LEAD_OK.has(run[0]) && n > 1)) || FILL.has(run.at(-1)) || /\d/.test(text) || !TH.test(text)) continue;
      if (len(text) < 3 || len(text) > 15) continue;
      here.add(text);
    }
    for (const t of here) seen.set(t, (seen.get(t) ?? 0) + 1);
  });
  // one word on its own must come back three times; a phrase twice is enough
  const list = [...seen].filter(([t, n]) => n >= (thWords(t).filter(w => w.trim()).length > 1 ? 2 : 3));
  // a word inside a longer topic is that topic ("เดิน", "ตาม" → "เดินตาม"), unless it is said much more often on its own
  const keep = list.filter(([t, n]) => !list.some(([u, m]) => u !== t && u.includes(t) && m * 2 > n));
  return keep.sort((a, b) => b[1] * len(b[0]) - a[1] * len(a[0])).slice(0, max).map(([t]) => t);
}

export function findMoments(lines, kw, opts = {}) {
  const L = normalise(lines);
  const topics = opts.topics ? topicWords(L) : [];
  const units = [...kw.units].sort((a, b) => b.length - a.length);
  const unitRe = units.map(u => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const numRe = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${unitRe})?`);
  const thNumRe = new RegExp(`(${Object.keys(kw.thaiNumbers).join('|')})\\s*(${unitRe})`);
  const brand = opts.brand || 'habix';
  const family = b => (b === 'routinex' ? 'habix' : b);
  const prods = kw.products.filter(p => family(p.brand) === family(brand))
    .flatMap(p => p.names.map(n => ({ p, n }))).sort((a, b) => b.n.length - a.n.length);

  // product names, line by line. A generic word ("โปรตีน", "รสชาติ", "พีช") names OUR product only when the speaker is
  // listing products: it stays when a full product name is said within 2.5 s of it, otherwise it is just a word
  // ("โปรตีนของไทย", "กินโปรตีนมา 50 แบรนด์" must not bring up our bag, nor turn into "Protein HMB+" on screen).
  const named = L.map(line => {
    const text = line.text, low = text.toLowerCase(), found = [];
    for (const { p, n } of prods) {
      const at = /[a-z]/i.test(n) ? low.indexOf(n.toLowerCase()) : text.indexOf(n);
      if (at >= 0 && !found.some(f => f.p.id === p.id) && !found.some(f => at >= f.at && at < f.at + f.n.length)) found.push({ p, n, at, t: timeAt(line, at), generic: !!p.generic?.includes(n) });
    }
    // "ซองที่ไม่มี G.U.S.+" is about the sachet WITHOUT it: no picture for a product right after a negative
    const negAt = kw.negative.map(w => text.indexOf(w)).filter(i => i >= 0);
    return found.filter(f => !negAt.some(i => f.at > i && f.at - i <= 8));
  });
  const exact = named.flat().filter(f => !f.generic);
  for (let i = 0; i < named.length; i++) named[i] = named[i].filter(f => !f.generic || exact.some(e => e.p.id !== f.p.id && Math.abs(e.t - f.t) <= 2.5));

  const moments = [];
  L.forEach((line, i) => {
    const text = line.text;
    const m = { i, t0: line.t0, t1: line.t1, line: text, kinds: [], score: 0 };
    // numbers ("180 วัน", "2 ซอง", "สองซอง")
    const nm = numRe.exec(text) || null, tn = !nm ? thNumRe.exec(text) : null;
    if (nm && (nm[2] || line.words.some(w => w.k && /\d/.test(w.w)))) {
      m.count = { to: Number(nm[1].replace(/,/g, '')), suffix: nm[2] || '', t: timeAt(line, nm.index) };
      m.kinds.push('number'); m.score += 3;
    } else if (tn) {
      m.count = { to: kw.thaiNumbers[tn[1]], suffix: tn[2], t: timeAt(line, tn.index) };
      m.kinds.push('number'); m.score += 2.5;
    }
    const found = named[i];
    if (found.length) { m.products = [...found].sort((a, b) => a.at - b.at).map(f => ({ id: f.p.id, label: f.p.label, ...(f.p.short ? { short: f.p.short } : {}), image: f.p.image, t: f.t, ...(f.generic ? { generic: true } : {}) })); m.kinds.push('product'); m.score += 2.5; }
    // negative / question / list / emphasis words
    // "ไม่ว่า" (whatever), "ไม่กี่" (a few), "ไม่นาน" (soon), "ไม่ต่ำกว่า" / "ไม่เกิน" (at least / at most) only look negative
    const negText = text.replace(/ไม่(ว่า|กี่|นาน|ต่ำกว่า|เกิน)/g, m => '·'.repeat(m.length));   // same length: positions still match text
    const neg = kw.negative.find(w => negText.includes(w));
    if (neg) { m.kinds.push('negative'); m.score += 2; m.neg = neg; }
    const tail = text.replace(/\s*(ครับ|ค่ะ|คะ|นะ|เนี่ย|อ่ะ|เลย)+\s*$/, '');
    if (text.includes('?') || kw.question.some(q => tail.endsWith(q))) { m.kinds.push('question'); m.score += 2; }
    if (kw.list.some(w => text.includes(w))) { m.kinds.push('list'); m.score += 1; }
    // with topic words on (mood "interview"), a bare intensifier ("มากๆ", "แน่นอน") is not a big word: the big words are the topic's
    const emph = kw.emphasis.find(w => text.includes(w) && !(opts.topics && INTENS.has(w)));
    const topic = topics.find(w => text.includes(w));
    const kp = keyPhrase(line);
    if (kp) { m.kinds.push('emphasis'); m.score += 3; }
    else if (topic) { m.kinds.push('emphasis'); m.score += 1.8; m.topic = topic; }
    else if (emph) { m.kinds.push('emphasis'); m.score += 1.2; }
    if (line.big) m.score += 3;
    if (i === 0) m.kinds.push('hook');
    if (i === L.length - 1) { m.kinds.push('ending'); m.score += 1.5; }

    // the word that goes big: key phrase > number+unit > negative phrase > product > question > emphasis word
    let word = null, wt = line.t0;
    // what the "ไม่/ไม่มี" is about: the words right after it (used by the strike-through look)
    if (neg) {
      const at = negText.indexOf(neg);
      let obj = '';
      for (const w of thWords(text.slice(at + neg.length))) { if (len(obj + w) > 14) break; obj += w; }
      if (len(obj.trim()) >= 2) m.negObj = obj.trim();
    }
    const strongNeg = neg && ['ไม่มี', 'ไม่ใช่', 'ไม่เคย', 'ไม่ต้อง'].includes(neg);
    if (kp && !strongNeg) { word = kp.text; wt = kp.t; }
    else if (m.count && !strongNeg) { word = `${m.count.to}${m.count.suffix ? ' ' + m.count.suffix : ''}`; wt = m.count.t; }
    else if (neg) {
      const at = negText.indexOf(neg);
      const rest = thWords(text.slice(at + neg.length)).filter(Boolean);
      word = neg; for (const w of rest) { if (len(word + w) > 14) break; word += w; }
      word = word.trim(); wt = timeAt(line, at);
    } else if (m.products?.some(p => !p.generic)) { const p = m.products.find(x => !x.generic); word = p.label; wt = p.t; }
    else if (m.kinds.includes('question') && len(tail) <= 16) { word = tail.trim(); wt = line.t0; }
    else if (topic) { word = topic; wt = timeAt(line, text.indexOf(topic)); }
    else if (emph) { word = emph; wt = timeAt(line, text.indexOf(emph)); }
    if (word && len(word) > 18) word = null;   // too long to be a big word: the caption carries it
    if (word) {
      m.word = word; m.wordT = wt;
      // kicker: what comes before the big word in the same line (short, no filler at the ends)
      const at = text.indexOf(word);
      if (at > 0) {
        let k = text.slice(0, at).trim();
        const ws = thWords(k);
        while (ws.length && (kw.stop.includes(ws[0].trim()) || !ws[0].trim())) ws.shift();
        while (ws.length && (kw.stop.includes(ws.at(-1).trim()) || !ws.at(-1).trim())) ws.pop();
        k = ws.join('').trim();
        if (len(k) >= 4 && len(k) <= 16) m.kicker = k;
      }
    }
    moments.push(m);
  });
  return { lines: L, moments };
}

// pick which moments become big words: target count from density, a minimum gap, best scores first (seeded jitter)
export function pickHeroes(moments, duration, density, R, opts = {}) {
  const target = Math.max(1, Math.round(duration * (0.1 + 0.36 * density)));
  const gap = 2.6 - 1.4 * density;
  const cand = moments.filter(m => m.word).map(m => ({ m, s: m.score + R.range(0, 1.2) })).sort((a, b) => b.s - a.s);
  const taken = [];
  for (const { m } of cand) {
    if (taken.length >= target) break;
    if (opts.avoid?.some(([a, b]) => m.wordT >= a && m.wordT < b)) continue;
    if (taken.some(x => Math.abs(x.wordT - m.wordT) < gap)) continue;
    taken.push(m);
  }
  taken.sort((a, b) => a.wordT - b.wordT);
  // each big word stays until shortly after its line, never into the next one, at most 3.2 s
  taken.forEach((m, k) => {
    const next = taken[k + 1]?.wordT ?? duration;
    m.heroT1 = +Math.min(m.t1 + 0.45, next - 0.08, m.wordT + 3.2, duration).toFixed(3);
  });
  return taken;
}

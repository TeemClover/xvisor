// Footage ledger: which seconds of which source clip went into which piece of work, so the footage the team
// has collected gets used well and nobody has to re-watch a tape to find what is left.
//   ledger.json            the data (one entry per episode/job, source ranges in the ORIGINAL file's time)
//   ALL.md                 everything, every folder, ranked by what is left to use
//   <folder>/_ฟุตที่ใช้แล้ว.md   per footage folder: each file, what is used, what is left (with what is said there)
//   <project>/work/transcript/แก้คำถอดเทป.md   words the transcript got wrong (found by cutters and reviewers)
// Written after every final DK-108 Plus render; `./dk108plus ledger scan <DK-103 project>` records episodes cut earlier.
import { EDITION } from './edition.mjs';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname, basename, relative } from 'node:path';
import { homedir, userInfo } from 'node:os';

const H = homedir();
export const ledgerHome = () => process.env.DK09_LEDGER || (existsSync(join(H, 'Claude')) ? join(H, 'Claude', 'footage-ledger') : join(H, 'footage-ledger'));
const FILE = () => join(ledgerHome(), 'ledger.json');
const who = () => process.env.DK09_WHO || userInfo().username;
const now = () => new Date().toISOString();
const mmss = t => { const d = Math.round(t * 10), m = Math.floor(d / 600), s = (d - m * 600) / 10; return `${m}:${s.toFixed(1).padStart(4, '0')}`; };
const short = (s, n = 60) => { const g = [...(s || '').replace(/\s+/g, ' ').trim()]; return g.length > n ? g.slice(0, n).join('') + '…' : g.join(''); };
const VIDEO = /\.(mp4|mov|mxf|mts|m4v|avi|mkv)$/i;

export async function load() {
  let L;
  try { L = JSON.parse(await readFile(FILE(), 'utf8')); } catch { L = { version: 1, entries: {}, fixes: [], sources: {}, transcripts: {} }; }
  // older entries: no level, no list of places, the shared word still glued on; the same pair may now appear twice
  const seen = new Map();
  for (const f of L.fixes) {
    if (f.auto !== false) [f.wrong, f.right] = trimPair(f.wrong, f.right);
    f.places ??= f.t != null ? [f.t] : [];
    const k = `${f.file}|${f.wrong}|${f.right}|${f.auto !== false}`, p = seen.get(k);
    if (p && f.auto !== false) { for (const e of f.eps || []) if (!(p.eps ||= []).includes(e)) p.eps.push(e); for (const t of f.places) addPlace(p, t); f.drop = true; } else seen.set(k, f);
  }
  L.fixes = L.fixes.filter(f => !f.drop);
  for (const f of L.fixes) Object.assign(f, confidence(f));
  return L;
}

// The two sides of a correction often share a word the splitter glued on ("ทานกัส" → "ทาน G.U.S.+"): keep only what
// differs. A cut is allowed only where the word splitter itself puts a boundary on one of the two sides, so a Thai
// syllable is never cut in half ("กิน" / "กัน" stay whole).
const wseg = new Intl.Segmenter('th', { granularity: 'word' });
const bounds = x => { const b = new Set([0]); let n = 0; for (const g of wseg.segment(x)) { n += g.segment.length; b.add(n); } return b; };
export function trimPair(w, r) {
  const bw = bounds(w), br = bounds(r);
  let n = 0; while (n < w.length && n < r.length && w[n] === r[n]) n++;
  while (n > 0 && !(bw.has(n) || br.has(n))) n--;
  let k = 0; while (k < w.length - n && k < r.length - n && w.at(-1 - k) === r.at(-1 - k)) k++;
  while (k > 0 && !(bw.has(w.length - k) || br.has(r.length - k))) k--;
  const w2 = w.slice(n, w.length - k).trim(), r2 = r.slice(n, r.length - k).trim();
  // a 1–2 letter leftover ("ลับ" from "ผลลับ") is a different word on its own: keep the whole word, unless the right side is a name in Latin letters
  const letters = x => [...x].filter(c => !/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\s]/.test(c)).length;
  return w2 && r2 && (letters(w2) >= 3 || /[A-Za-z]/.test(r2)) ? [w2, r2] : [w, r];
}

// ---- how sure is a transcript correction? ----
// "sure"  = safe to apply without listening again: a person typed it, a Thai spelling of a brand name became the
//           official one (กัส → G.U.S.+), the two sound alike, or the same pair turned up in several episodes
// "check" = the subtitle differs from the transcript but it may be an edit, not a mishearing (ก็ → จะ): listen first
const SOUND = [['ทธฑฒถฐ', 'ท'], ['สศษซ', 'ส'], ['คขฆ', 'ค'], ['พภผ', 'พ'], ['นณ', 'น'], ['รลฬ', 'ร'], ['ยญ', 'ย'], ['ชฉฌ', 'ช'], ['ดฎ', 'ด'], ['ตฏ', 'ต'], ['ฟฝ', 'ฟ'], ['หฮ', 'ห'], ['ใไ', 'ไ']];
const sound = x => { let o = x.toLowerCase().replace(/[\u0E47-\u0E4E\s.+\-]/g, ''); for (const [set, to] of SOUND) o = o.replace(new RegExp(`[${set}]`, 'g'), to); return o; };
function alike(a, b) {
  const x = [...sound(a)], y = [...sound(b)];
  if (!x.length || !y.length) return 0;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) { const cur = [i]; for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); prev = cur; }
  return 1 - prev[y.length] / Math.max(x.length, y.length);
}
const addPlace = (f, t) => { if (t != null && !(f.places ||= []).some(x => Math.abs(x - t) < 2)) f.places.push(t); };
export function confidence(f) {
  if (f.auto === false) return { conf: 1, level: 'sure' };
  const TH = /[\u0E00-\u0E7F]/, LAT = /[A-Za-z]/;
  const n = Math.max(1, f.places?.length || 0), len = Math.min([...f.wrong].length, [...f.right].length);   // different places on the tape, not episodes: two episodes can reuse one moment
  let conf = alike(f.wrong, f.right) * 0.8;
  if (TH.test(f.wrong) && !LAT.test(f.wrong) && LAT.test(f.right) && !TH.test(f.right)) conf = Math.max(conf, 0.9);   // a name written the way it sounds → its real spelling
  if (len <= 2) conf *= 0.6;                      // tiny words (ก็ / จะ / ที่) are usually an edit, not a mishearing
  if (n >= 2) conf = Math.min(1, conf + 0.15 * (n - 1));
  conf = +conf.toFixed(2);
  return { conf, level: conf >= 0.5 ? 'sure' : 'check' };
}
async function save(L) { await mkdir(ledgerHome(), { recursive: true }); await writeFile(FILE(), JSON.stringify(L, null, 1)); }

function duration(file, L) {
  if (L.sources[file]?.dur) return L.sources[file].dur;
  const ff = process.env.FFPROBE || (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe');
  const r = spawnSync(ff, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const d = Number(r.stdout.trim());
  return Number.isFinite(d) && d > 0 ? d : null;
}

// ---- DK-103 project: tape time → original camera file + time ----
async function tapeMap(dir, cfg) {
  if (Array.isArray(cfg.parts) && cfg.parts.length && cfg.parts[0].file) {           // DK-103 "parts": [{name, file, start}]
    const ps = [...cfg.parts].sort((a, b) => a.start - b.start);
    return ps.map((p, i) => ({ start: p.start, end: ps[i + 1]?.start ?? Infinity, file: resolve(dir, p.file), off: -p.start }));
  }
  const pj = join(dir, 'parts.json');
  if (existsSync(pj)) {                                                              // joined tape: original = tape + offset
    const P = JSON.parse(await readFile(pj, 'utf8'));
    const vids = await findVideos(dirname(dir));
    return (P.parts || []).map(p => {
      const file = vids.find(v => basename(v).includes(`_${p.tape}.`) || basename(v).replace(/\.[^.]+$/, '').endsWith(String(p.tape)));
      return { start: p.from, end: p.to, file: file ?? resolve(dir, cfg.source), off: file ? p.offset : 0, what: p.what };
    });
  }
  return [{ start: 0, end: Infinity, file: resolve(dir, cfg.source), off: 0 }];
}
// second-angle cut-ins (DK-103 projects that cut a 2nd camera into the main one): where they come from in the original
async function angleMap(dir) {
  const cfg = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'));
  // "angles": [{dir: "inserts/dji", file: "<2nd camera file>", offset: <main − 2nd, seconds>, from?, to?}] (from/to = tape time it covers)
  if (Array.isArray(cfg.angles)) return cfg.angles.map(a => ({ dir: a.dir ?? 'inserts', file: resolve(dir, a.file), offset: a.offset ?? 0, from: a.from ?? null, to: a.to ?? null }));
  // joined tape + sync.json {"<tape>": [{dji, lag, insta_from, insta_to}]} (main = 2nd + lag, in the main camera's own time)
  const sj = join(dir, 'sync.json'), pj = join(dir, 'parts.json');
  if (existsSync(sj) && existsSync(pj)) {
    const S = JSON.parse(await readFile(sj, 'utf8')), P = JSON.parse(await readFile(pj, 'utf8')).parts || [];
    const vids = await findVideos(dirname(dir)), out = [];
    for (const p of P) for (const c of S[p.tape] || []) {
      const from = Math.max(p.from, c.insta_from - p.offset), to = Math.min(p.to, c.insta_to - p.offset);
      const file = vids.find(v => basename(v) === c.dji);
      if (to > from && file) out.push({ dir: 'inserts/dji', file, offset: +(c.lag - p.offset).toFixed(4), from, to });   // 2nd-camera time = tape time − offset
    }
    if (out.length) return out;
  }
  const py = join(dir, 'tools', 'cutaways.py');
  if (existsSync(py)) {
    const src = await readFile(py, 'utf8');
    const file = /^DJI\s*=\s*["'](.+?)["']/m.exec(src)?.[1], off = /OFFSET[^=\n]*=\s*([\d.]+)/.exec(src)?.[1];
    if (file && off) return [{ dir: 'inserts/dji', file: resolve(dir, file), offset: Number(off) }];   // angle time = main time − offset
  }
  return [];
}
async function findVideos(root, depth = 2) {
  const out = [];
  const walk = async (d, n) => {
    let es = []; try { es = await readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      if (e.name.startsWith('.') || ['build', 'work', 'exports', 'node_modules'].includes(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory() && n > 0) await walk(p, n - 1); else if (e.isFile() && VIDEO.test(e.name)) out.push(p);
    }
  };
  await walk(root, depth);
  return out;
}
function mapRange(map, a, b) {
  const out = [];
  for (const s of map) {
    const x = Math.max(a, s.start), y = Math.min(b, s.end);
    if (y - x > 0.05) out.push({ file: s.file, a: +(x + s.off).toFixed(2), b: +(y + s.off).toFixed(2) });
  }
  return out;
}
async function tapeLines(dir) {
  const f = join(dir, 'work', 'transcript', 'lines.txt');
  if (!existsSync(f)) {   // no lines.txt: the whisper segments themselves (tape time)
    const a = join(dir, 'work', 'transcript', 'a16.json');
    if (!existsSync(a)) return [];
    try { return (JSON.parse(await readFile(a, 'utf8')).segments || []).map(g => [g.start, g.end, String(g.text || '').trim()]).filter(g => g[2]); } catch { return []; }
  }
  const T = s => { const p = s.split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : p[0]; };
  // "0:05.06-10.08": the end leaves out the minute when it is the same as the start's (and rolls into the next one)
  const end = (a, s) => { if (s.includes(':')) return T(s); const base = Math.floor(a / 60) * 60, e = base + Number(s); return e < a ? e + 60 : e; };
  return (await readFile(f, 'utf8')).split('\n').map(l => /^([\d:.]+)-([\d:.]+)\s+(.*)$/.exec(l.trim())).filter(Boolean).map(m => { const a = T(m[1]); return [a, end(a, m[2]), m[3]]; });
}

// words the cutter already corrected: raw transcript vs the episode's checked subtitles, word by word
const seg = new Intl.Segmenter('th', { granularity: 'word' });
const toks = s => [...seg.segment(s.replace(/\*/g, ''))].map(x => x.segment).filter(w => w.trim());
function corrections(raw, fixed) {
  const A = toks(raw), B = toks(fixed), n = A.length, m = B.length;
  if (!n || !m || n * m > 40000) return [];
  const D = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) D[i][j] = A[i] === B[j] ? D[i + 1][j + 1] + 1 : Math.max(D[i + 1][j], D[i][j + 1]);
  const out = []; let i = 0, j = 0, ra = [], rb = [], started = false;
  // spaces only between whole Latin words, and between Thai and a Latin word ("RoutineX มา", "Core Duo", "G.U.S.+")
  const ALNUM_END = /[A-Za-z0-9]$/, ALNUM_START = /^[A-Za-z0-9]/, TH = /[\u0E00-\u0E7F]/;
  const join2 = t => t.reduce((s, w, k) => { const p = t[k - 1]; const sp = k && ((ALNUM_END.test(p) && ALNUM_START.test(w)) || (TH.test(p) && ALNUM_START.test(w)) || (ALNUM_END.test(p) && TH.test(w))); return s + (sp ? ' ' : '') + w; }, '');
  const flush = () => { if (started && ra.length && rb.length && ra.length <= 4 && rb.length <= 4) out.push([join2(ra), join2(rb)]); ra = []; rb = []; };
  while (i < n && j < m) {
    if (A[i] === B[j]) { flush(); started = true; i++; j++; }
    else if (D[i + 1][j] >= D[i][j + 1]) ra.push(A[i++]); else rb.push(B[j++]);
  }
  ra = []; rb = [];   // edits after the last match are just where the transcript line runs past the piece
  for (const pair of out) [pair[0], pair[1]] = trimPair(pair[0], pair[1]);
  // keep mishearings, drop what is only alignment: an added/removed word, a number vs a word, a change of case
  const bare = x => x.replace(/\s/g, '');
  return out.filter(([w, r]) => bare(w) !== bare(r) && !bare(r).includes(bare(w)) && !bare(w).includes(bare(r))
    && !/^\d+$/.test(bare(w)) && !/^\d+$/.test(bare(r)) && bare(w).toLowerCase() !== bare(r).toLowerCase());
}

export async function recordDk103({ project, ep, output, seed = null, mood = null, tool = 'DK-108 Plus' }) {
  const dir = resolve(project), b = join(dir, 'build', ep);
  const tl = JSON.parse(await readFile(join(b, 'timeline.json'), 'utf8'));
  const cfg = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'));
  const map = await tapeMap(dir, cfg), lines = await tapeLines(dir), speed = cfg.speed ?? 1;
  const L = await load();
  const sources = {};
  const add = (file, a, b2, label, role) => { (sources[file] ??= { role, ranges: [] }).ranges.push([a, b2, label]); };
  for (const p of tl.pieces || []) for (const r of mapRange(map, p.a, p.b)) add(r.file, r.a, r.b, short(p.text, 70), 'main');
  // cut-ins from a 2nd camera: counted in that camera's original file (copied snippets are not footage of their own)
  const angles = await angleMap(dir), cuts = existsSync(join(dir, 'cutaways.json')) ? JSON.parse(await readFile(join(dir, 'cutaways.json'), 'utf8')) : {};
  const at = v => { const p = String(v).split(':').map(Number); return p.length === 2 ? p[0] * 60 + p[1] : p[0]; };
  for (const ins of tl.inserts || []) {
    const c = Object.values(cuts).flat().find(x => x.file === ins.file);
    const ang = c && angles.find(g => ins.file.startsWith(g.dir) && (g.from == null || (at(c.at) >= g.from - 0.5 && at(c.at) < g.to + 0.5)));
    if (ang && c) { const a0 = at(c.at) - ang.offset; add(ang.file, +a0.toFixed(2), +(a0 + (c.dur ?? ins.dur) * speed).toFixed(2), `มุมที่ 2 · ตอน ${ep}`, 'insert'); }
  }
  const key = `${dir}::${ep}`, prev = L.entries[key];
  const title = (tl.head || []).join(' ').replace(/\*/g, '');
  const outputs = [...(prev?.outputs || [])];
  if (output && !outputs.some(o => o.file === output)) outputs.push({ file: output, seed, mood, tool, at: now(), who: who() });
  L.entries[key] = { project: dir, ep, title, at: prev?.at ?? now(), updated: now(), outputs, sources };
  // the tape's words in each original file's time, for "what is said in the part nobody used yet"
  for (const s of map) if (s.file && lines.length) L.transcripts[s.file] = lines.filter(l => l[0] >= s.start && l[0] < s.end).map(l => [+(l[0] + s.off).toFixed(2), +(l[1] + s.off).toFixed(2), short(l[2], 120)]);
  for (const f of Object.keys(sources)) L.sources[f] = { dur: duration(f, L), folder: dirname(f) };
  // corrections the cutter made in this episode's subtitles
  for (const p of tl.pieces || []) {
    const raw = lines.filter(l => l[1] > p.a && l[0] < p.b);
    for (const [wrong, right] of corrections(raw.map(l => l[2]).join(' '), p.text || '')) {
      // where on the tape: the transcript line that holds the wrong word (else the start of the piece)
      const ln = raw.find(l => l[2].includes(wrong)) ?? raw[0];
      const r0 = mapRange(map, ln?.[0] ?? p.a, (ln?.[0] ?? p.a) + 0.1)[0];
      const same = L.fixes.find(f => f.auto !== false && f.wrong === wrong && f.right === right && f.file === r0?.file);
      if (same) { if (!(same.eps ||= []).includes(ep)) same.eps.push(ep); addPlace(same, r0?.a ?? null); Object.assign(same, confidence(same)); continue; }
      const fx = { file: r0?.file, t: r0?.a ?? null, places: r0 ? [r0.a] : [], project: dir, wrong, right, note: `จากซับตอน ${ep} ที่ตัดแก้แล้ว`, eps: [ep], auto: true, at: now(), who: who() };
      L.fixes.push({ ...fx, ...confidence(fx) });
    }
  }
  await save(L);
  return L.entries[key];
}

export async function recordJob({ job, jobFile, output, seed = null, mood = null }) {
  if (!job.video) return null;
  const L = await load();
  const file = resolve(job.video), a = job.videoStart ?? 0, b = a + (job.duration ?? 0) - (job.tail ?? 0);   // the end-card tail is not tape
  const key = `${resolve(jobFile || job.name)}::job`, prev = L.entries[key];
  const outputs = [...(prev?.outputs || [])];
  if (output && !outputs.some(o => o.file === output)) outputs.push({ file: output, seed, mood, tool: 'DK-108 Plus', at: now(), who: who() });
  L.entries[key] = { project: dirname(resolve(jobFile || '.')), ep: job.name, title: job.title?.key?.replace(/\*/g, '') || job.name, at: prev?.at ?? now(), updated: now(), outputs,
    sources: { [file]: { role: 'main', ranges: (job.lines || []).length ? job.lines.map(l => [+(a + l.t0).toFixed(2), +(a + l.t1).toFixed(2), short(l.text || (l.words || []).map(w => w.w).join(''), 70)]) : [[a, b, job.name]] } } };
  L.sources[file] = { dur: duration(file, L), folder: dirname(file) };
  await save(L);
  return L.entries[key];
}

export async function addFix({ project, file, t, wrong, right, note = '' }) {
  const L = await load();
  let f = file ? resolve(file) : null, tt = t;
  if (!f && project) {                                   // time given in the DK-103 tape → original file
    const dir = resolve(project), cfg = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'));
    const r = mapRange(await tapeMap(dir, cfg), t, t + 0.1)[0];
    f = r?.file ?? resolve(dir, cfg.source); tt = r?.a ?? t;
  }
  L.fixes.push({ file: f, t: tt, places: tt != null ? [tt] : [], project: project ? resolve(project) : null, wrong, right, note, auto: false, conf: 1, level: 'sure', at: now(), who: who() });
  await save(L);
}

// ---- reports ----
function union(ranges) {
  const r = ranges.map(x => [x[0], x[1]]).sort((p, q) => p[0] - q[0]), out = [];
  for (const [a, b] of r) { const l = out.at(-1); if (l && a <= l[1] + 0.3) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}
function usage(L) {
  const by = {};
  for (const e of Object.values(L.entries)) for (const [file, s] of Object.entries(e.sources)) for (const [a, b, label] of s.ranges)
    (by[file] ??= []).push({ a, b, label, ep: e.ep, title: e.title, project: e.project, role: s.role, outputs: e.outputs });
  return by;
}
function fileSection(file, uses, L, fixes, home) {
  const dur = L.sources[file]?.dur, used = union(uses.map(u => [u.a, u.b])), usedS = used.reduce((s, [a, b]) => s + b - a, 0);
  let md = `\n## ${basename(file)}\n${dur ? `ยาว ${mmss(dur)} · ใช้แล้ว ${mmss(usedS)} (${Math.round(100 * usedS / dur)}%)` : `ใช้แล้ว ${mmss(usedS)}`} · ${new Set(uses.map(u => u.ep)).size} งาน\n\n`;
  md += '| ช่วงในไฟล์ | พูดว่า | ใช้ใน | ไฟล์งาน |\n|---|---|---|---|\n';
  for (const u of [...uses].sort((p, q) => p.a - q.a)) {
    const out = u.outputs?.at(-1)?.file;
    md += `| ${mmss(u.a)}–${mmss(u.b)} | ${u.label.replace(/\|/g, '/')} | ${u.ep}${u.title ? ' ' + u.title : ''}${u.role === 'insert' ? ' (มุมที่ 2)' : ''} | ${out ? relative(home, out) : '-'} |\n`;
  }
  if (dur) {
    const gaps = []; let at = 0;
    for (const [a, b] of used) { if (a - at >= 5) gaps.push([at, a]); at = b; }
    if (dur - at >= 5) gaps.push([at, dur]);
    if (gaps.length) {
      md += `\n**ยังไม่ได้ใช้** (ช่วงยาว 5 วิขึ้นไป)\n\n`;
      const lines = L.transcripts[file] || [];
      for (const [a, b] of gaps) {
        const said = lines.filter(l => l[0] < b && l[1] > a).map(l => l[2]).join(' ');
        md += `- ${mmss(a)}–${mmss(b)} (${Math.round(b - a)} วิ)${said ? ` · “${short(said, 110)}”` : ''}\n`;
      }
    }
  }
  const row = f => `- ${f.t != null ? mmss(f.t) + ' ' : ''}${f.wrong} → **${f.right}**${f.note ? ` · ${f.note}` : ''}`;
  const sure = fixes.filter(f => f.level === 'sure'), check = fixes.filter(f => f.level !== 'sure');
  if (sure.length) md += `\n**ถอดเทปผิด · แน่ใจ** (ใช้คำขวาเวลาตัดได้เลย)\n\n` + sure.map(row).join('\n') + '\n';
  if (check.length) md += `\n**ถอดเทปผิด · ควรฟังยืนยัน** (ซับกับผลถอดเสียงไม่ตรงกัน อาจเป็นการเรียบเรียงคำ)\n\n` + check.map(row).join('\n') + '\n';
  return md;
}

// DK09_LEDGER_DRY=1 (with DK09_LEDGER pointing at a test folder): only ALL.md in that folder is written; the pages
// inside the footage folders and the projects are left alone, so a test render never rewrites the team's real pages
export async function writeReports() {
  const L = await load(), by = usage(L), home = H, dry = process.env.DK09_LEDGER_DRY === '1';
  const files = Object.keys(by).sort();
  const fixesOf = f => L.fixes.filter(x => x.file === f);
  const date = new Date().toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
  // per folder
  const folders = [...new Set(files.map(f => dirname(f)))];
  for (const d of dry ? [] : folders) {
    let md = `# ฟุตที่ใช้แล้ว · ${basename(d)}\n\nสร้างโดย DK-108 Plus ทุกครั้งที่เรนเดอร์ · อัปเดต ${date} · รวมทุกโฟลเดอร์: ${relative(d, join(ledgerHome(), 'ALL.md'))}\nก่อนตัดงานใหม่จากโฟลเดอร์นี้ อ่านหน้านี้ก่อน: ช่วงที่ใช้แล้ว ช่วงที่ยังไม่ได้ใช้ และคำที่ถอดเทปผิด\n`;
    for (const f of files.filter(f => dirname(f) === d)) md += fileSection(f, by[f], L, fixesOf(f), home);
    try { await writeFile(join(d, '_ฟุตที่ใช้แล้ว.md'), md); } catch { /* read-only folder: ALL.md still has it */ }
  }
  // per DK-103 project: transcript corrections next to the transcript
  const projects = [...new Set(L.fixes.map(f => f.project).filter(Boolean))];
  for (const p of dry ? [] : projects) {
    const tdir = join(p, 'work', 'transcript');
    if (!existsSync(tdir)) continue;
    const fx = L.fixes.filter(f => f.project === p).sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
    const table = rows => (rows.length ? '| เวลา | ไฟล์ | ถอดได้ | ที่ถูก | มั่นใจ | ที่มา |\n|---|---|---|---|---|---|\n' + rows.map(f => `| ${f.t != null ? mmss(f.t) : '-'} | ${f.file ? basename(f.file) : '-'} | ${f.wrong} | **${f.right}** | ${Math.round((f.conf ?? 0) * 100)}% | ${f.auto ? `ซับที่ตัดแก้แล้ว ตอน ${(f.eps || []).join(' ')}` : (f.note || f.who)} |`).join('\n') + '\n' : 'ไม่มี\n');
    const md = `# แก้คำถอดเทป · ${basename(p)}\n\nคำที่ตัวถอดเสียงได้ผิด เจอตอนตัดหรือตอนตรวจ ใช้คำขวาเวลาเขียนซับ ไม่ต้องฟังซ้ำ · อัปเดต ${date}\nเวลาเป็นเวลาในไฟล์ต้นฉบับ · เพิ่มเอง: \`./dk108plus ledger fix ${basename(p)} <นาที:วินาที> "<คำผิด>" "<คำถูก>"\`\n\n## แน่ใจ (ใช้ได้เลย · Auto-EDL แก้ให้เอง)\n\n` + table(fx.filter(f => f.level === 'sure')) +
      `\n## ควรฟังยืนยัน (ซับกับผลถอดเสียงไม่ตรงกัน อาจเป็นการเรียบเรียงคำ ไม่ใช่ถอดผิด)\n\n` + table(fx.filter(f => f.level !== 'sure'));
    await writeFile(join(tdir, 'แก้คำถอดเทป.md'), md);
  }
  // everything
  const rows = files.map(f => { const d = L.sources[f]?.dur, u = union(by[f].map(x => [x.a, x.b])).reduce((s, [a, b]) => s + b - a, 0); return { f, d, u, left: d ? d - u : 0 }; }).sort((a, b) => b.left - a.left);
  let md = `# คลังฟุตที่ใช้แล้ว (DK-108 Plus)\n\nอัปเดต ${date} · ${files.length} ไฟล์ใน ${folders.length} โฟลเดอร์ · ${Object.keys(L.entries).length} งาน · คำถอดผิด ${L.fixes.length} คำ\nเรียงจากไฟล์ที่ยังเหลือให้ใช้มากที่สุด รายละเอียดแต่ละไฟล์อยู่ใน \`_ฟุตที่ใช้แล้ว.md\` ของโฟลเดอร์นั้น\n\n| ไฟล์ | โฟลเดอร์ | ยาว | ใช้แล้ว | เหลือ |\n|---|---|---|---|---|\n`;
  for (const r of rows) md += `| ${basename(r.f)} | ${relative(home, dirname(r.f))} | ${r.d ? mmss(r.d) : '-'} | ${mmss(r.u)}${r.d ? ` (${Math.round(100 * r.u / r.d)}%)` : ''} | ${r.d ? mmss(Math.max(0, r.left)) : '-'} |\n`;
  md += `\n## งานที่ตัดแล้ว\n\n| งาน | ตอน | ไฟล์ที่ออก | ใช้ฟุตจาก |\n|---|---|---|---|\n`;
  for (const e of Object.values(L.entries).sort((a, b) => (a.project + a.ep).localeCompare(b.project + b.ep)))
    md += `| ${relative(home, e.project)} | ${e.ep} ${e.title || ''} | ${(e.outputs || []).map(o => `${basename(o.file)} (${o.tool}${o.seed != null ? ' seed ' + o.seed : ''})`).join(', ') || '-'} | ${Object.keys(e.sources).map(f => basename(f)).join(', ')} |\n`;
  if (L.fixes.length) {
    // the words the transcriber gets wrong again and again: fix these first in any new transcript
    const count = new Map();
    for (const f of L.fixes) { const k = `${f.wrong} → ${f.right}`; count.set(k, (count.get(k) ?? 0) + (f.eps?.length || 1)); }
    const top = [...count].sort((a, b) => b[1] - a[1]).filter(([, n]) => n > 1).slice(0, 30);
    md += `\n## ถอดเทปผิด (${L.fixes.length} · แน่ใจ ${L.fixes.filter(f => f.level === 'sure').length} · ควรฟังยืนยัน ${L.fixes.filter(f => f.level !== 'sure').length})\n\nรายละเอียดอยู่ใน \`work/transcript/แก้คำถอดเทป.md\` ของแต่ละโปรเจกต์ และท้ายหน้าของแต่ละไฟล์\n`;
    if (top.length) md += `\n**ผิดบ่อย** (แก้ก่อนทุกครั้งที่ถอดเทปใหม่)\n\n` + top.map(([k, n]) => `- ${k} (${n} ครั้ง)`).join('\n') + '\n';
  }
  for (const f of files) md += fileSection(f, by[f], L, fixesOf(f), home);
  await mkdir(ledgerHome(), { recursive: true });
  await writeFile(join(ledgerHome(), 'ALL.md'), md);
  return { files: files.length, folders, entries: Object.keys(L.entries).length, fixes: L.fixes.length, home: ledgerHome() };
}

// ---- for Auto-EDL ----
// every stretch of this project's tape that some finished piece already used (any project that cut the same camera files), in TAPE time
export async function usedOnTape(project, { exclude = [] } = {}) {
  const dir = resolve(project), cfg = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'));
  const map = await tapeMap(dir, cfg), L = await load(), out = [], skip = exclude.map(x => resolve(x));
  for (const e of Object.values(L.entries)) for (const [file, src] of Object.entries(e.sources)) {
    if (skip.includes(e.project)) continue;   // an auto project's own episodes must not push its next plan around
    if (src.role === 'insert') continue;
    for (const s of map) {
      if (s.file !== file) continue;
      for (const [a, b, label] of src.ranges) {
        const x = Math.max(a - s.off, s.start), y = Math.min(b - s.off, s.end);
        if (y - x > 0.05) out.push({ a: +x.toFixed(2), b: +y.toFixed(2), ep: e.ep, project: e.project, label });
      }
    }
  }
  return out.sort((p, q) => p.a - q.a);
}
// Transcript corrections Auto-EDL may apply on this project's tape without a person listening again:
//   spots   a correction made at this very moment of the tape (tape time): the same words are being cut again
//   always  a pair that is wrong almost every time the word turns up on this tape ("ผลลับ" → "ผลลัพธ์"); a word that is
//           usually right ("ที่", "ไม่") never gets here, however often it was corrected somewhere
//   check   place-bound corrections of level "check": shown to the cutter, not applied
export async function fixesFor(project) {
  const dir = resolve(project), cfg = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'));
  const map = await tapeMap(dir, cfg), lines = await tapeLines(dir), L = await load();
  const text = lines.map(l => l[2]).join('\n');
  const count = w => { let n = 0, i = -1; while ((i = text.indexOf(w, i + 1)) >= 0) n++; return n; };
  const spots = [], check = [], pairs = new Map();
  for (const f of L.fixes) {
    for (const s of map) if (s.file === f.file) for (const t of f.places?.length ? f.places : [f.t]) {
      if (t == null || t - s.off < s.start || t - s.off >= s.end) continue;
      (f.level === 'sure' ? spots : check).push({ t: +(t - s.off).toFixed(2), wrong: f.wrong, right: f.right, conf: f.conf });
    }
    if (f.level !== 'sure') continue;
    const k = `${f.wrong}→${f.right}`, p = pairs.get(k) ?? { wrong: f.wrong, right: f.right, places: 0 };
    p.places += Math.max(1, f.places?.length || 0); pairs.set(k, p);
  }
  const letters = x => [...x].filter(c => !/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\s]/.test(c)).length;
  const always = [...pairs.values()].filter(p => { const n = count(p.wrong); return letters(p.wrong) >= 4 && p.places >= 2 && n > 0 && p.places / n >= 0.6; })
    .sort((a, b) => [...b.wrong].length - [...a.wrong].length);
  return { spots: spots.sort((a, b) => a.t - b.t), always, check: check.sort((a, b) => a.t - b.t) };
}
export { tapeMap, tapeLines, angleMap };

// every episode DK-103 has built in a project (and DK-108 Plus outputs found for it)
export async function scanDk103(project) {
  const dir = resolve(project), done = [];
  let eps = []; try { eps = (await readdir(join(dir, 'build'), { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name); } catch { return done; }
  for (const ep of eps.sort()) {
    if (!existsSync(join(dir, 'build', ep, 'timeline.json'))) continue;
    const outs = [join(dir, 'exports', `${ep}.mp4`)].filter(existsSync);
    const d9 = join(dir, 'exports', EDITION.out);
    if (existsSync(d9)) for (const f of await readdir(d9)) if (f.startsWith(`${ep}-s`) && f.endsWith('.mp4') && !f.includes('share') && !f.includes('preview')) outs.push(join(d9, f));
    if (!outs.length) continue;
    for (const o of outs) await recordDk103({ project: dir, ep, output: o, tool: o.includes('/dk09/') ? 'DK-108 Plus' : 'DK-103', seed: /-s(\d+)\.mp4$/.exec(o)?.[1] ?? null });
    done.push(ep);
  }
  return done;
}
export { statSync };

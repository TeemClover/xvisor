#!/usr/bin/env node
// DK-108 Plus Auto-EDL: from a raw tape to episodes you can choose from, in one command.
//   ./dk108plus auto <DK-103 project | video file> [options]
// What happens: transcript (DK-103 `rv prep`, once) → sentences → leave out what the footage ledger says is used →
// fix the words the transcript is known to get wrong → episodes of the right length that end on a finished
// sentence → edl.py in a project of its own (<project>-auto, the hand-made edl.py is never touched) →
// `rv subs` must come back with no warning → DK-103 builds picture and sound → a DK-108 Plus contact sheet per
// episode → one page to tick the episodes you want (เลือกตอน.html).
// options
//   --plan              stop after the plan and the `rv subs` check (seconds; no rendering)
//   --only A01,A03      build and sheet only these episodes · --max N  the first N
//   --min s --max-len s episode length (default 45–60, the house length)
//   --reuse             also use footage the ledger says is used (default: leave it out)
//   --name "คุณ…" --job "…"   name tag when the project has no edl.py to take it from
//   --prefix A          episode codes A01, A02 … · --out <folder>  where the auto project goes
//   --seed N            seed for the contact sheets (default: a new one per episode)
//   --story             story mode (mood "interview", lib/story.mjs): an episode is a six-part story picked from anywhere on
//                       the tape. Writes auto/เรื่อง.md for the AI, which answers with auto/story.json; run again to use it.
// After reading the draft, a person or the AI can correct it in <auto project>/auto/edits.json and run the same
// command again (it is quick: nothing is transcribed twice):
//   { "text": {"12": "ข้อความที่พิสูจน์อักษรแล้ว"}, "drop": [31, 32], "starts": [40], "titles": {"A02": ["บรรทัดแรก", "*คำเด่น*"]}, "skip": ["A07"] }
import { EDITION } from '../lib/edition.mjs';
import { readFile, writeFile, mkdir, symlink, lstat } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname, basename, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { findKit } from '../lib/dk103.mjs';
import { toSentences, plan, toEdlPy, riskRules, mmss } from '../lib/autoedl.mjs';
import { planStory, ROLES, ROLE_TH, ROLE_ICON } from '../lib/story.mjs';
import { usedOnTape, fixesFor } from '../lib/ledger.mjs';
import { loadLibrary } from '../lib/stylist.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const has = k => args.includes('--' + k);
const target = args[0];
if (!target || target.startsWith('--')) { console.error('ใช้: ./dk108plus auto <โฟลเดอร์โปรเจกต์ DK-103 | ไฟล์วิดีโอ> [--plan] [--only A01,A02] [--max N] [--reuse]'); process.exit(2); }
const kit = findKit();
if (!kit) { console.error('ไม่พบ DK-103 kit (Auto-EDL ใช้ตัวถอดเสียงและตัวตัดของ DK-103) ตั้ง DK103_KIT=<path>/kit'); process.exit(1); }
const UV = spawnSync('bash', ['-lc', 'command -v uv'], { encoding: 'utf8' }).stdout.trim() || join(homedir(), '.local/bin/uv');
const rv = (dir, a, { quiet = false } = {}) => spawnSync('bash', [join(kit, 'rv'), ...a], { cwd: dir, env: { ...process.env, RV_PROJECT: dir }, encoding: 'utf8', stdio: quiet ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'], maxBuffer: 1 << 26 });
const J = async f => JSON.parse(await readFile(f, 'utf8'));
const link = async (from, to) => { try { await lstat(to); } catch { if (existsSync(from)) await symlink(from, to); } };

// ---------- 1. the tape ----------
let base = resolve(target);
if (existsSync(base) && statSync(base).isFile()) {   // a bare video: make its DK-103 project next to it
  const dir = join(dirname(base), 'cut-' + basename(base).replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_'));
  await mkdir(dir, { recursive: true });
  if (!existsSync(join(dir, 'project.json'))) await writeFile(join(dir, 'project.json'), JSON.stringify({ source: base, speed: 1.12 }, null, 2));
  base = dir;
}
if (!existsSync(join(base, 'project.json'))) { console.error(`ไม่พบ project.json ใน ${base}`); process.exit(1); }
if (!existsSync(join(base, 'work', 'transcript', 'a16.json'))) {
  console.log('ยังไม่มีผลถอดเสียง → rv prep (แยกเสียง สแกนหน้า ถอดเสียงทั้งเทป ครั้งเดียวต่อเทป) …');
  if (rv(base, ['prep']).status) { console.error('rv prep ไม่ผ่าน'); process.exit(1); }
}
const cfg = await J(join(base, 'project.json'));

// ---------- 2. the auto project (its own edl.py, build and exports; the tape's transcript, sound and faces are shared) ----------
const auto = resolve(opt('out') ?? base + (has('story') ? '-story' : '-auto'));   // story mode keeps its own project: the plain Auto-EDL one is not touched
await mkdir(join(auto, 'work', 'transcript'), { recursive: true });
await mkdir(join(auto, 'auto'), { recursive: true });
const abs = p => (isAbsolute(p) ? p : resolve(base, p));
const acfg = { ...cfg, source: abs(cfg.source), set: `${cfg.set ?? basename(base)} · Auto-EDL`, auto_from: base };
if (Array.isArray(cfg.parts)) acfg.parts = cfg.parts.map(p => (p.file ? { ...p, file: abs(p.file) } : p));
if (Array.isArray(cfg.angles)) acfg.angles = cfg.angles.map(a => ({ ...a, file: abs(a.file) }));
// the house length (45–60 s) unless asked otherwise: a hand-cut project may have widened its own limits for a series
acfg.len_min = Number(opt('min') ?? 45); acfg.len_max = Number(opt('max-len') ?? 60);
const STORY = has('story');
if (STORY) acfg.end_style = 'loop';   // no product end card: the interview look ends on DK-108 Plus's logo card
await writeFile(join(auto, 'project.json'), JSON.stringify(acfg, null, 2));
for (const f of ['music', 'assets', 'inserts', 'parts.json', 'sync.json']) await link(join(base, f), join(auto, f));
for (const f of ['audio', 'frames', 'faces.json']) await link(join(base, 'work', f), join(auto, 'work', f));
for (const f of ['a16.json', 'lines.txt', 'pass2.json']) await link(join(base, 'work', 'transcript', f), join(auto, 'work', 'transcript', f));
const min = acfg.len_min ?? 45, max = acfg.len_max ?? 60, speed = acfg.speed ?? 1.12;

// ---------- 3. what the planner needs ----------
const lib = await loadLibrary(join(ROOT, 'library'));
const segments = (await J(join(base, 'work', 'transcript', 'a16.json'))).segments;
const sentences = toSentences(segments);
const used = await usedOnTape(base, { exclude: [auto] });
const fixes = await fixesFor(base);
const risk = existsSync(join(kit, 'risk-words.json')) ? riskRules(await J(join(kit, 'risk-words.json'))) : [];
const editsFile = join(auto, 'auto', 'edits.json');
const edits = existsSync(editsFile) ? await J(editsFile) : {};
// name tag and face position: from the project's own edl.py when there is one, else from the face scan
let people = null, who = 'p1', zcycle = null;
if (existsSync(join(base, 'edl.py'))) {
  const r = spawnSync(UV, ['run', '--quiet', '--python', '3.12', 'python', '-c',
    "import sys, json, os\nsys.path[:0] = [os.environ['PYTHONPATH'], os.environ['RV_PROJECT']]\nimport edl\nprint(json.dumps({'PEOPLE': edl.PEOPLE, 'ZCYCLE': getattr(edl, 'ZCYCLE', None)}, ensure_ascii=False))"],
  { cwd: base, env: { ...process.env, RV_PROJECT: base, PYTHONPATH: join(kit, 'lib'), PYTHONDONTWRITEBYTECODE: '1' }, encoding: 'utf8' });
  try { const d = JSON.parse(r.stdout.trim().split('\n').at(-1)); if (Object.keys(d.PEOPLE || {}).length) { people = d.PEOPLE; who = Object.keys(people)[0]; zcycle = d.ZCYCLE; } } catch { /* fall through to the face scan */ }
}
if (!people) {
  let x = 0.5;
  try { const F = await J(join(base, 'work', 'faces.json')); const xs = Object.values(F).map(v => v?.[0]?.[0]).filter(v => typeof v === 'number').sort((a, b) => a - b); if (xs.length) x = +xs[Math.floor(xs.length / 2)].toFixed(3); } catch { /* no face scan: centre */ }
  people = { p1: { name: opt('name') ?? '', age: '', job: opt('job') ?? '', x } };   // no name given = no name tag (never invent one)
}

// ---------- 4. plan → edl.py → `rv subs` must be clean (the length estimate is corrected from DK-103's own numbers) ----------
let factor = 0.93, end = (acfg.end_style ?? 'loop') === 'loop' ? 0 : 3.8, P = null, warn = [], lens = {};
let storyRun = null;
const subsRun = () => {
  const r = rv(auto, ['subs', 'ALL'], { quiet: true }), text = (r.stdout || '') + (r.stderr || '');
  const out = { lens: {}, warn: [], fail: r.status ? text.slice(-600) : null };
  let cur = null;
  for (const ln of text.split('\n')) {
    const m = /^(\w+): \d+ segs, body ([\d.]+)s total ([\d.]+)s/.exec(ln.trim());
    if (m) { cur = m[1]; out.lens[cur] = { body: +m[2], total: +m[3] }; } else if (ln.includes('⚠')) out.warn.push(`${cur ?? '?'}: ${ln.replace(/^\s*⚠\s*/, '').trim()}`);
  }
  return out;
};
const lock = [], scale = [];
if (STORY) {
  const storyFile = join(auto, 'auto', 'story.json');
  const words = segments.flatMap(s => (s.words || []).map(w => [w.start, w.end]));
  const story = existsSync(storyFile) ? await J(storyFile) : null;
  storyRun = planStory(sentences, { min, max, speed, end, factor, used, reuse: has('reuse'), kw: lib.keywords, brand: opt('brand') ?? 'habix', risk, fixes, spell: lib.keywords.spell ?? {}, prefix: opt('prefix') ?? 'S', edits, words, zcycle, story });
  await writeFile(join(auto, 'auto', 'story.draft.json'), JSON.stringify({ made: new Date().toISOString(), note: 'ร่างจากเครื่อง: คัดลอกไปเป็น story.json แล้วแก้ได้', episodes: storyRun.drafts }, null, 1));
  P = { episodes: storyRun.episodes, left: [], stats: { speech: sentences.reduce((n, s) => n + s.b - s.a, 0), used: storyRun.sentences.filter(s => s.used).reduce((n, s) => n + s.b - s.a, 0), min, max } };
  if (P.episodes.length) {
    await writeFile(join(auto, 'edl.py'), toEdlPy(P, { people, who, zcycle, project: target, note: `${new Date().toISOString().slice(0, 10)} เรื่องเล่าจาก ${basename(base)}` }));
    const r = subsRun();
    if (r.fail) { console.error('rv subs ไม่ผ่าน:\n' + r.fail); process.exit(1); }
    lens = r.lens; warn = r.warn;
  }
}
for (let round = 1; round <= 4 && !STORY; round++) {
  P = plan(sentences, { min, max, speed, end, factor, used, reuse: has('reuse'), kw: lib.keywords, brand: opt('brand') ?? 'habix', risk, fixes, spell: lib.keywords.spell ?? {}, prefix: opt('prefix') ?? 'A', edits, lock, scale });
  if (!P.episodes.length) break;
  await writeFile(join(auto, 'edl.py'), toEdlPy(P, { people, who, zcycle, project: target, note: `${new Date().toISOString().slice(0, 10)} จาก ${basename(base)}` }));
  const r = subsRun();
  if (r.fail) { console.error('rv subs ไม่ผ่าน:\n' + r.fail); process.exit(1); }
  lens = r.lens; warn = r.warn;
  if (!warn.some(w => w.includes('ความยาว'))) break;
  // DK-103 measured the real lengths. Episodes that fit are settled; the others are planned again with their own measured
  // speech rate, and the overall estimate follows what was measured.
  const off = new Set(warn.filter(w => w.includes('ความยาว')).map(w => w.split(': ')[0]));
  const span = e => [Math.min(...e.sentences.map(x => x.i)), Math.max(...e.sentences.map(x => x.i))];
  lock.length = 0;
  for (const e of P.episodes) {
    const [x, y] = span(e), L = lens[e.name];
    if (!L) continue;
    if (!off.has(e.name)) lock.push([x, y]);
    else { const f = (L.body / Math.max(1, e.est - end)), old = scale.find(c => c.from === x); if (old) old.f *= f; else scale.push({ from: x, to: y, f: +f.toFixed(3) }); }
  }
  end = +(lens[P.episodes[0].name].total - lens[P.episodes[0].name].body).toFixed(2);
}
// an episode DK-103 still warns about is not offered (it stays in plan.json with the reason)
const bad = new Map();
for (const w of warn) { const [n, ...rest] = w.split(': '); bad.set(n, [...(bad.get(n) ?? []), rest.join(': ')]); }
for (const e of P.episodes) { e.len = lens[e.name]?.total ?? null; e.warn = bad.get(e.name) ?? []; }
const good = P.episodes.filter(e => !e.warn.length);
if (bad.size && good.length && !STORY) {
  P = { ...P, held: P.episodes.filter(e => e.warn.length).map(e => ({ name: e.name, a: e.a, b: e.b, warn: e.warn })), episodes: good };
  await writeFile(join(auto, 'edl.py'), toEdlPy(P, { people, who, zcycle, project: target, note: `${new Date().toISOString().slice(0, 10)} จาก ${basename(base)}` }));
  const r = subsRun(); warn = r.warn; lens = r.lens;
}
await writeFile(join(auto, 'auto', 'plan.json'), JSON.stringify({ made: new Date().toISOString(), base, auto, factor, end, stats: P.stats, episodes: P.episodes, held: P.held ?? [], left: P.left, fixesToCheck: fixes.check }, null, 1));
// the draft to read and correct: every sentence with its number (edits.json refers to these numbers)
let md = `# ร่าง Auto-EDL · ${basename(base)}\n\nเทปมีคำพูด ${mmss(P.stats.speech)} · คลังฟุตบอกว่าใช้แล้ว ${mmss(P.stats.used)} · ได้ ${P.episodes.length} ตอน (${min}–${max} วิ)\nแก้ร่าง: เขียน \`auto/edits.json\` แล้วสั่ง \`./dk108plus auto\` ซ้ำ · \`text\` = ข้อความที่พิสูจน์อักษรแล้วของประโยคเลขนั้น · \`drop\` = ประโยคที่ไม่เอา · \`starts\` = ให้ขึ้นตอนใหม่ที่ประโยคนี้ · \`titles\` · \`skip\`\n`;
for (const e of P.episodes) {
  md += `\n## ${e.name} · ${e.head.join(' ').replace(/\*/g, '')} · ${e.len ?? e.est} วิ${e.level === 'Y' ? ' · ⚠ มีคำเสี่ยง ต้องคนตรวจ' : ''}\n${e.risk.length ? e.risk.join(' · ') + '\n' : ''}\n`;
  for (const s of e.story ?? e.sentences) md += `- ${s.role ? ROLE_ICON[s.role] + ' ' : ''}[${s.i}] ${mmss(s.a)} ${s.text}${s.raw ? `  ← ถอดได้: ${s.raw}` : ''}\n`;
}
if (P.left.length) md += `\n## ไม่ได้ใช้ (สั้นเกินจะเป็นตอน หรือค้างกลางประโยค)\n\n` + P.left.map(s => `- ${mmss(s.a)} ${s.text}`).join('\n') + '\n';
if (fixes.check.length) md += `\n## คำที่ควรฟังยืนยันในเทปนี้ (ยังไม่ได้แก้ให้)\n\n` + fixes.check.slice(0, 60).map(f => `- ${mmss(f.t)} ${f.wrong} → ${f.right}?`).join('\n') + '\n';
await writeFile(join(auto, 'auto', 'ร่าง.md'), md);
if (STORY) await writeFile(join(auto, 'auto', 'เรื่อง.md'), storySheet());

// the sheet the AI reads before it writes auto/story.json: the recipe, the tape's topic words, the machine's draft, and
// every sentence still free with its number, length and what it looks like it could be
function storySheet() {
  const R = storyRun, lenOf = s => (s.b - s.a).toFixed(1);
  const before = new Map(R.sentences.map((s, k) => [s.i, k ? s.a - R.sentences[k - 1].b : 9]));
  let t = `# เรื่อง · ${basename(base)} (โหมดเรื่องเล่า · โทนสัมภาษณ์)\n\n`;
  t += `อ่านไฟล์นี้แล้วเขียน \`auto/story.json\` จากนั้นสั่ง \`./dk108plus auto "${target}" --story\` ซ้ำ (ไม่ถอดเสียงซ้ำ ไม่กี่วินาที)\n\n`;
  t += `## สูตร 6 ช่วง (จากคลิปต้นแบบคนพูด A ~/Claude/refs/event-ref-1214)\n`;
  t += `1. ❓ คำถาม (ask) ประโยคเดียว ฟังรู้เรื่องเอง กลายเป็นการ์ดคำถามเปิดคลิป\n2. ↩ พลิก (flip) ไม่บังคับ แขกถามกลับหรือมองต่าง ภายใน 15 วิแรกของคลิป\n3. ⚡ ปม (knot) ข้อสงสัย ถ้า… แล้ว…ล่ะ คำลบ\n4. 💬 คำตอบ (answer) หลายประโยคได้ ราว 40% ของคลิป ระบบเว้นเงียบ ~1 วิ ก่อนประโยคแรกให้เอง\n5. 🏆 ประโยคทอง (gold) สั้น ≤4 วิ จำได้ มีคำแก่น\n6. 💗 ประโยคจริงใจ (close) ประโยคเปิดใจที่สุด ห้ามเป็นประโยคขาย แล้วตัดเข้าโลโก้\n\n`;
  t += `กติกา: ความยาวรวม ${min}–${max} วิ · ประโยคค้าง (ลงท้าย แล้วก็ / แต่ / ว่า …) ห้ามเป็นตัวจบ · ใช้ประโยคละครั้ง · ห้ามแต่งคำที่แขกไม่ได้พูด (แก้คำถอดผิดได้ใน auto/edits.json "text") · ประโยคไม่ต้องเรียงตามเทป ข้ามไปมาได้\n\n`;
  t += `คำแก่นของเทปนี้ (พูดซ้ำหลายประโยค): ${R.topics.join(' · ') || '-'}\n\n`;
  t += `## รูปแบบ story.json\n\n\`\`\`json\n{ "episodes": [\n  { "name": "S01", "title": ["บรรทัดแรก", "คำในกล่อง", "บรรทัดล่าง"],\n    "lines": [[12, "ask"], [14, "flip"], [20, "knot"], [31, "answer"], [32, "answer"], [40, "gold"], [55, "close"]] }\n] }\n\`\`\`\n`;
  t += `title ไม่ใส่ก็ได้ (ใช้คำถามให้เอง) · "pause": false = ไม่เว้นเงียบ · เลขคือเลขในวงเล็บข้างล่าง\n\n`;
  if (R.problems.length) t += `## ที่ต้องแก้ในรอบนี้ (${R.stats.from === 'story.json' ? 'จาก story.json' : 'ร่างจากเครื่อง'})\n\n` + R.problems.map(x => `- ${x}`).join('\n') + '\n\n';
  t += `## ${R.stats.from === 'story.json' ? 'ตอนจาก story.json' : 'ร่างจากเครื่อง (story.draft.json)'}\n`;
  for (const e of R.episodes) {
    t += `\n### ${e.name} · ${[...e.head, e.kicker].filter(Boolean).join(' / ').replace(/\*/g, '')} · ประมาณ ${lens[e.name]?.total ?? e.est} วิ\n`;
    for (const x of e.story) t += `- ${ROLE_ICON[x.role]} ${ROLE_TH[x.role]} [${x.i}] ${x.text}\n`;
    for (const n of e.notes) t += `  - หมายเหตุ: ${n}\n`;
  }
  t += `\n## ทุกประโยค (✗ = คลังฟุตบอกว่าใช้แล้ว · ⏸ = เงียบก่อนประโยค ≥1 วิ · ⏳ = ยาวกว่า 4.2 วิ ระบบแบ่งช็อตให้ · … = ค้าง ห้ามจบ · ↳ = พิงประโยคก่อน ห้ามเปิด)\n\n`;
  for (const s of R.sentences) {
    if (s.junk) continue;
    const flags = [s.used ? '✗' : '', before.get(s.i) >= 1 ? '⏸' : '', s.b - s.a > 4.2 ? '⏳' : '', s.open ? '…' : '', s.leans ? '↳' : ''].join('');
    t += `- [${s.i}] ${mmss(s.a)} ${lenOf(s)}วิ ${s.role ? ROLE_ICON[s.role] : '·'}${flags ? ' ' + flags : ''} ${s.text}\n`;
  }
  return t;
}

console.log(`\nAuto-EDL · ${basename(base)} → ${auto}`);
console.log(`คำพูดในเทป ${mmss(P.stats.speech)} · ใช้แล้ว ${mmss(P.stats.used)} (${Math.round(100 * P.stats.used / Math.max(1, P.stats.speech))}%)${has('reuse') ? ' · --reuse: ใช้ซ้ำได้' : ''} · ได้ ${P.episodes.length} ตอน`);
for (const e of P.episodes) console.log(`  ${e.name}  ${mmss(e.a)}–${mmss(e.b)}  ${String(e.len ?? e.est).padStart(5)} วิ  ${e.pieces.length} ช็อต  ${e.level === 'Y' ? '⚠เสี่ยง ' : ''}${e.head.join(' ').replace(/\*/g, '')}`);
for (const h of P.held ?? []) console.log(`  – ${h.name} ${mmss(h.a)}–${mmss(h.b)} ไม่เสนอ: ${h.warn.join(' / ')}`);
console.log(warn.length ? `rv subs: ยังมี ⚠ ${warn.length} ข้อ\n  ` + warn.join('\n  ') : `rv subs: ไม่มี ⚠ (ทุกตอนยาว ${min}–${max} วิ และจบที่จบประโยค)`);
if (!P.episodes.length) { console.log('ไม่มีช่วงที่ยังไม่ได้ใช้ยาวพอทำตอน (ใส่ --reuse ถ้าตั้งใจใช้ฟุตซ้ำ)'); process.exit(0); }
console.log(`ร่างให้อ่านและแก้: ${join(auto, 'auto', 'ร่าง.md')}`);
if (STORY) { console.log(`โหมดเรื่องเล่า (${storyRun.stats.from === 'story.json' ? 'ใช้ story.json' : 'ร่างจากเครื่อง ยังไม่มี story.json'}): AI อ่าน ${join(auto, 'auto', 'เรื่อง.md')} แล้วเขียน auto/story.json`); for (const x of storyRun.problems) console.log('  ⚠ ' + x); }
if (has('plan')) process.exit(0);

// ---------- 5. picture + sound (DK-103 build) and a DK-108 Plus contact sheet for every episode ----------
const only = opt('only')?.split(',').filter(Boolean), limit = opt('max') ? Number(opt('max')) : Infinity;
const todo = P.episodes.filter(e => !only || only.includes(e.name)).slice(0, limit);
const made = existsSync(join(auto, 'auto', 'sheets.json')) ? await J(join(auto, 'auto', 'sheets.json')) : {};
for (const [k, e] of todo.entries()) {
  const t0 = Date.now(), b = join(auto, 'build', e.name);
  // skip the cut when this episode's shots have not changed since it was built
  const stamp = JSON.stringify(e.pieces.map(p => [p.a, p.b, p.subs]));
  if (!(made[e.name]?.stamp === stamp && existsSync(join(b, 'base.mov')) && existsSync(join(b, 'timeline.json')))) {
    console.log(`\n[${k + 1}/${todo.length}] ${e.name} ตัดภาพและเสียง (DK-103) …`);
    const r = rv(auto, ['build', e.name], { quiet: true });
    if (r.status || !existsSync(join(b, 'base.mov'))) { console.log(`  ✗ ${e.name}: ${((r.stderr || '') + (r.stdout || '')).slice(-400)}`); continue; }
    delete made[e.name];
  }
  const seed = Number(opt('seed') ?? made[e.name]?.seed ?? Math.floor(Math.random() * 1e6));
  const sheet = join(auto, 'exports', EDITION.out, `${e.name}-s${seed}-sheet.jpg`);
  if (!existsSync(sheet)) {
    const r = spawnSync(process.execPath, [join(ROOT, 'render.mjs'), '--dk103', auto, e.name, '--sheet', '--seed', String(seed), ...(STORY ? ['--set', 'mood=interview'] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (r.status || !existsSync(sheet)) { console.log(`  ✗ แผ่นรวม ${e.name}: ${(r.stderr || '').slice(-300)}`); continue; }
  }
  made[e.name] = { seed, sheet: relative(auto, sheet), stamp, len: e.len };
  await writeFile(join(auto, 'auto', 'sheets.json'), JSON.stringify(made, null, 1));
  console.log(`  ✓ ${e.name} seed ${seed} (${((Date.now() - t0) / 1000).toFixed(0)} วิ)`);
}

// ---------- 6. the one page to choose from ----------
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cards = P.episodes.filter(e => made[e.name]).map(e => `
<label class="ep${e.level === 'Y' ? ' risk' : ''}"><input type="checkbox" value="${e.name}" data-seed="${made[e.name].seed}">
  <img src="../${esc(made[e.name].sheet)}" alt="${e.name}" loading="lazy">
  <div class="meta"><b>${e.name}</b> <span class="t">${esc(e.head.join(' ').replace(/\*/g, ''))}</span> <span class="n">${e.len ?? e.est} วิ · ${mmss(e.a)}–${mmss(e.b)}${e.level === 'Y' ? ' · <em>มีคำเสี่ยง</em>' : ''}${e.proofed ? '' : ' · <em class="d">ซับยังไม่พิสูจน์อักษร</em>'}</span></div>
  <details><summary>คำพูด</summary><p>${esc(e.text)}</p>${e.risk.length ? `<p class="r">${esc(e.risk.join(' · '))}</p>` : ''}</details></label>`).join('');
const page = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>เลือกตอน · ${esc(basename(base))}</title>
<style>:root{--bg:#0f1115;--card:#181b22;--ink:#eef1f5;--dim:#9aa3b2;--ok:#43b649;--warn:#ffb020}@media(prefers-color-scheme:light){:root{--bg:#f4f6f9;--card:#fff;--ink:#12151b;--dim:#5b6472}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Kanit,system-ui,sans-serif;padding:16px 16px 110px}h1{font-size:20px;margin:0 0 2px}.sub{color:var(--dim);margin:0 0 14px}
.ep{display:block;background:var(--card);border-radius:14px;padding:10px;margin:0 0 14px;border:2px solid transparent;cursor:pointer;position:relative}.ep:has(input:checked){border-color:var(--ok)}
.ep input{position:absolute;top:16px;right:16px;width:26px;height:26px;accent-color:var(--ok)}.ep img{width:100%;border-radius:8px;display:block}.meta{padding:8px 2px 0}.t{font-weight:600}.n{color:var(--dim);font-size:13px;display:block}
em{font-style:normal;color:var(--warn)}details{color:var(--dim);font-size:13px;margin-top:4px}details p{margin:6px 0 0}.r{color:var(--warn)}
.bar{position:fixed;left:0;right:0;bottom:0;background:var(--card);padding:10px 16px;box-shadow:0 -6px 24px rgba(0,0,0,.25);display:flex;gap:10px;align-items:center}
.bar code{flex:1;font:12px/1.4 ui-monospace,monospace;color:var(--dim);overflow:hidden;white-space:nowrap;text-overflow:ellipsis}button{font:600 15px Kanit,system-ui;padding:10px 18px;border:0;border-radius:10px;background:var(--ok);color:#fff;cursor:pointer}button:disabled{opacity:.4}</style>
<h1>เลือกตอน · ${esc(basename(base))}</h1><p class="sub">ติ๊กตอนที่ใช่ แล้วคัดลอกคำสั่งไปวางในแชต · ${P.episodes.length} ตอน · ร่างจากเครื่อง</p>
${cards}
<div class="bar"><code id="cmd">ยังไม่ได้เลือก</code><button id="copy" disabled>คัดลอกคำสั่ง</button></div>
<script>const P=${JSON.stringify(auto)},cmd=document.getElementById('cmd'),btn=document.getElementById('copy');
function upd(){const eps=[...document.querySelectorAll('input:checked')].map(i=>i.value+':'+i.dataset.seed);btn.disabled=!eps.length;cmd.textContent=eps.length?'/cloverx-dk-09 เรนเดอร์ตอนที่เลือกจาก Auto-EDL${STORY ? ' (โทนสัมภาษณ์ --set mood=interview)' : ''} แล้วส่งตรวจ (DK-08)\\nโปรเจกต์: '+P+'\\nตอน:seed '+eps.join(' '):'ยังไม่ได้เลือก'}
document.addEventListener('change',upd);btn.onclick=async()=>{await navigator.clipboard.writeText(cmd.textContent);btn.textContent='คัดลอกแล้ว';setTimeout(()=>btn.textContent='คัดลอกคำสั่ง',1500)};</script></html>`;
await writeFile(join(auto, 'auto', 'เลือกตอน.html'), page);
console.log(`\nหน้าเลือกตอน: ${join(auto, 'auto', 'เลือกตอน.html')}  (${Object.keys(made).filter(n => P.episodes.some(e => e.name === n)).length}/${P.episodes.length} ตอนมีแผ่นรวม)`);
console.log(`เรนเดอร์ตอนที่เลือก: ./dk108plus make "${auto}" <ตอน> --seed <เลขในหน้าเลือกตอน>${STORY ? ' --set mood=interview' : ''}`);

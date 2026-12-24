#!/usr/bin/env node
// DK-108 Plus render
//   node render.mjs --dk103 <DK-103 project folder> <EP> [options]   ← clip already cut by DK-103 (rv make EP)
//   node render.mjs <job.json> [options]                              ← any clip: {"video", "lines": [...]} (see docs/plan.md)
//   node render.mjs <plan.json> [options]                             ← hand-made plan with "items" (no auto design)
// options
//   --settings <file.json | 'dk108plus {...}'>   settings from the web panel (or plan.settings / job.settings)
//   --set key=value                          one setting, repeatable: --set mood=premium --set cuts.fx=cut-whip,cut-flash
//   --seed N | --variants N                  same seed = same design; variants = N designs with new seeds
//   --sheet                                  12 stills in one picture (check the design before a full render)
//   --still t[,t…]                           single frames
//   --preview                                540×960, about 3× faster (quality preview)
//   --workers N                              parallel Chrome pages (default by RAM: 8 GB → 1, 16 GB → 2, more → 3)
//   --from s --to s | --out path
//   --behind 'file@t+dur[:card]'             an insert shown BEHIND the person from clip second t for dur seconds (repeatable;
//                                            file = picture or clip, from the project folder). :card = a card floating behind the
//                                            head instead of the whole background. Same as settings "behind" (docs/behind.md)
//   --insert 'file[#ss]@t+dur'               the same list, as: 'cover' = an ordinary cutaway over the whole picture; it joins a cut
//                                            exactly when asked to start or end right at one. #ss = start that far into the file
//   --edits <file.json | 'dk09-edit {...}' | '{...}'>   small changes to this seed's design (docs/edit.md): only the seconds
//                                            that changed are drawn again, the rest comes from the last render · --full redraws all
//   --direct <file.json> | --no-direct       the clip's direction sheet (headlines, parts, product shots, label warning), by
//                                            default <project>/dk09/<EP>.json when there is one (docs/direct.md, ./dk108plus direct)
// A full render also drafts the clip's Editor Note for the review room: <output>.note.json (docs/note.md, ./dk108plus note)
import { gradeFilter } from './lib/grade.mjs';
import { toWork, toJpeg, toHd, HD_ARGS, matrixOf, matrixFrom } from './lib/color.mjs';
import { windowOf, winAt, parseTail, panelsOf, unevenRate } from './lib/window.mjs';
import { direct } from './lib/direct.mjs';
import { avoidIn, avoidSay } from './lib/avoid.mjs';
import { findChrome } from './lib/chrome.mjs';
import { createServer } from 'node:http';
import { readFile, mkdir, rm, writeFile, readdir, rename } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve, relative, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { totalmem } from 'node:os';
import { createHash } from 'node:crypto';
import { design, loadLibrary, rng, INK_W, INK_H } from './lib/stylist.mjs';
import { merge, parseLine, parseSets, resolve as resolveSettings } from './lib/settings.mjs';
import { fromDk103 } from './lib/dk103.mjs';
import { findFx46, renderFx46 } from './lib/fx46.mjs';
import { recordDk103, recordJob, writeReports, ledgerHome } from './lib/ledger.mjs';
import { ROUTES, findAsset, sharedRoot, brandFont } from './lib/assets.mjs';
import { applyEdits, parseEditLine, isEmpty, segPlan, timelineOf } from './lib/edits.mjs';
import { draftFor, noteFileOf, saveDraft } from './lib/notefiles.mjs';
import { gradeBg, bgReport, learnedLimits, whyText } from './lib/bgcheck.mjs';
import { loadMemory, saveMemory, noteUses } from './lib/bgmemory.mjs';
import { noteCount } from './lib/note.mjs';
import { workKey, safeName } from './lib/workdir.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const opts = k => args.flatMap((a, i) => (a === '--' + k ? [args[i + 1]] : []));
const has = k => args.includes('--' + k);
const FFPROBE_BIN = process.env.FFPROBE || (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe');
const FFMPEG = process.env.FFMPEG || (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const CHROME = findChrome();
const run = (bin, a) => { const r = spawnSync(bin, a, { stdio: ['ignore', 'ignore', 'pipe'] }); if (r.status) { console.error(String(r.stderr).slice(-1500)); process.exit(1); } };
const lib = await loadLibrary(join(ROOT, 'library'));
const EDITION = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')).edition ?? 'team';   // the X-VISOR edition has no review room

// ---------- 1. the job ----------
let job, jobDir, jobFile = null;
await mkdir(join(ROOT, 'work'), { recursive: true });
if (has('dk103')) {
  const i = args.indexOf('--dk103'), project = args[i + 1], ep = args[i + 2];
  job = await fromDk103(project, ep, { ffmpeg: FFMPEG, work: join(ROOT, 'work') });
  jobDir = job.project;
} else {
  const p = resolve(args.find(a => !a.startsWith('--') && a.endsWith('.json')) || '');
  jobFile = p;
  if (!existsSync(p)) { console.error('ใช้: node render.mjs --dk103 <โฟลเดอร์ DK-103> <ตอน>  หรือ  node render.mjs <job.json>'); process.exit(2); }
  job = JSON.parse(await readFile(p, 'utf8'));
  job.name ??= basename(p, '.json');
  jobDir = dirname(p);
  for (const k of ['video', 'audio']) if (job[k]) job[k] = resolve(jobDir, job[k]);
}
job.fps ??= 30; job.width ??= 1080; job.height ??= 1920;
job.fx46 = !!(job.video && findFx46());   // FX pack installed → whole-frame scenes can be used

// the clip's direction sheet (lib/direct.mjs, docs/direct.md): <project>/dk09/<EP>.json, or --direct <file> · --no-direct leaves it out.
// Its moments are the words that are said, so they are looked up in this cut; words that are not there stop the run
let D = null;
{
  const f = opt('direct') ? [resolve(opt('direct')), join(jobDir, opt('direct')), join(jobDir, 'dk09', opt('direct'))].find(existsSync) ?? resolve(opt('direct')) : has('dk103') ? join(jobDir, 'dk09', `${job.name}.json`) : null;
  if (f && !has('no-direct') && !job.items && (existsSync(f) || opt('direct'))) {
    try { D = direct(JSON.parse(await readFile(f, 'utf8')), job.lines, job.duration); } catch (e) { console.error(`ใบกำกับ ${f} อ่านไม่ได้: ${e.message}`); process.exit(2); }
    if (D.problems.length) { console.error(`ใบกำกับ ${basename(f)} มีจุดต้องแก้ ${D.problems.length} จุด\n  ` + D.problems.join('\n  ')); process.exit(2); }
    job.headlines = [...(job.headlines || []), ...D.headlines]; job.chapters = [...(job.chapters || []), ...D.chapters]; job.labels = [...(job.labels || []), ...D.labels]; job.spots = [...(job.spots || []), ...D.spots]; job.days = [...(job.days || []), ...D.days]; job.behind = [...(job.behind || []), ...D.behind]; job.scenes = [...(job.scenes || []), ...D.scenes];
    if (D.warning) job.warning = D.warning;
    console.log(`ใบกำกับ ${basename(f)}: หัวคู่ ${D.headlines.length} · ช่วง ${D.chapters.length} · ภาพแทรก ${D.behind.length}${D.scenes.length ? ` · ฉากโมชัน ${D.scenes.length}` : ''}${D.labels.length ? ` · คำชี้ ${D.labels.length}` : ''}${D.warning ? ' · คำเตือนบนฉลาก' : ''}`);
  }
}
// the seconds that must not be seen (lib/avoid.mjs): said before anything is drawn, not after the whole clip is
if (has('dk103')) {
  const av = await avoidIn(jobDir, job.name, job.behind || []), at = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  for (const p of av?.problems ?? []) console.log(`  ⚠ ${p}`);
  for (const h of av?.hits ?? []) console.log(`  ⚠ ${at(h.t)}–${at(h.t1)} ${avoidSay(h)}`);
}

// settings: job.settings ← the direction sheet ← --settings (file or "dk108plus {...}") ← --set
let user = D ? merge(job.settings || {}, D.settings) : job.settings || {};
const sArg = opt('settings');
if (sArg) user = merge(user, existsSync(sArg) ? (parseLine(await readFile(sArg, 'utf8')) ?? JSON.parse(await readFile(sArg, 'utf8'))) : parseLine(sArg) ?? JSON.parse(sArg));
user = merge(user, parseSets(opts('set')));
// --behind 'inserts/room.mp4@12.5+4' (or @12.5-16.5, m:ss allowed, :card / :full at the end) joins settings.behind
{
  const secs = v => String(v).split(':').reduce((a, x) => a * 60 + Number(x), 0);
  const read = (spec, as0) => {
    let more = {};
    const tail = /\[([^\]]*)\]$/.exec(spec || '');   // [zoom=1.5,to=1.9/.5/.35,rate=.5]: the window and the speed of this insert (lib/window.mjs)
    if (tail) { try { more = parseTail(tail[1]); } catch (e) { console.error(`--behind / --insert อ่านไม่ออก: ${spec}  ${e.message}`); process.exit(2); } spec = spec.slice(0, tail.index); }
    const m = /^(.+?)(?:#(\d[\d.]*))?@(\d[\d.:]*)(?:([+-])(\d[\d.:]*))?(?::(card|full|cover))?$/.exec(spec || '');
    if (!m) { console.error(`--behind / --insert อ่านไม่ออก: ${spec}  (ใช้แบบ 'ไฟล์@12.5+4' หรือ 'ไฟล์@12.5+4:card' หรือ 'ไฟล์#30@12.5+4')`); process.exit(2); }
    const t = secs(m[3]), as = m[6] ?? as0;
    return { file: m[1], t, ...(m[2] ? { ss: Number(m[2]) } : {}), ...(m[5] ? { dur: +(m[4] === '+' ? secs(m[5]) : secs(m[5]) - t).toFixed(3) } : {}), ...(as ? { as } : {}), ...more };
  };
  const more = [...opts('behind').map(s => read(s, null)), ...opts('insert').map(s => read(s, 'cover'))];
  if (more.length) user = { ...user, behind: [...(user.behind || []), ...more] };
}
// edits to a finished design: from --edits, or the job's own "edits"; its "set" joins the settings (that part redesigns)
let E = job.edits ?? null;
const eArg = opt('edits');
if (eArg) { const raw = existsSync(eArg) ? await readFile(eArg, 'utf8') : eArg; E = parseEditLine(raw) ?? JSON.parse(raw); }
if (E?.set) user = merge(user, E.set);
const preview = has('preview') || user.quality === 'preview';
const nVariants = Number(opt('variants') ?? user.variants ?? 1);
const seeds = opt('seed') != null ? [Number(opt('seed'))] : user.seed != null ? [Number(user.seed)] : Array.from({ length: nVariants }, () => Math.floor(Math.random() * 1e6));

// end card (settings ending.logo, mood "interview"): when the last word ends too close to the end for the card, the clip
// gets a tail of that length (the last picture held, the sound padded with silence). The mood comes from the person or the
// job, never from mood "auto", so one resolve with any seed tells whether the card is on.
job.tail = 0;
if (!job.items && job.lines?.length) {
  const pre = resolveSettings(lib, user, rng(1), job.brand);
  if (pre.ending?.logo) {
    const secs = pre.ending.secs ?? 0.8, last = Math.max(...job.lines.map(l => l.t1 ?? 0));
    job.tail = +Math.max(0, secs - (job.duration - last - 0.05)).toFixed(3);
    job.duration = +(job.duration + job.tail).toFixed(3);
    if (job.tail) console.log(`การ์ดโลโก้ตอนจบ: ต่อท้ายคลิป ${job.tail} วิ`);
  }
}
const srcDur = +(job.duration - job.tail).toFixed(3);

// ---------- 2. source frames (shared by every seed) ----------
// the clip's own folder: another project with a clip of the same name has another one (lib/workdir.mjs)
const srcKey = workKey(join(ROOT, 'work'), job.name, job.project ?? job.video ?? null, { claim: true });
const frameDir = join(ROOT, 'work', srcKey, 'src');
// the source video's identity: its path alone is not enough. DK-103 makes build/<EP>/base_dk09.mov again under the same
// name (15 Dec 2026, K02: the base was fixed but the old dark frames came out again), so size and time go in every cache key
const videoId = job.video ? (() => { try { const st = statSync(job.video); return [job.video, st.size, Math.round(st.mtimeMs)]; } catch { return [job.video]; } })() : null;
const grade = job.video ? gradeFilter(user.grade) : null;   // picture adjustments (settings.grade) go into the frames themselves
let srcStamp = null;
let srcFrames = [];
if (job.video) {
  await mkdir(frameDir, { recursive: true });
  const stamp = srcStamp = JSON.stringify([videoId, 'hd1', job.videoStart ?? 0, srcDur, job.fps, job.width, job.height, grade]);
  const stampFile = join(frameDir, 'stamp.json');
  if (!(existsSync(stampFile) && (await readFile(stampFile, 'utf8')) === stamp)) {
    await rm(frameDir, { recursive: true, force: true }); await mkdir(frameDir, { recursive: true });
    const t = Date.now();
    run(FFMPEG, ['-v', 'error', ...(job.videoStart ? ['-ss', String(job.videoStart)] : []), '-t', String(srcDur), '-i', job.video,
      '-vf', `fps=${job.fps},${toWork(matrixOf(job.video, FFPROBE_BIN, !!job.bridge), `${job.width}:${job.height}:force_original_aspect_ratio=increase`)},crop=${job.width}:${job.height}${grade ? ',' + grade : ''},${toJpeg()}`, '-q:v', '2', join(frameDir, 'f%05d.jpg')]);
    await writeFile(stampFile, stamp);
    console.log(`แยกเฟรมจากคลิป ${((Date.now() - t) / 1000).toFixed(0)} วิ`);
  }
  srcFrames = (await readdir(frameDir)).filter(f => f.endsWith('.jpg')).sort();
}
const frameUrl = f => (job.video ? `/work/${srcKey}/src/${srcFrames[Math.min(srcFrames.length - 1, f)]}` : null);
// where the picture really ends (the loop ending joins the LAST frame to the first: a job's duration can run a few frames past it)
if (job.video && srcFrames.length && !job.items) job.pictureEnd = +(srcFrames.length / job.fps + (job.tail ?? 0)).toFixed(3);

// the typeface of this render: the company's own when this is the team's copy and the files are on the machine
const FONT = brandFont();
if (FONT.use) console.log(`ฟอนต์: ${FONT.family} (${FONT.dir})`);
else if (FONT.why === 'missing') console.log(`⚠ ฟอนต์: ไม่พบ CompanyFont ในเครื่องนี้ (${FONT.missing.join(' ')}) คลิปนี้จะออกเป็น Kanit · งานบริษัทต้องใช้ CompanyFont: ./dk108plus font install <โฟลเดอร์ฟอนต์ DB ที่ซื้อ> แล้วสั่งใหม่`);
else if (FONT.why === 'off') console.log('ฟอนต์: Kanit (ตั้ง DK_FONT=kanit ไว้)');

// ---------- 3. a tiny server + Chrome ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.tflite': 'application/octet-stream', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // fonts, product pictures, sounds and models come from the shared DK asset kit first (lib/assets.mjs)
  const route = ROUTES.find(([pre]) => url.startsWith(pre));
  const shared = route ? findAsset(route[1], url.slice(route[0].length)) : null;
  const file = shared ?? (url.startsWith('/plan/') ? join(jobDir, url.slice(6)) : join(ROOT, url));
  const kit = sharedRoot();
  if (!file.startsWith(ROOT) && !file.startsWith(jobDir) && !(kit && file.startsWith(kit))) { res.writeHead(403); return res.end(); }
  try { const b = await readFile(file); res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
// one Chrome per page: pages sharing a browser get throttled as background tabs
const CHROME_ARGS = ['--allow-file-access-from-files', '--font-render-hinting=none', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
const browsers = [];
async function stage(plan, scale = 1) {
  // a busy machine can take more than puppeteer's 30 s to open Chrome (22 ธ.ค. 2569): wait longer instead of losing the whole run
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: CHROME_ARGS, protocolTimeout: 0, timeout: 180000 });
  browsers.push(browser);
  const page = await browser.newPage();
  page.close = () => browser.close();
  await page.setViewport({ width: plan.width, height: plan.height, deviceScaleFactor: scale });
  page.on('pageerror', e => console.error('page:', e.message));
  await page.goto(base + '/engine/page.html', { waitUntil: 'load' });
  if (FONT.use) { await page.addStyleTag({ content: FONT.css }); await page.evaluate(f => { window.DK_FONT = f; }, FONT.family); }
  await page.evaluate(p => window.DK.load(p), plan);
  return page;
}
const done = async code => { await Promise.all(browsers.map(b => b.close().catch(() => {}))); server.close(); process.exit(code); };

// ---------- 4. where is the head? (once per clip, cached) ----------
if (job.video && job.cutout && !job.heads && !job.items) {
  const hf = join(ROOT, 'work', srcKey, 'heads.json');
  const stamp = JSON.stringify([videoId, job.duration, job.cuts, 'hold1', 'faces2']);
  const cached = existsSync(hf) ? JSON.parse(await readFile(hf, 'utf8')) : null;
  if (cached?.stamp === stamp) job.heads = cached.heads;
  else {
    const t0 = Date.now();
    const ts = new Set();
    for (let t = 0.2; t < job.duration; t += 0.5) ts.add(+t.toFixed(2));
    for (const c of job.cuts || []) ts.add(+(c + 0.2).toFixed(2));
    // every sample also looks at the frame 0.1 s later in the same shot: does the cut-out hold, does the background move? (lib/bgcheck.mjs)
    const sameShot = (a, b) => b < job.duration && !(job.cuts || []).some(c => c > a && c <= b + 1 / job.fps);
    const samples = [...ts].sort((a, b) => a - b).map(t => ({ t, url: frameUrl(Math.round(t * job.fps)), ...(sameShot(t, t + 0.1) ? { url2: frameUrl(Math.round((t + 0.1) * job.fps)) } : {}) }));
    const page = await stage({ width: job.width, height: job.height, fps: job.fps, duration: job.duration, items: [] });
    job.heads = await page.evaluate(s => window.DK.probeHeads(s), samples);
    await page.close();
    await writeFile(hf, JSON.stringify({ stamp, heads: job.heads }));
    console.log(`หาตำแหน่งหัว + วัดพื้นหลัง ${samples.length} จุด ${((Date.now() - t0) / 1000).toFixed(0)} วิ`);
  }
}
// ---------- 4b. does the background hold still? one line per shot, known before any look is chosen ----------
if (job.video && job.heads && !job.bg && !job.items) job.bg = gradeBg(job.heads, job.cuts, job.duration);
if (has('bg')) {
  console.log(`พื้นหลังของ ${job.name} (${(job.bg?.shots ?? []).length} ช็อต)`);
  for (const l of bgReport(job.bg)) console.log(l);
  await done(0);
}

// how bright a cutaway stays, cell by cell, at its darkest of five moments (setInk in lib/stylist.mjs reads it: dark letters on a
// bright picture). A cell full of print or edges counts as darker than it is: there white letters with a dark edge stand out
// better. Read from the frames already on disk, through the same window the engine draws; kept beside them.
async function lumOf(dir, n, win, dur) {
  const f = join(dir, 'lum2.txt'), Q = 4;   // Q × Q pixels a cell
  if (existsSync(f)) return readFile(f, 'utf8');
  const shown = Math.max(1, Math.min(n, Math.round(dur * job.fps))), cells = new Array(INK_W * INK_H).fill(255);
  await Promise.all([0.04, 0.27, 0.5, 0.73, 0.96].map(async p => {
    const i = Math.max(1, Math.min(n, 1 + Math.round(p * (shown - 1)))), v = win ? winAt(win, p) : null;
    const crop = v ? `crop=iw*${v[2].toFixed(5)}:ih*${v[3].toFixed(5)}:iw*${v[0].toFixed(5)}:ih*${v[1].toFixed(5)},` : '';
    const buf = await new Promise(ok => { const c = spawn(FFMPEG, ['-v', 'error', '-i', join(dir, `f${String(i).padStart(5, '0')}.jpg`), '-vf', `${crop}scale=${INK_W * Q}:${INK_H * Q}:flags=area,format=gray`, '-f', 'rawvideo', '-']), out = []; c.stdout.on('data', d => out.push(d)); c.on('close', () => ok(Buffer.concat(out))); c.on('error', () => ok(Buffer.alloc(0))); });
    for (let k = 0; k < cells.length; k++) {
      let s = 0, s2 = 0;
      for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) { const p1 = buf[(Math.floor(k / INK_W) * Q + y) * INK_W * Q + (k % INK_W) * Q + x] ?? 0; s += p1; s2 += p1 * p1; }
      const m = s / (Q * Q), sd = Math.sqrt(Math.max(0, s2 / (Q * Q) - m * m));
      cells[k] = Math.min(cells[k], Math.max(0, m - 1.5 * sd));
    }
  }));
  const map = cells.map(v => Math.min(9, Math.floor(v / 25.6))).join('');
  await writeFile(f, map);
  return map;
}

// Several shots in one cutaway ("panels": the three things in the pack, with and without): each is cropped to its own window, set in
// its own part of the frame, and stacked into one run of frames. A panel with its own moment (t, seconds after the start)
// is white until then: the parts come one by one as they are named.
async function panelFrames(b) {
  const dur = +(b.dur ?? 3.5), P = b.panels.map(p => ({ ...p, path: resolve(jobDir, String(p.file ?? '')) })), names = P.map(p => basename(String(p.file ?? ''))).join(' + ');
  const gone = P.find(p => !p.file || !existsSync(p.path)); if (gone) { console.warn(`  ⚠ insert หลายช่อง: ไม่พบไฟล์ ${gone.file ?? '(ไม่ได้ใส่ file)'} ข้ามชิ้นนี้`); return null; }
  const info = P.map(p => { const st = JSON.parse(spawnSync(FFPROBE_BIN, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,color_space:stream_side_data=rotation:stream_tags=rotate', '-of', 'json', p.path], { encoding: 'utf8' }).stdout || '{}').streams?.[0] ?? {}, rot = Math.abs(Number(st.side_data_list?.find(x => x.rotation != null)?.rotation ?? st.tags?.rotate ?? 0)), video = /\.(mp4|mov|m4v|webm|mkv)$/i.test(p.path);
    return { size: rot === 90 || rot === 270 ? [st.height, st.width] : [st.width, st.height], mat: video ? matrixFrom(st) : '', video }; });
  if (info.some(i => !(i.size[0] > 0 && i.size[1] > 0))) { console.warn(`  ⚠ insert หลายช่อง: อ่านขนาดภาพไม่ได้ (${names}) ข้ามชิ้นนี้`); return null; }
  const G = panelsOf(P, info.map(i => i.size), job.width, job.height, { layout: b.layout, gap: b.gap }), cols = b.layout === 'cols';
  for (const [i, g] of G.entries()) if (!g.sharp) console.warn(`  ⚠ insert หลายช่อง ช่องที่ ${i + 1} (${basename(P[i].path)}): ซูมเกินความละเอียดของไฟล์ ภาพจะเริ่มนุ่ม`);
  const stamp = JSON.stringify([P.map(p => { const st = statSync(p.path); return [p.path, st.size, Math.round(st.mtimeMs), p.ss ?? 0, p.rate ?? 1, p.t ?? 0]; }), G, dur, job.fps, job.width, job.height, cols, 'pn1']);
  const key = 'bd-' + createHash('md5').update(stamp).digest('hex').slice(0, 10), dir = join(ROOT, 'work', srcKey, key);
  if (!(existsSync(join(dir, 'stamp.json')) && (await readFile(join(dir, 'stamp.json'), 'utf8')) === stamp)) {
    await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
    const ins = P.flatMap((p, i) => (info[i].video ? ['-ss', String(p.ss ?? 0), '-t', String((dur + 0.4) * (Number(p.rate) || 1)), '-i', p.path] : ['-loop', '1', '-framerate', String(job.fps), '-t', String(dur + 0.4), '-i', p.path]));
    const each = G.map((g, i) => { const rate = Number(P[i].rate) || 1; return `[${i}:v]${rate !== 1 ? `setpts=PTS/${rate},` : ''}fps=${job.fps},crop=${g.crop[2]}:${g.crop[3]}:${g.crop[0]}:${g.crop[1]},${toJpeg(info[i].mat, g.size.join(':'))}${P[i].t > 0.1 ? `,fade=t=in:st=${P[i].t}:d=0.24:color=white` : ''}${g.gap ? `,pad=${cols ? `iw+${g.gap}:ih` : `iw:ih+${g.gap}`}:0:0:white` : ''},setsar=1[p${i}]`; });
    run(FFMPEG, ['-v', 'error', ...ins, '-filter_complex', `${each.join(';')};${G.map((_, i) => `[p${i}]`).join('')}${cols ? 'hstack' : 'vstack'}=inputs=${G.length}:shortest=1[v]`, '-map', '[v]', '-frames:v', String(Math.ceil((dur + 0.4) * job.fps)), '-q:v', '2', join(dir, 'f%05d.jpg')]);
    await writeFile(join(dir, 'stamp.json'), stamp);
  }
  const n = (await readdir(dir)).filter(f => f.endsWith('.jpg')).length;
  if (!n) { console.warn(`  ⚠ insert หลายช่อง: แยกภาพไม่ได้ (${names}) ข้ามชิ้นนี้`); return null; }
  return { file: names, t: +b.t, dur, as: 'cover', ...(b.ink ? { ink: b.ink } : user.type?.ink !== 'light' ? { lum: await lumOf(dir, n, null, dur) } : {}), src: `/work/${srcKey}/${key}/`, n, fps: job.fps, ar: +(job.width / job.height).toFixed(4), push: Number.isFinite(b.push) ? b.push : 0.02, ...(Number.isFinite(b.fade) ? { fade: b.fade } : {}), ...(b.span ? { span: true } : {}), ...(b.quiet ? { quiet: true } : {}) };
}

// ---------- 4c. inserts shown behind the person: their frames, once (job.behind from DK-103, settings.behind / --behind) ----------
if (job.video && !job.items) {
  const want = [...(job.behind || []), ...(user.behind || [])], ready = [];
  for (const b of want) {
    if (b.src) { ready.push(b); continue; }   // made ready by the caller
    if (b.panels?.length) { const p = await panelFrames(b); if (p) ready.push(p); continue; }
    const file = resolve(jobDir, String(b.file ?? ''));
    if (!b.file || !existsSync(file)) { console.warn(`  ⚠ insert หลังคน: ไม่พบไฟล์ ${b.file ?? '(ไม่ได้ใส่ file)'} ข้ามชิ้นนี้`); continue; }
    const isVideo = /\.(mp4|mov|m4v|webm|mkv)$/i.test(file), as = b.as === 'card' ? 'card' : b.as === 'cover' ? 'cover' : 'full';
    const rate = Number(b.rate) > 0 ? Number(b.rate) : 1;   // the clip was sped up (1.2): play the insert as fast, so a synced second angle stays in sync
    const dur = +(b.dur ?? (b.t1 != null ? b.t1 - b.t : 3.5));
    const pr = spawnSync(FFPROBE_BIN, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,color_space,avg_frame_rate:stream_side_data=rotation:stream_tags=rotate', '-of', 'json', file], { encoding: 'utf8' });
    let ar = 0.5625, win = null, mat = isVideo ? 'bt709' : '';
    try {
      const st = JSON.parse(pr.stdout).streams[0], rot = Math.abs(Number(st.side_data_list?.find(x => x.rotation != null)?.rotation ?? st.tags?.rotate ?? 0)), side = rot === 90 || rot === 270;
      const [iw, ih] = side ? [st.height, st.width] : [st.width, st.height];
      ar = iw / ih; mat = isVideo ? matrixFrom(st) : '';
      if (as !== 'card') win = windowOf(b, iw, ih, job.width, job.height, !isVideo);
      if (win && !win.sharp) console.warn(`  ⚠ insert ${basename(file)}: ซูมเกินความละเอียดของไฟล์ ภาพจะเริ่มนุ่ม (ไฟล์นี้ซูมได้ไม่เกิน ${Math.max(1, 1 / Math.max(job.width / iw, job.height / ih)).toFixed(2)})`);
      const [fn, fd] = String(st.avg_frame_rate).split('/').map(Number), uneven = isVideo ? unevenRate(fn / (fd || 1), rate, job.fps) : null;
      if (uneven) console.warn(`  ⚠ insert ${basename(file)} ที่ ${b.t} วิ: rate ${rate} ทำให้ภาพเดินไม่สม่ำเสมอ (ไฟล์ ${Math.round(fn / (fd || 1))} ภาพต่อวินาที) ใช้ ${uneven}`);
    } catch { /* keep 9:16 */ }
    const st = statSync(file), cw = Math.round(((ar < 1 ? 0.42 : 0.66) * job.width * 1.12) / 2) * 2;
    const stamp = JSON.stringify([file, st.size, Math.round(st.mtimeMs), b.ss ?? 0, dur, rate, job.fps, as, job.width, job.height, win, 'bd3']);
    const key = 'bd-' + createHash('md5').update(stamp).digest('hex').slice(0, 10), dir = join(ROOT, 'work', srcKey, key);
    if (!(existsSync(join(dir, 'stamp.json')) && (await readFile(join(dir, 'stamp.json'), 'utf8')) === stamp)) {
      await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
      const fit = as === 'card' ? toJpeg(mat, `${cw}:-2`) : win ? `crop=${win.crop[2]}:${win.crop[3]}:${win.crop[0]}:${win.crop[1]},${toJpeg(mat, win.size.join(':'))}`
        : `${toJpeg(mat, `${job.width}:${job.height}:force_original_aspect_ratio=increase`)},crop=${job.width}:${job.height}`;
      if (isVideo) run(FFMPEG, ['-v', 'error', '-ss', String(b.ss ?? 0), '-t', String((dur + 0.4) * rate), '-i', file, '-vf', `${rate !== 1 ? `setpts=PTS/${rate},` : ''}fps=${job.fps},${fit}`, '-q:v', '2', join(dir, 'f%05d.jpg')]);
      else run(FFMPEG, ['-v', 'error', '-i', file, '-vf', fit, '-frames:v', '1', '-q:v', '2', join(dir, 'f00001.jpg')]);
      await writeFile(join(dir, 'stamp.json'), stamp);
    }
    const n = (await readdir(dir)).filter(f => f.endsWith('.jpg')).length;
    if (!n) { console.warn(`  ⚠ insert หลังคน: แยกภาพจาก ${b.file} ไม่ได้ ข้ามชิ้นนี้`); continue; }
    ready.push({ file: b.file, t: +b.t, dur, as, ...(b.ink ? { ink: b.ink } : {}), ...(as === 'cover' && !b.ink && user.type?.ink !== 'light' ? { lum: await lumOf(dir, n, win?.win, dur) } : {}), src: `/work/${srcKey}/${key}/`, n, fps: job.fps, ar: +ar.toFixed(4), ...(win ? { win: win.win } : {}), ...(Number.isFinite(b.push) ? { push: b.push } : {}), ...(Number.isFinite(b.fade) ? { fade: b.fade } : {}), ...(b.span ? { span: true } : {}), ...(b.quiet ? { quiet: true } : {}) });
  }
  job.behind = ready;
  // the pictures of motion scenes: a file of the project, else a product picture. HEIC (an iPhone's own) is made a JPEG first
  for (const s of [...(job.scenes || []), ...(user.scenes || [])]) for (const it of [s, ...(s.items || [])]) {
    if (!it.image || it.src) continue;
    const own = resolve(jobDir, it.image), shared = join(ROOT, 'assets', 'products', it.image);
    if (existsSync(own) && /\.hei[cf]$/i.test(own)) {
      const out = join(ROOT, 'work', srcKey, `sc-${createHash('md5').update(own + statSync(own).mtimeMs).digest('hex').slice(0, 10)}.jpg`);
      if (!existsSync(out)) { await mkdir(dirname(out), { recursive: true }); spawnSync('sips', ['-s', 'format', 'jpeg', '-Z', '1800', own, '--out', out], { encoding: 'utf8' }); }
      if (!existsSync(out)) { console.error(`ฉากที่ ${s.t} วิ: เปิดรูป ${it.image} ไม่ได้ (HEIC) ส่งออกเป็น JPG แล้วใส่ใหม่`); process.exit(2); }
      it.src = `/work/${srcKey}/${basename(out)}`;
    } else if (existsSync(own)) it.src = '/plan/' + relative(jobDir, own).split('/').map(encodeURIComponent).join('/');
    else if (existsSync(shared)) it.src = '/assets/products/' + it.image;
    else { console.error(`ฉากที่ ${s.t} วิ: ไม่พบรูป ${it.image} (วางไว้ในโปรเจกต์ หรือใช้ชื่อภาพสินค้าใน assets/products)`); process.exit(2); }
  }
}

// what earlier clips taught about each look that plays with the background (lib/bgmemory.mjs)
const bgMemory = await loadMemory();
if (!job.items) job.bgLearned = learnedLimits(bgMemory);
const lookName = id => lib.looks.find(l => l.id === id)?.name ?? id;
const at = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---------- 5. every seed: design → frames → video ----------
for (const seed of seeds) {
  let plan = job.items ? structuredClone(job) : design(job, lib, user, seed);
  // say what the background check did, before anything is drawn
  const B = plan.style?.bg;
  if (B) {
    for (const u of B.used) console.log(`  ${u.state === 'ok' ? '✓' : '⚠'} แบบเล่นกับพื้นหลัง ${at(u.t)} ${lookName(u.look)} (${u.g}): ${u.state === 'ok' ? 'ช็อตนี้ผ่านเกณฑ์' : u.state === 'risky' ? `ช็อตนี้ ${whyText(u.why)} ดูช่วงนี้ซ้ำ` : 'ช็อตนี้ยังไม่ได้วัด ดูช่วงนี้ซ้ำ'}`);
    if (B.passed.length) console.log(`  ระบบเลี่ยงแบบเล่นกับพื้นหลัง ${B.passed.length} จุด (${[...new Set(B.passed.flatMap(p => p.why))].map(w => (w === 'unknown' ? 'ยังไม่ได้วัด' : whyText([w]))).join(' · ')})`);
    if (B.mode === 'off' && job.bg?.shots?.some(s => s.n)) console.log('  แบบเล่นกับพื้นหลังปิดอยู่ (ค่าเริ่ม) · ให้ระบบเช็คก่อนใช้: --set background=check');
  }
  // inserts behind the person: where each went, and whether the cut-out is likely to hold on that shot
  for (const u of plan.style?.behind || []) console.log(u.as === 'cover' ? `  ✓ insert เต็มจอ ${at(u.t)}–${at(u.t1)} (${(u.t1 - u.t).toFixed(2)} วิ) ${basename(String(u.file))}`
    : `  ${u.state === 'ok' ? '✓' : '⚠'} insert หลังคน ${at(u.t)}–${at(u.t1)} ${u.as === 'card' ? '(การ์ดลอย) ' : ''}${basename(String(u.file))}: ${u.state === 'ok' ? 'ช็อตนี้นิ่งพอ' : u.state === 'risky' ? `ช็อตนี้ ${whyText(u.why)} ขอบตัวคนอาจไม่เนียน ดูช่วงนี้ซ้ำ` : 'ช็อตนี้ยังไม่ได้วัด ดูช่วงนี้ซ้ำ'}`);
  if (plan.loop) { plan.loop.src = frameUrl(0); console.log(`  ตอนจบวน: ${plan.loop.xf} วิสุดท้ายละลายกลับเป็นเฟรมแรก${plan.items.some(it => it.g === 'loop') ? ' + หัวเรื่องกลับมา' : ''}`); }
  for (const u of plan.style?.behindSkipped || []) console.warn(`  ⚠ insert หลังคนที่ ${at(u.t)} ไม่ได้ใส่: ช็อตที่มันอยู่สั้นเกินไป (ต้องอยู่ในช็อตเดียว อย่างน้อย 0.8 วิ)`);
  for (const u of plan.style?.mixed || []) console.warn(`  ⚠ หัวคู่ "${u.word}" ที่ ${at(u.t)} อยู่คร่อมภาพมืดกับภาพสว่าง (ภาพสว่างเริ่ม ${at(u.at)}) อ่านยากครึ่งหนึ่ง: ให้จบก่อนภาพนั้น หรือเริ่มพร้อมภาพนั้น`);
  for (const u of plan.style?.noRoom || []) console.warn(`  ⚠ หัวคู่ "${u.word}" ที่ ${at(u.t)} ${u.why === 'cut' ? '' : 'ไม่ได้ขึ้น: '}${u.why === 'cut' ? `จบเร็วขึ้นที่ ${at(u.t1)} เพราะช็อตถัดไปหน้าคนอยู่ตรงนั้น` : u.why === 'busy' ? 'มีอย่างอื่นอยู่ตรงนั้นแล้ว (เลื่อนเวลา หรือให้อันก่อนหน้าจบเร็วขึ้น)' : 'ไม่มีที่ว่างที่ไม่ทับหน้า (ถอยภาพช็อตนี้ให้กว้างขึ้น หรือวางบนช็อตสินค้า)'}`);
  for (const u of (plan.style?.capFace || []).slice(0, 6)) console.warn(`  ⚠ ซับเหนือหัวทับหน้าคนที่ ${at(u.t)} "${u.text}" (ให้หน้าอยู่ต่ำลงในช็อตนี้ หรือตั้ง captions.y กลับลงล่าง)`);
  for (const u of plan.style?.labels || []) if (u.why) console.warn(`  ⚠ คำชี้ "${u.text}" ที่ ${at(u.t)} ${u.why === 'frame' ? 'ล้นขอบจอ (ขยับ x หรือลด size)' : u.why === 'face' ? 'ทับหน้าคน (ขยับ x y)' : `ซ้อนกับ "${u.with}" (ขยับ x y หรือเวลา)`}`);
  if (plan.style?.warning) console.log(`  ${plan.style.warning.face ? '⚠' : '✓'} คำเตือนบนฉลาก ${at(plan.style.warning.t)}–${at(plan.style.warning.t1)}${plan.style.warning.face ? ' ทับหน้าคน: ให้มีภาพสินค้าเต็มจออยู่ข้างใต้ตลอดช่วงนี้' : ''}`);
  const told = { fxFailed: [], editErrors: [] };   // what went wrong on the way: the Editor Note says it under "wrong"
  if (!job.items && !isEmpty(E)) {
    const r = applyEdits(plan, E, { lib, job });
    plan = r.plan;
    told.editErrors = r.errors;
    for (const d of r.done) console.log('  แก้: ' + d);
    for (const e of r.errors) console.warn('  ⚠ แก้ไม่ได้: ' + e);
  }
  // whole-frame scenes from pack: rendered by his engine (full render only), spliced in frame by frame
  let scenes = [];
  if (plan.fx?.length && !opt('still') && !has('sheet') && !has('timeline')) {
    // DK-108 Plus's own person cut-out becomes the matte the pack needs (seconds instead of minutes of IS-Net)
    const maskFrames = async (inDir, outDir) => {
      const page = await stage({ width: job.width, height: job.height, fps: plan.fps, duration: 1, items: [] });
      const files = (await readdir(inDir)).filter(f => f.endsWith('.jpg')).sort();
      for (const [k, f] of files.entries()) {
        const url = await page.evaluate(u => window.DK.maskAt(u), `/work/${join(inDir, f).slice(join(ROOT, 'work').length + 1)}`);
        await writeFile(join(outDir, `m${String(k + 1).padStart(5, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
      }
      await page.close();
    };
    try { scenes = await renderFx46(job, plan.fx, { ffmpeg: FFMPEG, work: join(ROOT, 'work'), chrome: CHROME, fps: plan.fps, matte: user.fx?.matte ?? 'fast', maskFrames }); }
    catch (e) { console.warn('⚠ ฉากพิเศษไม่ผ่าน ใช้ตัวหนังสือ DK-108 Plus แทนช่วงนั้น:', e.message.slice(0, 300)); told.fxFailed = plan.fx.map(f => ({ id: f.id, t0: f.t0 })); plan.fx = []; }
  }
  const urlFor = f => { for (const s of scenes) { const k = f - Math.round(s.t0 * plan.fps); if (k >= 0 && k < s.n) return `/work/${s.frames.slice(join(ROOT, 'work').length + 1)}/${s.files[k]}`; } return frameUrl(f); };
  plan.video = !!job.video; plan.cutout = !!job.cutout;
  for (const it of plan.items || []) for (const k of ['image', 'src']) if (it[k] && !/^https?:|^\//.test(it[k])) it[k] = '/plan/' + it[k];
  const name = job.items ? job.name : `${job.name}-s${seed}`;
  const work = join(ROOT, 'work', job.items ? safeName(name) : `${srcKey}-s${seed}`);
  await mkdir(work, { recursive: true });
  await writeFile(join(work, 'plan.json'), JSON.stringify(plan, null, 1));
  if (plan.style) await writeFile(join(work, 'timeline.json'), JSON.stringify(timelineOf(plan, lib), null, 1));
  if (has('timeline')) { console.log(join(work, 'timeline.json')); continue; }
  if (plan.style) {
    const st = plan.style;
    console.log(`\n▶ ${name} · โทน ${st.mood} · สี ${st.palette.join(' ')} · หัวเรื่อง ${st.title ?? '-'} · ซับ ${st.captions ?? '-'} · ป้ายชื่อ ${st.nameTag ?? '-'}${st.nameTags ? ` (${st.nameTags} คน)` : ''}`);
    console.log(`  คัท ${(st.cuts || []).join(' ') || '-'}${plan.punchIn ? ' + punch-in' : ''}`);
    console.log('  ' + st.heroes.map(h => `${h.t}s ${h.word} → ${h.look}${h.accent ? ' + ' + h.accent : ''}`).join(' · '));
  }
  const outDir = job.outDir ?? join(ROOT, 'out');
  await mkdir(outDir, { recursive: true });

  // stills / contact sheet
  const stills = opt('still') ? opt('still').split(',').map(Number) : has('sheet') ? sheetTimes(plan) : null;
  if (stills) {
    const page = await stage(plan, has('sheet') || has('half') ? 0.5 : 1);
    const files = [];
    for (const [k, t] of stills.entries()) {
      await page.evaluate((t, u) => window.DK.renderAt(t, u), t, frameUrl(Math.round(t * plan.fps)));
      if (has('sheet')) await page.evaluate(t => { let d = document.getElementById('lab'); if (!d) { d = document.createElement('div'); d.id = 'lab'; d.style.cssText = 'position:absolute;inset:auto;left:18px;top:18px;font:600 40px Kanit;color:#fff;background:rgba(0,0,0,.6);padding:4px 14px;border-radius:10px;z-index:9'; document.getElementById('stage').appendChild(d); } d.textContent = t; }, `${t.toFixed(1)}s${(plan.fx || []).filter(x => t >= x.t0 && t < x.t1).map(x => ' · 🎆 ' + x.id).join('')}`);
      const f = has('sheet') ? join(work, `sheet${String(k).padStart(2, '0')}.jpg`) : (opt('out') || join(outDir, `${name}-${t.toFixed(2)}s.jpg`));
      await page.screenshot({ path: f, type: 'jpeg', quality: 88 });
      files.push(f);
    }
    await page.close();
    if (has('sheet')) {
      const out = join(outDir, `${name}-sheet.jpg`), cols = Math.min(6, files.length), rows = Math.ceil(files.length / cols);
      const lab = stills.map((t, k) => `[${k}:v]null[v${k}]`).join(';');
      const pad = Array.from({ length: cols * rows - files.length }, (_, i) => `color=black:s=540x960:d=1[p${i}]`).join(';');
      const ins = [...files.map((_, k) => `[v${k}]`), ...Array.from({ length: cols * rows - files.length }, (_, i) => `[p${i}]`)].join('');
      const layout = Array.from({ length: cols * rows }, (_, i) => `${(i % cols) * 540}_${Math.floor(i / cols) * 960}`).join('|');
      run(FFMPEG, ['-v', 'error', '-y', ...files.flatMap(f => ['-i', f]), '-filter_complex', `${lab}${pad ? ';' + pad : ''};${ins}xstack=inputs=${cols * rows}:layout=${layout}[x];[x]scale=iw*2/3:-1[o]`, '-map', '[o]', '-frames:v', '1', out]);
      console.log(out);
    } else files.forEach(f => console.log(f));
    continue;
  }

  const fps = plan.fps, total = job.video ? srcFrames.length + Math.round((job.tail ?? 0) * fps) : Math.round(plan.duration * fps);
  const frames = join(work, 'frames');
  // a render that stopped half-way (Chrome gave up, the lid was closed) goes on from the frame it had reached: the frames of the
  // same plan drawn by the same engine are kept (24 ธ.ค. 2569: 1,050 of 1,236 frames were lost to one failed screenshot)
  const drawnBy = createHash('md5').update(JSON.stringify([plan, videoId, srcStamp, total, preview ? 'half' : 'full'])); for (const f of (await readdir(join(ROOT, 'engine'))).filter(f => /\.(js|html)$/.test(f)).sort()) drawnBy.update(await readFile(join(ROOT, 'engine', f)));
  const mark = join(frames, 'of.txt'), print = drawnBy.digest('hex'), goOn = !has('full') && existsSync(mark) && (await readFile(mark, 'utf8')) === print;
  if (!goOn) { await rm(frames, { recursive: true, force: true }); await mkdir(frames, { recursive: true }); await writeFile(mark, print); }
  if (goOn) console.log('  วาดต่อจากรอบที่ค้างไว้');
  const nW = Math.max(1, Number(opt('workers') ?? (totalmem() > 15e9 ? 3 : totalmem() > 9e9 ? 2 : 1))), started = Date.now();
  // draw frame ranges [[a, b)] (clip frames) into frames/o<frame>.jpg, split over parallel pages
  const draw = async (ranges, quality, scale) => {
    const all = ranges.reduce((n, [a, b]) => n + b - a, 0), per = Math.ceil(all / nW);
    const groups = Array.from({ length: nW }, () => []);
    let g = 0, room = per;
    for (let [a, b] of ranges) while (a < b) { const n = Math.min(b - a, room); groups[g].push([a, a + n]); a += n; room -= n; if (!room && g < nW - 1) { g++; room = per; } else if (!room) room = Infinity; }
    let count = 0;
    await Promise.all(groups.filter(x => x.length).map(async list => {
      let page = await stage(plan, scale), last = -9;
      const one = async f => {
        const file = join(frames, `o${String(f).padStart(5, '0')}.jpg`);
        // the person mask is smoothed over time: run a few frames before the range so the joins match
        if (plan.cutout && last !== f - 1) for (let k = Math.max(0, f - 6); k < f; k++) await page.evaluate((t, u) => window.DK.renderAt(t, u), k / fps, urlFor(k));
        await page.evaluate((t, u) => window.DK.renderAt(t, u), f / fps, urlFor(f));
        await writeFile(file + '.tmp', await page.screenshot({ type: 'jpeg', quality, optimizeForSpeed: true })); await rename(file + '.tmp', file);   // a file with this name is a whole picture
        last = f;
      };
      for (const [a, b] of list) for (let f = a; f < b; f++) {
        if (!(goOn && existsSync(join(frames, `o${String(f).padStart(5, '0')}.jpg`)))) {
          // a full machine makes Chrome fail now and then: a new Chrome, the same frame, twice at most
          for (let go = 0; ; go++) try { await one(f); break; } catch (e) {
            if (go >= 2) throw e;
            console.warn(`\n  ⚠ Chrome หยุดที่เฟรม ${f} เปิดใหม่แล้ววาดต่อ (${String(e.message).slice(0, 90)})`);
            await page.close().catch(() => {}); await new Promise(r => setTimeout(r, 3000)); page = await stage(plan, scale); last = -9;
          }
        }
        if (++count % 30 === 0) process.stdout.write(`\r  เฟรม ${count}/${all}`);
      }
      await page.close();
    }));
    return all;
  };
  // sound: the clip's own (or DK-103's mix) + DK-108 Plus effects, for clip seconds [t0, t0 + len)
  const sound = (t0, len, aOut) => {
    const aSrc = job.audio || job.video || null;
    const fx = (plan.sfx || []).filter(([n, t]) => t >= t0 && t < t0 + len && findAsset('sfx', n + '.flac'));
    const a = ['-v', 'error', '-y'];
    if (aSrc) a.push('-ss', String((job.videoStart ?? 0) + t0), '-t', String(len), '-i', aSrc);   // the sound runs on the clip's own clock
    else a.push('-f', 'lavfi', '-t', String(len), '-i', 'anullsrc=r=48000:cl=stereo');
    for (const [n] of fx) a.push('-i', findAsset('sfx', n + '.flac'));
    const sc = scenes.filter(x => x.t0 >= t0 && x.t0 < t0 + len);
    for (const x of sc) { a.push('-i', x.audio); fx.push([null, x.t0, 0, true]); }
    const fl = fx.map(([, t, db], k) => `[${k + 1}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round((t - t0) * 1000)}|${Math.round((t - t0) * 1000)},volume=${db}dB[s${k}]`);
    const mixIn = `[0:a]aresample=48000,aformat=channel_layouts=stereo,apad[m]` + (fl.length ? ';' + fl.join(';') + ';[m]' + fx.map((_, k) => `[s${k}]`).join('') + `amix=inputs=${fx.length + 1}:normalize=0:duration=first[a]` : '');
    // apad + -t: the sound is exactly len long even past the end of the source (the end-card tail)
    a.push('-filter_complex', fx.length ? mixIn : mixIn.replace('[m]', '[a]'), '-map', '[a]', '-ar', '48000', '-t', String(len), aOut);
    run(FFMPEG, a);
  };
  const aOut = join(work, 'audio.wav');
  let out;

  if (preview || opt('from') != null || opt('to') != null) {
    // quick look or a hand-picked range: one pass, nothing kept
    const from = Math.round(Number(opt('from') ?? 0) * fps), to = Math.min(total, Math.round(Number(opt('to') ?? plan.duration) * fps));
    await draw([[from, to]], preview ? 85 : 93, preview ? 0.5 : 1);
    const secs = (Date.now() - started) / 1000;
    console.log(`\r  วาดครบ ${to - from} เฟรม ใน ${secs.toFixed(0)} วิ (${((to - from) / secs).toFixed(1)} เฟรม/วิ, ${nW} หน้าพร้อมกัน)`);
    sound(from / fps, (to - from) / fps, aOut);
    out = resolve(opt('out') || join(outDir, `${name}${preview ? '-preview' : ''}.mp4`));
    run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(fps), '-start_number', String(from), '-i', join(frames, 'o%05d.jpg'), '-i', aOut, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-shortest',
      '-c:v', 'libx264', '-crf', preview ? '23' : '19', '-preset', preview ? 'veryfast' : 'medium', '-vf', toHd, ...HD_ARGS, '-movflags', '+faststart', out]);
  } else {
    // the real render is kept as one small video file per second (work/<name>/seg). An edit changes the design in a few
    // places; only the seconds whose picture changed are drawn and encoded again, the others are reused as they are.
    const SEG = fps, segDir = join(work, 'seg'), mf = join(work, 'render.json');
    await mkdir(segDir, { recursive: true });
    // a new source (same path, other file) or another grade changes every frame: nothing of the last render is kept
    const stamp = JSON.stringify([videoId, srcStamp, job.videoStart ?? 0, total, fps, plan.width, plan.height, SEG, 'crf19', 'hd1', ...(FONT.use ? [FONT.family] : [])]);
    const prev = existsSync(mf) ? JSON.parse(await readFile(mf, 'utf8')) : null;
    const reuse = !has('full') && prev?.stamp === stamp;
    const sp = segPlan({ ...plan, duration: total / fps }, reuse ? prev.sigs : null, SEG);
    const fileOf = x => join(segDir, x.whole ? `${String(x.k).padStart(5, '0')}.h264` : `${String(x.k).padStart(5, '0')}-${x.from}-${x.to}.h264`);
    for (const x of sp.list) if (!existsSync(fileOf(x))) x.redo = true;
    const todo = sp.list.filter(x => x.redo);
    const ranges = [];
    for (const x of todo) { const l = ranges.at(-1); if (l && l[1] === x.from) l[1] = x.to; else ranges.push([x.from, x.to]); }
    if (todo.length) {
      const n = await draw(ranges, 93, 1);
      const secs = (Date.now() - started) / 1000;
      console.log(`\r  วาด ${n} เฟรม (${todo.length}/${sp.list.length} วินาทีของคลิป${reuse ? ' · ที่เหลือใช้ของรอบก่อน' : ''}) ใน ${secs.toFixed(0)} วิ (${(n / Math.max(0.1, secs)).toFixed(1)} เฟรม/วิ, ${nW} หน้าพร้อมกัน)`);
      for (const x of todo) run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(fps), '-start_number', String(x.from), '-i', join(frames, 'o%05d.jpg'), '-frames:v', String(x.to - x.from),
        '-vf', toHd, ...HD_ARGS, '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-bf', '0', '-g', String(SEG), '-keyint_min', String(SEG), '-sc_threshold', '0', '-x264-params', 'repeat-headers=1:open-gop=0', '-f', 'h264', fileOf(x)]);
    } else console.log('  ภาพไม่เปลี่ยน: ใช้ของรอบก่อนทั้งหมด (ผสมเสียงและประกอบไฟล์ใหม่)');
    const joined = join(work, 'video.h264'), { createWriteStream } = await import('node:fs');
    await new Promise((res, rej) => { const w = createWriteStream(joined); w.on('error', rej); w.on('finish', res); (async () => { for (const x of sp.list) w.write(await readFile(fileOf(x))); w.end(); })().catch(rej); });
    const [fa, fb] = sp.frames;
    sound(fa / fps, (fb - fa) / fps, aOut);
    const rev = isEmpty(E) ? 0 : (prev?.rev ?? 0) + 1;
    out = resolve(opt('out') || join(outDir, `${name}${rev ? `-e${rev}` : ''}.mp4`));
    // raw .h264 has no timestamps: with -shortest, ffmpeg 9 drops the whole audio track without an error (14 ธ.ค. 2569). Cut to the picture's length instead
    run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(fps), '-i', joined, '-i', aOut, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', ((fb - fa) / fps).toFixed(3), '-movflags', '+faststart', out]);
    { const p = spawnSync(FFPROBE_BIN, ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out], { encoding: 'utf8' }); if (!String(p.stdout).includes('audio')) { console.error('✗ ไฟล์ที่ออกไม่มีแทร็กเสียง: ' + out); process.exit(1); } }
    await rm(joined, { force: true });
    // a trimmed clip leaves the seconds outside it as they were: keep their old signatures
    const sigs = reuse && prev.sigs.length === sp.sigs.length && plan.trim ? prev.sigs.map((v, k) => (sp.list.some(x => x.k === k && x.whole) ? sp.sigs[k] : v)) : sp.sigs.map((v, k) => (sp.list.some(x => x.k === k && x.whole) ? v : null));
    await writeFile(mf, JSON.stringify({ v: 1, name, seed, stamp, seg: SEG, sigs, settings: user, edits: E ?? null, rev, out, at: new Date().toISOString(), redrawn: todo.length, of: sp.list.length }, null, 1));
    // a full render is one more lesson for the background looks in it (taken out later = it went wrong: ./dk108plus edit, ./dk108plus bg bad)
    if (plan.style?.bg) {
      try { noteUses(bgMemory, `${job.bridge ? basename(job.project) : 'job'}/${name}`, plan.style.bg.used); await saveMemory(bgMemory); }
      catch (e) { console.warn('  ⚠ จดผลแบบเล่นกับพื้นหลังไม่ได้:', e.message.slice(0, 160)); }
    }
    // The clip goes to the review room with an Editor Note (team rule, 3 Dec 2026): drafted here from this very render,
    // beside the file. The plan and the job as rendered are kept so `./dk108plus note` can draft it again (after rv risk, say).
    if (!String(EDITION).startsWith('xvisor') && plan.style) {
      try {
        const { heads, ...slim } = job;
        await writeFile(join(work, 'render.plan.json'), JSON.stringify(plan));
        await writeFile(join(work, 'render.job.json'), JSON.stringify({ ...slim, jobFile, told }));
        const d = await draftFor({ job, plan, lib, project: job.bridge ? job.project : null, renderedAt: Date.now(), render: told });
        if (d.note) {
          const w = await saveDraft(noteFileOf(out), d.note, { memo: join(work, 'note.draft.json') }), nf = w.file;
          if (w.kept) console.log(`  Editor Note: ${nf} มีคนแก้แล้ว ไม่เขียนทับ · คลิปเพิ่งเรนเดอร์ใหม่ ร่างใหม่อยู่ที่ ${w.draft} ให้คนตัดเทียบก่อนส่ง`);
          else console.log(`  Editor Note (ร่าง ${noteCount(d.note)} ข้อ): ${nf}`);
          console.log(`    อ่านร่างให้คนตัดดูก่อนส่งตรวจ: ./dk108plus note ${job.bridge ? `"${job.project}" ${job.name}` : `"${jobFile}"`}${d.info.missing.length ? ` · ยังขาด: ${d.info.missing.map(x => x.split(' (')[0].split(':')[0]).join(', ')}` : ''}`);
        }
      } catch (e) { console.warn('  ⚠ ร่าง Editor Note ไม่ได้:', e.message.slice(0, 300)); }
    }
  }
  await rm(frames, { recursive: true, force: true });
  console.log(`  ✓ ${out} (${((Date.now() - started) / 1000).toFixed(0)} วิ รวมเข้ารหัส)`);
  // footage ledger: which seconds of which source clip this piece used (final, whole-clip renders only)
  if (!preview && opt('from') == null && opt('to') == null && !job.noLedger) {
    try {
      if (job.bridge) await recordDk103({ project: job.project, ep: job.name, output: out, seed, mood: plan.style?.mood });
      else await recordJob({ job, jobFile, output: out, seed: job.items ? null : seed, mood: plan.style?.mood });
      await writeReports();
      console.log(`  คลังฟุต: ${join(ledgerHome(), 'ALL.md')}${process.env.DK09_LEDGER_DRY === '1' ? ' (โหมดทดสอบ: ไม่เขียนหน้าในโฟลเดอร์ฟุต)' : ' + _ฟุตที่ใช้แล้ว.md ในโฟลเดอร์ฟุต'}`);
    } catch (e) { console.warn('  ⚠ บันทึกคลังฟุตไม่ได้:', e.message); }
  }
}
await done(0);

// moments worth checking: the title, every big word just after it lands, a few in between
function sheetTimes(plan) {
  const ts = new Set([1.2]);
  for (const h of plan.style?.heroes || []) ts.add(+(h.t + 0.55).toFixed(2));
  for (const b of plan.backdrops || []) { ts.add(+(b.t0 + 0.12).toFixed(2)); ts.add(+((b.t0 + b.t1) / 2).toFixed(2)); if (b.scene) ts.add(+(b.t1 - 0.5).toFixed(2)); }   // an insert behind the person: half-way in, and held
  if (plan.loop) { ts.add(+(plan.loop.t0 + plan.loop.xf / 2).toFixed(2)); ts.add(+(plan.duration - 0.04).toFixed(2)); }     // the loop ending: half-way, and the last frame
  const list = [...ts].filter(t => t < plan.duration).sort((a, b) => a - b);
  while (list.length > 12) list.splice(Math.floor(list.length / 2), 1);
  return list;
}

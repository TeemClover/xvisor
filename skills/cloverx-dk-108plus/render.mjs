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
//   --edits <file.json | 'dk09-edit {...}' | '{...}'>   small changes to this seed's design (docs/edit.md): only the seconds
//                                            that changed are drawn again, the rest comes from the last render · --full redraws all
// A full render also drafts the clip's Editor Note for the review room: <output>.note.json (docs/note.md, ./dk108plus note)
import { gradeFilter } from './lib/grade.mjs';
import { findChrome } from './lib/chrome.mjs';
import { createServer } from 'node:http';
import { readFile, mkdir, rm, writeFile, readdir } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { totalmem } from 'node:os';
import { design, loadLibrary, rng } from './lib/stylist.mjs';
import { merge, parseLine, parseSets, resolve as resolveSettings } from './lib/settings.mjs';
import { fromDk103 } from './lib/dk103.mjs';
import { findFx46, renderFx46 } from './lib/fx46.mjs';
import { recordDk103, recordJob, writeReports, ledgerHome } from './lib/ledger.mjs';
import { ROUTES, findAsset, sharedRoot } from './lib/assets.mjs';
import { applyEdits, parseEditLine, isEmpty, segPlan, timelineOf } from './lib/edits.mjs';
import { draftFor, noteFileOf, saveDraft } from './lib/notefiles.mjs';
import { gradeBg, bgReport, learnedLimits, whyText } from './lib/bgcheck.mjs';
import { loadMemory, saveMemory, noteUses } from './lib/bgmemory.mjs';
import { noteCount } from './lib/note.mjs';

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

// settings: job.settings ← --settings (file or "dk108plus {...}") ← --set
let user = job.settings || {};
const sArg = opt('settings');
if (sArg) user = merge(user, existsSync(sArg) ? (parseLine(await readFile(sArg, 'utf8')) ?? JSON.parse(await readFile(sArg, 'utf8'))) : parseLine(sArg) ?? JSON.parse(sArg));
user = merge(user, parseSets(opts('set')));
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
const srcKey = job.name.replace(/[^\w.-]+/g, '_');
const frameDir = join(ROOT, 'work', srcKey, 'src');
// the source video's identity: its path alone is not enough. DK-103 makes build/<EP>/base_dk09.mov again under the same
// name (15 Dec 2026, K02: the base was fixed but the old dark frames came out again), so size and time go in every cache key
const videoId = job.video ? (() => { try { const st = statSync(job.video); return [job.video, st.size, Math.round(st.mtimeMs)]; } catch { return [job.video]; } })() : null;
const grade = job.video ? gradeFilter(user.grade) : null;   // picture adjustments (settings.grade) go into the frames themselves
let srcStamp = null;
let srcFrames = [];
if (job.video) {
  await mkdir(frameDir, { recursive: true });
  const stamp = srcStamp = JSON.stringify([videoId, job.videoStart ?? 0, srcDur, job.fps, job.width, job.height, grade]);
  const stampFile = join(frameDir, 'stamp.json');
  if (!(existsSync(stampFile) && (await readFile(stampFile, 'utf8')) === stamp)) {
    await rm(frameDir, { recursive: true, force: true }); await mkdir(frameDir, { recursive: true });
    const t = Date.now();
    run(FFMPEG, ['-v', 'error', ...(job.videoStart ? ['-ss', String(job.videoStart)] : []), '-t', String(srcDur), '-i', job.video,
      '-vf', `fps=${job.fps},scale=${job.width}:${job.height}:force_original_aspect_ratio=increase,crop=${job.width}:${job.height}${grade ? ',' + grade : ''}`, '-q:v', '2', join(frameDir, 'f%05d.jpg')]);
    await writeFile(stampFile, stamp);
    console.log(`แยกเฟรมจากคลิป ${((Date.now() - t) / 1000).toFixed(0)} วิ`);
  }
  srcFrames = (await readdir(frameDir)).filter(f => f.endsWith('.jpg')).sort();
}
const frameUrl = f => (job.video ? `/work/${srcKey}/src/${srcFrames[Math.min(srcFrames.length - 1, f)]}` : null);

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
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: CHROME_ARGS, protocolTimeout: 0 });
  browsers.push(browser);
  const page = await browser.newPage();
  page.close = () => browser.close();
  await page.setViewport({ width: plan.width, height: plan.height, deviceScaleFactor: scale });
  page.on('pageerror', e => console.error('page:', e.message));
  await page.goto(base + '/engine/page.html', { waitUntil: 'load' });
  await page.evaluate(p => window.DK.load(p), plan);
  return page;
}
const done = async code => { await Promise.all(browsers.map(b => b.close().catch(() => {}))); server.close(); process.exit(code); };

// ---------- 4. where is the head? (once per clip, cached) ----------
if (job.video && job.cutout && !job.heads && !job.items) {
  const hf = join(ROOT, 'work', srcKey, 'heads.json');
  const stamp = JSON.stringify([videoId, job.duration, job.cuts, 'hold1']);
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
  const work = join(ROOT, 'work', name.replace(/[^\w.-]+/g, '_'));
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
  await rm(frames, { recursive: true, force: true }); await mkdir(frames, { recursive: true });
  const nW = Math.max(1, Number(opt('workers') ?? (totalmem() > 15e9 ? 3 : totalmem() > 9e9 ? 2 : 1))), started = Date.now();
  // draw frame ranges [[a, b)] (clip frames) into frames/o<frame>.jpg, split over parallel pages
  const draw = async (ranges, quality, scale) => {
    const all = ranges.reduce((n, [a, b]) => n + b - a, 0), per = Math.ceil(all / nW);
    const groups = Array.from({ length: nW }, () => []);
    let g = 0, room = per;
    for (let [a, b] of ranges) while (a < b) { const n = Math.min(b - a, room); groups[g].push([a, a + n]); a += n; room -= n; if (!room && g < nW - 1) { g++; room = per; } else if (!room) room = Infinity; }
    let count = 0;
    await Promise.all(groups.filter(x => x.length).map(async list => {
      const page = await stage(plan, scale);
      let last = -9;
      for (const [a, b] of list) {
        // the person mask is smoothed over time: run a few frames before the range so the joins match
        if (plan.cutout && last !== a - 1) for (let f = Math.max(0, a - 6); f < a; f++) await page.evaluate((t, u) => window.DK.renderAt(t, u), f / fps, urlFor(f));
        for (let f = a; f < b; f++) {
          await page.evaluate((t, u) => window.DK.renderAt(t, u), f / fps, urlFor(f));
          await page.screenshot({ path: join(frames, `o${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality, optimizeForSpeed: true });
          if (++count % 30 === 0) process.stdout.write(`\r  เฟรม ${count}/${all}`);
        }
        last = b - 1;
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
      '-c:v', 'libx264', '-crf', preview ? '23' : '19', '-preset', preview ? 'veryfast' : 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  } else {
    // the real render is kept as one small video file per second (work/<name>/seg). An edit changes the design in a few
    // places; only the seconds whose picture changed are drawn and encoded again, the others are reused as they are.
    const SEG = fps, segDir = join(work, 'seg'), mf = join(work, 'render.json');
    await mkdir(segDir, { recursive: true });
    // a new source (same path, other file) or another grade changes every frame: nothing of the last render is kept
    const stamp = JSON.stringify([videoId, srcStamp, job.videoStart ?? 0, total, fps, plan.width, plan.height, SEG, 'crf19']);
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
        '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-g', String(SEG), '-keyint_min', String(SEG), '-sc_threshold', '0', '-x264-params', 'repeat-headers=1:open-gop=0', '-f', 'h264', fileOf(x)]);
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
  const list = [...ts].filter(t => t < plan.duration).sort((a, b) => a - b);
  while (list.length > 12) list.splice(Math.floor(list.length / 2), 1);
  return list;
}

#!/usr/bin/env node
// Check a finished clip before it is sent to review (logic: lib/check.mjs, guide: docs/check.md)
//   ./dk108plus check <project> <EP>     the newest full render of that episode
//   ./dk108plus check <job.json>         a clip made from a job file
//   ./dk108plus check --file <clip.mp4>  a clip DK-108 Plus rendered on this machine (its plan is looked up), or any other clip:
//                                   then only picture and sound are checked, nothing is known about its text
//   --file <clip.mp4>   with a project: check this file instead (the same clip with a new mix, exported again …). Its plan is
//                       that of the render that wrote it, else of the seed in its name, else the newest one (then it says so)
//   --seed N            the render of that seed instead of the newest
//   --out <folder>      where the result and the picture go (default: beside the clip)
//   --json              print the result itself instead of the readable list
// Writes <clip>.check.json and <clip>-check.jpg. Exit code: 0 = nothing that must be fixed · 1 = something must be fixed ·
// 2 = could not check. Needs ffmpeg and ffprobe, no Chrome. It only reads: the clip and the work folder stay as they are.
import { readFile, writeFile, readdir, stat, mkdir, realpath } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join, resolve, dirname, basename, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLibrary } from '../lib/stylist.mjs';
import { edlRun, riskFor } from '../lib/notefiles.mjs';
import { findKit, jobOf } from '../lib/dk103.mjs';
import { direct } from '../lib/direct.mjs';
import { parseSets } from '../lib/settings.mjs';
import { renderOf, safeName } from '../lib/workdir.mjs';
import { AVOID_FILE, readAvoid, onScreen, avoidHits, avoidSay, avoidFix } from '../lib/avoid.mjs';
import { Meter, pickRender, cutSince, parseMeasure, levels, soundOf, viewOf, stampOf, playsFor, shotsOf, writtenIn, withWritten, realRisk, checkClip, reportText, pickFrames, sheetOf, mss } from '../lib/check.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), WORK = join(ROOT, 'work');
const FFPROBE = process.env.FFPROBE || (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe');
const FFMPEG = process.env.FFMPEG || (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const args = process.argv.slice(2), TAKES = ['--file', '--seed', '--out'];
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const has = k => args.includes('--' + k);
let [target, epArg] = args.filter((a, i) => !a.startsWith('--') && !TAKES.includes(args[i - 1])), given = opt('file');
if (target && !given && /\.(mp4|mov|m4v|webm)$/i.test(target)) { given = target; target = null; }   // ./dk108plus check clip.mp4 = --file clip.mp4
const stop = msg => { console.error(msg); process.exit(2); };
const USE = 'ใช้: ./dk108plus check <โปรเจกต์ DK-103> <ตอน> [--seed N] [--file คลิป.mp4]  หรือ  ./dk108plus check <job.json>  หรือ  ./dk108plus check --file <คลิป.mp4>';
const json = async f => JSON.parse(await readFile(f, 'utf8')), soft = f => json(f).catch(() => null);   // soft: a file that was cut short (a full disk, a render that was stopped) is as good as not there
const quoted = o => `'${JSON.stringify(o).replaceAll("'", "'\\''")}'`;   // JSON as one word of a command line
// the settings a render was made with: a command that draws it again has to carry them, or the clip comes back different
const keep = (man, but = []) => { const s = Object.fromEntries(Object.entries(man?.settings ?? {}).filter(([k]) => !but.includes(k))); return Object.keys(s).length ? ` --settings ${quoted(s)}` : ''; };

// ---------- which render ----------
// every full render DK-108 Plus remembers: work/<clip>-s<seed>/render.json (+ the plan and the job as rendered)
const torn = [], older = [], notes = [];
async function renders() {
  const out = [];
  for (const d of existsSync(WORK) ? await readdir(WORK) : []) {
    const of = renderOf(d), dir = join(WORK, d), mf = join(dir, 'render.json'), jf = join(dir, 'render.job.json');
    if (!of || !existsSync(mf)) continue;
    const man = await soft(mf), job = existsSync(jf) ? await soft(jf) : null;
    if (!man || (!job && existsSync(jf))) { torn.push({ ...of, dir: d }); continue; }   // one broken folder must not stop the check of every other clip
    if (man.out) man.out = resolve(man.out);
    out.push({ ...of, dir, man, job, there: !!man.out && existsSync(man.out) });
  }
  return out.sort((a, b) => String(b.man.at).localeCompare(String(a.man.at)));   // newest first
}
if (!target && !given) stop(USE);
if (given != null && !existsSync(given)) stop(`ไม่พบไฟล์ ${given}`);
const all = await renders();
if (target && !existsSync(target)) {   // a mistyped folder, or only the name of the clip: when it was rendered here, its file can be checked all the same
  const names = [epArg, basename(target, '.json')].filter(Boolean).map(safeName), known = all.filter(r => r.there && names.includes(r.name)).slice(0, 3);
  stop([`ไม่พบ ${target}`, ...known.map((r, i) => `${i ? '' : 'คลิปชื่อนี้มีไฟล์ที่เรนเดอร์ไว้ ตรวจได้เลย:\n'}  ./dk108plus check --file "${r.man.out}"`), USE].join('\n'));
}
const isFile = target ? (await stat(target)).isFile() : false;
if (target && !isFile && !epArg) stop(`ใส่ชื่อตอนด้วย\n${USE}`);
let project = null, jobFile = null, name = null;
if (isFile) {
  jobFile = resolve(target);
  const job = await soft(jobFile) ?? stop(`อ่าน ${basename(jobFile)} ไม่ได้ (ต้องเป็น job.json ถ้าจะตรวจไฟล์วิดีโอ ใช้ --file)`);
  name = job.name ?? basename(jobFile, '.json');
} else if (target) { project = resolve(target); name = epArg; }
const { mine, render, how } = pickRender(all, { file: given ? resolve(given) : null, project, jobFile, name: name && safeName(name), seed: opt('seed') == null ? null : Number(opt('seed')) }), clip = resolve(given ?? render?.man.out ?? '');
if (!target && render) {   // only a file: the job it was made from is still in the work folder
  const j = render.job, at = clip.indexOf(`${sep}exports${sep}`);
  name = j?.name ?? render.name; project = j ? j.project ?? null : at > 0 && existsSync(join(clip.slice(0, at), 'build')) ? clip.slice(0, at) : null;
  if (!project && j?.jobFile && existsSync(j.jobFile)) jobFile = j.jobFile;
}
const lame = torn.filter(t => !name || t.name === safeName(name)), sick = lame.length ? `อ่านข้อมูลเรนเดอร์ใน ${lame.map(t => `work/${t.dir}`).join(' ')} ไม่ได้ (ไฟล์เสีย) จึงข้ามไป` : null;
if (sick) notes.push(sick);
if (render && how !== 'wrote') notes.push(`ไม่พบว่าไฟล์นี้เรนเดอร์จากแผนไหน จึงเทียบกับแผนของ seed ${render.seed}${how === 'newest' ? ' (ล่าสุด)' : ' ตามชื่อไฟล์'} ถ้าไม่ใช่ ใส่ --seed <เลข>`);
if (!render && !given) stop(`ยังไม่มีคลิปเรนเดอร์เต็มของตอน ${name}${opt('seed') != null ? ` seed ${opt('seed')}` : ''} บนเครื่องนี้${mine.length ? ' (เคยเรนเดอร์แล้วแต่ไฟล์ถูกลบ)' : ''}${sick ? `\n${sick}` : ''}\nทำก่อนด้วย: ./dk108plus make ${isFile ? `"${target}"` : `"${target}" ${epArg}`} --seed ${mine[0]?.seed ?? opt('seed') ?? '<เลข>'}${keep(mine[0]?.man)}\nหรือตรวจไฟล์ที่มีอยู่: ./dk108plus check --file <คลิป.mp4>`);

// ---------- what the clip was made from ----------
let plan = null, job = render?.job ?? null, timeline = null, heads = null, asked = null;
const tlf = project ? join(project, 'build', job?.name ?? name, 'timeline.json') : null;
if (render) {
  const kept = join(render.dir, 'render.plan.json'), last = join(render.dir, 'plan.json'), at = Date.parse(render.man.at);
  // renders of before 8 ธ.ค. 2569 kept no plan of their own: plan.json is theirs only when nothing wrote over it later
  if (existsSync(kept)) plan = await soft(kept); else if (existsSync(last) && (await stat(last)).mtimeMs <= at + 2000) plan = await soft(last);
  if (plan && !plan.duration) plan = null;
  if (plan && !job) job = { name, lines: plan.items?.find(it => it.type === 'caption')?.lines ?? [] };   // no job kept (the X-VISOR edition): the words are in the captions, the cuts in the plan
  if (!plan) notes.push(`${existsSync(kept) ? 'แผนตัวหนังสือของคลิปนี้อ่านไม่ได้ (ไฟล์เสีย)' : 'คลิปนี้เรนเดอร์ด้วยรุ่นก่อน ไม่ได้เก็บแผนตัวหนังสือไว้'} ตรวจได้แค่ภาพกับเสียง`);
  const redraw = `เรนเดอร์ใหม่: ./dk108plus make "${project}" ${name} --seed ${render.seed}${keep(render.man)} แล้วตรวจอีกครั้ง`;
  if (tlf && existsSync(tlf)) {
    const tl = await soft(tlf), when = f => stat(join(dirname(tlf), f)).then(s => s.mtimeMs, () => 0), read = () => { try { return jobOf(tl, job.name, project); } catch { return null; } };
    const since = cutSince({ job: job ?? {}, now: tl && render.job ? read() : null, at, listed: await when('timeline.json'), base: await when('base.mov'), mix: await when('mix.wav') });
    if (since) older.push({ say: since.say, fix: `${since.cut ? `ตัดภาพใหม่ก่อน: rv make ${job.name} แล้ว` : ''}${redraw}` });
    timeline = !since?.moved ? tl : tl && job?.dk103?.end ? { end: tl.end } : null;   // another cut by now: only what has no time in it still goes for this file, the small print on the end card
  }
  // the direction sheet (docs/direct.md): changed since, or not the one this file was made with → what it says is not in this file.
  // The same one → every picture it asks for has to be there: a file that was gone is only named in the render's own log
  const sf = project ? join(project, 'dk09', `${job?.name ?? name}.json`) : null;
  if (sf && plan && existsSync(sf)) {
    const D = await json(sf).then(s => direct(s, job.lines, plan.duration)).catch(() => null), of = x => JSON.stringify([...['headlines', 'chapters', 'labels', 'spots', 'days'].map(k => x?.[k] ?? []), x?.warning ?? null]);
    if (!D || (render.job && of(D) !== of(job)) || (await stat(sf)).mtimeMs > at + 1000) older.push({ say: `ใบกำกับ dk09/${basename(sf)} ไม่ตรงกับไฟล์นี้ (แก้หลังเรนเดอร์ หรือเรนเดอร์ด้วยใบอื่น)`, fix: redraw });
    else asked = D.behind;
  }
  // the heads that were measured on this very video (a new cut under the same name measures again)
  const hf = join(WORK, render.key, 'heads.json');
  if (existsSync(hf)) { const h = await soft(hf) ?? {}, id = s => { try { return JSON.stringify(JSON.parse(s)[0]); } catch { return null; } }; if (id(h.stamp) && id(h.stamp) === id(render.man.stamp)) heads = h.heads; }
}

// ---------- measuring: one ffmpeg at a time ----------
const probe = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,avg_frame_rate,duration,color_range,color_space', '-of', 'json', clip], { encoding: 'utf8' });
if (probe.status !== 0) stop(`เปิดไฟล์ ${basename(clip)} ไม่ได้: ${(probe.stderr || probe.error?.message || '').trim().split('\n').pop()}`);
const info = JSON.parse(probe.stdout), vs = info.streams?.find(s => s.codec_type === 'video'), as = info.streams?.find(s => s.codec_type === 'audio');
if (!vs) stop(`${basename(clip)} ไม่มีภาพ`);
const [fa, fb] = String(vs.avg_frame_rate).split('/').map(Number), fps = fa / (fb || 1) || 30, duration = Number(vs.duration ?? info.format?.duration);

// On a Mac the video chip decodes: the same pixels for an eighth of the processor time (other renders often run beside this)
const HW = process.platform === 'darwin' ? ['-hwaccel', 'videotoolbox'] : [];
// the picture: black and frozen parts by ffmpeg, small grey frames for our own meter (only the last few are kept)
async function picture() {
  const w = 96, h = 170, size = w * h, meter = new Meter(w, h, fps), rate = String(Math.round(fps * 1000) / 1000);
  const p = spawn(FFMPEG, ['-hide_banner', '-nostats', ...HW, '-i', clip, '-an', '-filter_complex',
    `[0:v:0]scale=270:480:flags=area,split=2[a][b];[b]blackdetect=d=0.08:pix_th=0.10:pic_th=0.99,freezedetect=n=0.0008:d=1,nullsink;[a]scale=${w}:${h}:flags=area,format=gray[g]`,
    '-map', '[g]', '-fps_mode', 'cfr', '-r', rate, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '', rest = Buffer.alloc(0);
  p.stderr.on('data', d => { err += d; });
  p.stdout.on('data', d => { const b = rest.length ? Buffer.concat([rest, d]) : d; let i = 0; for (; i + size <= b.length; i += size) meter.push(b.subarray(i, i + size)); rest = b.subarray(i); });
  const code = await new Promise((done, bad) => { p.on('close', done); p.on('error', bad); }).catch(e => stop(`เรียก ffmpeg ไม่ได้: ${e.message}`));
  if (code !== 0) stop(`อ่านภาพของ ${basename(clip)} ไม่ได้: ${err.trim().split('\n').slice(-2).join(' ')}`);
  return { pic: meter.done(), ...parseMeasure(err, duration) };
}
// the sound: loudness by ffmpeg's ebur128, and one channel at 16 kHz for our own levels
function sound() {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', clip, '-vn', '-filter_complex', '[0:a:0]asplit=2[a][b];[a]ebur128=peak=true:framelog=quiet,anullsink;[b]aresample=16000[s]', '-map', '[s]', '-ac', '1', '-f', 's16le', 'pipe:1'], { maxBuffer: 1 << 29 });
  if (r.status !== 0) stop(`อ่านเสียงของ ${basename(clip)} ไม่ได้: ${String(r.stderr).trim().split('\n').slice(-2).join(' ')}`);
  const m = parseMeasure(String(r.stderr)), b = r.stdout;
  return { lufs: m.lufs, peak: m.peak, db: levels(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))), 16000) };
}
const said = (...a) => { if (!has('json')) console.log(...a); };
const { pic, black, freeze } = await picture();
const ear = as ? sound() : null;
const picked = render?.man.settings?.brand, view = viewOf({ plan, job, timeline, heads, duration, asked, chosen: picked && picked !== 'auto' ? picked : null });
if (view?.film && !view.faces) notes.push('ยังไม่ได้ตรวจว่ามีอะไรทับหน้าคน เพราะไม่มีตำแหน่งหน้าของคลิปนี้: ดูภาพที่เวลาเป็นสีเขียวในภาพรวมเอง หรือเรนเดอร์ใหม่ด้วยรุ่นล่าสุดแล้วตรวจอีกครั้ง');
// which file every insert really is (a copy in the project often has another name), and which seconds of it are used:
// DK-108 Plus notes them beside the frames it took (stamp.json), DK-103 only in its edl.py
const lib = await loadLibrary(join(ROOT, 'library'));
const broll = existsSync(join(ROOT, 'library', 'broll.json')) ? await json(join(ROOT, 'library', 'broll.json')) : null;
for (const c of view?.covers ?? []) {
  const note = c.src ? join(ROOT, c.src, 'stamp.json') : null;
  if (note && existsSync(note)) Object.assign(c, stampOf(await soft(note)));
  for (const x of c.parts ?? [c]) {
    if (!x.path && x.file && project) x.path = resolve(project, x.file);
    if (x.path && existsSync(x.path)) { x.path = await realpath(x.path); x.bytes = (await stat(x.path)).size; }
  }
}
await secondsOf((view?.covers ?? []).filter(c => c.from === 'insert' && c.ss == null && !c.parts && shotsOf(c, broll)?.marks.length));   // (parts: DK-103 pairs are always still pictures)
// the seconds nobody may see (<project>/avoid.json), against what this very file plays: an insert by the note beside its frames (the kept
// job has lost its start second), the talk only while DK-103's list is still the one this file was cut from
const never = [];
if (project && view && existsSync(join(project, AVOID_FILE))) {
  const { list, problems } = readAvoid(await soft(join(project, AVOID_FILE)) ?? {}), pieces = timeline?.pieces?.map(p => ({ ...p, o0: p.o0 - view.off, o1: p.o1 - view.off }));
  never.push(...avoidHits(list, onScreen({ pieces, covers: playsFor(view.covers, view.dur) })).map(h => ({ t: h.t, t1: h.t1, say: avoidSay(h), fix: avoidFix(h) })));
  notes.push(...problems, ...(!pieces && list.some(x => x.file === 'tape') ? [`ช่วงห้ามโชว์ของเทปยังไม่ได้เทียบ เพราะรายการตัดตอนนี้ไม่ใช่ของไฟล์นี้`] : []));
}
// Which seconds of its file an insert of DK-103 plays: read (with Python, about a second) only when the file has seconds nobody may
// use, and only while edl.py is still the one this cut was made from. Otherwise it stays "not known", and the check says so
async function secondsOf(ask) {
  const edl = project ? join(project, 'edl.py') : null;
  if (!ask.length || !timeline?.inserts || !edl || !existsSync(edl) || (await stat(edl)).mtimeMs > (await stat(tlf)).mtimeMs + 1000) return;
  const { sourced } = await import('../lib/broll.mjs').catch(() => ({}));
  const pieces = sourced && edlRun(project, `import sys, json
sys.path[:0] = [sys.argv[1], sys.argv[2]]
import edl
K = ("file", "at", "after", "dur", "ss", "rate", "zoom", "fx", "fy", "to", "ease", "fit")
print(json.dumps({c["name"]: [[{k: i[k] for k in K if k in i} for i in p.get("ins", ())] for p in c["pieces"]] for c in edl.CLIPS}, ensure_ascii=False, default=str))`)?.[job?.name ?? name];
  if (!pieces) return;
  // a DK-103 from before framing and speed leaves them out without a word: then the whole picture is on screen
  const src = await readFile(join(findKit() ?? '', 'lib', 'build.py'), 'utf8').catch(() => ''), camera = ['zoom', 'rate'].every(k => new RegExp(`spec\\.get\\(\\s*["']${k}["']`).test(src));
  const own = sourced(timeline, pieces, { camera });
  for (const c of ask) { const x = own.find(o => o.file === c.file && Math.abs(o.t0 - view.off - c.t0) < 0.02); if (x?.ss != null) Object.assign(c, { ss: x.ss, rate: x.rate, view: x.view }); }
}
const file = { width: vs.width, height: vs.height, fps, duration, audio: !!as, color: { range: vs.color_range ?? null, space: vs.color_space ?? null }, lufs: ear?.lufs ?? null, peak: ear?.peak ?? null, black, freeze };
const snd = ear ? soundOf(ear.db, view?.lines ?? [], view?.end ? view.body : Infinity) : null;

// ---------- what is written and said ----------
let risk = null;
if (job?.lines?.length) {
  const rk = await riskFor({ project, ep: job.name ?? name, job, renderedAt: Date.parse(render.man.at) });
  risk = realRisk(rk.risk, job.lines);
  if (!risk) notes.push('ยังไม่ได้ตรวจคำเสี่ยง (ไม่พบ kit ของ DK-103 บนเครื่องนี้)');
  // what a person wrote on the picture is not in the captions: the same rules, each text on its own (an empty line and ten
  // made-up seconds keep two of them apart)
  const wrote = writtenIn(plan);
  if (risk && wrote.length) {
    const lines = wrote.flatMap((w, i) => [{ t0: i * 10, t1: i * 10 + 5, text: w.text }, { t0: i * 10 + 5, t1: i * 10 + 6, text: '' }]);
    const more = realRisk((await riskFor({ project: null, ep: name, job: { lines } })).risk, lines) ?? [];
    risk = withWritten(risk, more, wrote);
  }
}

const res = checkClip({ view, file, pic, snd, kw: lib.keywords, looks: lib.looks, risk, broll, older, never });

// ---------- the picture of the moments that matter ----------
const outDir = resolve(opt('out') ?? dirname(clip)), stem = join(outDir, basename(clip).replace(/\.(mp4|mov|webm|m4v)$/i, ''));
await mkdir(outDir, { recursive: true });
const size = [270, 480], grab = t => spawnSync(FFMPEG, ['-v', 'error', ...HW, '-ss', t.toFixed(3), '-i', clip, '-frames:v', '1', '-vf', `scale=${size.join(':')}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { maxBuffer: 1 << 24 }).stdout;
const frames = pickFrames(view, res, duration).map(f => { let rgb = grab(f.t); if (!(rgb?.length >= size[0] * size[1] * 3)) rgb = grab(Math.max(0, f.t - 0.12)); return { ...f, rgb }; });
const sheet = sheetOf(frames, { w: size[0], h: size[1] }), jpg = `${stem}-check.jpg`;
const wrote = spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${sheet.width}x${sheet.height}`, '-i', 'pipe:0', '-frames:v', '1', '-q:v', '3', jpg], { input: sheet.rgb, maxBuffer: 1 << 20 }).status === 0;
if (!wrote) notes.push('ทำภาพรวมไม่ได้ (ffmpeg เขียน JPG ไม่สำเร็จ)');

// ---------- advice that can be pasted ----------
// lib/check.mjs speaks of <โปรเจกต์> <ตอน> and <เลข>: this clip's own go in, with the settings it was rendered with
const which = project ? `"${project}" ${name}` : jobFile ? `"${jobFile}"` : '<job.json>', seed = render?.seed ?? '<เลข>', before = render?.man.edits;
const remake = (more = {}) => `./dk108plus make ${which} --seed ${seed}${keep(render?.man)}${before || more.drop ? ` --edits ${quoted({ ...before, ...more, v: 1 })}` : ''}`;
// a job file has no ./dk108plus edit: there a change is the same make again, with the earlier changes and the new one
const EDIT = './dk108plus edit <โปรเจกต์> <ตอน> --seed <เลข>';
const asJob = s => s
  .replace(new RegExp(`${EDIT.replace('.', '\\.')} --drop ([\\w,]+)( · หรือเปลี่ยนแบบ: [^ ]+ [^ ]+)?`, 'g'), (_, ids) => (jobFile ? remake({ drop: [...(before?.drop ?? []), ...ids.split(',')] }) : `ชิ้น ${ids}`))
  .replaceAll(EDIT, remake()).replace(/\.\/dk09 broll (for|check) <โปรเจกต์> <ตอน>/g, './dk108plus broll find <คำ>')
  .replace('(subs ใน edl.py ของ DK-103)', '(lines ใน job.json)').replace('ใส่ z=1.5 ขึ้นไปให้บางช็อตใน edl.py ของ DK-103', 'ให้บางช็อตในไฟล์ที่ตัดมาแคบลงจนหัวใหญ่ขึ้น 1.5 เท่า');
for (const r of res.results) if (r.fix) r.fix = (project ? r.fix : asJob(r.fix))
  .replaceAll('./dk108plus sheet <โปรเจกต์> <ตอน> --seed <เลข>', `./dk108plus sheet ${which} --seed ${seed}${keep(render?.man, ['mood'])}`)   // the look is chosen again there, the rest stays
  .replaceAll('<โปรเจกต์> <ตอน>', which).replaceAll('<เลข>', seed)
  .replaceAll('<คลิป>', `"${clip}"`).replaceAll('<ไฟล์ใหม่>', `"${clip.replace(/(\.\w+)$/, '-loud$1')}"`);
// everything that is only a setting of the captions or the edges, as one command that keeps the rest of this render as it was
const sets = [...new Set(res.results.filter(r => r.level !== 'ok').flatMap(r => r.fix?.match(/(?<=--set )(captions|safe)\.\S+/g) ?? []))];
const again = !render || !sets.length || !(project || jobFile) ? null : project ? `./dk108plus edit ${which} --seed ${seed} --edits ${quoted({ set: parseSets(sets) })}` : `${remake()} ${sets.map(x => `--set ${x}`).join(' ')}`;

const full = { v: 1, clip: basename(clip), name: job?.name ?? name, seed: render?.seed ?? null, at: new Date().toISOString(), ...res, notes, ...(again ? { command: again } : {}), moments: frames.map(({ t, why }) => ({ t, why })) };
await writeFile(`${stem}.check.json`, JSON.stringify(full, null, 1) + '\n');

if (has('json')) console.log(JSON.stringify(full, null, 1));
else {
  said(reportText(res, { head: ['ตรวจ ' + (job?.name ?? name ?? basename(clip)), render && `seed ${render.seed}`, (job?.name ?? name) && basename(clip), mss(duration)].filter(Boolean).join(' · ') }));
  if (again) said(`\nแก้เรื่องซับและขอบจอในครั้งเดียว (วาดใหม่ทั้งคลิป แบบเดิม): ${again}`);
  for (const n of notes) said(`\n⚠ ${n}`);
  const first = why => frames.find(f => f.why === why), key = ['แถวแรก 0–3 วิ', first('big') && `เขียว = ครึ่งวิหลัง${['คำใหญ่', view?.labels.length && 'คำชี้', view?.lights.length && 'ไฟส่อง'].filter(Boolean).join(' ')}ขึ้น`, first('still') && `ส้ม = กลางช่วงที่ภาพนิ่งนานสุด (${mss(first('still').t)})`, 'ฟ้า = เฟรมสุดท้าย'];
  if (wrote) said(`\nภาพ: ${jpg}\n  ${key.filter(Boolean).join(' · ')}`);
  said(`ผลเต็ม: ${stem}.check.json`);
}
process.exit(res.bad ? 1 : 0);

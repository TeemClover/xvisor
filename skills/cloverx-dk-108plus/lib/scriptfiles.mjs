// The script draft for the review room: the files it is read from, and the file it goes to (the logic is lib/script.mjs).
//   <project>/edl.py                      the cut list: clips, their pieces of the tape and the checked subtitle lines
//                                         (read with Python the way DK-103 runs it: uv first)
//   <project>/work/transcript/a16.json    the tape's transcript with a time on every syllable (DK-103 `rv prep`)
//   <project>/project.json, parts.json, sync.json, tools/cutaways.py, cutaways.json
//                                         which camera file a tape time is in, and the second camera's cut-ins
//   footage ledger + library/keywords.json  the transcript corrections already known (lib/ledger.mjs fixesFor)
//   <project>/work/audio/a16.wav          the tape's sound (rv prep): the length of every part, the cuts, the radio edit
//   <project>/auto/plan.json              Auto-EDL's own plan, when the cut list came from it: the sections of an episode
// Nothing here needs a build: the script is drafted before DK-103 cuts picture and sound.
import { readFile, writeFile, mkdir, readdir, readlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDITION } from './edition.mjs';
import { edlRun } from './notefiles.mjs';
import { tapeMap, angleMap, fixesFor } from './ledger.mjs';
import { draftScript } from './script.mjs';
import { readWav } from './scriptaudio.mjs';
import { ROLE_TH } from './story.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const json = async f => JSON.parse(await readFile(f, 'utf8'));

// every clip of edl.py as data: only what the script is made from
const EDL = [
  'import sys, json',
  'sys.path[:0] = [sys.argv[1], sys.argv[2]]',
  'import edl',
  'def L(v): return list(v) if isinstance(v, (list, tuple)) else ([] if v is None else [v])',
  'def D(x, ks): return {k: x.get(k) for k in ks if x.get(k) is not None} if isinstance(x, dict) else {}',
  'def piece(p): return dict(a=p["a"], b=p["b"], who=p.get("who") if isinstance(p.get("who"), str) else None, subs=p.get("subs"), tag=p.get("tag"), q=bool(p.get("q")), snap=bool(p.get("snap", True)), tight=bool(p.get("tight", True)),'
    + ' ins=[D(i, ("file", "file2", "at", "dur", "fit")) for i in L(p.get("ins"))], apps=[D(i, ("img", "at", "dur", "title")) for i in L(p.get("apps"))],'
    + ' cards=[L(c) for c in L(p.get("cards"))], chips=[L(c) for c in L(p.get("chips"))])',
  'print(json.dumps(dict(people=getattr(edl, "PEOPLE", {}), products={k: L(v) for k, v in getattr(edl, "PRODUCTS", {}).items()},'
    + ' clips=[dict(name=c["name"], head=L(c.get("head")), title=c.get("title") or "", kicker=c.get("kicker") or "", end=D(c.get("end"), ("title", "sub")) or None,'
    + ' pieces=[piece(p) for p in c["pieces"]]) for c in edl.CLIPS]), ensure_ascii=False, default=str))',
].join('\n');
const CLIPS = new Map();
export function edlClips(project) {
  const dir = resolve(project);
  if (!CLIPS.has(dir)) CLIPS.set(dir, edlRun(dir, EDL));
  return CLIPS.get(dir);
}

// A tape joined from several camera files (parts.json: {parts: [{tape, from, to, offset, what}]}, original time = tape
// time + offset). The ledger needs the camera files on disk to count footage; a script only needs their names and times,
// so the name comes from src/<…tape>.mp4 even when it is a link to a drive that is not plugged in ("เทป 706" when
// there is nothing to read the name from).
async function joinedMap(dir) {
  const P = (await json(join(dir, 'parts.json'))).parts || [];
  const names = {};
  for (const d of [join(dir, 'src'), dir]) {
    let es = []; try { es = await readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of es) {
      if (!/\.(mp4|mov|mxf|mts|m4v|avi|mkv)$/i.test(e.name)) continue;
      let name = e.name;
      if (e.isSymbolicLink()) { try { name = basename(await readlink(join(d, e.name))); } catch { /* keep the link's own name */ } }
      for (const p of P) if (names[p.tape] === undefined && (name.replace(/\.[^.]+$/, '').endsWith(String(p.tape)) || e.name.replace(/\.[^.]+$/, '').endsWith(String(p.tape)))) names[p.tape] = name;
    }
  }
  return P.map(p => ({ start: p.from, end: p.to, file: names[p.tape] ?? `เทป ${p.tape}`, off: p.offset ?? 0, what: p.what ?? '' }));
}
// second cameras of a joined tape (sync.json {"<tape>": [{dji, lag, insta_from, insta_to}]}), by name: the same reading
// as the ledger's angleMap without asking for the files
async function joinedAngles(dir) {
  const S = await json(join(dir, 'sync.json')), P = (await json(join(dir, 'parts.json'))).parts || [], out = [];
  for (const p of P) for (const c of S[p.tape] || []) {
    if (!c || typeof c !== 'object' || !c.dji) continue;
    const from = Math.max(p.from, c.insta_from - p.offset), to = Math.min(p.to, c.insta_to - p.offset);
    if (to > from) out.push({ dir: 'inserts/dji', file: c.dji, offset: +(c.lag - p.offset).toFixed(4), from, to });
  }
  return out;
}

// everything one project's scripts are drafted from (read once, used for every episode)
export async function scriptSources(project, { raw = false } = {}) {
  const dir = resolve(project), missing = [];
  if (!existsSync(join(dir, 'project.json'))) return { missing: [`ไม่พบ project.json ใน ${dir} (ต้องเป็นโฟลเดอร์โปรเจกต์ของ DK-103)`] };
  if (!existsSync(join(dir, 'edl.py'))) return { missing: [`ไม่พบ edl.py ใน ${dir}: ยังไม่มีรายการตัด ให้วางรายการตัดก่อน (เขียนเอง หรือ ./${EDITION.cmd} auto <โปรเจกต์> --plan)`] };
  const tf = join(dir, 'work', 'transcript', 'a16.json');
  if (!existsSync(tf)) return { missing: [`ไม่พบผลถอดเสียงของเทป (${tf}): รัน rv prep ในโปรเจกต์นี้ก่อน`] };
  const edl = edlClips(dir);
  if (!edl) return { missing: ['อ่าน edl.py ไม่ได้: ต้องมี kit ของ DK-103 (DK103_KIT) และ uv หรือ python3 และ edl.py ต้องรันผ่าน (ลอง rv subs)'] };
  const cfg = await json(join(dir, 'project.json'));
  const segments = (await json(tf)).segments || [];
  const cutaways = existsSync(join(dir, 'cutaways.json')) ? await json(join(dir, 'cutaways.json')) : {};
  const spell = raw ? {} : (await json(join(ROOT, 'library', 'keywords.json'))).spell ?? {};
  let fixes = {};
  if (!raw) { try { fixes = await fixesFor(dir); } catch { missing.push('คำแก้ถอดเทปจากคลังฟุต (อ่านคลังฟุตไม่ได้): คำนอกคลิปเป็นผลถอดเสียงดิบ'); } }
  const hasParts = !(Array.isArray(cfg.parts) && cfg.parts[0]?.file) && existsSync(join(dir, 'parts.json'));
  const map = hasParts ? await joinedMap(dir) : await tapeMap(dir, cfg);
  const angles = hasParts && existsSync(join(dir, 'sync.json')) && !Array.isArray(cfg.angles) ? await joinedAngles(dir) : await angleMap(dir);
  let audio = null;
  const wav = join(dir, 'work', 'audio', 'a16.wav');
  if (existsSync(wav)) { try { audio = await readWav(wav); } catch (e) { missing.push(`เสียงของเทป (${wav} อ่านไม่ได้: ${e.message})`); } }
  let plan = null;
  if (existsSync(join(dir, 'auto', 'plan.json'))) { try { plan = await json(join(dir, 'auto', 'plan.json')); } catch { plan = null; } }
  return { dir, cfg, edl, segments, map, angles, cutaways, fixes, spell, audio, plan, missing };
}

// The sections of an episode, where the cut list has them: an Auto-EDL story names the part every piece plays
// (คำถาม → พลิก → ปม → คำตอบ → ประโยคทอง → ประโยคจริงใจ); a plain Auto-EDL episode whose opener was lifted to the front
// has a hook and then the rest. Used only while edl.py still has the very pieces of the plan (a hand-cut list has none).
export function sectionsOf(plan, clip) {
  const ep = (plan?.episodes || []).find(e => e.name === clip.name), ps = ep?.pieces || [];
  if (!ep || ps.length !== clip.pieces.length || ps.some((p, i) => Math.abs(p.a - clip.pieces[i].a) > 0.03 || Math.abs(p.b - clip.pieces[i].b) > 0.03)) return null;
  if (ps.some(p => p.role)) return ps.map((p, i) => (p.role && p.role !== ps[i - 1]?.role ? ROLE_TH[p.role] ?? null : null));
  if (ep.hook?.moved && ps.length > 1) return ps.map((_, i) => (i === 0 ? 'ฮุก' : i === 1 ? 'เนื้อหา' : null));
  return null;
}

export function scriptOf(src, ep, opts = {}) {
  let clip = src.edl.clips.find(c => c.name === ep);
  const secs = clip ? sectionsOf(src.plan, clip) : null;
  if (secs) clip = { ...clip, pieces: clip.pieces.map((p, i) => (secs[i] ? { ...p, sec: secs[i] } : p)) };
  if (!clip) return { script: null, info: { warn: [`ตอน ${ep} ไม่อยู่ใน edl.py (มี: ${src.edl.clips.map(c => c.name).join(' ')})`] } };
  return draftScript({ clip, segments: src.segments, map: src.map, angles: src.angles, cutaways: src.cutaways, people: src.edl.people, products: src.edl.products,
    cfg: src.cfg, fixes: src.fixes, spell: src.spell, audio: src.audio, ...opts });
}

// where the draft goes: beside DK-108 Plus's other outputs of the project. Always written again from the cut list: a script
// is changed by changing edl.py (or a transcript correction in the ledger), never by editing this file.
export const scriptFileOf = (project, ep) => join(resolve(project), 'exports', EDITION.out, `${String(ep).replace(/[^\w.-]+/g, '_')}.script.json`);
export async function writeScript(file, script) { await mkdir(dirname(file), { recursive: true }); await writeFile(file, JSON.stringify(script, null, 1) + '\n'); return file; }

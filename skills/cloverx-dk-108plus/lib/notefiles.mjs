// Editor Note draft: the files it is written from, and the file it goes to (the logic is lib/note.mjs).
//   <project>/build/risk.json          DK-103's risk list (rv risk): used when it is at least as new as the cut
//   <kit>/risk-words.json              the same rules, run here when that list is missing or older than the cut
//   <project>/edl.py                   the maker's own notes on the clip: check= and risk= (read with Python the way DK-103 runs it: uv first)
//   <project>/project.json             the length the project asks for
// What could not be read is said in `info.missing`: the draft never fills such a gap with a guess.
import { readFile, writeFile, stat, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { findKit } from './dk103.mjs';
import { riskRules } from './autoedl.mjs';
import { normalise } from './director.mjs';
import { draftNote, checkNote } from './note.mjs';

const mtime = async f => (existsSync(f) ? (await stat(f)).mtimeMs : 0);
const json = async f => JSON.parse(await readFile(f, 'utf8'));

// every word a viewer reads or hears against the rule list: the same pass as DK-103's lib/risk.py
// (title, each subtitle line, each pair of neighbouring lines, flagged pictures; one hit per rule and word, the earliest)
export function scanRisk(job, rules) {
  const lines = normalise(job.lines || []).map(l => ['ซับ/เสียงพูด', l.t0, String(l.text ?? '').replace(/\*/g, '')]);
  const title = job.title ? [['หัวเรื่อง', null, [job.title.lead, job.title.key].filter(Boolean).join(' ').replace(/\*/g, '')]] : [];
  const pairs = lines.slice(0, -1).map((l, i) => [l[0], l[1], l[2] + lines[i + 1][2]]);
  const hits = [];
  for (const [where, t, text] of [...title, ...lines, ...pairs]) for (const r of rules) {
    for (const m of text.matchAll(new RegExp(r.re.source, r.re.flags.includes('g') ? r.re.flags : r.re.flags + 'g'))) if (m[0]) hits.push({ rule: r.id ?? r.label, level: r.level, label: r.label, word: m[0], where, t, text: text.slice(0, 60), fix: r.fix ?? '' });
  }
  for (const i of job.dk103?.inserts || []) {
    const name = String(i.file ?? '').split('/').pop();
    if (i.bfaf) hits.push({ rule: 'bfaf', level: 'red', label: 'ภาพก่อน–หลัง', word: 'ภาพ BF/AF', where: 'ภาพแทรก', t: i.t0, text: name, fix: 'ใช้ได้เมื่อเจ้าของภาพยินยอมและทีมตัดสินว่าจะเผยแพร่ที่ไหน' });
    if (i.warn) hits.push({ rule: 'insert-picture', level: 'red', label: 'ภาพ insert เสี่ยง', word: name, where: 'ภาพ insert', t: i.t0, text: i.warn.slice(0, 60), fix: 'เอาภาพนี้ออก หรือให้ผู้รับผิดชอบเซ็นผ่านก่อนเผยแพร่' });
  }
  const best = new Map();
  for (const h of hits.sort((a, b) => (a.t == null) - (b.t == null) || (a.t ?? 0) - (b.t ?? 0))) if (!best.has(h.rule + '\u0001' + h.word)) best.set(h.rule + '\u0001' + h.word, h);
  const all = [...best.values()];
  // within one rule, a match inside a longer match says nothing new ("48 บวก" inside "วัย 48 บวก")
  return all.filter(h => !all.some(o => o !== h && o.rule === h.rule && o.word.length > h.word.length && o.word.includes(h.word)));
}

// the risk list of one clip: DK-103's own when it is current, else the same rules run on the lines of the rendered clip
export async function riskFor({ project, ep, job, renderedAt = null }) {
  const kit = findKit();
  if (project) {
    const rf = join(project, 'build', 'risk.json'), tlAt = await mtime(join(project, 'build', ep, 'timeline.json'));
    if (existsSync(rf)) {
      const r = await json(rf), at = await mtime(rf);
      const current = at >= tlAt - 1000 && (!renderedAt || tlAt <= renderedAt + 1000);   // not older than the cut, and the cut is the one that was rendered
      if (Array.isArray(r.clips?.[ep]) && current) return { risk: r.clips[ep], from: `rv risk ของ DK-103 (${new Date(at).toISOString().slice(0, 10)})` };
    }
  }
  if (!kit || !existsSync(join(kit, 'risk-words.json'))) return { risk: null, from: null };
  const base = await json(join(kit, 'risk-words.json'));
  const extra = project && existsSync(join(project, 'risk-words.json')) ? (await json(join(project, 'risk-words.json'))).rules || [] : [];
  const rules = riskRules({ rules: [...(base.rules || []), ...extra] });
  return { risk: scanRisk(job, rules), from: `กติกาคำเสี่ยงของ DK-103 ตรวจโดย DK-108 Plus${project ? ' (ผล rv risk ไม่มีหรือเก่ากว่าการตัดรอบนี้)' : ''}`, skipped: rules.skipped ?? 0 };
}

// Run a few lines of Python against the project's edl.py the way DK-103 does (its kit's lib on the path, the project
// as RV_PROJECT) and read the JSON it prints. null when there is no kit, no edl.py, or no Python that can run it.
export function edlRun(project, code) {
  const dir = resolve(project), kit = findKit();
  if (!kit || !existsSync(join(dir, 'edl.py'))) return null;
  // DK-103 runs its Python through uv, so uv is on every machine that cut the clip; a bare `python3` may be missing there
  // (on Windows it can be the Store shortcut), so it is only the fallback. DK09_PYTHON names one outright.
  const uv = [process.env.UV, 'uv', join(homedir(), '.local', 'bin', 'uv')].filter(Boolean).find(u => spawnSync(u, ['--version'], { encoding: 'utf8', timeout: 10000 }).status === 0);
  const pythons = [process.env.DK09_PYTHON && [process.env.DK09_PYTHON], uv && [uv, 'run', '--quiet', '--python', '3.12', 'python'], ['python3'], ['python']].filter(Boolean);
  for (const [bin, ...pre] of pythons) {
    const r = spawnSync(bin, [...pre, '-c', code, join(kit, 'lib'), dir], { encoding: 'utf8', timeout: 60000, cwd: dir, maxBuffer: 1 << 26, env: { ...process.env, RV_PROJECT: dir, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } });
    if (r.status === 0) { try { return JSON.parse(r.stdout.trim().split('\n').at(-1)); } catch { /* edl.py printed something else: try the next Python */ } }
  }
  return null;
}

// check= and risk= of every clip in the project's edl.py (the notes the maker wrote while cutting), read once per project
const META = new Map();
export function edlMeta(project) {
  const dir = resolve(project);
  if (META.has(dir)) return META.get(dir);
  const code = 'import sys, json\nsys.path[:0] = [sys.argv[1], sys.argv[2]]\nimport edl\nprint(json.dumps({c["name"]: dict(title=c.get("title") or "", level=c.get("level") or "", risk=c.get("risk") or "", check=c.get("check") or "", pieces=[dict(cont=bool(p.get("cont"))) for p in c["pieces"]]) for c in edl.CLIPS}, ensure_ascii=False))';
  const out = edlRun(dir, code);
  META.set(dir, out);
  return out;
}

// the day the clip was first cut (when DK-103 made build/<EP>): what `started` of add_content_draft asks for, to be confirmed by the maker
export async function startedOf(project, ep) {
  const d = join(project, 'build', ep);
  if (!existsSync(d)) return null;
  const s = await stat(d), born = s.birthtimeMs > 0 && s.birthtimeMs <= s.mtimeMs ? s.birthtime : null;
  if (!born) return null;
  return `${born.getFullYear()}-${String(born.getMonth() + 1).padStart(2, '0')}-${String(born.getDate()).padStart(2, '0')}`;
}

// everything the draft is written from, for one clip · project = DK-103 project folder (null for a plain job.json)
export async function draftFor({ job, plan, lib, project = null, ep = job.name, renderedAt = null, render = null }) {
  const dir = project ? resolve(project) : null, missing = [], read = [];
  const rk = await riskFor({ project: dir, ep, job, renderedAt });
  if (rk.risk) read.push(`คำเสี่ยง: ${rk.from}${rk.skipped ? ` · ${rk.skipped} กติกาอ่านไม่ได้ใน DK-108 Plus` : ''}`); else missing.push('ผลตรวจคำเสี่ยง (ไม่มี build/risk.json ที่ตรงกับการตัดรอบนี้ และไม่พบ kit ของ DK-103): รัน rv risk แล้วสั่ง ./dk108plus note ใหม่');
  let meta = null, cfg = null;
  if (dir) {
    const all = edlMeta(dir);
    meta = all?.[ep] ?? null;
    if (meta) read.push(`edl.py: ${meta.check ? 'check=' : ''}${meta.check && meta.risk ? ' + ' : ''}${meta.risk ? 'risk=' : ''}${!meta.check && !meta.risk ? 'ไม่มี check= / risk= ของตอนนี้' : ''}`);
    else missing.push(all ? `ตอน ${ep} ไม่อยู่ใน edl.py` : 'check= / risk= ใน edl.py (อ่านไม่ได้: ต้องมี uv หรือ python3 และ kit ของ DK-103)');
    if (existsSync(join(dir, 'project.json'))) cfg = await json(join(dir, 'project.json'));
  }
  if (job.dk103) read.push('timeline ของ DK-103 (ช็อต ภาพแทรก ตอนจบ)'); else if (dir) missing.push('ช็อตและภาพแทรกของ DK-103 (คลิปนี้เรนเดอร์ด้วย DK-108 Plus รุ่นก่อน): ./dk108plus make ใหม่ถ้าต้องการ');
  const { note, info } = draftNote({ job, plan, lib, risk: rk.risk, meta, cfg, render });
  const bad = note ? checkNote(note) : [];
  if (bad.length) throw new Error('ร่าง Editor Note ไม่ผ่านกติกาห้องตรวจ: ' + bad.join(' · '));
  return { note, info: { ...info, read, missing, started: dir ? await startedOf(dir, ep) : null } };
}

export const noteFileOf = out => out.replace(/\.(mp4|mov|webm)$/i, '') + '.note.json';
export async function writeNote(file, note) { await writeFile(file, JSON.stringify(note, null, 1) + '\n'); return file; }

// Put a draft beside the clip without losing a person's work. `memo` is where DK-108 Plus keeps the last draft it wrote
// itself (in its work folder): while <clip>.note.json still equals that, a new draft replaces it. Once a person has
// edited the file it stays as it is (it is what gets sent), and the new draft goes to <clip>.note.draft.json for them
// to compare. No memo (a draft that belongs to no render) or force = the file is simply written.
export async function saveDraft(file, note, { memo = null, force = false } = {}) {
  const text = JSON.stringify(note, null, 1) + '\n', side = file.replace(/\.note\.json$/, '') + '.note.draft.json';
  const had = existsSync(file) ? await readFile(file, 'utf8') : null, last = memo && existsSync(memo) ? await readFile(memo, 'utf8') : null;
  if (memo && !force && had != null && had !== text && had !== last) {
    await writeFile(side, text);
    let kept = null, bad = [];
    try { kept = JSON.parse(had); bad = checkNote(kept); } catch (e) { bad = ['ไฟล์ที่แก้ไว้ไม่ใช่ JSON ที่อ่านได้: ' + e.message]; }
    return { file, kept: true, note: kept, bad, draft: side };
  }
  await writeFile(file, text);
  if (memo) await writeFile(memo, text);
  await rm(side, { force: true });
  return { file, kept: false, note, bad: [], draft: null };
}

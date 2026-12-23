#!/usr/bin/env node
// Change a finished DK-108 Plus clip and render only what changed (data format: lib/edits.mjs, guide: docs/edit.md)
//   ./dk108plus edit <project> <EP> --timeline                 what is in the clip: every piece with its id, time, word and look
//   ./dk108plus edit <project> <EP> --drop h3 --look h2=hero-sticker --text h1="คำใหม่" --move h4=17.2 --cut 6.6=cut-whip --trim 0.4,33
//   ./dk108plus edit <project> <EP> --edits <file.json | 'dk09-edit {...}'>    (the line the web edit page gives, or a file)
//   ./dk108plus edit <project> <EP> --reset                    forget every edit (back to the design of the seed)
//   --seed N   which render (default: the last full render of this episode) · --full  draw every second again · --dry  show what would change
// Edits add up in <project>/exports/dk108plus/<EP>-s<seed>.edits.json; every run writes <EP>-s<seed>-e<n>.mp4 and keeps the earlier files.
import { EDITION } from '../lib/edition.mjs';
import { readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEditLine } from '../lib/edits.mjs';
import { workKey, renderOf } from '../lib/workdir.mjs';
import { basename } from 'node:path';
import { loadMemory, saveMemory, markBad } from '../lib/bgmemory.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [project, ep, ...rest] = process.argv.slice(2);
if (!project || !ep || ep.startsWith('--')) { console.error('ใช้: ./dk108plus edit <โปรเจกต์> <ตอน> --timeline | --drop h3 | --look h2=hero-sticker | --text h1="คำ" | --move h4=17.2 | --cut 6.6=cut-whip | --trim 0.4,33 | --edits <ไฟล์> | --reset'); process.exit(2); }
const vals = k => rest.flatMap((a, i) => (a === '--' + k ? [rest[i + 1]] : []));
const has = k => rest.includes('--' + k);
// the last full render of this episode (its seed and the settings it was made with)
let seed = vals('seed')[0] != null ? Number(vals('seed')[0]) : null, manifest = null;
const work = join(ROOT, 'work');
const key = workKey(work, ep, resolve(project));
for (const d of existsSync(work) ? await readdir(work) : []) {
  const m = renderOf(d), f = join(work, d, 'render.json');
  if (!m || m.key !== key || !existsSync(f) || (seed != null && m.seed !== seed)) continue;
  const j = JSON.parse(await readFile(f, 'utf8'));
  if (!manifest || j.at > manifest.at) manifest = j;
}
if (seed == null) seed = manifest?.seed ?? null;
if (seed == null) { console.error(`ยังไม่เคยเรนเดอร์ตอน ${ep} แบบเต็ม (./dk108plus make "${project}" ${ep} --seed <เลข>) หรือระบุ --seed`); process.exit(1); }
const dir = join(resolve(project), 'exports', EDITION.out), file = join(dir, `${ep}-s${seed}.edits.json`);
await mkdir(dir, { recursive: true });
if (has('reset')) { await rm(file, { force: true }); console.log('ลบการแก้ทั้งหมดของ', `${ep}-s${seed}`); }
let E = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : { v: 1 };
// what was asked this time, merged over what is already there
const add = {};
for (const src of vals('edits')) { const raw = existsSync(src) ? await readFile(src, 'utf8') : src; Object.assign(add, parseEditLine(raw) ?? JSON.parse(raw)); }
const kv = (k, name, num = false) => { for (const x of vals(k)) { const i = x.indexOf('='); if (i < 0) { console.error(`--${k} ต้องเป็น <ชิ้น>=<ค่า>`); process.exit(2); } (add[name] ??= {})[x.slice(0, i)] = num ? Number(x.slice(i + 1)) : x.slice(i + 1); } };
if (vals('drop').length) add.drop = [...(add.drop || []), ...vals('drop').flatMap(x => x.split(',')).map(x => (isNaN(Number(x)) ? x : Number(x)))];
kv('look', 'look'); kv('text', 'text'); kv('move', 'move', true); kv('cut', 'cuts');
if (vals('trim')[0]) add.trim = vals('trim')[0].split(',').map(Number);
for (const [k, v] of Object.entries(add)) {
  if (k === 'drop' || k === 'add' || k === 'notes') E[k] = [...(E[k] || []), ...v.filter(x => !(E[k] || []).includes(x))];
  else if (k === 'trim' || k === 'v') E[k] = v;
  else E[k] = { ...(E[k] || {}), ...v };
}
// a later change to a piece replaces the earlier one for that piece; a dropped piece needs no other edit
for (const g of E.drop || []) for (const k of ['look', 'text', 'move']) if (E[k]) delete E[k][g];
if (Object.keys(add).length) await writeFile(file, JSON.stringify(E, null, 1));
// a piece taken out, or given another look, whose look played with the background: the system remembers it went wrong there
const gone = [...(add.drop || []).map(g => [g, 'drop']), ...Object.keys(add.look || {}).map(g => [g, 'look'])];
if (gone.length && !has('dry')) {
  try {
    const mem = await loadMemory(), ref = `${basename(resolve(project))}/${ep}-s${seed}`;
    const hit = gone.flatMap(([g, how]) => markBad(mem, ref, g, how));
    if (hit.length) { await saveMemory(mem); console.log(`  จดไว้ว่าแบบเล่นกับพื้นหลังพลาดที่นี่: ${[...new Set(hit.map(u => u.look))].join(', ')} (./dk108plus bg report)`); }
  } catch { /* the record is a help, never a reason to stop an edit */ }
}
const args = [join(ROOT, 'render.mjs'), '--dk103', resolve(project), ep, '--seed', String(seed)];
const base = { ...(manifest?.settings || {}) };
if (Object.keys(base).length) args.push('--settings', JSON.stringify(base));
if (Object.keys(E).some(k => k !== 'v')) args.push('--edits', file);
if (has('timeline') || has('dry')) args.push('--timeline');
if (has('full')) args.push('--full');
const r = spawnSync(process.execPath, args, { stdio: has('timeline') ? ['ignore', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8' });
if (r.status) process.exit(r.status);
if (has('timeline') || has('dry')) {
  const tf = join(work, `${key}-s${seed}`, 'timeline.json'), T = JSON.parse(await readFile(tf, 'utf8'));
  if (has('timeline')) {
    console.log(`${ep} seed ${seed} · ${T.duration} วิ · โทน ${T.mood} · ซับ ${T.captions?.style ?? '-'} · หัวเรื่อง ${T.title?.look ?? '-'}${T.trim ? ` · ตัดเหลือ ${T.trim.join('–')} วิ` : ''}`);
    for (const p of T.pins) console.log(`  ${p.g.padEnd(4)} ${String(p.t).padStart(6)}–${String(p.t1 ?? '').padEnd(6)} ${p.kind.padEnd(8)} ${p.look.padEnd(16)} ${p.word}${p.accent ? '  + ' + p.accent : ''}`);
    console.log('  คัท: ' + (T.cuts.map(c => `${c.t}=${c.fx}`).join('  ') || '-'));
    console.log(tf);
  }
}

#!/usr/bin/env node
// Looks that play with the background: measure a clip, see what was learned, tell the system a look went wrong.
//   ./dk108plus bg <project> <EP>              measure every shot: does the cut-out hold, does the background move?
//   ./dk108plus bg <job.json>                  the same for a job file
//   ./dk108plus bg report                      what the system has learned so far (which looks were taken out, where)
//   ./dk108plus bg bad <project> <EP> <ชิ้น>   that piece's background look went wrong (--seed N: which render; default the last)
//   ./dk108plus bg ok  <project> <EP> <ชิ้น>   take that back
// Guide: docs/background.md
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLibrary } from '../lib/stylist.mjs';
import { workKey, renderOf } from '../lib/workdir.mjs';
import { loadMemory, saveMemory, markBad, markOk, memoryFile, memoryLines } from '../lib/bgmemory.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const [a, b, c, d] = args.filter((x, i) => !x.startsWith('--') && args[i - 1] !== '--seed');

if (a === 'report') {
  const lib = await loadLibrary(join(ROOT, 'library'));
  for (const l of memoryLines(await loadMemory(), lib)) console.log(l);
  console.log(memoryFile());
} else if (a === 'bad' || a === 'ok') {
  if (!b || !c || !d) { console.error(`ใช้: ./dk108plus bg ${a} <โปรเจกต์> <ตอน> <ชิ้น เช่น h3>  (ดูชื่อชิ้นด้วย ./dk108plus edit <โปรเจกต์> <ตอน> --timeline)`); process.exit(2); }
  let seed = flag('seed') != null ? Number(flag('seed')) : null, last = null;
  const work = join(ROOT, 'work');
  const key = workKey(work, c, resolve(b));
  for (const dir of existsSync(work) ? await readdir(work) : []) {
    const m = renderOf(dir), f = join(work, dir, 'render.json');
    if (!m || m.key !== key || !existsSync(f)) continue;
    const j = JSON.parse(await readFile(f, 'utf8'));
    if (seed == null && (!last || j.at > last.at)) last = j;
  }
  if (seed == null) seed = last?.seed ?? null;
  if (seed == null) { console.error(`ยังไม่เคยเรนเดอร์ตอน ${c} แบบเต็ม หรือระบุ --seed`); process.exit(1); }
  const ref = `${basename(resolve(b))}/${c}-s${seed}`, mem = await loadMemory();
  const hit = a === 'bad' ? markBad(mem, ref, d, 'told') : markOk(mem, ref, d);
  if (!hit.length) { console.log(`ไม่พบแบบเล่นกับพื้นหลังที่ชิ้น ${d} ของ ${ref}${a === 'bad' ? ' (หรือจดไว้แล้ว)' : ''}`); process.exit(0); }
  await saveMemory(mem);
  console.log(`${a === 'bad' ? 'จดแล้วว่าพลาด' : 'ลบที่จดไว้แล้ว'}: ${hit.map(u => u.look).join(', ')} ที่ ${ref} ชิ้น ${d} · ดูผลรวม: ./dk108plus bg report`);
} else if (a) {
  const r = spawnSync(process.execPath, a.endsWith('.json') && existsSync(a) ? [join(ROOT, 'render.mjs'), a, '--bg'] : [join(ROOT, 'render.mjs'), '--dk103', resolve(a), b ?? '', '--bg'], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
} else {
  console.error('ใช้: ./dk108plus bg <โปรเจกต์> <ตอน> | report | bad <โปรเจกต์> <ตอน> <ชิ้น> | ok <โปรเจกต์> <ตอน> <ชิ้น>');
  process.exit(2);
}

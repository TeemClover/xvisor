#!/usr/bin/env node
// Footage ledger commands (see lib/ledger.mjs)
//   node tools/ledger.mjs scan <DK-103 project> [more projects]   record every episode already built/exported
//   node tools/ledger.mjs fix <project|file> <m:ss.s> "<ผิด>" "<ถูก>" ["note"]   a word the transcript got wrong
//   node tools/ledger.mjs report                                   rewrite ALL.md and every _ฟุตที่ใช้แล้ว.md
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { scanDk103, addFix, writeReports, ledgerHome } from '../lib/ledger.mjs';

const [cmd, ...a] = process.argv.slice(2);
const T = s => { const p = String(s).split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : p[0]; };
if (cmd === 'scan') {
  for (const p of a) console.log(p, '→', (await scanDk103(p)).join(' ') || 'ไม่มีตอนที่ออกไฟล์แล้ว');
} else if (cmd === 'fix') {
  const [target, t, wrong, right, note] = a;
  if (!target || t == null || !wrong || !right) { console.error('ใช้: ledger fix <โปรเจกต์|ไฟล์> <นาที:วินาที> "<คำผิด>" "<คำถูก>" ["หมายเหตุ"]'); process.exit(2); }
  const isProject = existsSync(join(target, 'project.json')) || (existsSync(target) && statSync(target).isDirectory());
  await addFix({ ...(isProject ? { project: target } : { file: target }), t: T(t), wrong, right, note: note || '' });
  console.log(`บันทึก: ${wrong} → ${right}`);
} else if (cmd !== 'report') { console.error('ใช้: ledger scan <โปรเจกต์> | fix … | report'); process.exit(2); }
const r = await writeReports();
console.log(`คลังฟุต: ${r.files} ไฟล์ · ${r.entries} งาน · คำถอดผิด ${r.fixes} · ${join(ledgerHome(), 'ALL.md')}`);
for (const d of r.folders) console.log('  ' + join(d, '_ฟุตที่ใช้แล้ว.md'));

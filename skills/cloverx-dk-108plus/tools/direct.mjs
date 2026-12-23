#!/usr/bin/env node
// The direction sheet of one clip (logic: lib/direct.mjs, guide: docs/direct.md)
//   ./dk108plus direct <project> <EP>          no sheet yet: start one at <project>/dk09/<EP>.json, with every line that is said to copy
//                                         words from · there is one: check it and print it as a running order with clip times
//   ./dk108plus direct <project> <EP> --say    only what is said, line by line with times
//   ./dk108plus direct <project> <EP> --json   the sheet with its moments turned into seconds, for another tool
// Needs the cut (rv build <EP> or rv make <EP>), no Chrome. `./dk108plus sheet|make` reads the sheet by itself.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { jobOf } from '../lib/dk103.mjs';
import { direct, starter } from '../lib/direct.mjs';
import { normalise } from '../lib/director.mjs';
import { avoidIn, avoidSay, avoidFix } from '../lib/avoid.mjs';

const args = process.argv.slice(2), has = k => args.includes('--' + k), [project, ep] = args.filter(a => !a.startsWith('--'));
if (!project || !ep) { console.error('ใช้: ./dk108plus direct <โปรเจกต์ DK-103> <ตอน> [--say | --json]'); process.exit(2); }
const dir = resolve(project), tlf = join(dir, 'build', ep, 'timeline.json');
if (!existsSync(tlf)) { console.error(`ยังไม่มีคลิปที่ตัดแล้ว: รัน rv build ${ep} ในโปรเจกต์นี้ก่อน (ไม่พบ build/${ep}/timeline.json)`); process.exit(2); }
const job = jobOf(JSON.parse(await readFile(tlf, 'utf8')), ep, dir);
const at = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
if (has('say')) { for (const l of normalise(job.lines)) console.log(`${at(l.t0)}–${at(l.t1)}  ${l.text}`); process.exit(0); }

const file = join(dir, 'dk09', `${ep}.json`);
if (!existsSync(file)) {
  await mkdir(join(dir, 'dk09'), { recursive: true });
  await writeFile(file, JSON.stringify(starter(job.lines, [job.title?.lead, job.title?.key].filter(Boolean).join(' ')), null, 1) + '\n');
  console.log(`เริ่มใบกำกับให้แล้ว: dk09/${ep}.json (${job.lines.length} บรรทัดคำพูดอยู่ในช่อง _คำพูด ลอกคำไปใส่ at / to / until)\nใส่ headlines chapters inserts แล้วรันคำสั่งเดิมอีกครั้งเพื่อตรวจ`);
  process.exit(0);
}
let sheet;
try { sheet = JSON.parse(await readFile(file, 'utf8')); } catch (e) { console.error(`dk09/${ep}.json อ่านไม่ได้: ${e.message}`); process.exit(2); }
const D = direct(sheet, job.lines, job.duration);
for (const f of new Set(D.behind.flatMap(b => (b.panels ?? [b]).map(p => p.file)))) if (!existsSync(resolve(dir, f))) D.problems.push(`ไม่พบไฟล์ ${f}`);
if (has('json')) { console.log(JSON.stringify({ ...D, duration: job.duration }, null, 1)); process.exit(D.problems.length ? 1 : 0); }
console.log(`${ep} ยาว ${at(job.duration)} · หัวคู่ ${D.headlines.length} · ช่วง ${D.chapters.length} · ภาพแทรก ${D.behind.length}${D.labels.length ? ` · คำชี้ ${D.labels.length}` : ''}${D.warning ? ' · คำเตือนบนฉลาก' : ''}`);
for (const m of D.moments) console.log(`  ${at(m.t)}${m.t1 != null ? '–' + at(m.t1) : '       '}  ${m.what}`);
// the longest stretch with nothing new on screen: a place where people leave
const marks = [0, ...(job.cuts || []), ...D.moments.flatMap(m => [m.t, ...(m.t1 != null ? [m.t1] : [])]), job.duration].filter(t => t <= job.duration).sort((a, b) => a - b);
const gaps = marks.slice(1).map((t, i) => [marks[i], t]).filter(([a, b]) => b - a > 6).sort((x, y) => y[1] - y[0] - (x[1] - x[0])).slice(0, 5);
if (gaps.length) console.log(`  ภาพนิ่งนานเกิน 6 วิ: ${gaps.map(([a, b]) => `${at(a)}–${at(b)} (${(b - a).toFixed(1)} วิ)`).join(' · ')}`);
// the seconds of the tape and of the product films that must not be seen (<project>/avoid.json)
const av = await avoidIn(dir, ep, D.behind);
if (av) {
  D.problems.push(...av.problems);
  if (av.hits.length) console.log(`  ⚠ ช่วงที่ห้ามโชว์ ${av.hits.length} จุด (${av.list.length} ข้อใน avoid.json)\n` + av.hits.map(h => `    ${at(h.t)}–${at(h.t1)}  ${avoidSay(h)}\n      แก้: ${avoidFix(h)}`).join('\n'));
  else if (av.list.length) console.log(`  ✓ ไม่มีช่วงที่ห้ามโชว์ (เทียบกับ ${av.list.length} ข้อใน avoid.json)`);
}
if (D.problems.length) { console.log(`ต้องแก้ ${D.problems.length} จุด\n  ` + D.problems.join('\n  ')); process.exit(1); }
console.log('ใบกำกับพร้อมใช้ → ./dk108plus sheet แล้วค่อย make');

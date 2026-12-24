#!/usr/bin/env node
// Think up the scenes of a clip in which somebody only talks (logic: lib/scenes.mjs, guide: docs/scenes.md)
//   ./dk108plus scenes <project> <EP>            the first 3 seconds, the scenes that can be drawn from what is said, what is worth filming more
//   ./dk108plus scenes <project> <EP> --write    and put the scenes into the direction sheet <project>/dk09/<EP>.json (the rest of it stays)
//   ./dk108plus scenes <project> <EP> --json     for another tool
// A sheet that already has scenes is only replaced with --force. Needs the cut (rv build <EP>), no Chrome, no AI credits.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jobOf } from '../lib/dk103.mjs';
import { direct, starter } from '../lib/direct.mjs';
import { planScenes, HOOK } from '../lib/scenes.mjs';
import { KIND_TH } from '../lib/stages.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2), has = k => args.includes('--' + k), bi = args.indexOf('--brand');
const [project, ep] = args.filter((a, i) => !a.startsWith('--') && i !== bi + 1 || (bi < 0 && !a.startsWith('--')));
const me = existsSync(join(ROOT, 'dk09')) ? './dk108plus' : './' + ((await readdir(ROOT)).find(f => /^dk\d+(plus)?$/.test(f)) ?? 'dk09');
if (!project || !ep) { console.error(`ใช้: ${me} scenes <โปรเจกต์ DK-103> <ตอน> [--write | --json] [--brand habix|xircle]`); process.exit(2); }
const dir = resolve(project), tlf = join(dir, 'build', ep, 'timeline.json');
if (!existsSync(tlf)) { console.error(`ยังไม่มีคลิปที่ตัดแล้ว: รัน rv build ${ep} ในโปรเจกต์นี้ก่อน (ไม่พบ build/${ep}/timeline.json)`); process.exit(2); }
const job = jobOf(JSON.parse(await readFile(tlf, 'utf8')), ep, dir), kw = JSON.parse(await readFile(join(ROOT, 'library', 'keywords.json'), 'utf8'));
const at = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const file = join(dir, 'dk09', `${ep}.json`);
let sheet = null;
if (existsSync(file)) try { sheet = JSON.parse(await readFile(file, 'utf8')); } catch (e) { console.error(`dk09/${ep}.json อ่านไม่ได้: ${e.message}`); process.exit(2); }
// what the sheet already says stays: the scenes go around its headlines, pictures and warning
const D = sheet ? direct({ ...sheet, scenes: [] }, job.lines, job.duration) : null, taken = D ? [...D.behind.map(b => ({ t0: b.t, t1: b.t + b.dur })), ...D.headlines.map(h => ({ t0: h.t, t1: h.t1 ?? h.t + 2.5 })), ...D.chapters.map(c => ({ t0: c.t, t1: c.t1 ?? c.t + 2 })), ...(D.warning?.t != null ? [{ t0: D.warning.t, t1: D.warning.t + (D.warning.secs ?? 5) }] : [])] : [];
const brand = bi >= 0 ? args[bi + 1] : sheet?.set?.brand ?? (String(job.brand ?? '').toLowerCase().includes('xircle') ? 'xircle' : 'habix');
const pics = join(ROOT, 'assets', 'products'), pictures = existsSync(pics) ? new Set(await readdir(pics)) : null;
const title = (job.title?.key && sheet?.set?.title !== false) || D?.headlines.some(h => h.t < 0.5) ? true : null;
const P = planScenes(job, kw, { brand, pictures, title, taken });
if (has('json')) { console.log(JSON.stringify({ ep, duration: job.duration, ...P }, null, 1)); process.exit(0); }

const q = s => `“${s}”`;
console.log(`${ep} ยาว ${at(job.duration)}\n\n1) ${HOOK} วิแรก: ${P.before} จาก 100${P.hook.score > P.before ? ` (ใส่ฉากโมชันแล้วเป็น ${P.hook.score})` : ''}\n   ตอนนี้พูดว่า ${q(P.hook.said)}`);
for (const x of P.hook.problems) console.log(`   ✗ ${x}`);
if (P.hook.better.length) {
  console.log('   ประโยคในคลิปนี้ที่แรงกว่า:');
  P.hook.better.forEach((b, i) => console.log(`   ${i + 1}. ${at(b.t0)}–${at(b.t1)} ${q(b.text)}  ${b.why.join(' · ')}`));
  console.log(`   A) ถ่ายใหม่ 3 วิ: พูดประโยคที่ 1 เป็นคำแรก มองกล้อง ยื่นของที่พูดถึงเข้ากล้อง\n      ดีกว่าเพราะ: เสียงและสายตาสดกว่า และภาพแรกกับคำแรกเป็นเรื่องเดียวกัน\n   B) ไม่ถ่าย: ยกประโยคที่ 1 จากในคลิปขึ้นมาเป็นท่อนแรก (ตัดใหม่ใน DK-103) พร้อมหัวเรื่องบนจอตั้งแต่เฟรมแรก`);
} else console.log('   ในคลิปนี้ไม่มีประโยคที่แรงกว่าชัดเจน: คิดประโยคเปิดใหม่จากเรื่องเดียวกัน แล้วถ่ายเพิ่ม 3 วิ');

console.log(`\n2) ฉากโมชันที่วาดให้ได้จากคำที่พูด: ${P.scenes.length} ฉาก (${Math.round(P.share * 100)}% ของคลิป)`);
P.scenes.forEach((s, i) => console.log(`   ${at(P.marks[i].t0)}–${at(P.marks[i].t1)}  ${KIND_TH[s.kind]}${s.head ? ` ${q(s.head)}` : ''}${s.items ? ': ' + s.items.map(x => [x.text, x.n].filter(v => v != null).join(' ')).join(' / ') : s.n != null ? `: ${s.from != null ? s.from + ' → ' : ''}${s.n} ${s.unit}` : ''}`));
if (P.still.length) console.log(`   ภาพยังนิ่งเกิน 6 วิ: ${P.still.map(x => `${at(x.t0)}–${at(x.t1)}`).join(' · ')} (ใส่ฉากเพิ่ม ภาพที่ถ่ายเพิ่ม หรือตัดให้สั้นลง)`);

if (P.shoot.length) {
  console.log('\n3) ถ่ายเพิ่มแล้วคลิปดีขึ้น (เลือกทีละข้อ):');
  P.shoot.forEach((s, i) => console.log(`   ${i + 1}. ตอนพูดว่า ${q(s.said)} (${at(s.t)})\n      A) ถ่าย: ${s.what} ${s.secs} วิ\n         วิธี: ${s.how}\n         ดีกว่าเพราะ: ${s.good}\n      B) ไม่ถ่าย: ${s.drawn != null ? `มีฉาก “${s.instead}” ที่ ${at(s.drawn)} แทนให้แล้ว` : `วาดฉาก “${s.instead}” ตรงนี้แทน`}\n      ถ่ายแล้วใส่ใน inserts: ${JSON.stringify(s.insert)}`));
}
if (has('write')) {
  if (sheet?.scenes?.length && !has('force')) { console.error(`\ndk09/${ep}.json มี scenes อยู่แล้ว ${sheet.scenes.length} ฉาก ไม่ทับให้ (ใส่ --force ถ้าต้องการแทนที่)`); process.exit(1); }
  const next = { ...(sheet ?? starter(job.lines, [job.title?.lead, job.title?.key].filter(Boolean).join(' '))), scenes: P.scenes }, chk = direct(next, job.lines, job.duration);
  if (!sheet) next.set = {};
  await mkdir(join(dir, 'dk09'), { recursive: true });
  await writeFile(file, JSON.stringify(next, null, 1) + '\n');
  console.log(`\nใส่ลงใบกำกับแล้ว: dk09/${ep}.json${chk.problems.length ? `\nต้องแก้ ${chk.problems.length} จุด\n  ` + chk.problems.join('\n  ') : ''}`);
}
console.log(`\nนี่คือร่าง: อ่านคำพูดทั้งคลิป แก้คำใน head ให้คม ตัดฉากที่ไม่ช่วยเล่าเรื่องออก แล้วสั่ง ${me} sheet ดูภาพก่อน make`);

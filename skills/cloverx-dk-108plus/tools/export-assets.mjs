#!/usr/bin/env node
// Make (or refresh) the shared asset kit that every DK skill on this machine reads first:
//   node tools/export-assets.mjs [destination]   (default ~/.claude/skills/cloverx-dk-assets)
// It holds fonts/, products/, sfx/, models/ and a README. DK-108 Plus keeps its own copies as a fallback,
// so removing the kit never breaks a render. DK-104 (the team edition of DK-108 Plus) reads the same kit.
import { cp, mkdir, writeFile, readdir } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { KINDS } from '../lib/assets.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dest = resolve(process.argv[2] || join(homedir(), '.claude', 'skills', 'cloverx-dk-assets'));
await mkdir(dest, { recursive: true });
const counts = {};
for (const [kind, rel] of Object.entries(KINDS)) {
  await cp(join(ROOT, rel), join(dest, kind), { recursive: true, force: false, errorOnExist: false });
  counts[kind] = (await readdir(join(dest, kind))).length;
}
await writeFile(join(dest, 'README.md'), `# CloverX DK assets (ใช้ร่วมกันทุกสกิล DK)

ฟอนต์ ภาพสินค้า เสียงประกอบ และโมเดล ที่ DK-108 Plus และ DK-104 อ่านจากที่นี่ก่อน ถ้าไม่มีจึงใช้ของในสกิลตัวเอง
เพิ่มหรือเปลี่ยนภาพสินค้าที่นี่ที่เดียว ทุกสกิลเห็นพร้อมกัน (ชื่อไฟล์ต้องตรงกับ library/keywords.json ของสกิล)

- fonts/ (${counts.fonts}) · products/ (${counts.products}) · sfx/ (${counts.sfx}) · models/ (${counts.models})
- ย้ายที่ได้: ตั้ง CLOVERX_DK_ASSETS=<โฟลเดอร์>
- สร้างใหม่หรือเติมของ: node <DK-108 Plus>/tools/export-assets.mjs (ไม่ทับไฟล์ที่มีอยู่แล้ว)
`);
console.log('shared assets →', dest, counts);

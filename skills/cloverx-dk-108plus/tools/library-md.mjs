// library/looks.json → docs/library.md (the catalog in one table per category)
import { readFile, writeFile } from 'node:fs/promises';
const L = JSON.parse(await readFile(new URL('../library/looks.json', import.meta.url), 'utf8'));
const mood = Object.fromEntries(L.moods.map(m => [m.id, m.name])), when = Object.fromEntries(L.when.map(w => [w.id, w.name]));
let md = `# คลังสไตล์ DK-108 Plus (${L.looks.length} แบบ)\n\nสร้างจาก \`library/looks.json\` ด้วย \`node tools/library-md.mjs\` อย่าแก้ไฟล์นี้ด้วยมือ\n\nใช้ id ในช่อง \`allow\` (ใช้เฉพาะแบบนี้) หรือ \`block\` (ห้ามใช้) ของค่าตั้ง · ⚡ = ความแรง · 👤 = ต้องตัดตัวคน (ตัวหนังสืออยู่หลังคน)\n`;
for (const c of L.categories) {
  md += `\n## ${c.icon} ${c.name} (\`${c.id}\`)\n${c.desc}\n\n| id | ชื่อ | ทำอะไร | โทน | ใช้ตอน | ⚡ |\n|---|---|---|---|---|---|\n`;
  for (const l of L.looks.filter(x => x.cat === c.id))
    md += `| \`${l.id}\` | ${l.name}${l.needs?.includes('cutout') ? ' 👤' : ''} | ${l.desc} | ${l.tags.map(t => mood[t]).join(' ')} | ${l.when.map(w => when[w]).join(' ')} | ${'⚡'.repeat(l.energy)} |\n`;
}
await writeFile(new URL('../docs/library.md', import.meta.url), md);
console.log('docs/library.md', L.looks.length);

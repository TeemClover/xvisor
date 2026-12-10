// What happened to the looks that play with the background, clip after clip, so the next clip knows before it starts.
// One file beside the footage ledger (<ledger>/dk09-bg.json): every time such a look went into a full render, how the
// shot measured, and whether a person took the look out again. lib/bgcheck.mjs turns that into limits per look.
// The record is this machine's own; nothing is sent anywhere.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ledgerHome } from './ledger.mjs';
import { BG_LIMITS, capFor, learnedLimits, scoreOf, whyText } from './bgcheck.mjs';

const KEEP = 3000;
export const memoryFile = () => join(ledgerHome(), 'dk09-bg.json');

export async function loadMemory(file = memoryFile()) {
  try {
    const m = JSON.parse(await readFile(file, 'utf8'));
    if (m?.v === 1 && Array.isArray(m.uses)) return m;
  } catch { /* none yet */ }
  return { v: 1, uses: [] };
}
export async function saveMemory(mem, file = memoryFile()) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ v: 1, uses: mem.uses.slice(-KEEP) }, null, 1));
}

/**
 * A clip was rendered in full: remember the background looks in it (plan.style.bg.used). ref names the render
 * ("cut-tom/S01-s21"); rendering it again replaces what it said before, and a look someone had taken out stays marked.
 */
export function noteUses(mem, ref, used, at = new Date().toISOString()) {
  const old = mem.uses.filter(u => u.ref === ref);
  mem.uses = mem.uses.filter(u => u.ref !== ref);
  for (const u of used ?? []) {
    if (!BG_LIMITS[u.kind] || u.flick == null) continue;   // a shot nobody measured teaches nothing
    const was = old.find(o => o.g === u.g && o.look === u.look);
    mem.uses.push({ ref, g: u.g, look: u.look, kind: u.kind, t: u.t, flick: u.flick, soft: u.soft, move: u.move, score: scoreOf(u, u.kind), at, ...(was?.bad ? { bad: was.bad } : {}) });
  }
  // a look taken out and gone from the new design is still a lesson
  for (const o of old) if (o.bad && !mem.uses.some(u => u.ref === ref && u.g === o.g && u.look === o.look)) mem.uses.push(o);
  return mem;
}

/** A person took the piece out (or swapped its look): every background look of that piece in that render went wrong. */
export function markBad(mem, ref, g, how = 'drop', at = new Date().toISOString()) {
  const hit = mem.uses.filter(u => u.ref === ref && String(u.g) === String(g) && !u.bad);
  for (const u of hit) u.bad = { how, at };
  return hit;
}
export function markOk(mem, ref, g) {
  const hit = mem.uses.filter(u => u.ref === ref && String(u.g) === String(g) && u.bad);
  for (const u of hit) delete u.bad;
  return hit;
}

/** What has been learned, in lines for a person. */
export function memoryLines(mem, lib) {
  const name = id => lib?.looks?.find(l => l.id === id)?.name ?? id;
  const by = new Map();
  for (const u of mem.uses) (by.get(u.look) ?? by.set(u.look, []).get(u.look)).push(u);
  if (!by.size) return ['ยังไม่มีบันทึก: ยังไม่เคยเรนเดอร์คลิปเต็มที่มีแบบเล่นกับพื้นหลัง'];
  const moved = learnedLimits(mem);
  const out = [`บันทึกแบบที่เล่นกับพื้นหลัง ${mem.uses.length} ครั้ง ใน ${new Set(mem.uses.map(u => u.ref)).size} คลิป`];
  for (const [id, list] of [...by].sort((a, b) => b[1].length - a[1].length)) {
    const bad = list.filter(u => u.bad), cap = capFor(list.map(u => ({ score: u.score, bad: !!u.bad })));
    const verdict = cap === 0 ? 'ระบบเลิกเลือกเอง (ถูกเอาออกแม้ช็อตนิ่ง)' : cap < 1 ? `เข้มขึ้น เหลือ ${Math.round(cap * 100)}% ของเกณฑ์` : cap > 1 ? `ผ่อนลง เป็น ${Math.round(cap * 100)}% ของเกณฑ์` : 'เกณฑ์เดิม';
    out.push(`- ${name(id)} (${id}): ใช้ ${list.length} ครั้ง ถูกเอาออก ${bad.length} · ${verdict}`);
    for (const u of bad.slice(-3)) out.push(`    เอาออกที่ ${u.ref} ชิ้น ${u.g} (${whyText(['flick', 'soft', 'move'].filter(k => u[k] > BG_LIMITS[u.kind][k] * 0.7)) || 'ช็อตวัดได้ว่านิ่ง'})`);
  }
  if (!Object.keys(moved).length) out.push('ยังไม่มีแบบไหนถูกปรับเกณฑ์');
  return out;
}

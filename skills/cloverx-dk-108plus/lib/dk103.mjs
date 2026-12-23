// DK-103 → DK-108 Plus bridge. DK-103 (rv make) has already done everything except the text: framing on the face,
// soft zoom, cut-ins, product inserts, music, sound effects, loop ending (build/<EP>/base.mov + mix.wav).
// Its timeline.json says what is said when (word times, *key* words), the title, the name tag and every cut.
// DK-108 Plus takes those, draws its own text, and keeps DK-103's picture and sound.
import { EDITION } from './edition.mjs';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir, symlink, copyFile, readdir, stat, rm, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { ACC, HD_TAGS, HD_ARGS, matrixOf } from './color.mjs';

export function findKit() {
  // DK-103 next to this skill first (the X-VISOR kit keeps skills/cloverx-dk-103 and skills/cloverx-dk-108 side by side)
  const c = [process.env.DK103_KIT, join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'cloverx-dk-103', 'kit'), join(homedir(), '.claude/skills/cloverx-dk-103/kit'), join(homedir(), 'Claude/xvisor/skills/cloverx-dk-103/kit')];
  return c.find(p => p && existsSync(join(p, 'render.mjs')));
}

export async function fromDk103(project, ep, { ffmpeg = 'ffmpeg', work } = {}) {
  const dir = resolve(project), b = join(dir, 'build', ep);
  const tlFile = join(b, 'timeline.json');
  if (!existsSync(tlFile) || !existsSync(join(b, 'base.mov'))) throw new Error(`ยังไม่มีภาพของตอน ${ep} — รัน DK-103 ก่อน: rv make ${ep} (ในโฟลเดอร์ ${dir})`);
  const tl = JSON.parse(await readFile(tlFile, 'utf8'));
  let video = join(b, 'base.mov');
  // DK-103 extras drawn in its own overlay (product cards, phone mock-ups, chips, end card) — keep them, minus its text
  const extras = (tl.cards || []).length || (tl.apps || []).length || (tl.chips || []).length || tl.end;
  if (extras) video = await overlayWithoutText(b, tl, { ffmpeg, work });
  return { ...jobOf(tl, ep, dir), video, audio: join(b, 'mix.wav') };
}

// DK-103's timeline.json → the job DK-108 Plus designs from (no files touched: the Editor Note draft reads a clip this way too)
export function jobOf(tl, ep, dir) {
  const head = tl.head || [];
  // every person DK-103 names (tag=True on a piece): a clip of several people gets a name tag for each of them
  const tags = (tl.tags || (tl.tag ? [tl.tag] : [])).filter(t => t?.name).map(t => ({ name: t.name, role: [t.role, t.job].filter(Boolean).join(' · '), t0: t.t0, dur: t.dur }));
  // an insert DK-103 left for DK-108 Plus to show behind the person (fit "behind": not drawn into base.mov, so no cut there)
  const isBehind = i => i.fit === 'behind' || i.fit === 'behind-card';
  const insertEdges = (tl.inserts || []).filter(i => !isBehind(i)).flatMap(i => [i.t0, i.t0 + i.dur]);
  return {
    name: ep, project: dir, outDir: join(dir, 'exports', EDITION.out),
    width: 1080, height: 1920, fps: 30, duration: tl.total, brand: tl.brand || 'habix',
    cutout: true, bridge: true,
    title: head.length ? { lead: head.length > 1 ? head[0] : '', key: head.at(-1), sub: tl.kicker || '' } : null,
    nameTag: tags[0] ?? null,
    ...(tags.length > 1 ? { nameTags: tags } : {}),
    cuts: [...(tl.cuts || []), ...insertEdges],
    lines: (tl.subs || []).map(s => ({ t0: s.t0, t1: s.t1, big: !!s.big, words: s.words.map(w => ({ w: w.w, t: w.t, k: !!w.k })) })),
    loop: !!tl.loop, body: tl.body ?? tl.total,
    behind: (tl.inserts || []).filter(isBehind).map(i => ({ file: i.file, t: i.t0, dur: i.dur, ...(i.fit === 'behind-card' ? { as: 'card' } : {}), ...(i.ss ? { ss: i.ss } : {}) })),
    // areas DK-103 already uses (product cards, phone mock-ups): DK-108 Plus keeps its text out of them
    reserved: [
      ...(tl.cards || []).map(c => ({ t0: c.t0, t1: c.t0 + c.dur, zones: c.side === 'left' ? ['L1', 'L2'] : c.side === 'right' ? ['R1', 'R2'] : ['center', 'L2', 'R2'] })),
      ...(tl.apps || []).map(a => ({ t0: a.t0, t1: a.t0 + (a.dur ?? 3.5), zones: ['L1', 'L2', 'center'] })),
    ],
    // what the Editor Note draft says about the cut itself (lib/note.mjs): shots, picture inserts, the end card
    dk103: {
      cuts: tl.cuts || [],
      inserts: (tl.inserts || []).map(i => ({ slot: i.slot, file: i.file, t0: i.t0, dur: i.dur, ...(i.fit ? { fit: i.fit } : {}), ...(i.warn ? { warn: i.warn } : {}), ...(i.bfaf ? { bfaf: true } : {}) })),
      pieces: (tl.pieces || []).map(p => ({ slot: p.slot, q: !!p.q, o0: p.o0, o1: p.o1 })),
      end: tl.end ? { title: tl.end.title ?? '', sub: tl.end.sub ?? '' } : null,
    },
  };
}

// render DK-103's overlay with its headline, subtitles, name tag and top/bottom dark scrims hidden (15 Dec 2026: the scrims made every DK-108 Plus clip look dark), then lay it on base.mov
// what DK-108 Plus hides in DK-103's overlay. Changing it changes HIDE_RECIPE, so every base_dk09.mov made the old way is made again
export const HIDE = '#head,.sub,#tag,#kick,#scrimT,#scrimB';
const HIDE_RECIPE = 'hide3:' + HIDE;   // 3 = HD colours (lib/color.mjs)
async function overlayWithoutText(b, tl, { ffmpeg, work }) {
  const kit = findKit();
  const out = join(b, 'base_dk09.mov'), recipeFile = join(b, 'base_dk09.json');
  // made already, the same way, and nothing changed since → reuse (one made before the recipe was written down is old: the dark scrims are in it)
  if (existsSync(out) && existsSync(recipeFile)) {
    const [o, t, bm] = await Promise.all([out, join(b, 'timeline.json'), join(b, 'base.mov')].map(f => stat(f)));
    const r = JSON.parse(await readFile(recipeFile, 'utf8').catch(() => '{}'));
    if (r.recipe === HIDE_RECIPE && o.mtimeMs > t.mtimeMs && o.mtimeMs > bm.mtimeMs) return out;
  }
  if (!kit) { console.warn('⚠ ไม่พบ kit ของ DK-103 — การ์ดสินค้า/ฉากปิดของ DK-103 จะไม่ขึ้น (ตั้ง DK103_KIT=<path>/kit)'); return join(b, 'base.mov'); }
  const tmp = join(work, 'kit103'); await mkdir(tmp, { recursive: true });
  for (const f of await readdir(kit)) {
    if (['overlay.html', 'render.mjs'].includes(f)) continue;
    if (!existsSync(join(tmp, f))) await symlink(join(kit, f), join(tmp, f));
  }
  await copyFile(join(kit, 'render.mjs'), join(tmp, 'render.mjs'));
  const html = (await readFile(join(kit, 'overlay.html'), 'utf8')).replace('</style>', `${HIDE}{display:none!important}</style>`);
  await writeFile(join(tmp, 'overlay.html'), html);
  console.log('วาดการ์ดสินค้า/ฉากปิดของ DK-103 (ไม่มีตัวหนังสือ) ครั้งเดียวต่อตอน …');
  const r = spawnSync(process.execPath, [join(tmp, 'render.mjs'), b], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status) throw new Error('DK-103 overlay ไม่ผ่าน');
  // both pictures to HD colours before they meet: a kit from before 22 ธ.ค. 2569 writes them untagged in the old SD matrix
  const probe = ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1'), hd = f => `scale=in_color_matrix=${matrixOf(join(b, f), probe, true)}:in_range=tv:out_color_matrix=bt709:out_range=tv:${ACC}`;
  const c = spawnSync(ffmpeg, ['-v', 'error', '-y', '-i', join(b, 'base.mov'), '-i', join(b, 'overlay.mov'), '-filter_complex', `[0:v]${hd('base.mov')},format=yuv444p[b];[1:v]${hd('overlay.mov')},format=yuva444p[o];[b][o]overlay=0:0:format=yuv444,format=yuv420p,${HD_TAGS}`,
    '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', ...HD_ARGS, '-f', 'mov', out + '.part'], { stdio: 'inherit' });
  await rm(join(b, 'overlay.mov'), { force: true });   // ProRes 4444 is ~2 GB a clip: DK-103 deletes it too
  if (c.status) throw new Error('รวมภาพ DK-103 ไม่ผ่าน');
  await rename(out + '.part', out);   // only a finished file gets the real name (the cache trusts it)
  await writeFile(recipeFile, JSON.stringify({ recipe: HIDE_RECIPE, at: new Date().toISOString() }));
  return out;
}

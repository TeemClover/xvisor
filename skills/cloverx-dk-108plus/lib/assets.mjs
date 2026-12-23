// Assets the DK skills share (DK-108 Plus now, DK-104 later): fonts, product pictures, sound effects, models.
// One shared folder serves every DK skill on a machine, so a new picture or font is added once:
//   1. $CLOVERX_DK_ASSETS                      (set it to point anywhere)
//   2. ~/.claude/skills/cloverx-dk-assets      (the shared kit, made with tools/export-assets.mjs)
//   3. this skill's own folders                (fonts/ assets/products/ sfx/ models/) — always the fallback
// Same name in two places: the shared one wins, so the team can update a picture without touching the skill.
import { existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { XVISOR } from './edition.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const KINDS = { fonts: 'fonts', products: join('assets', 'products'), logos: join('assets', 'logos'), sfx: 'sfx', models: 'models' };
export function sharedRoot() {
  return [process.env.CLOVERX_DK_ASSETS, join(homedir(), '.claude', 'skills', 'cloverx-dk-assets')].find(p => p && existsSync(p)) ?? null;
}
export function assetDirs(kind) {
  const shared = sharedRoot();
  return [shared && join(shared, kind), join(ROOT, KINDS[kind])].filter(d => d && existsSync(d));
}
export function findAsset(kind, name) {
  if (!name || name.includes('..')) return null;
  for (const d of assetDirs(kind)) { const f = join(d, name); if (existsSync(f)) return f; }
  return null;
}
// ---------- the company typeface ----------
// CloverX's own work is set in CompanyFont (bought for the company's own production; ทีม 17 Dec 2026). The licence
// is for making the company's work, not for handing the font on, so:
//   · the font files are never part of a skill, a repo or a web page. They sit in the shared asset kit of each
//     company machine (<kit>/fonts/CompanyFont-*.ttf, put there by `./dk108plus font install <the bought folder>`)
//   · the X-VISOR editions never use it, whatever is on the machine: they stay on Kanit
//   · a company machine without the files draws Kanit and says so, loudly
// Medium is the weight of nearly everything (body, captions, name tags: any weight a look asks for up to 700);
// Bold and Black are for the words a look makes heavy.
// Drawn at 131% with Kanit's own ascent and descent, a line of CompanyFont stands exactly where the same line of
// Kanit stood: same baseline, same height of a Thai letter, same room for the marks above it, about 90% as wide
// (measured in Chrome, 17 Dec 2026). So every look keeps its layout, and nothing has to be re-measured.
export const BRAND = {
  family: 'CompanyFont',
  faces: [['CompanyFont-Med.ttf', '100 700', 'Med'], ['CompanyFont-Bold.ttf', '701 850', 'Bold'], ['CompanyFont-Black.ttf', '851 900', 'Black']],
  adjust: 'size-adjust:131%;ascent-override:84%;descent-override:30.2%;line-gap-override:0%',
};
// @font-face rules for a page that gets its fonts from `base` (the renderer's own server: "/fonts/")
// The font lowers a tone mark that has no vowel under it (บ้ ว้ ต้) and moves marks off tall letters (ป้ ฝ้) with its
// "liga" feature. A browser turns that feature off wherever letter-spacing is not zero, and the marks then float a
// line too high (seen 17 Dec 2026 in every title with letter-spacing). So the page asks for it outright.
export const BRAND_FEATURES = '*{font-feature-settings:"liga" 1}';
export const brandCss = (base = '/fonts/') => BRAND.faces.map(([f, w]) => `@font-face{font-family:"${BRAND.family}";src:url('${base}${f}');font-weight:${w};${BRAND.adjust}}`).join('\n') + '\n' + BRAND_FEATURES;
// → { family, css, dir } when this copy may use the company typeface and the files are on the machine; else null
// (why: 'xvisor' = an X-VISOR edition · 'off' = DK_FONT=kanit · 'missing' = the files are not installed)
export function brandFont() {
  if (XVISOR) return { use: false, why: 'xvisor' };
  if (String(process.env.DK_FONT || '').toLowerCase() === 'kanit') return { use: false, why: 'off' };
  const files = BRAND.faces.map(([f]) => findAsset('fonts', f));
  if (files.some(f => !f)) return { use: false, why: 'missing', missing: BRAND.faces.filter((_, i) => !files[i]).map(([f]) => f) };
  return { use: true, family: BRAND.family, css: brandCss(), dir: dirname(files[0]) };
}
// the PostScript name a .ttf gives itself (its own name table: file names differ from one download to the next, and
// the family name alone does not tell the upright face from the condensed, extended and italic ones)
export function fontInfo(buf) {
  if (buf.length < 12) return null;
  const n = buf.readUInt16BE(4), out = { family: '', ps: '', weight: 0 };
  for (let i = 0; i < n; i++) {
    const p = 12 + i * 16; if (p + 16 > buf.length) return null;
    const tag = buf.toString('latin1', p, p + 4), off = buf.readUInt32BE(p + 8);
    if (tag === 'OS/2' && off + 6 <= buf.length) out.weight = buf.readUInt16BE(off + 4);
    if (tag === 'name' && off + 6 <= buf.length) {
      const cnt = buf.readUInt16BE(off + 2), so = buf.readUInt16BE(off + 4);
      for (let k = 0; k < cnt; k++) {
        const r = off + 6 + k * 12; if (r + 12 > buf.length) break;
        const pid = buf.readUInt16BE(r), nid = buf.readUInt16BE(r + 6), len = buf.readUInt16BE(r + 8), o = off + so + buf.readUInt16BE(r + 10);
        if ((nid !== 1 && nid !== 6) || o + len > buf.length) continue;
        const raw = buf.subarray(o, o + len), s = pid === 1 ? raw.toString('latin1') : Buffer.from(raw).swap16().toString('utf16le');
        if (nid === 1 && !out.family) out.family = s.trim();
        if (nid === 6 && !out.ps) out.ps = s.trim();
      }
    }
  }
  return out;
}
// where the files go on this machine: the shared kit every DK skill reads (made if it is not there yet)
export const brandDir = () => join(process.env.CLOVERX_DK_ASSETS || join(homedir(), '.claude', 'skills', 'cloverx-dk-assets'), 'fonts');

// URL paths the engine page asks for → kind
export const ROUTES = [['/fonts/', 'fonts'], ['/assets/products/', 'products'], ['/assets/logos/', 'logos'], ['/sfx/', 'sfx'], ['/models/', 'models']];

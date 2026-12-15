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
// URL paths the engine page asks for → kind
export const ROUTES = [['/fonts/', 'fonts'], ['/assets/products/', 'products'], ['/assets/logos/', 'logos'], ['/sfx/', 'sfx'], ['/models/', 'models']];

// Which edition this copy is: the team's DK-108 Plus, or DK-108 for X-VISORs (package.json "edition": "xvisor", set by
// tools/pack-xvisor.mjs). Only names differ: the command, the output folder, the settings line.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

let ed = '';
try { ed = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).edition ?? ''; } catch {}
// "xvisor-plus" = DK-108 Plus: the same X-VISOR edition with everything unlocked (special scenes included).
export const XVISOR = ed === 'xvisor' || ed === 'xvisor-plus';
export const PLUS = ed === 'xvisor-plus';
export const EDITION = PLUS ? { code: 'DK-108 Plus', cmd: 'dk108plus', out: 'dk108plus' }
  : XVISOR ? { code: 'DK-108', cmd: 'dk108', out: 'dk108' } : { code: 'DK-108 Plus', cmd: 'dk09', out: 'dk09' };

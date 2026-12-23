// Which folder of work/ keeps a clip's frames, its render and its plan (22 ธ.ค. 2569).
// It used to be work/<name>, and two projects may both have a clip called K02 (a new draft made in a new project folder): the
// second one wrote over the first one's frames, and a change to the first clip then had to be drawn again from nothing.
// Now the folder belongs to the project that made it: owner.txt inside says which. Another project with a clip of the same name
// gets work/<name>~<4 letters>. A folder from before this rule has no owner.txt: the frames' own stamp tells whose it is.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

export const safeName = s => String(s).replace(/[^\w.-]+/g, '_');
const read = f => { try { return readFileSync(f, 'utf8'); } catch { return null; } };

// whose folder is it → true (this owner's), false (somebody else's), null (nobody has said)
export function ownedBy(dir, owner) {
  const o = read(join(dir, 'owner.txt'))?.trim(); if (o) return o === owner;
  const s = read(join(dir, 'src', 'stamp.json')); if (!s) return null;
  try { const v = JSON.parse(s)[0], file = Array.isArray(v) ? v[0] : v; return typeof file === 'string' ? file === owner || file.startsWith(owner + sep) : null; } catch { return null; }
}

// the key of a clip: work/<key> its frames · work/<key>-s<seed> its renders. owner = the DK-103 project folder (or the video of a job file)
export function workKey(work, name, owner, { claim = false } = {}) {
  const base = safeName(name); if (!owner) return base;
  const who = resolve(owner), own = `${base}~${createHash('md5').update(who).digest('hex').slice(0, 4)}`;
  const key = existsSync(join(work, own)) || ownedBy(join(work, base), who) === false ? own : base;
  if (claim) { const dir = join(work, key); mkdirSync(dir, { recursive: true }); if (!existsSync(join(dir, 'owner.txt'))) writeFileSync(join(dir, 'owner.txt'), who + '\n'); }
  return key;
}

// the folder of one render back to its parts: "K02~3f1a-s7" → { key: "K02~3f1a", name: "K02", seed: 7 }
export function renderOf(folder) {
  const m = /^(.+)-s(\d+)$/.exec(folder); if (!m) return null;
  return { key: m[1], name: m[1].replace(/~[0-9a-f]{4}$/, ''), seed: Number(m[2]) };
}

// DK-108 Plus settings: defaults ← mood preset ← what the person set (web panel "dk108plus {...}" line, --set, or plan.settings)
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
export function merge(a, ...rest) {
  const out = structuredClone(a ?? {});
  for (const b of rest) {
    if (!b) continue;
    for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : structuredClone(v);
  }
  return out;
}

// "dk108plus {...}" (or "dk108plus={...}", or "dk108 {...}" / "dk108plus {...}" from the X-VISOR panels) anywhere in a message → settings object
export function parseLine(text) {
  const m = /dk(?:09|108(?:plus)?)\s*=?\s*(\{.*\})/s.exec(text || '');
  if (!m) return null;
  // the JSON ends at the matching brace
  let depth = 0, end = -1;
  const s = m[1];
  for (let i = 0; i < s.length; i++) { if (s[i] === '{') depth++; else if (s[i] === '}' && --depth === 0) { end = i; break; } }
  return JSON.parse(s.slice(0, end + 1));
}

// key=value pairs from the command line: --set density=0.8 --set cuts.fx=cut-whip,cut-flash --set captions.on=false
export function parseSets(list) {
  const out = {};
  for (const kv of list) {
    const i = kv.indexOf('=');
    if (i < 0) continue;
    const path = kv.slice(0, i).split('.'), raw = kv.slice(i + 1);
    let v = raw;
    if (raw === 'true' || raw === 'false') v = raw === 'true';
    else if (raw === 'null') v = null;
    else if (raw !== '' && !isNaN(Number(raw))) v = Number(raw);
    else if (raw.includes(',') || ['allow', 'block', 'fx', 'palette'].includes(path.at(-1))) v = raw.split(',').filter(Boolean);
    let o = out;
    path.slice(0, -1).forEach(p => { o = o[p] ??= {}; });
    o[path.at(-1)] = v;
  }
  return out;
}

const MOOD_BY_BRAND = { habix: ['premium', 'punchy', 'calm', 'news'], routinex: ['premium', 'punchy', 'fun'], xircle: ['premium', 'punchy', 'news', 'minimal'], lucky: ['fun', 'punchy'], cloverx: ['premium', 'news', 'minimal'] };

// final settings for one render; R = seeded random (for mood "auto")
export function resolve(lib, user = {}, R, brandHint) {
  const def = lib.settings;
  let mood = user.mood ?? def.mood;
  const brand = (user.brand && user.brand !== 'auto') ? user.brand : (brandHint || 'habix');
  if (mood === 'auto') mood = R.pick(MOOD_BY_BRAND[brand] ?? ['premium', 'punchy', 'calm']);
  const preset = lib.presets.moods.find(m => m.id === mood) ?? {};
  const s = merge(def, preset.set, user);
  s.mood = mood; s.brand = brand; s.tagBoost = preset.tagBoost ?? {};
  // the web panel resets a mood's values to the defaults when another mood is picked: roles comes back as
  // {key: null, …} rather than null. Colours by role only when there is a key colour to give.
  if (!s.roles || typeof s.roles.key !== 'string') s.roles = null;
  return s;
}

// a mood's preview (thumbnail and hover preview show the same design): safe picks of that mood, a short title, no
// whole-frame scene (those look the same in every mood)
export const moodThumb = id => ({ mood: id, variety: 0.15, title: { on: true, secs: 2.2 }, fx: { on: false } });

// one look on its own, at the moments the designer would pick for it (previews and thumbnails: same clip, same moments)
export function isolate(look) {
  const off = { title: { on: false }, captions: { on: false }, hero: { on: false, kicker: false }, lines: 'off', numbers: false, products: false, accents: false,
    nameTag: false, cuts: { on: false }, fx: { on: false }, sfx: { on: false }, density: 0.5, variety: 1, only: look.cat };
  const id = look.id;
  const by = {
    title: { title: { on: true, secs: 4, ...(id === 'title-card' ? { card: true } : {}) }, allow: [id] },
    hero: { hero: { on: true, behind: true }, allow: [id], density: 0.45 },
    number: { hero: { on: true, behind: true }, numbers: true, allow: [id], density: 1 },
    product: { products: true, allow: [id] },
    caption: { captions: { on: true, style: id } },
    line: { lines: 'on', allow: [id] },
    accent: { hero: { on: true, behind: true, kicker: true }, accents: true, allow: [id, id === 'acc-ring' ? 'hero-behind' : 'hero-center'], density: 0.45 },
    nametag: { nameTag: true, allow: [id] },
    cut: { cuts: { on: true, fx: [id], punchIn: false, strength: 1 } },
    fx: { fx: { on: true, max: 1 }, allow: [id] },
  };
  return merge(off, by[look.cat] ?? {});
}

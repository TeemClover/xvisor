// Params for the effects of "CloverX FX 46" pack that DK-108 Plus can drive on its own.
// Each builder turns a director moment into the params that effect's demo()/run() expects, in CLIP time.
// Phrases the engine looks up with word_at() must exist in the clip's words.json (fx46.mjs writes every word
// and every subtitle line there). Isomorphic: no fs.
import { emW } from './director.mjs';
const PAD = 0.6;   // the effect starts this long before the word lands

export const FX46 = {
  spotlight: (m, c) => ({ t0: m.wordT - PAD, dur: 2.75, on: m.word, words: [...(m.kicker ? [[m.kicker, '#FFFFFF']] : []), [m.word, c.accent]] }),
  god_rays: m => ({ t0: Math.max(m.t0 - 0.3, m.wordT - 1.2), dur: 3.4, on: m.word, dim_from: m.line, text: m.word, y: 1440 }),
  rack_focus: m => ({ t0: m.wordT - PAD, dur: 3.0, on: m.word, title: m.word, sub: m.kicker || '', hold: 1.0, y: 1060, size: [...m.word].length > 9 ? 130 : 190 }),
  stat_stack: m => ({ t0: m.count.t - PAD, dur: 2.75, num: String(m.count.to), unit: m.count.suffix || '', t_num: m.count.t, t_unit: m.count.t + 0.25,
    small_pre: m.kicker ? m.kicker + ' ' : '', small_b: '' }),
  odometer: m => { const d = String(m.count.to).padStart(3, '0').split('').map(Number); return { t0: m.count.t - 0.9, dur: 3.0, label: m.count.suffix || '', tag: m.kicker || '', tag_at: m.t0, digits: d, lands: d.map((_, i) => m.count.t + i * 0.22) }; },
  checklist: m => ({ t0: m.items[0].t - PAD, dur: Math.min(5, m.items.at(-1).t - m.items[0].t + 2.2), items: m.items.map(x => [x.label, x.t + 0.15]), mark: 'check', strike: false, title: '' }),
  chip_row: m => ({ t0: m.items[0].t - PAD, dur: Math.min(5, m.items.at(-1).t - m.items[0].t + 2.0), y: 1450, chips: chipLabels(m.items).map((label, i) => [label, m.items[i].t, 'up']) }),
  word_pile: m => ({ t0: m.items[0].t - PAD, dur: Math.min(5, m.items.at(-1).t - m.items[0].t + 2.4), items: m.items.map(x => [x.label, x.t]), floor: 1600 }),
};
// The chip row is one line across the 1080 frame: each chip is 158 px of icon and padding plus its text at 58 px,
// 26 px apart (the pack's chip_row.html). Full names when they fit, else the short names from keywords.json
// ("Protein HMB+" → "Protein"), else the row does not fit and another look takes the moment.
const rowW = labels => labels.reduce((w, l) => w + 158 + emW(l) * 58, 0) + 26 * (labels.length - 1);
export function chipLabels(items, max = 1000) {
  const full = items.map(x => x.label), short = items.map(x => x.short || x.label);
  return rowW(full) <= max ? full : rowW(short) <= max ? short : null;
}
// Every effect is written for an ideal window; a short shot may not have it. The least it needs to still read:
// seconds before its first anchor (the word, the number, the first item) and after its last one.
export const FX46_NEED = { spotlight: [0.35, 1.5], god_rays: [0.5, 1.7], rack_focus: [0.4, 1.7], stat_stack: [0.35, 1.5], odometer: [0.6, 1.7], checklist: [0.3, 1.3], chip_row: [0.3, 1.3], word_pile: [0.3, 1.6] };
// squeeze the ideal window into [lo, hi] (the shot the moment sits in); null when even the least does not fit
export function fitWindow(engine, P, m, lo, hi) {
  const [a0, a1] = m.items ? [m.items[0].t, m.items.at(-1).t] : engine === 'stat_stack' || engine === 'odometer' ? [m.count.t, m.count.t + 0.3] : [m.wordT, m.wordT];
  const [pre, post] = FX46_NEED[engine] ?? [0.5, 1.7];
  const a = Math.max(P.t0, lo), b = Math.min(P.t0 + P.dur, hi);
  if (a > a0 - pre + 1e-6 || b < a1 + post - 1e-6) return null;
  return { ...P, t0: +a.toFixed(3), dur: +(b - a).toFixed(3) };
}

// which moments each auto effect can take
export const FX46_FITS = {
  spotlight: m => !!m.word, god_rays: m => !!m.word, rack_focus: m => !!m.word,
  stat_stack: m => !!m.count, odometer: m => !!m.count && m.count.to < 1000,
  // the chip row and the word pile sit in one line across the frame: only short lists fit
  checklist: m => m.items?.length >= 2,
  chip_row: m => m.items?.length >= 2 && m.items.length <= 3 && !!chipLabels(m.items),
  word_pile: m => m.items?.length >= 2 && m.items.every(x => [...x.label].length <= 12),
};

// shift every time in a param set by -a (the mini clip the engine renders starts at clip time a)
export function shiftParams(P, a) {
  const s = v => +(v - a).toFixed(3);
  const out = { ...P, t0: s(P.t0) };
  for (const k of ['t_num', 't_unit', 'tag_at']) if (typeof out[k] === 'number') out[k] = s(out[k]);
  if (out.lands) out.lands = out.lands.map(s);
  for (const k of ['items', 'chips']) if (Array.isArray(out[k])) out[k] = out[k].map(r => r.map((v, i) => (i === 1 ? s(v) : v)));
  return out;
}

// Can this picture take a look that plays with the background?
// Two kinds of look depend on what is behind the person (library/looks.json `bg`):
//   behind = a layer goes behind the person, so the person is cut out of every frame
//   scene  = the look draws on the room itself (a wall, the light, the depth), so the room has to hold still
// Both go wrong on footage whose background moves: a hand-held camera, people walking behind, a busy stage.
// The renderer measures every shot before the design is made (engine probeHeads, a pair of frames 0.1 s apart):
//   flick = how much the two person mattes disagree (0 = the cut-out holds, 0.2 = the edge jumps about)
//   move  = how much the picture changed where there is no person (0 = locked-off camera)
//   soft  = how much of the matte the model is unsure about (hair against a busy wall, a second person)
// gradeBg() turns the samples into one line per shot; holds() answers "may this look go here?".
// What happened afterwards is remembered (lib/bgmemory.mjs) and moves the limits look by look.
// Isomorphic: no node imports (the web preview and the selftest use it too).

/** The most a shot may measure for each kind of look. Calibrated on the tapes in docs/background.md. */
export const BG_LIMITS = {
  behind: { flick: 0.085, soft: 0.34, move: 0.05 },
  scene: { flick: 0.085, soft: 0.34, move: 0.014 },
};
export const BG_KINDS = Object.keys(BG_LIMITS);
export const BG_MODES = ['off', 'check', 'on'];

const pct = (list, p) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const r4 = v => (v == null ? null : +v.toFixed(4));

/**
 * One entry per shot from the head samples: the upper-quartile of each measure (a shot is as good as its
 * worse moments), and how many samples it rests on. Shots nobody measured come back with n = 0.
 */
export function gradeBg(heads, cuts, duration) {
  const edges = [0, ...[...(cuts || [])].filter(c => c > 0.05 && c < duration - 0.05).sort((a, b) => a - b), duration];
  const shots = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const t0 = edges[i], t1 = edges[i + 1];
    const s = (heads || []).filter(h => h.t >= t0 && h.t < t1 && typeof h.flick === 'number');
    shots.push({ t0: +t0.toFixed(3), t1: +t1.toFixed(3), n: s.length, flick: r4(pct(s.map(h => h.flick), 0.75)), move: r4(pct(s.map(h => h.move), 0.75)), soft: r4(pct(s.map(h => h.soft), 0.75)) });
  }
  return { v: 1, shots };
}

/** The shot a moment sits in (null outside the clip or when nothing was measured). */
export const shotAt = (bg, t) => bg?.shots?.find(s => t >= s.t0 - 1e-6 && t < s.t1 + 1e-6) ?? null;

/**
 * May a look of this kind go on the shot at t?
 *   'ok'      every measure is under the limit
 *   'risky'   one is over it (which one is in `why`)
 *   'unknown' the shot was not measured (no picture, a job written by hand)
 * `limits` are the kind's limits, already moved by what was learned for that look.
 */
export function holds(bg, t, kind, limits = BG_LIMITS[kind]) {
  const s = shotAt(bg, t);
  if (!s || !s.n || !limits) return { state: 'unknown', shot: s, why: [] };
  const why = ['flick', 'soft', 'move'].filter(k => s[k] != null && limits[k] != null && s[k] > limits[k]);
  return { state: why.length ? 'risky' : 'ok', shot: s, why };
}

const WHY = { flick: 'ขอบตัวคนสั่น', soft: 'ตัดตัวคนไม่ขาด', move: 'พื้นหลังขยับ' };
/** "ขอบตัวคนสั่น · พื้นหลังขยับ" */
export const whyText = why => why.map(k => WHY[k] ?? k).join(' · ');

/** One word for a shot, for people: นิ่ง / พอใช้ / ไม่นิ่ง (worst kind decides). */
export function shotWord(s) {
  if (!s || !s.n) return 'ยังไม่ได้วัด';
  const over = k => ['flick', 'soft', 'move'].some(m => s[m] != null && s[m] > BG_LIMITS[k][m]);
  return over('behind') ? 'ไม่นิ่ง' : over('scene') ? 'พอใช้' : 'นิ่ง';
}

/** The whole clip in lines, for the terminal and the Editor Note. */
export function bgReport(bg) {
  const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  return (bg?.shots ?? []).map(s => `  ${clock(s.t0)}–${clock(s.t1)}  ${shotWord(s)}${s.n ? `  (ขอบ ${s.flick} · ไม่ชัด ${s.soft} · พื้นหลัง ${s.move})` : ''}`);
}

// ---------- what the uses of a look teach ----------

/** How close a shot is to the limits of a kind: 1 = exactly at the limit, 0.5 = half of it. The worst measure counts. */
export const scoreOf = (m, kind) => +Math.max(...['flick', 'soft', 'move'].map(k => (m?.[k] ?? 0) / BG_LIMITS[kind][k])).toFixed(3);

/**
 * `cap` scales a look's limits (1 = as calibrated). uses = [{ score, bad }], one per time the look went into a clip:
 * bad = a person took it out again (./dk108plus edit --drop / --look, or ./dk108plus bg bad).
 * - The cap comes down under the bad uses until at most a quarter of what it still lets through was taken out.
 * - Three uses that stayed in on shots harder than the limit (the check was off, or the look was locked in) lift the
 *   cap to the third hardest of them, never past 1.5, and never over a use that went wrong.
 * - 0 = it was taken out even on the calmest shots: the system stops picking it by itself.
 */
export function capFor(uses) {
  const bad = uses.filter(u => u.bad).map(u => u.score).sort((a, b) => a - b);
  const kept = uses.filter(u => !u.bad && u.score > 1).map(u => u.score).sort((a, b) => b - a);
  let cap = kept.length >= 3 && !bad.some(x => x <= kept[2]) ? Math.min(1.5, kept[2]) : 1;
  const rate = c => { const at = uses.filter(u => u.score <= c); return at.length ? at.filter(u => u.bad).length / at.length : 0; };
  for (const x of [...bad].reverse()) {
    if (rate(cap) <= 0.25) break;
    if (x <= cap) cap = +(x * 0.95).toFixed(3);
  }
  return rate(cap) > 0.25 ? 0 : cap;
}
/** A kind's limits scaled by a cap. */
export const limitsAt = (kind, cap) => Object.fromEntries(Object.entries(BG_LIMITS[kind]).map(([k, v]) => [k, +(v * cap).toFixed(4)]));

/** The looks whose limits have moved: { id: limits }. mem = { uses: [{ look, kind, score, bad? }] } (lib/bgmemory.mjs). */
export function learnedLimits(mem) {
  const by = new Map();
  for (const u of mem?.uses ?? []) if (u.look && BG_LIMITS[u.kind] && typeof u.score === 'number') (by.get(u.look) ?? by.set(u.look, []).get(u.look)).push(u);
  const out = {};
  for (const [id, list] of by) {
    const cap = capFor(list.map(u => ({ score: u.score, bad: !!u.bad })));
    if (cap !== 1) out[id] = { ...limitsAt(list[0].kind, cap), cap };
  }
  return out;
}

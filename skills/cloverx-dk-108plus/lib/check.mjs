// DK-108 Plus check: what a finished clip would come back from review for, found before it is sent (22 ธ.ค. 2569).
// A clip has to stop the thumb, hold the viewer and be understood. Every check below is one way it fails at that; every limit
// sits in LIMITS with where it comes from. Pure logic: no files, no ffmpeg, no Chrome. tools/check.mjs measures the file,
// reads the plan it was rendered from and prints; tools/selftest-check.mjs tests this file with made-up clips.
//
// 'bad' = fix it before sending · 'warn' = look at that second once · 'ok' = measured and fine.
// What the data cannot tell (a product held in the hand, an insert whose file name says nothing) is said as "not known",
// never as a fault: a check that cries wolf is a check nobody runs.
import { emW, normalise, findMoments } from './director.mjs';
import { fit as cut, tidy } from './note.mjs';
import { winAt, windowOf } from './window.mjs';
import { revealsOf } from './stages.mjs';

export const LIMITS = {
  // ---------- the file ----------
  width: 1080, height: 1920,          // 9:16 the way Reels, Shorts and TikTok take it
  length: 0.3, lengthBad: 1,          // s, file against plan: 27 of the 28 clips rendered in December are within 0.23
  black: 0.1,                         // s: a black flash is never wanted in a talking clip
  flash: 9,                           // grey levels the whole frame gets darker or brighter within 0.27 s of its own first frame
  gone: 0.35, goneBad: 0.25,          // s: a picture that comes and goes again within that is a leftover of another shot (ทีม 23 ธ.ค. 2569: an insert that jerks in its first frames; the ones sent back lasted 0.10 and 0.18)
  goneShare: 0.1, goneStep: 8, goneCalm: 0.35,   // both ends of it are clean cuts: that share of the frame and that much grey in ONE frame, and the frames around stay under that part of it (a whip, a flash of light, a dissolve spread over several frames)
  jerks: 6,                           // so many of them are told one by one, the rest in one line with their seconds: a cap must never hide one
  freeze: 1.2, freezeBad: 3,          // s without a single pixel moving (1.2 = the brief for this tool)
  // ---------- the sound ----------
  lufs: -14, lufsOff: 1, lufsBad: 3,  // YouTube plays at -14 LUFS: it turns a louder clip down (so too loud is never more than a warning), it never turns a quiet one up
  peak: -0.7, peakBad: 0,             // dBTP. EBU R 128 s1 (short clips) asks for -1; the meter and the AAC encoder may add 0.3
  quiet: 0.3, quietBad: 1,            // s of silence before the first sound; both of ทีม's model clips are heard from 0.0
  // ---------- the opening ----------
  word: 0.5, wordBad: 1.2,            // s, first word spoken (model clips: 0.0)
  text: 0.7, textBad: 1.5,            // s, first text all there: many watch the first seconds without sound
  change: 3.2, changeBad: 5,          // s, first change of picture: both model clips ทีม picked change at 3.2
  first: 5, firstChanges: 2,          // at least 2 changes (picture, big word, product) in the first 5 s
  open: 15,                           // s that count as the opening: a still picture that would only be a warning later is a fault here
  // ---------- the pace ----------
  still: 8, stillBad: 14, listed: 3,  // s on one picture. The model clips hold a shot 2.1 and 8.5 s on average; docs/behind.md asks for an insert after 10
  cutSeen: 0.12,                      // share of the frame a planned cut or picture must change to be seen at all (a jump cut in the same framing: 0.15)
  cutNear: 0.2, cutJump: 3,           // a planned cut is there when the picture changes within 0.2 s of it (a blur or a whip spreads it over some frames), or jumps right there by that many times what the frames around it do. Of 243 planned cuts in 18 clips of December the real ones jump by 3.4 or more, those with no cut in the picture by 2.8 at most
  slip: 0.7, slipCuts: 5,             // share (and least number) of the missing cuts that have a real one at one and the same distance: then the plan was made for another cut of the video
  insert: 3,                          // s that a suggested picture stays (the advice says 2-4)
  cut: 0.28, far: 16, pan: 0.4,       // a measured change: that share of the frame, by that much grey. Big words popping in reach 0.23, real cuts start at 0.4
  faceWide: 0.24, faceSame: 1.35,     // one framing all through: the head is narrower than that share of the frame, and never grows by more than that
  // ---------- the text ----------
  caption: 60, captionBad: 54,        // px on screen (size × type.scale): 60 and up, ทีม 16 ธ.ค. 2569
  speed: 20, speedBad: 30, speedLetters: 5,   // letters a second. Netflix's Thai guide: 17 for adults, 20 for the fullest captions, marks above and below not counted
  capShort: 0.5, capFew: 2,           // s a caption stays; one or two short (or slightly fast) ones happen in a well laid out clip
  capWide: 1.1,                       // a caption is one line and is never shrunk: the width estimate (made for the widest font weight, 5-20 % too wide for captions) as a share of the frame
  clash: 0.2, clashBad: 0.5,          // share of a piece of text that another one covers for 0.3 s or more
  bigShort: 0.8,                      // s a big word stays: under that it is a flicker
  kinds: 3,                           // kinds of big text in one clip: the goal is one family (ทีม 16 ธ.ค. 2569)
  top: 0.05, bottom: 0.78,            // share of the height the app's own buttons leave free (settings.safe.top / bottom when the plan has them)
  under: 0.01, underBad: 0.05,        // how far captions may sit below that line: from 83 % of the height the apps write their own caption
  sides: [0.02, 0.985],               // how near the edges a call-out may come (callOuts in lib/stylist.mjs says the same)
  face: 0.3, faceShare: 0.05,         // s and share of a face that text or a picture may cover (no text over a face, ทีม 18 ธ.ค. 2569)
  // ---------- pictures and words ----------
  shotEvery: 30, shotNames: 3,        // a clip that names products 3 times or more shows one full-screen product shot for every 30 s (our choice: the review of draft 2 came back for "no product close-up")
  crowd: 0.8,                         // share of the head samples that decides what a shot is: nobody in that many = an empty shot, somebody in that many = a shot of a person (the probe misses somebody who looks down)
  picBefore: 0.5, picAfter: 2.5,      // s around the name of a product in which its picture should be up
  promise: 0.8,                       // share of a "ตามภาพ" sentence that needs a picture (docs/behind.md: the whole sentence)
  pause: 0.6,                         // s of silence after "แบบนี้" that make it a "look here"
  // ---------- the label warning ----------
  warnSecs: 5, warnHeight: 1 / 25,    // Thai FDA rules for food advertising 2569: 5 s, letters 1/25 of the picture
  warnRoom: 0.06,                     // clear picture between the warning and a caption, as a share of the height: closer, and the two are read as one text
  warnLetter: 0.78,                   // how tall the warning's letters are, from tail to tone mark, as a share of the font size (measured: 0.78 and 0.80-0.87 in our two fonts)
  // ---------- the ending ----------
  tail: -12, tailBad: -3,             // dB under the voice in the last 40 ms of sound: closer than that, the last word is cut
  tailOn: 8,                          // … unless the sound drops by less than that at the cut: a party or music that runs on under the end card
  gap: 0.8,                           // s after the last word when no end card follows
  loop: 12, loopShare: 0.15,          // grey levels and share of the frame by which the first and last picture of a loop may differ
  frames: 20, framesMin: 12, framesHand: 0.6,          // pictures in the check sheet · share of the free places kept for what a person placed by eye
};

// ---------- small things ----------
const r1 = x => Math.round(x * 10) / 10, r2 = x => +(+x).toFixed(2), r3 = x => +(+x).toFixed(3);
const at = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
export const mss = t => { const d = Math.max(0, Math.round(t * 10)); return `${Math.floor(d / 600)}:${String(Math.floor((d % 600) / 10)).padStart(2, '0')}.${d % 10}`; };
const span = (a, b) => `${mss(a)}–${mss(b)}`;
const say1 = x => (Math.round(x * 10) / 10).toFixed(1);
const WORDS = new Intl.Segmenter('th', { granularity: 'word' });
// one line of at most n characters, cut between words
const fit = (s, n) => { const t = tidy(s); if (t.length <= n) return t; let o = ''; for (const { segment } of WORDS.segment(t)) { if (o.length + segment.length >= n) break; o += segment; } return o.trim() ? o.trimEnd() + '…' : cut(t, n); };
const quote = (s, n = 40) => `“${fit(s, n)}”`;
const MARKS = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g;
// what the eye reads one by one: letters and digits, not the vowels and tone marks above or below, not spaces or dots
export const letters = s => [...String(s ?? '').replace(MARKS, '').replace(/[\s.,!?…“”"'‘’()*·:;-]/g, '')].length;
const secsIn = (list, a, b) => { let s = 0, end = -Infinity; for (const [x, y] of list.map(([x, y]) => [Math.max(a, x), Math.min(b, y)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0])) { const from = Math.max(x, end); if (y > from) { s += y - from; end = y; } } return s; };

// ---------- which render a clip is judged by ----------
// list = every full render DK-108 Plus remembers, the newest first: { name, seed, man (render.json), job (render.job.json), there (its file still exists) }
// want = the clip: of a DK-103 project (project + name), of a job file (jobFile + name) or only a file. seed = the person says which one.
// A file is judged by the render that wrote it ("-loud" = the copy with more sound that the advice below makes); a copy with another
// name often still has the seed in it. how = 'wrote' | 'seed' | 'newest': with the last one the plan may be another version's
export function pickRender(list, { file = null, project = null, jobFile = null, name = null, seed = null } = {}) {
  const from = file?.replace(/(-loud)+(\.\w+)$/, '$2'), wrote = r => !!file && [file, from].includes(r.man?.out), ours = r => (jobFile ? (!r.job?.jobFile || r.job.jobFile === jobFile) && !r.job?.bridge : r.job ? r.job.project === project : String(r.man?.out ?? '').startsWith(`${project}/exports/`));
  const mine = list.filter(r => (project || jobFile ? r.name === name && ours(r) : wrote(r)) && (seed == null || r.seed === seed));
  if (!file) return { mine, render: mine.find(r => r.there) ?? null, how: 'wrote' };
  const by = mine.find(wrote), n = /-s(\d+)(?!\d)/.exec(file.split('/').pop())?.[1], same = n == null ? null : mine.find(r => r.seed === Number(n));
  return { mine, render: by ?? same ?? mine[0] ?? null, how: by || seed != null ? 'wrote' : same ? 'seed' : 'newest' };
}

// Is that file still what DK-103 would give today? job = kept with the render · now = DK-103's timeline.json read the same way (jobOf), null when no job was kept
// at = when the file was rendered · listed, base, mix = when timeline.json, the cut picture and the mixed sound were written (0 = not there).
// Every look at the captions (rv subs) writes the list again, so what it says is compared, not its time.
// moved = its times no longer fit this file · cut = the picture has to be cut first: drawing now would put new captions on the old cut
export function cutSince({ job, now = null, at, listed, base = 0, mix = 0 }) {
  const list = j => JSON.stringify([r3(j.duration - (j.tail ?? 0)), j.cuts, job.dk103?.inserts ? (j.dk103?.inserts ?? []).map(i => [i.file, i.t0, i.dur]) : 0]), words = j => JSON.stringify((j.lines ?? []).map(l => (l.words ?? []).map(w => [w.w, !!w.k])));   // tail: what DK-108 Plus itself put behind the last word
  const moved = !!now && list(job) !== list(now);
  if (moved && base < listed) return { moved, cut: true, say: 'รายการตัดของตอนนี้เปลี่ยนไปหลังเรนเดอร์ไฟล์นี้ และยังไม่ได้ตัดภาพใหม่' };
  if (moved || Math.max(base, mix) > at + 1000) return { moved: moved || !now, cut: false, say: 'DK-103 ตัดหรือผสมเสียงตอนนี้ใหม่หลังเรนเดอร์ไฟล์นี้ ไฟล์นี้อาจไม่ใช่ฉบับล่าสุด' };
  return now && words(job) !== words(now) ? { moved, cut: false, say: 'แก้ซับใน DK-103 หลังเรนเดอร์ไฟล์นี้ ในไฟล์ยังเป็นซับเดิม' } : null;
}

// ---------- what ffmpeg prints ----------
export function parseMeasure(text, duration = Infinity) {
  const all = re => [...String(text).matchAll(re)], last = re => { const m = all(re).at(-1); return m ? Number(m[1]) : null; };
  const starts = all(/freeze_start: ?([\d.]+)/g).map(m => Number(m[1])), ends = all(/freeze_end: ?([\d.]+)/g).map(m => Number(m[1]));
  return {
    lufs: last(/\bI: +(-?[\d.]+) LUFS/g), peak: last(/\bPeak: +(-?[\d.]+) dBFS/g),
    black: all(/black_start: ?([\d.]+) +black_end: ?([\d.]+)/g).map(m => [Number(m[1]), Number(m[2])]),
    freeze: starts.map((s, i) => [s, ends[i] ?? duration]),   // still frozen when the file ends: no freeze_end is printed
  };
}

// ---------- the picture, frame by frame ----------
// Small grey frames go in one at a time and only the last few are kept (a 3-minute clip whole would be 85 MB). Per frame i:
//   d     how much it differs from the frame before: a cut is a spike
//   far   how much the picture shortly after i differs from the picture shortly before it, so a flash or a word that flies by does not count
//   light how bright the frame is on average
//   share how much of the frame that difference covers: a cut 43-78 %, a big word or a product card popping in 3-23 %
export class Meter {
  constructor(w, h, fps) {
    const k = fps / 30, R = v => Math.max(1, Math.round(v * k));
    Object.assign(this, { n: w * h, fps, b0: R(5), b1: R(2), a0: R(9), a1: R(12), ring: [], d: [], step: [], light: [], far: [], share: [], head: null, tail: null });   // 0.3 s ahead: by then a whip or a punch-in has settled
    this.A = new Float32Array(this.n); this.B = new Float32Array(this.n);
  }
  push(frame) {
    const f = Uint8Array.from(frame), prev = this.ring.at(-1);
    let s = 0, sum = 0, m = 0;
    for (let p = 0; p < this.n; p++) { sum += f[p]; if (prev) { const x = Math.abs(f[p] - prev[p]); s += x; if (x > 24) m++; } }
    this.d.push(s / this.n); this.step.push(m / this.n); this.light.push(sum / this.n);
    this.head ??= f; this.tail = f;
    if (this.ring.push(f) > this.b0 + this.a1 + 1) this.ring.shift();
    if (this.d.length > this.a1) this.compare(this.d.length - 1 - this.a1);
  }
  frame(i) { return this.ring[Math.min(this.ring.length - 1, Math.max(0, i - (this.d.length - this.ring.length)))]; }
  compare(i) {
    const { A, B, n } = this, sum = (S, from, to) => { S.fill(0); for (let j = from; j <= to; j++) { const f = this.frame(j); for (let p = 0; p < n; p++) S[p] += f[p]; } return to - from + 1; };
    const na = sum(A, i - this.b0, i - this.b1), nb = sum(B, i + this.a0, i + this.a1);
    let far = 0, much = 0;
    for (let p = 0; p < n; p++) { const x = Math.abs(A[p] / na - B[p] / nb); far += x; if (x > 24) much++; }
    this.far[i] = far / n; this.share[i] = much / n;
  }
  done() {
    for (let i = this.far.length; i < this.d.length; i++) this.compare(i);
    let s = 0, m = 0;
    if (this.head) for (let p = 0; p < this.n; p++) { const x = Math.abs(this.head[p] - this.tail[p]); s += x; if (x > 24) m++; }
    return { fps: this.fps, d: this.d, step: this.step, light: this.light, far: this.far, share: this.share, ends: { diff: s / this.n, share: m / this.n } };
  }
}

// the seconds where the picture really changes: hard cuts, and slow ones (a dissolve, a camera that pans to somebody else)
export function pictureChanges({ fps, d, far, share }) {
  const n = d.length, R = v => Math.max(1, Math.round((v * fps) / 30)), hard = [], out = [];
  for (let i = 1; i < n; i++) {
    if (!(d[i] > 8) || d[i] < (d[i - 1] ?? 0) || d[i] < (d[i + 1] ?? 0)) continue;
    const near = [];
    for (let j = i - R(7); j <= i + R(7); j++) if (j > 0 && j < n && Math.abs(j - i) > 1) near.push(d[j]);
    if (d[i] <= 4 * (at(near, 0.5) + 0.5)) continue;   // a spike among calm frames, not one frame of a busy stretch
    hard.push(i);
    if (share[i] >= LIMITS.cut && far[i] >= LIMITS.far) out.push({ t: r2(i / fps), share: r2(share[i]), hard: true });
  }
  for (let i = 0; i < n; i++) {
    if (!(share[i] >= LIMITS.pan) || far[i] < LIMITS.far || hard.some(h => Math.abs(h - i) < R(18))) continue;
    let top = true;
    for (let j = i - R(15); j <= i + R(15) && top; j++) if (far[j] > far[i] || (far[j] === far[i] && j < i)) top = false;
    if (top) out.push({ t: r2(i / fps), share: r2(share[i]), hard: false });
  }
  return out.sort((a, b) => a.t - b.t);
}

// The jerks a person feels and cannot find again (ทีม 23 ธ.ค. 2569: "insert กระตุก 1-2 เฟรมแบบนี้ เจอบ่อย ในหลายคลิป ... อย่าให้หลุดมา").
//   flash   a picture that is there for a few frames only, or a new picture that turns clearly darker or brighter right after it came in
//   jump    the picture under a cutaway changed shot, and the cutaway itself jumped with it (hidden = the cuts nobody should see)
//   repeat  every few frames one frame is shown twice: a film of 24 or 25 pictures a second played at 30
export function jerksOf({ fps, d, light = [], share = [] }, hidden = []) {
  const n = d.length, R = v => Math.max(1, Math.round((v * fps) / 30)), mid = (a, b) => { const x = []; for (let j = a; j <= b; j++) if (d[j] != null && j > 0) x.push(d[j]); return at(x, 0.5) ?? 0; };
  const top = i => d[i] > 20 && d[i] > 4 * (Math.min(mid(i - R(9), i - R(2)), mid(i + R(5), i + R(14))) + 0.5), flash = [], jump = [], repeat = [];
  const cuts = []; for (let i = 1; i < n; i++) if (top(i)) cuts.push(i);
  // frames in a row that all differ a lot are one change spread out (a whip, a fast light), not two pictures
  for (let k = 1; k < cuts.length; k++) { const a = cuts[k - 1], b = cuts[k]; if (b - a >= 2 && b - a <= R(5) && Math.min(...d.slice(a + 1, b)) < 0.3 * Math.min(d[a], d[b]) && (share[b] ?? 1) >= LIMITS.cutSeen) flash.push({ t: r2(a / fps), frames: b - a, why: 'short' }); }
  for (const i of cuts) {
    if (cuts.includes(i - 1) || cuts.includes(i - 2)) continue;   // the first frame of a change
    const a = light[i], b = light[i + R(8)], c = light[i + R(14)], before = light[Math.max(0, i - R(3))]; if (c == null) continue;
    // a dissolve takes even steps from the old picture's light to the new one's. A flash is one step all the way into the new picture, and
    // then that picture turns darker or brighter; or it goes past the light of both
    const step = d[i] > 2.2 * d[i + 1], past = a > Math.max(before, b) + 10 || a < Math.min(before, b) - 10;
    if ((step || past) && Math.abs(a - b) > LIMITS.flash && Math.abs(b - c) < 0.35 * Math.abs(a - b) && Math.max(d[i + 1], d[i + 2], d[i + 3]) > 5 * (mid(i + R(9), i + R(18)) + 0.5)) flash.push({ t: r2(i / fps), frames: Math.max(1, [1, 2, 3, 4, 5, 6, 7, 8].find(j => Math.abs(light[i + j] - a) > 0.5 * Math.abs(a - b)) ?? 1), why: 'light' });
  }
  for (const h of hidden) {
    const i = [0, 1, -1].map(j => Math.round(h * fps) + j).sort((x, y) => (d[y] ?? 0) - (d[x] ?? 0))[0], near = []; for (let j = i - R(8); j <= i + R(8); j++) if (Math.abs(j - i) > 1 && d[j] != null && j > 0) near.push(d[j]);
    if (d[i] > 2.5 && d[i] > 2.2 * (at(near, 0.8) + 0.3)) jump.push({ t: r2(i / fps) });
  }
  const twice = []; for (let i = 2; i < n - 1; i++) { const m = Math.min(d[i - 1], d[i + 1]); if (m > 0.6 && d[i] < 0.3 * m) twice.push(i); }
  for (let k = 0; k + 3 < twice.length; ) { const step = twice[k + 1] - twice[k]; let e = k + 1; while (e + 1 < twice.length && twice[e + 1] - twice[e] === step) e++; if (e - k >= 3 && step >= 3 && step <= R(16)) repeat.push({ t: r2(twice[k] / fps), t1: r2(twice[e] / fps), step }); k = Math.max(e, k + 1); }
  return { flash: flash.sort((a, b) => a.t - b.t), jump, repeat };
}

// the clean cuts: the whole change lies in one frame, and the picture is calm on both sides of it
export function cleanCuts({ fps, d, step = [] }) {
  const L = LIMITS, R = Math.max(2, Math.round(0.1 * fps)), big = i => d[i] >= L.goneStep && (step[i] ?? 0) >= L.goneShare, out = [];
  for (let i = 1; i < d.length; i++) {
    if (!big(i)) continue;
    let calm = true;
    // another cut nearby is no unrest: two of them are exactly what is looked for. Its own neighbours tell whether it is one
    for (let j = Math.max(1, i - R); j <= Math.min(d.length - 1, i + R) && calm; j++) if (j !== i && d[j] > L.goneCalm * d[i] && !(big(j) && Math.abs(j - i) > 1 && Math.max(d[j - 1] ?? 0, d[j + 1] ?? 0) <= L.goneCalm * d[j])) calm = false;
    if (calm) out.push(i);
  }
  return out;
}
// Pictures that are gone before anybody sees them: the first or last frames of an insert that belong to another shot.
// edges = [[t0, t1]] of the inserts in the plan: there one clean cut just inside is enough (the other end may be a whip or a dissolve),
// known = the seconds where the plan itself cuts
export function flashesOf(pic, { edges = [], known = [] } = {}) {
  const { fps } = pic, L = LIMITS, cuts = cleanCuts(pic), out = [], tick = 1.5 / fps, told = t => known.some(k => Math.abs(k - t) <= tick);
  const put = (a, b, insert) => { if (!out.some(x => a < x.t1 + tick && b > x.t - tick)) out.push({ t: r3(a), t1: r3(b), secs: r3(b - a), insert }); };
  cuts.forEach((c, i) => { const a = c / fps, b = (cuts[i + 1] ?? Infinity) / fps; if (b - a <= L.gone + 1e-6) put(a, b, edges.some(([x, y]) => b > x - tick && a < y + tick)); });
  for (const [x, y] of edges) for (const c of cuts) {
    const t = c / fps;
    if (told(t)) continue;
    if (t - x > tick && t - x <= L.gone) put(x, t, true);
    if (y - t > tick && y - t <= L.gone) put(t, y, true);
  }
  return out.sort((a, b) => a.t - b.t);
}

// ---------- the sound ----------
export const STEP = 0.01;   // s per level
export function levels(pcm, rate) {   // 16-bit samples, one channel → dB for every 10 ms
  const n = Math.round(rate * STEP), out = new Float32Array(Math.floor(pcm.length / n));
  for (let i = 0; i < out.length; i++) { let s = 0; for (let p = i * n; p < (i + 1) * n; p++) s += pcm[p] * pcm[p]; out[i] = 10 * Math.log10(s / n / 1073741824 + 1e-12); }
  return out;
}
// how loud the voice is (the louder part of what is spoken), when the first sound comes, how the sound ends before `end`
// (tail) and what follows right behind it (after: null = nothing, the file ends there)
export function soundOf(db, lines = [], end = Infinity) {
  const mean = a => 10 * Math.log10([...a].reduce((s, x) => s + 10 ** (x / 10), 0) / Math.max(1, a.length));
  const spoken = lines.flatMap(l => [...db.slice(Math.max(0, Math.round(l.t0 / STEP)), Math.max(0, Math.round(l.t1 / STEP)))]);
  const voice = at(spoken.length ? spoken : [...db].filter(x => x > -50), 0.7), first = [...db].findIndex(x => x > voice - 15);
  let e = Math.min(db.length, Number.isFinite(end) ? Math.round(end / STEP) : db.length);
  while (e > 0 && db[e - 1] < -55) e--;   // the encoder pads the end with digital silence: look at the last real sound
  const next = db.slice(e, e + 12), after = next.length < 6 ? null : Math.min(...Array.from({ length: next.length - 2 }, (_, i) => mean(next.slice(i, i + 3))));
  return { voice: r2(voice), first: first < 0 ? null : r2(first * STEP), tail: r2(mean(db.slice(Math.max(0, e - 4), e)) - voice), tailAt: r2(e * STEP), after: after == null ? null : r2(after - voice) };
}

// ---------- the captions as the engine shows them (engine.js, "caption") ----------
const graphemes = s => [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)].length;
export function capPieces(it) {
  const max = it.maxChars ?? 16, out = [];
  for (const ln of it.lines || []) {
    const ws = ln.words?.length ? ln.words : normalise([ln])[0].words;   // a line without word times: spread by letters, as the engine does
    const units = [];
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i], u = units.at(-1), last = u?.at(-1), sp = !w.w.trim(), nx = ws[i + 1];
      const joins = last && last.k && last.w.trim() && (sp ? !!(nx && nx.k && nx.w.trim()) : !!w.k) && graphemes(u.map(x => x.w).join('') + w.w + (sp ? nx.w : '')) <= (it.keyJoin ?? 14);
      if (joins || (u && !last.w.trim() && u.length > 1 && w.k)) u.push(w); else units.push([w]);
    }
    const parts = [];
    let cur = [], n = 0;
    for (const u of units) {
      const t = u.map(x => x.w).join('');
      if (cur.length && n + t.length > max && t.trim()) { parts.push(cur); cur = []; n = 0; }
      if (!cur.length && !t.trim()) continue;
      cur.push(...u); n += t.length;
    }
    if (cur.length) parts.push(cur);
    const key = it.style === 'luxe' ? it.keyScale ?? 1.22 : 1;   // luxe draws the key phrase bigger
    parts.forEach((c, i) => { const end = i === parts.length - 1; out.push({ t0: i ? c[0].t : ln.t0, t1: end ? ln.t1 : parts[i + 1][0].t, text: tidy(c.map(w => w.w).join('')), em: r3(c.reduce((n, w) => n + emW(w.w) * (w.k ? key : 1), 0)), cutOut: end && !!ln.cutOut, ...(ln.y != null ? { y: ln.y } : {}) }); });   // y: a line that stands somewhere else than the others (captions above the head go low while the label warning is up)
  }
  // how long each one is really there: the next one pushes it out, and it steps aside for a big word (mute)
  return out.filter(p => p.text).map(({ cutOut, ...p }, i, a) => {
    const next = a[i + 1], hold = cutOut ? 0 : it.style === 'luxe' ? 0.22 : (it.style ?? 'premium') === 'premium' ? 0.35 : 0.06;
    const end = Math.max(p.t0, Math.min(p.t1 + hold, next ? next.t0 - 0.02 : Infinity));
    const hidden = secsIn(it.mute || [], p.t0, end);
    let from = p.t0;   // when it is first seen: one that starts under a picture without captions ("captions": false) comes up when that picture goes
    for (const [a, b] of [...(it.mute || [])].sort((x, y) => x[0] - y[0])) if (a <= from + 0.02 && b > from) from = Math.min(b, end);
    return { ...p, end: r3(end), secs: r3(end - p.t0 - hidden), hidden: r3(hidden), from: r3(from) };
  });
}

// ---------- where a piece of text or a picture stands ----------
// The same boxes as keepFaces in lib/stylist.mjs (its box function is not exported, so the few lines are repeated here), and
// for the small pill of a part (type chip, "2/3 Core Duo") the box of partTags there.
// scale = type.scale. A bar is drawn from its left top corner in engine.js, so that is how it is measured here.
const isLabel = g => /^n\d+$/.test(g ?? '');   // a call-out: words beside a thing in the picture ("labels" of the direction sheet), a number in front has the same g
const isDays = g => /^days\d+$/.test(g ?? '');   // a grid of small packs, one for each day ("days" of the direction sheet)
function boxOf(it, scale, W, H) {
  if (typeof it.x !== 'number' || typeof it.y !== 'number') return null;
  const px = d => (it.size ?? d) * scale, wide = (s, size) => (emW(String(s ?? '')) * size) / W;
  if (it.type === 'bar') return [it.x, it.y, it.x + (it.w ?? 0.5), it.y + (it.h ?? 0) / H];
  if (it.type === 'days') {   // days() in engine.js: x y is the middle, a pack takes 0.72 of its place and is 1.2 times as high, and over every pack half its height is free for the stick that comes out of it
    const step = (it.w * W) / it.cols, high = step * 0.72 * 1.2, half = (Math.ceil(it.n / it.cols) * high * 1.5) / 2, free = high * (it.sets?.some(s => s.stick) ? 0.1 : 0.5), side = (step * 0.14) / W;
    return [it.x - it.w / 2 + side, it.y + (free - half) / H, it.x + it.w / 2 - side, it.y + half / H];
  }
  let w, up, down;
  if (it.type === 'text' || it.type === 'count') { const s = it.fitW ? Math.min(px(60), (px(60) * it.fitW) / Math.max(1e-6, wide(it.text ?? it.to, px(60)))) : px(60); w = Math.min(it.fitW ?? 0.94, wide(it.text ?? it.to, px(60))) + (it.box ? 0.06 : 0.02); up = down = (s * (it.box ? 0.85 : 0.62)) / H; }
  else if (it.type === 'nametag') { w = wide(it.name, px(58)) + 0.08; up = 0; down = (px(58) * 1.6) / H; }
  else if (it.type === 'chip') { w = wide(it.text, px(36)) + (2.44 * px(36)) / W; up = down = (0.95 * px(36)) / H; }
  else if (it.type === 'image') { w = it.w ?? 0.25; up = (w * W * 0.62) / H; down = up + (it.card ? 75 : 0) / H; }
  else return null;
  const x0 = it.anchor === 'left' ? it.x : it.anchor === 'right' ? it.x - w : it.x - w / 2;
  return [x0, it.y - up, x0 + w, it.y + down];
}
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const area = b => Math.max(1e-9, (b[2] - b[0]) * (b[3] - b[1]));

// ---------- the clip as it was planned, in the time of the finished file ----------
// plan = render.plan.json · job = render.job.json · timeline = DK-103's timeline.json · heads = heads.json → heads
// asked = the pictures its direction sheet asks for (direct(…).behind in lib/direct.mjs) · chosen = the brand a person picked for this render
// (a plan with `trim` starts at trim[0]: every time is moved so that 0 is the first frame of the file)
export function viewOf({ plan = null, job = null, timeline = null, heads = null, duration = null, asked = null, chosen = null }) {
  if (!plan) return null;
  const off = plan.trim?.[0] ?? 0, want = r3(plan.trim ? plan.trim[1] - off : plan.duration), dur = duration ?? want, mv = t => r3(t - off);
  const W = plan.width ?? 1080, H = plan.height ?? 1920, scale = plan.type?.scale ?? 1, here = x => x.t1 > 0.02 && x.t0 < dur - 0.02;
  const items = (plan.items || []).map(it => ({ ...it, t0: mv(it.t0 ?? 0), t1: it.t1 == null ? dur : mv(it.t1) })).filter(it => it.type === 'caption' || here(it));
  const lines = normalise(job?.lines || []).map(l => ({ ...l, t0: mv(l.t0), t1: mv(l.t1), words: l.words.map(w => ({ ...w, t: mv(w.t) })) })).filter(here);
  const cap = items.find(it => it.type === 'caption') ?? null;
  const caps = cap ? capPieces({ ...cap, mute: (cap.mute || []).map(([a, b]) => [mv(a), mv(b)]), lines: (cap.lines || []).map(l => ({ ...l, t0: mv(l.t0), t1: mv(l.t1), words: l.words?.map(w => ({ ...w, t: mv(w.t) })) })) }).filter(p => p.end > 0.02 && p.t0 < dur - 0.02) : [];

  // the end card: DK-103's (it starts where the talking body ends) or DK-108 Plus's white logo card
  const cardAt = job?.dk103?.end || timeline?.end ? mv(job?.body ?? timeline?.end?.t0 ?? plan.duration) : null, logo = items.find(it => it.g === 'end' && it.full);
  const end = cardAt != null && dur - cardAt > 0.2 ? { kind: 'card', t0: cardAt, warn: timeline?.end?.warn?.length ? timeline.end.warn : null, small: !!timeline?.end?.disc?.length } : logo && dur - logo.t0 > 0.2 ? { kind: 'logo', t0: logo.t0, warn: null, small: false } : null;

  // big text: what style.heroes says went up. A plan written by hand has no such list: its large text items count instead
  const mainOf = g => items.filter(it => it.g === g && (it.type === 'text' || it.type === 'count')).sort((a, b) => (b.size ?? 0) - (a.size ?? 0))[0];
  const heroes = plan.style?.heroes ? plan.style.heroes.filter(h => h.kind !== 'product' && h.kind !== 'fx').map(h => ({ h, it: mainOf(h.g) })).filter(x => x.it)
    : items.filter(it => (it.type === 'text' || it.type === 'count') && (it.size ?? 60) * scale >= 90 && !['title', 'end', 'loop', 'warn'].includes(it.g) && !isLabel(it.g)).map(it => ({ h: { word: it.text ?? it.to, look: 'text', kind: 'hero' }, it }));
  const big = heroes.map(({ h, it }) => ({ t0: it.t0, t1: it.t1, text: tidy(h.word ?? it.text), look: h.look, italic: !!it.italic, box: !!it.box, written: !!h.written, g: it.g })).sort((a, b) => a.t0 - b.t0);
  const titles = items.filter(it => it.g === 'title' && it.type === 'text');
  // call-outs are the text of the picture they stand on: one family by themselves, never one of the big words
  const labels = [...new Set(items.map(it => it.g).filter(isLabel))].map(g => { const a = items.filter(it => it.g === g); return { g, t0: Math.min(...a.map(x => x.t0)), t1: Math.max(...a.map(x => x.t1)), text: tidy(a.map(x => x.text).join(' ')) }; }).sort((a, b) => a.t0 - b.t0);

  // the light on the one place that is being said ("spots"): the rest of the picture is dim. keys = from when to when it is on
  // which place (b = the lit box). It is a part of the picture: no big word, no caption, no look of its own
  const lights = items.filter(it => it.type === 'spot').map(it => ({ t0: it.t0, t1: it.t1, keys: (it.keys || []).map((k, i, a) => ({ t: mv(k.t), t1: a[i + 1] ? mv(a[i + 1].t) : it.t1, b: [k.x - k.w / 2, k.y - k.h / 2, k.x + k.w / 2, k.y + k.h / 2] })) }));

  // the packs that stand for days ("days"): a drawn picture that comes in group by group
  const days = items.filter(it => it.type === 'days').map(it => ({ g: it.g, t0: it.t0, t1: it.t1, n: it.n, sets: (it.sets || []).map(s => ({ t: mv(s.t), n: Math.ceil(it.n / (s.every || 1)) })) }));

  const ins = (job?.dk103?.inserts ?? timeline?.inserts ?? []).filter(i => !/^behind/.test(i.fit ?? ''));   // (fit "behind": DK-108 Plus draws that one, so it is among the backdrops)
  const covers = [
    ...ins.map(i => ({ from: 'insert', t0: mv(i.t0), t1: mv(i.t0 + i.dur), file: i.file, ss: i.ss ?? null, rate: i.rate ?? 1, parts: partsOf(i.file) })),
    ...(plan.backdrops || []).map(b => ({ from: b.as ?? 'full', t0: mv(b.t0), t1: mv(b.t1), file: b.file ?? b.src, src: b.src ?? null, win: b.win ?? null, ss: b.ss ?? null, rate: b.rate ?? 1, parts: b.scene ? revealsOf(b.scene).map(t => ({ t: r3(t - b.t0), file: '' })) : partsOf(b.file), ...(b.scene ? { scene: b.scene.kind } : {}) })),
    ...(plan.fx || []).map(f => ({ from: 'fx', t0: mv(f.t0), t1: mv(f.t1), file: null })),
  ].filter(here);
  const pics = [
    ...items.filter(it => it.type === 'image' && it.g !== 'end' && !it.full).map(it => ({ t0: it.t0, t1: it.t1, names: [it.src, it.product] })),
    // DK-103's product cards. When its list is another cut by now, the job still says when they were up, not of what
    ...(timeline?.cards ? timeline.cards.map(c => ({ t0: mv(c.t0), t1: mv(c.t0 + c.dur), names: [c.img, c.name] })) : (job?.bridge && job.reserved || []).map(c => ({ t0: mv(c.t0), t1: mv(c.t1), names: [] }))),
  ].filter(here);
  const cuts = [...(job?.cuts || []), ...(job?.dk103?.cuts || []), ...(plan.cuts || [])].map(c => mv(typeof c === 'number' ? c : c.t)), cutFx = (plan.cuts || []).filter(c => c.fx && c.fx !== 'none').map(c => mv(c.t));

  // asked for by name and not there. A call-out that had less than 0.4 s left and an insert whose file was gone are only said in the render's own log
  const list = k => (plan.style ? [...(job?.[k] || []), ...(plan.settings?.[k] || [])] : []).filter(x => Number.isFinite(x?.t)), base = f => String(f ?? '').split(' + ').map(x => x.split(/[\\/]/).pop()).join(' + '), lost = [
    ...list('labels').filter(l => l.text && !(plan.style.labels || []).some(x => x.text === String(l.text) && Math.abs(x.t - l.t) < 0.5)).map(l => ({ t: mv(l.t), text: String(l.text) })),
    ...list('spots').filter(s => !lights.some(l => l.keys.some(k => Math.abs(k.t - mv(s.t)) < 0.05))).map(s => ({ t: mv(s.t), light: true })),
    ...list('days').filter(d => d.sets?.length && !days.some(x => Math.abs(x.t0 - mv(d.t)) < 0.5)).map(d => ({ t: mv(d.t), days: d.n ?? 28 })),
    ...(asked || []).map(b => ({ t: b.t, file: base((b.panels ?? [b]).map(p => p.file).join(' + ')) })).filter(b => !(plan.backdrops || []).some(x => Math.abs(x.t0 - b.t) < 0.6 && (!x.file || base(x.file) === b.file)) && !(plan.style?.behindSkipped || []).some(x => Math.abs(x.t - b.t) < 0.05)).map(b => ({ ...b, t: mv(b.t) })),
  ].filter(x => x.t > -0.02 && x.t < dur);

  return {   // next = the text scale of the next render: clips of before 18 ธ.ค. 2569 had none, since then it is 1.15
    dur, want, fps: plan.fps ?? 30, W, H, scale, next: plan.type?.scale ?? 1.15, lines, cap, caps, capPx: cap ? (cap.size ?? 54) * scale * (cap.style === 'word' ? 1.7 : 1) : 0, mute: (cap?.mute || []).map(([a, b]) => [mv(a), mv(b)]), big, labels, lights, days, covers, pics, cuts, cutFx, items, lost, end, body: end ? Math.min(end.t0, dur) : dur,
    title: titles.length ? { t0: Math.min(...titles.map(t => t.t0)), t1: Math.max(...titles.map(t => t.t1)), text: tidy(titles.map(t => t.text).join(' ')) } : null,
    warn: items.filter(it => it.g === 'warn' && it.type === 'text'), warnFace: !!plan.style?.warning?.face,
    heads: (heads || []).map(h => ({ ...h, t: mv(h.t), person: h.w > 0.02 && h.w < 0.9 })).filter(h => h.t >= 0 && h.t <= dur),
    brand: chosen ?? job?.brand ?? null,   // never plan.settings.brand: a clip nobody gave a brand is drawn in the green colours, and that says nothing about what it is about
    topSet: plan.settings?.safe?.top ?? 0, top: plan.settings?.safe?.top ?? LIMITS.top, bottom: plan.settings?.safe?.bottom ?? LIMITS.bottom, reflow: !!plan.settings?.captions?.reflow, yields: !!plan.settings?.captions?.yield, loop: !!plan.loop, goesRound: !!job?.loop || !!plan.loop, cutLoop: !!plan.settings?.ending?.loop && plan.settings.ending.loopSecs === 0, film: !!plan.video,
    faces: !!heads?.some(h => h.faces),   // face boxes exist since 18 ธ.ค. 2569. Before that only the main head was known, and guessing a face from it was wrong 8 times out of 9
    veil: (plan.veil || []).filter(x => (x.blur ?? 14) >= 6).map(x => ({ t0: mv(x.t0), t1: mv(x.t1) })), noRoom: plan.style?.noRoom || [], skipped: plan.style?.behindSkipped || [], fxFailed: job?.told?.fxFailed || [], editErrors: job?.told?.editErrors || [], off,
  };
}

// ---------- changes: from the plan and from the picture itself ----------
// A planned cut that nobody can see is not a change for the viewer; one that is only in the picture (an insert that was already
// in the base video) is. The light that goes from line to line changes few pixels, and the eye goes with it.
// any = big words, call-outs, product pictures and groups of packs too · takes = without the light: it brings no new shot, the picture under it stays
// slip = the plan and the file are out of step: { secs (below 0 = the real cuts come earlier), from, n, of }
export function changesOf(v, pic = null) {
  const found = pic ? pictureChanges(pic) : [], body = v?.body ?? Infinity, R = s => Math.max(1, Math.round(s * pic.fps));
  const area = t => { const i = Math.round(t * pic.fps), k = Math.max(3, R(0.12)); let m = 0; for (let j = i - k; j <= i + k; j++) m = Math.max(m, pic.share[j] ?? 0); return m; };
  // how much of the frame is new says nothing about WHEN: somebody who moves, or a real cut half a second later, fills it as well.
  // So a planned cut needs the moment itself: a measured change beside it, or a jump against the calm of the frames around it
  const jumps = t => {
    const i = Math.round(t * pic.fps); let top = i; for (let j = i - R(0.1); j <= i + R(0.1); j++) if ((pic.d[j] ?? 0) > (pic.d[top] ?? 0)) top = j;
    const near = []; for (let j = top - R(0.4); j <= top + R(0.4); j++) if (Math.abs(j - top) > R(0.1) && pic.d[j] != null) near.push(pic.d[j]);
    return pic.d[top] > 8 && pic.d[top] > LIMITS.cutJump * (at(near, 0.5) + 0.5) && Math.max(...[-1, 0, 1].map(j => pic.share[top + j] ?? 0)) >= LIMITS.cutSeen;
  };
  const cutSeen = t => !pic || found.some(f => Math.abs(f.t - t) <= LIMITS.cutNear) || jumps(t), picSeen = t => !pic || area(t) >= LIMITS.cutSeen;   // a picture DK-108 Plus or DK-103 laid in is there for certain: it only has to look different
  const under = (t, any) => v.covers.some(c => (any || c.from === 'cover' || c.from === 'fx') && t > c.t0 + 0.02 && t < c.t1 - 0.02);   // a cut of the speaker that a cutaway hides: nobody can see it, and that is right
  const planned = v ? [...v.cuts.filter(t => !under(t)).map(t => ({ t, why: 'cut' })), ...v.covers.flatMap(c => [c.t0, c.t1, ...(c.parts ?? []).filter(p => p.t > 0.1).map(p => r3(c.t0 + p.t))].map(t => ({ t, why: c.from }))), ...v.veil.map(x => ({ t: x.t1, why: 'veil' })), ...v.lights.flatMap(l => [...l.keys.map(k => k.t), l.t1]).map(t => ({ t, why: 'light' }))].filter(x => x.t > 0.2 && x.t < v.body - 0.1).map(x => ({ ...x, on: x.why === 'veil' || x.why === 'light' || (x.why === 'cut' ? cutSeen(x.t) : picSeen(x.t)) })) : [];
  const near = list => list.sort((a, b) => a.t - b.t).filter((x, i, a) => !i || x.t - a[i - 1].t > 0.25);
  // a whip or a dissolve leaves a second spike up to half a second after the planned cut: that is the same change. Beside a planned
  // cut that is NOT there, what was measured is a change of its own
  const shown = planned.filter(x => x.on).map(({ t, why }) => ({ t, why })), moves = [...shown, ...found.filter(f => f.t > 0.2 && f.t < body - 0.1 && !shown.some(p => p.why !== 'light' && Math.abs(p.t - f.t) <= 0.5)).map(f => ({ t: f.t, why: 'seen' }))], picture = near([...moves]);
  const others = v ? [...v.big.map(b => ({ t: b.t0, why: 'big' })), ...v.labels.map(l => ({ t: l.t0, why: 'label' })), ...v.days.flatMap(d => d.sets.map(s => ({ t: s.t, why: 'days' }))), ...v.pics.map(p => ({ t: p.t0, why: 'product' }))].filter(x => x.t > 0.2 && x.t < body - 0.1) : [];
  const gone = near(planned.filter(x => x.why === 'cut' && !x.on && !under(x.t, true))).map(x => x.t);
  return { picture, any: near([...picture, ...others]), takes: near(moves.filter(x => x.why !== 'light')), unseen: gone, slip: slipOf(gone, found.filter(f => f.hard).map(f => f.t)) };
}
// the planned cuts that are not there, moved together by up to 2 s: when most of them then fall on real cuts, the plan belongs to
// another cut of this video (somebody took a piece out of it, or put one in, after the list of cuts was written)
function slipOf(gone, real) {
  if (gone.length < LIMITS.slipCuts || !real.length) return null;
  const hits = s => gone.map(t => real.map(r => r - t).filter(d => Math.abs(d - s) <= 0.08)).filter(a => a.length).map(a => a[0]);
  let best = []; for (let s = -2; s <= 2; s += 1 / 30) { const h = hits(s); if (h.length > best.length) best = h; }
  const secs = r2(at(best, 0.5));
  return best.length >= LIMITS.slip * gone.length && Math.abs(secs) > LIMITS.cutNear ? { secs, from: r2(gone[0] + Math.min(0, secs)), n: best.length, of: gone.length } : null;
}
const stretches = (times, a, b) => { const p = [a, ...times.filter(t => t > a && t < b), b]; return p.slice(1).map((t, i) => ({ t0: p[i], t1: t, secs: r2(t - p[i]) })); };

// ---------- pictures of products ----------
const squash = s => String(s ?? '').normalize('NFC').toLowerCase().replace(/[^a-z0-9ก-๙]+/g, '');
const SHORT = { hmb: 'protein', duo: 'coreduo' };   // DK-103's own names for its product cards
const SETS = ['routinex'];   // a box with the other products in it: a shot of it may well show them
const FOOD = ['habix', 'routinex'];   // brands of what is eaten, one family for the director too (findMoments)
// which products a picture shows, from its file name or the name on its card
export function productsIn(name, products) {
  const base = String(name ?? '').split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,5}$/i, ''), key = squash(base);
  if (!key) return [];
  if (SHORT[key]) return [SHORT[key]];
  return products.filter(p => [p.id, p.image?.replace(/\.\w+$/, ''), ...p.names.filter(n => !p.generic?.includes(n))].map(squash).some(k => k.length >= 3 && key.includes(k))).map(p => p.id);
}
// A frame cut into 2–4 shots ("panels"), or two pictures side by side (DK-103's file2), is one insert whose name is their file names joined with " + "
const partsOf = file => { const a = String(file ?? '').split(' + '); return a.length > 1 && a.every(x => /\.\w{2,5}$/.test(x)) ? a.map(x => ({ file: x })) : null; };
// What render.mjs noted beside the frames it took from an insert (stamp.json) → which file it really is and from which second it
// plays. For panels: each file, the window it was cut to (pixels of the source) and the second its panel comes in
export function stampOf(s) {
  if (!Array.isArray(s)) return {};
  if (!Array.isArray(s[0])) return { path: s[0], bytes: s[1], ss: s[3] ?? null, rate: s[5] ?? 1 };
  return { parts: s[0].map(([path, bytes, , ss, rate, t], i) => ({ file: path, path, bytes, ss: ss ?? 0, rate: rate || 1, t: t ?? 0, crop: s[1]?.[i]?.crop ?? null })) };
}
// the single shots a cover plays: when each is on screen, and from which second of its file (a panel is white until its moment
// while its file already runs; what a trim took off the front is not on screen)
export const playsOf = (c, dur = Infinity) => (c.parts ?? [c]).map((p, i) => {
  const rate = Number(p.rate) || 1, t0 = r3(Math.max(0, c.t0 + (p.t > 0.1 ? p.t : 0)));
  return { ...p, from: c.from, t0, t1: Math.min(c.t1, dur), rate, ss: p.ss == null ? null : r3(p.ss + (t0 - c.t0) * rate), ...(c.parts ? { no: i + 1 } : {}), ...(c.scene ? { scene: c.scene } : {}) };
}).filter(p => p.t1 > p.t0);
// covers as lib/avoid.mjs reads them. A picture behind the speaker or beside him leaves the talk in view.
// file = its name in the project: the list is written with that one, and path may be the file a link points to
export const playsFor = (covers, dur) => covers.filter(c => c.from !== 'fx').flatMap(c => playsOf(c, dur).map(p => ({ t: p.t0, dur: r3(p.t1 - p.t0), file: p.file ?? p.path, rate: p.rate, ...(p.ss == null ? { unknown: true } : { ss: p.ss }), ...(['cover', 'insert'].includes(c.from) ? {} : { as: 'card' }) })));
// the part of a shot that is on screen while its window glides, in fractions of the whole shot
const windowAt = (w, p) => { const [x, y, W, H] = winAt({ ...w, box: [0, 0, 1, 1] }, p); return [x, y, x + W, y + H]; };
// what the product library (library/broll.json) knows of a shot: which of its shots play, and why it may not be used.
// The file is found by its name or its size (a copy in the project often has another name). null = not in the library
// c.win = the window of DK-108 Plus · c.view = zoom fx fy to as DK-103 was told · c.crop = the fixed part a panel shows, in pixels
export function shotsOf(c, broll) {
  const base = s => squash(String(s ?? '').split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,5}$/i, '')), names = [c.file, c.path].filter(Boolean);
  const never = (broll?.never || []).find(n => names.some(f => String(f).normalize('NFC').includes(String(n.match).replace(/^\/|\/$/g, ''))));
  const all = broll?.files || [], f = names.length ? all.find(x => x.bytes && x.bytes === c.bytes) ?? all.find(x => names.some(n => base(n) === base(x.file))) : null;
  if (!f) return never ? { known: true, shots: [], marks: [never] } : null;
  const a = c.ss, b = a == null ? null : a + (c.t1 - c.t0) * (c.rate || 1), shots = (f.shots || []).filter(s => a == null || (s.ss < b - 0.05 && s.to > a + 0.05));
  const win = c.win ?? (c.view ? windowOf(c.view, f.w ?? LIMITS.width, f.h ?? LIMITS.height, LIMITS.width, LIMITS.height)?.win : null), [x, y, w, h] = c.crop ?? [];
  const sees = c.crop && f.w ? [[x / f.w, y / f.h, (x + w) / f.w, (y + h) / f.h]] : win ? [0, 0.25, 0.5, 0.75, 1].map(p => windowAt(win, p)) : null;
  const out = s => sees && s.where?.length && !sees.some(b => s.where.some(q => overlap(b, q) > 0.02 * area(q)));   // the marked corner is cropped away
  // the name fits but the size does not (a shorter cut, a smaller copy, another film): its seconds may show something else, so nothing is
  // told from them. It can be warned about, never cleared
  if (f.bytes && c.bytes && f.bytes !== c.bytes) return { known: false, shots: [], marks: [...(never ? [never] : []), ...(f.shots || []).filter(s => s.flag)] };
  return { known: a != null, shots: shots.filter(s => !s.flag), marks: [...(never ? [never] : []), ...shots.filter(s => s.flag && !out(s))] };
}
const MARK = { misprint: 'ซองพิมพ์ผิด', claim: 'มีคำอ้างสรรพคุณในภาพ', private: 'เห็นข้อมูลส่วนตัว', ai: 'ภาพ AI ไม่ใช่สินค้าจริง', text: 'มีตัวหนังสือของคลิปเดิม', hold: 'รอทีมตกลงว่าใช้ได้ไหม' };

// The sentences that tell the viewer to look at something. "ภาพ" and "รูป" are also pieces of many other words (สุขภาพ คุณภาพ รูปแบบ
// ภาพรวม), and those are said in every clip: so the line is read word by word, and a picture is one that is pointed at (ตามภาพ
// ในภาพ จากรูป ภาพนี้). "ในรูป…" with something behind it is mostly "in the form of" (ในรูปของผง ในรูปเม็ด)
const PICTURE = /^(ภาพ|รูป|รูปภาพ|ภาพถ่าย|รูปถ่าย)$/, GOES_ON = { ภาพ: /^(รวม|ลักษณ์|จำ|ใหญ่|กว้าง|ฝัน|ยนตร์|ยนต์|พจน์)/, รูป: /^(แบบ|ร่าง|ทรง|ลักษณ์|ธรรม|หล่อ|ปั้น)/ }, IN_IT = /^\s*(นี้|นั้น|นะ|เลย|ค่ะ|คะ|ครับ|จะ|คือ|ถ่าย|ประกอบ|ได้|ไหม|ที่เห็น|[\d,.!?]|$)/;
const LOOK = /อย่างที่เห็น|เห็นอยู่(นี่|ตอนนี้|บนจอ)|(?<!ฤ|ดูนั่น ?)ดูนี่(?! ?ดูนั่น)|ดูตรงนี้|หน้าตา(จะ)?(เป็น)?(แบบนี้|ประมาณนี้|อย่างนี้)/;
export function lookAt(text) {   // → the words that point, and whether they name a picture (then nothing but a picture will do) · null = nobody is told to look
  const s = tidy(text), words = [...WORDS.segment(s)];
  for (const [i, { segment: w, index }] of words.entries()) {
    const behind = s.slice(index + w.length), before = words[i - 1]?.segment;
    if (!PICTURE.test(w) || GOES_ON[w]?.test(behind)) continue;
    if (behind.startsWith('นี้')) return { say: w + 'นี้', picture: true };
    if (/^(ตาม|ใน|จาก)$/.test(before) && !(before === 'ใน' && w === 'รูป' && !IN_IT.test(behind))) return { say: before + w, picture: true };
  }
  const m = LOOK.exec(s); return m ? { say: m[0], picture: false } : null;
}
const HELLO = /^(สวัสดี|หวัดดี|ฮัลโหล|ยินดีต้อนรับ)|(วันนี้|คลิปนี้|ในคลิปนี้).{0,14}(จะมา|มาแนะนำ|มารีวิว|มาแชร์|มาเล่า|จะพา|พามา|จะแนะนำ)|ขอแนะนำตัว|แนะนำตัวก่อน/;

// a short risky word that is only a piece of a longer everyday word says nothing ("กระ" inside "กระทั่ง", "กระทำ")
export function realRisk(risk, lines = []) {
  const all = normalise(lines);
  return risk && risk.filter(h => {
    if (h.t == null || letters(h.word) > 3) return true;
    const i = all.findIndex(l => Math.abs(l.t0 - h.t) < 0.02), text = i < 0 ? '' : [all[i].text, all[i + 1]?.text ?? ''].join(' ').replace(/\*/g, '');
    const parts = [...WORDS.segment(text)].map(x => x.segment);
    return !text.includes(h.word) || !parts.some(p => p !== h.word && p.includes(h.word)) || parts.includes(h.word);
  });
}

// what a person wrote on the picture by hand: headlines (both lines), call-outs, the names of the parts. None of it is in the
// captions, so the risk rules have not seen it. (The label warning is the law's own text and names a disease on purpose.)
export function writtenIn(plan) {
  const put = [...(plan?.style?.heroes || []).filter(h => h.written && h.kind !== 'fx').flatMap(h => [[h.t, h.kicker], [h.t, h.word]]), ...(plan?.style?.labels || []).map(l => [l.t, l.text]), ...(plan?.items || []).filter(it => it.type === 'chip').map(it => [it.t0, it.text])];
  return put.filter(([, s], i) => tidy(s) && put.findIndex(x => x[1] === s) === i).map(([t, s]) => ({ t, text: String(s) }));
}
// the hits in the written texts (each was scanned ten made-up seconds after the one before) beside those in the words. The same
// word in both is one thing to fix in two places: said once, with both places, so that it does not take two renders to be rid of it
export function withWritten(risk, more, wrote) {
  const out = risk.map(h => ({ ...h })), where = 'ตัวหนังสือบนภาพ';
  for (const h of more) { const twin = out.find(x => x.rule === h.rule && x.word === h.word && x.where !== where); if (twin) twin.also = where; else out.push({ ...h, t: wrote[Math.floor((h.t ?? 0) / 10)]?.t ?? null, where }); }
  return out;
}

// where new pictures have to go so that no part of a still stretch is over the limit any more: at the names of products that are
// said in it, else evenly over what is left. One picture in a stretch of 16 s often leaves a part that is still too long
export function placesFor(s, cues) {
  const L = LIMITS, put = [], left = (a, ts) => stretches(ts.flatMap(t => [t, t + L.insert]).sort((x, y) => x - y), a.t0, a.t1).sort((x, y) => y.secs - x.secs)[0];
  for (let i = 0; i < 12; i++) {
    const long = left(s, put.map(p => p.t)); if (r1(long.secs) <= L.still) break;
    const best = cues.filter(q => q.t >= long.t0 && q.t < long.t1 - 1).map(q => ({ t: q.t, label: q.label, rest: left(long, [q.t]).secs })).sort((a, b) => a.rest - b.rest)[0];
    const n = Math.ceil((long.secs - L.still) / (L.still + L.insert));   // pictures this part needs: the first of them goes in now
    put.push(best && best.rest <= long.secs - 1 ? { t: best.t, label: best.label } : { t: r2(long.t0 + (long.secs - n * L.insert) / (n + 1)) });
  }
  return put.sort((a, b) => a.t - b.t);
}

// ---------- all checks ----------
const RANK = { bad: 2, warn: 1, ok: 0 };
export const GROUPS = [['hook', 'เปิดเรื่อง'], ['pace', 'จังหวะ'], ['text', 'ตัวหนังสือ'], ['pics', 'ภาพสินค้า'], ['sound', 'เสียง'], ['end', 'ตอนจบ'], ['file', 'ไฟล์'], ['law', 'คำเสี่ยงและคำเตือน']];

// view = viewOf(…) or null (a file with no plan: only what can be measured) · file = { width, height, fps, duration, audio, color: { range, space }, lufs, peak, black, freeze }
// pic = Meter.done() · snd = soundOf(…) · kw = lib.keywords · risk = hits of scanRisk (null = not run) · broll = library/broll.json · looks = lib.looks (names for people)
export function checkClip({ view: v = null, file, pic = null, snd = null, kw = null, risk = null, broll = null, looks = [], older = [], never = [] }) {
  const out = [], L = LIMITS;
  // num = the one number of this check for the summary line (bad = its wording when the check did not pass) · also = a second summary line it belongs to
  const add = (group, id, level, say, o = {}) => out.push({ id, level, ...(o.t != null ? { t: r2(o.t) } : {}), ...(o.t1 != null ? { t1: r2(o.t1) } : {}), say, ...(o.fix && level !== 'ok' ? { fix: o.fix } : {}), group, ...(o.also ? { also: o.also } : {}), ...(o.num || (o.bad && level !== 'ok') ? { num: level !== 'ok' && o.bad ? o.bad : o.num } : {}) });
  const lv = (x, warn, bad) => (r1(x) > bad ? 'bad' : r1(x) > warn ? 'warn' : 'ok');   // compared as it is printed: "3.2" is not later than 3.2
  const dur = v?.dur ?? file.duration, body = v?.body ?? dur, lines = v?.lines ?? [];
  const said = (a, b, n = 60) => { const s = tidy(lines.map(l => l.words.filter(w => w.t >= a - 0.05 && w.t < b).map(w => w.w).join('')).join(' ')); return s ? fit(s, n) : ''; };
  // the products of every family, whatever brand the clip has: findMoments looks for one family at a time, and a clip about the band may name a food as well
  const prods = kw?.products ?? [], cues = v ? [...new Set(prods.map(p => (FOOD.includes(p.brand) ? 'habix' : p.brand)))].flatMap(brand => findMoments(lines, kw, { brand }).moments).flatMap(m => (m.products || []).map(p => ({ id: p.id, label: p.label, t: p.t }))).filter(c => c.t < body).sort((a, b) => a.t - b.t) : [];
  // An insert of DK-103 lies in the very video the head probe looked at. With somebody in nearly every sample it is a shot of a
  // person, mostly the speaker from the other camera: no close look at a thing (what is in the hand, nobody knows)
  const people = c => { const h = c.from === 'insert' ? v.heads.filter(x => x.t >= c.t0 + 0.05 && x.t <= c.t1 - 0.05) : []; return h.length > 0 && h.filter(x => x.person || x.faces?.length).length >= L.crowd * h.length; };
  // what every picture shows: the shot library knows it; without it the file name has to tell, and it may say nothing or only "the set"
  const shown = !v ? [] : [...v.pics.map(p => ({ t0: p.t0, t1: p.t1, ids: [...new Set(p.names.flatMap(n => productsIn(n, prods)))], vague: !p.names.length })),
    ...v.covers.filter(x => x.from !== 'fx').flatMap(x => playsOf(x, dur).map(p => ({ ...p, people: people(x) }))).map(x => {
      const s = shotsOf(x, broll), told = !!s?.known && s.shots.length > 0, ids = told ? s.shots.flatMap(y => y.products || []) : [...productsIn(x.file, prods), ...productsIn(x.path, prods)];
      return { t0: x.t0, t1: x.t1, ids: [...new Set(ids)], vague: !told && (!ids.length || ids.some(id => SETS.includes(id))), away: !x.people };   // away = a real cutaway, not a shot of a person
    })];

  // ---------- 1. the file ----------
  const { width, height } = file, size = width === L.width && height === L.height;
  add('file', 'file-size', size ? 'ok' : 'bad', size ? `${width}×${height}` : `ภาพขนาด ${width}×${height} ต้องเป็น ${L.width}×${L.height}`, { fix: 'เรนเดอร์ใหม่จากงานที่ตั้งขนาด 1080×1920' });
  const fpsOk = file.fps >= 23.9 && file.fps <= 60.1 && (!v || Math.abs(file.fps - v.fps) < 0.5);
  add('file', 'file-fps', fpsOk ? 'ok' : 'warn', fpsOk ? `${+file.fps.toFixed(2)} เฟรมต่อวินาที` : `ภาพ ${+file.fps.toFixed(2)} เฟรมต่อวินาที${v ? ` แผนตั้งไว้ ${v.fps}` : ''}`, { fix: 'เรนเดอร์ใหม่ที่ 30 เฟรมต่อวินาที' });
  if (v) {
    const off = file.duration - v.want, l = lv(Math.abs(off), L.length, L.lengthBad);
    add('file', 'file-length', l, l === 'ok' ? `ยาว ${mss(file.duration)} ตรงแผน` : `ไฟล์ยาว ${mss(file.duration)} แต่แผนยาว ${mss(v.want)} (${off < 0 ? 'ขาด' : 'เกิน'} ${say1(Math.abs(off))} วิ)`, { fix: off < 0 ? 'ฟังคำสุดท้ายว่าครบไหม ถ้าขาดให้เรนเดอร์ใหม่' : 'ไฟล์นี้อาจไม่ใช่ไฟล์จากแผนล่าสุด เรนเดอร์ใหม่' });
  } else add('file', 'file-length', 'ok', `ยาว ${mss(file.duration)}`);
  const c = file.color ?? {}, hd = c.space === 'bt709' && c.range !== 'pc';
  add('file', 'file-color', hd ? 'ok' : 'warn', hd ? 'สี BT.709' : `ป้ายสีในไฟล์เป็น ${c.space ?? 'ไม่ระบุ'}${c.range === 'pc' ? ' ช่วงเต็ม' : ''} บางแอปจะแสดงสีเพี้ยน`, { fix: 'เรนเดอร์ใหม่ด้วย DK-108 Plus รุ่นล่าสุด ไฟล์จะติดป้ายสี BT.709 ให้เอง' });
  const black = (file.black || []).filter(([a, b]) => b - a >= L.black);
  for (const [a, b] of black.slice(0, L.listed)) add('file', 'file-black', 'bad', `ภาพดำ ${say1(b - a)} วิ`, { t: a, t1: b, fix: 'เปิดดูวินาทีนั้น ส่วนใหญ่คือรอยต่อที่ไม่มีภาพ แก้ที่รอยตัดแล้วเรนเดอร์ใหม่' });
  if (!black.length) add('file', 'file-black', 'ok', 'ไม่มีภาพดำ');
  const ice = (file.freeze || []).map(([a, b]) => [a, Math.min(b, body)]).filter(([a, b]) => b - a > L.freeze);   // an end card may stand still
  for (const [a, b] of ice.slice(0, L.listed)) add('file', 'file-freeze', lv(b - a, L.freeze, L.freezeBad), `ภาพค้างสนิท ${say1(b - a)} วิ`, { t: a, t1: b, fix: 'ภาพต้นทางหมดก่อนเสียงหรือไฟล์แทรกสั้นไป เปลี่ยนช็อตช่วงนี้' });
  if (!ice.length) add('file', 'file-freeze', 'ok', 'ไม่มีภาพค้าง');
  if (pic?.step || pic?.light) {
    const covers = v ? v.covers.filter(x => x.from !== 'fx') : [], scene = t => !!v && v.covers.some(c => c.from === 'fx' && t > c.t0 - 0.3 && t < c.t1 + 0.3), on = x => x.t < body - 0.2;
    const under = v ? [...new Set(v.cuts)].filter(t => covers.some(c => t > c.t0 + 0.05 && t < c.t1 - 0.05)) : [], j = pic.light ? jerksOf(pic, under) : { flash: [], jump: [], repeat: [] };
    // a white flash or a mist that was asked for at a cut, and a full-screen scene, are no mistakes
    j.flash = j.flash.filter(x => on(x) && !scene(x.t) && !(v && v.cutFx.some(c => Math.abs(c - x.t) < 0.6))); j.jump = j.jump.filter(x => on(x) && !covers.some(c => c.scene && x.t > c.t0 - 0.1 && x.t < c.t1 + 0.1)); j.repeat = j.repeat.filter(on);
    // the same mistake seen from the other side: a leftover of another shot that lasts longer, or a cut inside the insert's own file
    const known = v ? [...v.cuts, ...covers.flatMap(x => [x.t0, x.t1, ...(x.parts ?? []).map(p => x.t0 + p.t)])] : [];
    const gone = pic.step ? flashesOf(pic, { edges: covers.map(x => [x.t0, x.t1]), known }).filter(x => !scene(x.t) && !(v && j.flash.some(y => y.t > x.t - 0.1 && y.t < x.t1 + 0.1))) : [];
    if (!v) j.flash = j.flash.filter(y => !gone.some(x => y.t > x.t - 0.1 && y.t < x.t1 + 0.1));   // no plan: the clean cuts are the sure ones, the rest may be a mist or a flash of light that was asked for
    for (const x of gone.slice(0, L.jerks)) add('file', 'file-flash', x.secs <= L.goneBad ? 'bad' : 'warn', `ภาพแวบ ${Math.round(x.secs * file.fps)} เฟรมแล้วเปลี่ยน ดูเหมือนกระตุก`, { t: x.t, t1: x.t1, fix: x.insert ? 'ไฟล์แทรกมีรอยตัดของตัวเองอยู่ข้างใน เลื่อนจุดเริ่มหรือจุดจบของไฟล์แทรกให้พ้นรอยตัด แล้วเรนเดอร์ใหม่' : 'เปิดดูทีละเฟรม ส่วนใหญ่คือเศษช็อตอื่นที่ติดมาตรงรอยตัด เลื่อนรอยตัดให้พ้น' });
    if (gone.length > L.jerks) add('file', 'file-flash', 'warn', `ยังมีภาพแวบอีก ${gone.length - L.jerks} จุด`, { t: gone[L.jerks].t });
    for (const x of j.flash.slice(0, L.jerks)) add('file', 'file-flash', v ? 'bad' : 'warn', !v ? `ภาพวูบหรือโผล่ ${x.frames} เฟรม (ไม่มีแผนคลิป อาจเป็นเอฟเฟกต์ที่ตั้งใจ เปิดดู)` : x.why === 'short' ? `ภาพโผล่มาแค่ ${x.frames} เฟรม (กระตุก)` : `ภาพใหม่ขึ้นมาแล้ววูบมืดหรือสว่างใน ${x.frames} เฟรม`, { t: x.t, fix: x.why === 'short' ? 'เลื่อนเวลาเริ่มหรือจบของภาพแทรกให้ตรงรอยตัด หรือเลือกวินาทีต้นทางที่ไม่คร่อมรอยตัดของไฟล์นั้น' : 'ให้ไฟส่อง (spots) เริ่มพร้อมภาพ หรือเลี่ยงวินาทีที่กล้องกำลังปรับแสง' });
    if (j.flash.length > L.jerks) add('file', 'file-flash', v ? 'bad' : 'warn', `ยังมีอีก ${j.flash.length - L.jerks} จุด: ${j.flash.slice(L.jerks).map(x => mss(x.t)).join(' · ')}`, { t: j.flash[L.jerks].t });
    for (const x of j.jump.slice(0, L.listed)) add('file', 'file-jump', 'bad', 'ภาพแทรกกระโดดทีเดียวกลางช็อต', { t: x.t, fix: 'เรนเดอร์ใหม่ด้วย DK-108 Plus รุ่น 2026.12.24 ขึ้นไป (รุ่นก่อนรีเซ็ตซูมตรงรอยตัดที่ซ่อนอยู่ใต้ภาพแทรก)' });
    for (const x of j.repeat.slice(0, L.listed)) add('file', 'file-repeat', 'warn', `เฟรมซ้ำทุก ${x.step} เฟรม ภาพเดินไม่ลื่น`, { t: x.t, t1: x.t1, fix: 'ภาพแทรกมี 24 หรือ 25 ภาพต่อวินาที หรือเล่นช้าเกินไฟล์: ทำไฟล์ให้ลื่นด้วย ./dk108plus broll smooth <ไฟล์> หรือตั้ง rate ใหม่' });
    if (pic.step && ![...j.flash, ...gone, ...j.jump, ...j.repeat].length) add('file', 'file-flash', 'ok', 'ไม่มีภาพกระตุก');
  }
  for (const s of older) add('file', 'file-old', 'warn', s.say, { fix: s.fix });

  // ---------- 5. the sound (kept here: the opening and the ending read it too) ----------
  if (!file.audio) add('sound', 'sound-none', v && !lines.length ? 'warn' : 'bad', 'ไฟล์ไม่มีเสียง', { fix: 'เรนเดอร์ใหม่ แล้วเปิดฟังก่อนส่ง', num: 'ไม่มีเสียง' });
  else {
    if (file.lufs != null) {
      const off = file.lufs - L.lufs, l = lv(Math.abs(off), L.lufsOff, off < 0 ? L.lufsBad : 99), num = `${file.lufs.toFixed(1)} LUFS`;
      add('sound', 'sound-loud', l, l === 'ok' ? num : `เสียงทั้งคลิป ${num} ${off < 0 ? 'เบา' : 'ดัง'}กว่าคลิปอื่นในฟีด ${say1(Math.abs(off))} dB`, { fix: off < 0 ? `เพิ่มเสียงอีก ${say1(-off)} dB ไม่ต้องวาดภาพใหม่: ffmpeg -i <คลิป> -c:v copy -af "volume=${say1(-off)}dB,alimiter=limit=0.84:level=disabled" -c:a aac -b:a 192k <ไฟล์ใหม่>` : `ลดเสียงลง ${say1(off)} dB ให้ได้ −14 LUFS`, num });
    }
    if (file.peak != null) { const l = lv(file.peak, L.peak, L.peakBad); add('sound', 'sound-peak', l, l === 'ok' ? `ดังสุด ${file.peak.toFixed(1)} dBTP` : `เสียงช่วงดังสุด ${file.peak.toFixed(1)} dBTP เสี่ยงแตก (ไม่ควรเกิน −1)`, { fix: 'ลดเสียงลงหรือใส่ limiter ที่ −1.5 dBTP', bad: `ดังสุด ${file.peak.toFixed(1)} dBTP` }); }
    if (snd?.first != null) { const l = lv(snd.first, L.quiet, L.quietBad); add('sound', 'sound-start', l, l === 'ok' ? 'มีเสียงตั้งแต่ต้น' : `เริ่มมาเงียบ ${say1(snd.first)} วิ`, { t: 0, t1: snd.first, fix: 'ตัดหัวคลิปให้เริ่มที่คำแรก', bad: `เงียบ ${say1(snd.first)} วิแรก` }); }
  }

  // ---------- 2. the opening ----------
  const ch = changesOf(v, pic), shots = stretches((v && !v.film ? ch.any : ch.picture).map(x => x.t), 0, body);   // a clip with no footage is all drawn: there the text is the picture
  const firstChange = ch.picture[0]?.t ?? null;
  // shots with nobody in them = the product, a place, a screen. The head probe misses a person who looks down for a moment,
  // so a shot counts as empty only when nearly every sample in it is (a cover of DK-108 Plus hides the person: it is counted by itself)
  const takes = v?.film ? stretches(ch.takes.map(x => x.t), 0, body) : shots, eyes = v ? v.heads.filter(h => !v.covers.some(c => (c.from === 'cover' || c.from === 'fx') && h.t >= c.t0 && h.t <= c.t1)) : [];   // the probe looks at the clip under the cutaways
  const empty = v ? takes.filter(s => { const h = eyes.filter(x => x.t >= s.t0 + 0.05 && x.t <= s.t1 - 0.05); return h.length && h.filter(x => !x.person && !x.faces?.length).length >= L.crowd * h.length; }).map(s => [s.t0, s.t1]) : [];
  // The plan and the file are out of step. The effect of a cut and its sound come where the plan has the cut, so those miss it; with no
  // effect on any of them the viewer sees nothing wrong, and it is only said that the real picture was counted
  if (ch.slip) { const { secs, from, n, of } = ch.slip, off = ch.unseen.filter(t => v.cutFx.some(x => Math.abs(x - t) < 0.05)).length; add('file', 'file-slip', off ? 'warn' : 'ok', `รอยตัดในแผน${secs < 0 ? 'ช้า' : 'เร็ว'}กว่าภาพจริง ${say1(Math.abs(secs))} วิ ตั้งแต่ราว ${mss(from)} (${n} จาก ${of} จุดที่ไม่ตรง) ${off ? `เอฟเฟกต์กับเสียงตอนตัด ${off} จุดจึงไม่ลงตรงรอย` : 'จึงนับจากภาพจริง'}`, { t: from, fix: 'ทำรายการรอยตัด (cuts) ใหม่จากวิดีโอที่ใช้จริง แล้วเรนเดอร์ใหม่' }); }
  if (v && lines.length) {
    const w = lines[0].words.find(x => x.w.trim())?.t ?? lines[0].t0, l = lv(w, L.word, L.wordBad);
    add('hook', 'hook-word', l, `คำแรก ${mss(w)}`, { t: w, fix: 'ตัดหัวคลิปให้เริ่มที่คำพูดเลย', bad: `คำแรกที่ ${say1(w)} วิ` });
    const open = said(0, 5, 90);
    const led = v.big.some(b => b.written && b.t0 <= L.text);   // a headline written for the opening does what the first words do not
    if (HELLO.test(open.replace(/^\s+/, ''))) add('hook', 'hook-line', led ? 'ok' : 'warn', led ? 'พูดทักทายก่อน แต่มีหัวคู่นำตั้งแต่วินาทีแรก' : `เปิดด้วยคำทักทายหรือแนะนำตัว ${quote(open, 60)}`, { t: 0, fix: 'เปิดด้วยประโยคที่คนอยากรู้คำตอบ (คำถาม ผลที่ได้ ตัวเลข) แล้วค่อยทักทาย หรือขึ้นหัวคู่คำถามทับตั้งแต่วินาทีแรก', num: 'เปิดด้วยคำทักทาย' });
  }
  if (v) {
    // counted from when it is all there, not from when it starts to come in: 0.35 s when the item says nothing (life() in engine.js), a caption about 0.15
    const first = Math.min(...v.items.filter(it => ['text', 'count', 'nametag'].includes(it.type)).map(it => Math.max(0, it.t0) + (it.t0 < 0 || it.inDur <= 0.01 ? 0 : it.inDur ?? 0.35)), ...v.caps.filter(p => p.secs > 0.02).map(p => p.from + 0.15)), none = !Number.isFinite(first), l = none ? 'bad' : lv(first, L.text, L.textBad);
    add('hook', 'hook-text', l, none ? 'ไม่มีตัวหนังสือบนจอเลย' : `ตัวหนังสือแรกขึ้นครบ ${mss(first)}`, { fix: 'ให้หัวเรื่องหรือหัวคู่ขึ้นตั้งแต่วินาทีแรก หลายคนเริ่มดูโดยไม่เปิดเสียง', bad: none ? 'ไม่มีตัวหนังสือ' : `ตัวหนังสือแรกที่ ${say1(first)} วิ` });
  }
  if (pic || v) {
    const none = firstChange == null || firstChange > body, t = none ? body : firstChange, l = lv(t, L.change, L.changeBad);
    add('hook', 'hook-change', l, none ? 'ภาพไม่เปลี่ยนเลยทั้งคลิป' : `ภาพเปลี่ยนครั้งแรก ${mss(t)}`, { t: none ? 0 : t, fix: `ให้ภาพเปลี่ยนครั้งแรกก่อน ${L.change} วิ: แทรกภาพสินค้า หรือสลับกล้อง`, num: none ? 'ภาพไม่เปลี่ยนเลย' : `ภาพเปลี่ยนครั้งแรกที่ ${say1(t)} วิ` });
    const n = ch.any.filter(x => x.t <= L.first).length;
    if (v && body > L.first) add('hook', 'hook-count', n >= L.firstChanges ? 'ok' : n ? 'warn' : 'bad', `${L.first} วิแรกมีอะไรเปลี่ยน ${n} ครั้ง`, { t: 0, t1: L.first, fix: 'เพิ่มภาพสินค้าหรือคำใหญ่ในห้าวินาทีแรก', bad: `ใน ${L.first} วิแรกเปลี่ยน ${n} ครั้ง` });
  }

  // ---------- 3. the pace ----------
  const long = shots.filter(s => r1(s.secs) > L.still).sort((a, b) => b.secs - a.secs), top = [...shots].sort((a, b) => b.secs - a.secs)[0] ?? { t0: 0, t1: body, secs: body };
  const opening = s => r1(Math.min(s.t1, L.open) - s.t0) > L.still;   // too long on one picture already inside the opening
  const list = long.filter((s, i) => i < L.listed || opening(s));
  // nothing at all: no new picture, no big word, no product
  const dead = v ? stretches(ch.any.map(x => x.t), 0, body).sort((a, b) => b.secs - a.secs) : [], same = (a, b) => Math.abs(a.t0 - b.t0) < 0.3 && Math.abs(a.t1 - b.t1) < 0.3;
  const stuck = s => (r1(s.secs) > L.stillBad || opening(s) ? 'bad' : 'warn'), lead = [...list].sort((a, b) => RANK[stuck(b)] - RANK[stuck(a)] || a.t0 - b.t0)[0];   // lead = the one the reader meets first: there the way to find a shot is said, once
  for (const s of list) {
    const l = stuck(s), put = placesFor(s, cues), named = put.filter(p => p.label), bare = put.filter(p => !p.label), lost = ch.slip ? [] : ch.unseen.filter(t => t > s.t0 && t < s.t1), words = said(s.t0 + 0.2, s.t1);
    const times = a => `${a.slice(0, L.listed).map(p => mss(p.t)).join(' ')}${a.length > L.listed ? ` และอีก ${a.length - L.listed} จุด` : ''}`;
    const where = named.length ? `ช่วงนี้พูดถึง ${named.slice(0, L.listed).map(p => `${p.label} (${mss(p.t)})`).join(' และ ')} เอาภาพนั้นขึ้นเต็มจอตรงนั้น${bare.length ? ` แล้วแทรกอีกภาพราว ${times(bare)}` : ''}` : `แทรกภาพเต็มจอ 2–4 วิ ราว ${times(bare)}`;
    add('pace', 'pace-still', l, `ภาพเดิมนาน ${say1(s.secs)} วิ${opening(s) ? ' ตั้งแต่ช่วงเปิดคลิป' : ''}${dead.some(d => same(d, s)) ? ' ไม่มีคำใหญ่หรือภาพสินค้าช่วยเลย' : ''}${lost.length ? ` (มีรอยตัด ${lost.length} จุดที่มองไม่เห็น เพราะกรอบภาพเท่าเดิม)` : ''}${words ? ` · พูดว่า “${words}”` : ''}`, { t: s.t0, t1: s.t1, fix: where + (s === lead && broll ? ' · หาช็อต: ./dk108plus broll for <โปรเจกต์> <ตอน>' : ''), num: `ภาพเดิมนานสุด ${say1(s.secs)} วิ (${mss(s.t0)})`, ...(opening(s) ? { also: 'hook' } : {}) });
  }
  const rest = long.filter(s => !list.includes(s));
  if (rest.length) add('pace', 'pace-more', rest.some(s => r1(s.secs) > L.stillBad) ? 'bad' : 'warn', `อีก ${rest.length} ช่วงที่ภาพเดิมนานเกิน ${L.still} วิ: ${rest.sort((a, b) => a.t0 - b.t0).map(s => `${span(s.t0, s.t1)} (${say1(s.secs)})`).join(' · ')}`, { fix: 'แทรกภาพหรือสลับกรอบภาพกลางช่วงเหล่านี้' });
  if (!long.length && (pic || v)) add('pace', 'pace-still', 'ok', `ภาพเดิมนานสุด ${say1(top.secs)} วิ`, { num: `ภาพเดิมนานสุด ${say1(top.secs)} วิ (${mss(top.t0)})` });
  if (dead[0] && r1(dead[0].secs) <= L.still) add('pace', 'pace-dead', 'ok', `นิ่งทั้งภาพและตัวหนังสือนานสุด ${say1(dead[0].secs)} วิ`);
  else if (dead[0] && !list.some(s => same(s, dead[0]))) add('pace', 'pace-dead', lv(dead[0].secs, L.still, L.stillBad), `นิ่งสนิท ${say1(dead[0].secs)} วิ ไม่มีทั้งภาพใหม่และคำใหญ่ · พูดว่า “${said(dead[0].t0 + 0.2, dead[0].t1)}”`, { t: dead[0].t0, t1: dead[0].t1, fix: 'ใส่ภาพหรือหัวคู่กลางช่วงนี้อย่างน้อยหนึ่งอย่าง', bad: `นิ่งสนิท ${say1(dead[0].secs)} วิ (${mss(dead[0].t0)})` });
  if (shots.length > 1) add('pace', 'pace-average', 'ok', `ภาพเปลี่ยน ${shots.length - 1} ครั้ง เฉลี่ยทุก ${say1(body / shots.length)} วิ`);
  // one framing all through: the picture may cut, but the person is the same size in every shot
  const mine = v ? takes.map(s => ({ ...s, w: at(eyes.filter(h => h.person && h.t >= s.t0 + 0.1 && h.t <= s.t1 - 0.1).map(h => h.w), 0.5) })).filter(s => s.w > 0) : [];
  if (mine.length >= 4 && mine.reduce((n, s) => n + s.secs, 0) >= 20) {
    const w = mine.map(s => s.w), low = at(w, 0.1), high = at(w, 0.9), mid = at(w, 0.5), one = mid < L.faceWide && high / low < L.faceSame;
    add('pace', 'pace-framing', one ? 'warn' : 'ok', one ? `คนพูดตัวเล็กเท่าเดิมแทบทั้งคลิป: หัวกว้าง ${Math.round(mid * 100)}% ของจอใน ${mine.length} ช็อต` : `ขนาดคนพูดสลับ ${Math.round(low * 100)}–${Math.round(high * 100)}% ของจอ`, { fix: 'สลับภาพกว้างกับภาพแคบ: ใส่ z=1.5 ขึ้นไปให้บางช็อตใน edl.py ของ DK-103', bad: `คนพูดขนาดเดิมทั้งคลิป (หัวกว้าง ${Math.round(mid * 100)}%)` });
  }

  // ---------- 4. the text ----------
  let labelOnFace = false;
  if (v?.cap) {
    const px = Math.round(v.capPx), l = lv(-px, -L.caption, -L.captionBad), want = Math.ceil(66 / v.next);
    add('text', 'text-size', l, l === 'ok' ? `ซับ ${px} px` : `ซับ ${px} px เล็กไปบนมือถือ (ต้อง ${L.caption} ขึ้นไป)`, { fix: `--set captions.size=${want}${v.next > v.scale ? ` (รุ่นล่าสุดขยายให้อีก ${v.next} เท่า เป็น ${Math.round(want * v.next)} px)` : ''}`, num: `ซับ ${px} px`, bad: `ซับ ${px} px (ต้อง ${L.caption})` });
    const on = v.caps.filter(p => p.secs > 0.02), fast = on.map(p => ({ ...p, n: letters(p.text), cps: letters(p.text) / Math.max(0.05, p.secs) })).filter(p => !p.hidden && p.n >= L.speedLetters && p.cps > L.speed).sort((a, b) => b.cps - a.cps);
    const brief = on.filter(p => p.secs + p.hidden < L.capShort).sort((a, b) => a.secs - b.secs), many = brief.length > L.capFew, rushed = fast.length > L.capFew || fast[0]?.cps > L.speedBad, slip = [];
    if (many) slip.push(`${brief.length} จาก ${on.length} ท่อนอยู่ไม่ถึงครึ่งวินาที (${brief.slice(0, 3).map(p => `${mss(p.t0)} ${quote(p.text, 16)} ${p.secs.toFixed(2)} วิ`).join(' · ')})`);
    if (rushed) slip.push(`${fast.length} ท่อนไวเกินอ่านทัน (${fast.slice(0, 3).map(p => `${mss(p.t0)} ${quote(p.text, 22)} ${Math.round(p.cps)} ตัวอักษรต่อวิ`).join(' · ')})`);
    add('text', 'text-read', slip.length ? 'warn' : 'ok', slip.length ? `ซับ ${slip.join(' และ ')}` : `ซับอ่านทัน${brief.length ? ` (สั้นกว่าครึ่งวิ ${brief.length} ท่อน)` : 'ทุกท่อน'}`, { t: (many ? brief : fast)[0]?.t0, fix: v.reflow ? 'ย่อคำในซับบรรทัดนั้น (subs ใน edl.py ของ DK-103)' : 'ให้ซับจัดท่อนใหม่ตามวลี: --set captions.reflow=true', bad: many ? `ซับแวบ ${brief.length} ท่อน` : `ซับไวเกิน ${fast.length} ท่อน` });
  }
  if (v) {
    const flash = v.big.filter(b => r1(b.t1 - b.t0) < L.bigShort);
    if (flash.length) add('text', 'text-big-short', 'warn', `คำใหญ่อยู่ไม่ถึง ${L.bigShort} วิ: ${flash.slice(0, 4).map(b => `${mss(b.t0)} ${quote(b.text, 20)} ${(b.t1 - b.t0).toFixed(1)} วิ`).join(' · ')}`, { t: flash[0].t0, fix: flash[0].written ? 'ให้ค้างนานขึ้น: ใส่ "for": 1.5 ที่หัวคู่นั้นในใบกำกับ' : `เอาออก: ./dk108plus edit <โปรเจกต์> <ตอน> --seed <เลข> --drop ${flash.slice(0, 4).map(b => b.g).join(',')}`, num: `คำใหญ่แวบ ${flash.length} คำ` });
    const blink = [...v.labels.map(l => ({ ...l, say: `คำชี้ ${quote(l.text, 20)}` })), ...v.lights.map(l => ({ ...l, say: 'ไฟส่อง' })), ...v.days.flatMap(d => d.sets.map((s, i) => ({ t0: s.t, t1: d.t1, say: `ซองกลุ่มที่ ${i + 1}` })))].filter(l => r1(l.t1 - l.t0) < L.bigShort).sort((a, b) => a.t0 - b.t0);
    if (blink.length) add('text', 'text-label-short', 'warn', `อยู่ไม่ถึง ${L.bigShort} วิ: ${blink.slice(0, 4).map(l => `${mss(l.t0)} ${l.say} ${(l.t1 - l.t0).toFixed(1)} วิ`).join(' · ')}`, { t: blink[0].t0, fix: 'ให้ภาพข้างใต้อยู่นานขึ้น หรือให้ขึ้นเร็วกว่านี้ (ใส่ "-0.5" ท้ายคำใน "at")', num: `คำชี้แวบ ${blink.length} จุด` });
    // one look = one entry. Dark letters on a bright picture (ink) are the same look, and so are the call-outs and the small pill of a part: they are not big words
    const kinds = new Map();
    for (const b of v.big) { const k = [b.look, b.italic ? 'เอียง' : '', b.box ? 'มีกล่อง' : ''].filter(Boolean).join(' '); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
    const name = k => { const [id] = k.split(' '); return looks.find(l => l.id === id)?.name ?? id; };
    if (v.big.length) add('text', 'text-kinds', kinds.size > L.kinds ? 'warn' : 'ok', kinds.size > L.kinds ? `คำใหญ่ ${v.big.length} คำใช้ ${kinds.size} หน้าตา (${[...new Set([...kinds.keys()].map(name))].slice(0, 6).join(' ')}${kinds.size > 6 ? ' …' : ''}) ดูเป็นคนละคลิปกัน` : `คำใหญ่ ${v.big.length} คำ หน้าตา ${kinds.size} แบบ`, { fix: 'ใช้หน้าตาเดียวทั้งคลิป ดูภาพนิ่งก่อนแล้วค่อยเรนเดอร์: ./dk108plus sheet <โปรเจกต์> <ตอน> --seed <เลข> --set mood=duo', bad: `คำใหญ่ ${kinds.size} หน้าตา` });

    // every piece in front of the person, its parts together: inside the safe area, off every face, and not on other text
    const groups = new Map(), TEXT = ['text', 'count', 'nametag', 'chip', 'days'];   // what has to be read, so nothing may stand on it
    v.items.forEach((it, i) => { if (it.type === 'caption' || it.full || it.g === 'end' || it.layer === 'behind') return; const b = boxOf(it, v.scale, v.W, v.H); if (b) { const k = it.type === 'chip' ? `#${i}` : it.g ?? `#${i}`; (groups.get(k) ?? groups.set(k, []).get(k)).push({ b, t0: it.t0, t1: it.t1, it }); } });   // the pills of a clip share one g, but each part has its own
    const nameOf = g => {
      const m = [...g].sort((a, b) => (b.it.size ?? 0) - (a.it.size ?? 0))[0].it;
      return m.g === 'warn' ? 'คำเตือนบนฉลาก' : m.type === 'image' ? 'ภาพสินค้า' : m.type === 'chip' ? `ป้าย ${quote(m.text, 24)}` : m.type === 'days' ? `ตาราง ${m.n} ซอง` : isLabel(m.g) ? `คำชี้ ${quote(v.labels.find(l => l.g === m.g)?.text, 24)}` : quote(m.text ?? m.name ?? m.to ?? '', 24);
    };
    const capBox = p => { const w = Math.min(1, (p.em * v.capPx * 0.88) / v.W), x = v.cap.x ?? 0.5, y = p.y ?? v.cap.y ?? 0.75, h = (v.capPx * 0.5) / v.H; return [x - w / 2, y - h, x + w / 2, y + h]; };
    const pieces = [...[...groups].map(([k, g]) => ({ g: g[0].it.g ?? k, parts: g, say: nameOf(g), t0: Math.min(...g.map(x => x.t0)) })), ...v.caps.filter(p => p.secs > 0.3).map(p => ({ g: 'cap', parts: [{ b: capBox(p), t0: p.t0, t1: p.end }], say: `ซับ ${quote(p.text, 20)}`, t0: p.t0 }))];
    // how to change a piece: ./dk108plus edit takes hold of h = big word, p = product, x = scene, a = added by hand; the rest has its own setting
    const OWN = { title: 'ปิดหัวเรื่อง แล้วเขียนหัวคู่ในใบกำกับแทน: --set title.on=false', loop: 'ปิดหัวเรื่อง แล้วเขียนหัวคู่ในใบกำกับแทน: --set title.on=false', tag: 'ปิดป้ายชื่อ: --set nameTag=false', warn: 'ย้ายคำเตือน: ใส่ "y" (0–1) ใน "warning" ของใบกำกับ', part: 'ปิดป้ายบอกช่วง: --set chapter.tag=false' };
    // call-outs and packs stand where a person put them: nothing moves them by itself
    const own = g => (isLabel(g) ? 'ย้ายคำชี้: แก้ "x" "y" หรือ "size" ของคำนั้นใน "labels" ของใบกำกับ แล้วเรนเดอร์ใหม่' : isDays(g) ? 'ย้ายตารางซอง: แก้ "x" "y" หรือ "w" ใน "days" ของใบกำกับ แล้วเรนเดอร์ใหม่' : OWN[g]), placed = g => isLabel(g) || isDays(g);
    const canDrop = g => /^[hpxa]\d+$/.test(g), byHand = new Set(v.big.filter(b => b.written).map(b => b.g));
    const redo = list => {
      const ids = [...new Set(list.map(x => x.g).filter(canDrop))].slice(0, 4), drop = `./dk108plus edit <โปรเจกต์> <ตอน> --seed <เลข> --drop ${ids.join(',')}`, mine = [...new Set(list.map(x => own(x.g)).filter(Boolean))];
      // somebody wrote that headline: moving comes before taking out
      if (ids.length) mine.push(ids.every(g => byHand.has(g)) ? `ย้ายที่: ใส่ "place": "low" หรือ "top" ที่หัวคู่นั้นในใบกำกับ แล้วเรนเดอร์ใหม่ · หรือเอาออก: ${drop}` : `เอาออก: ${drop} · หรือเปลี่ยนแบบ: --look ${ids[0]}=<แบบ>`);
      return mine.join(' · ') || 'เรนเดอร์ใหม่ด้วยรุ่นล่าสุด ระบบเลื่อนให้พ้นเอง';
    };
    const out2 = [], over = [], clash = [];
    for (const p of pieces.filter(x => x.g !== 'cap' && x.g !== 'loop')) {   // loop = the title coming back at the end: it stands where it stood at the start, and one thing to fix is said once
      const low = Math.max(...p.parts.map(x => x.b[3])), high = Math.min(...p.parts.map(x => x.b[1])), left = Math.min(...p.parts.map(x => x.b[0])), right = Math.max(...p.parts.map(x => x.b[2]));
      if ((placed(p.g) || p.g === 'part') && (left < L.sides[0] - 0.005 || right > L.sides[1] + 0.005)) out2.push({ ...p, say: `${p.say} ล้นขอบ${left < L.sides[0] - 0.005 ? 'ซ้าย' : 'ขวา'}` });
      if (low > v.bottom + 0.005) out2.push({ ...p, say: `${p.say} ต่ำไป (${Math.round(low * 100)}% ของจอ)` });
      if (high < v.top - 0.005) out2.push({ ...p, duo: v.big.some(b => b.g === p.g && b.look === 'hero-duo'), say: `${p.say} สูงไป (${Math.round(high * 100)}%)` });
    }
    const hidden = t => t >= body || v.veil.some(x => t <= x.t1 + 0.15 && t >= x.t0) || v.covers.some(x => (x.from === 'cover' || x.from === 'fx') && t >= x.t0 && t <= x.t1);   // no face to see: the end card, the blurred opening card, a cutaway
    const muted = (a, b) => secsIn(v.mute, a, b);
    const core = ([x0, y0, x1, y1]) => [x0 + 0.22 * (x1 - x0), y0 + 0.14 * (y1 - y0), x1 - 0.22 * (x1 - x0), y1];   // the small pill may touch the hair beside a face, never the face (partTags in lib/stylist.mjs)
    labelOnFace = !v.faces && v.warnFace;
    for (const p of pieces) {
      if (p.g === 'loop') continue;
      let secs = 0, when = null;
      for (const h of v.heads) {
        const on = p.parts.filter(x => h.t >= x.t0 && h.t <= x.t1); if (!on.length || !h.faces?.length || hidden(h.t) || (p.g === 'cap' && muted(h.t - 0.05, h.t + 0.05))) continue;
        if (h.faces.some(f => on.some(x => { const k = p.g === 'part' ? core(f) : f; return overlap(x.b, k) / area(k) > L.faceShare; }))) { secs += 0.5; when ??= h.t; }   // the probe looks twice a second
      }
      if (secs > L.face) { if (p.g === 'warn') labelOnFace = true; else over.push({ ...p, t0: when }); }
    }
    pieces.forEach((a, i) => { for (const b of pieces.slice(i + 1)) {
      if (a.g === b.g) continue;
      let share = 0, t = null;
      for (const x of a.parts) for (const y of b.parts) {
        const t0 = Math.max(x.t0, y.t0), t1 = Math.min(x.t1, y.t1); if (t1 - t0 < 0.3 || t0 >= body || (x.it && !TEXT.includes(x.it.type)) || (y.it && !TEXT.includes(y.it.type)) || t1 - t0 - (b.g === 'cap' ? muted(t0, t1) : 0) < 0.3) continue;
        const k = overlap(x.b, y.b) / Math.min(area(x.b), area(y.b)); if (k > share) { share = k; t = t0; }
      }
      if (share > L.clash) { const two = [a, b].sort((x, y) => y.t0 - x.t0).map(x => x.g), g = two.find(placed) ?? two.find(canDrop) ?? a.g; clash.push({ t0: t, share, g, cap: b.g === 'cap' && canDrop(g), packs: b.g === 'cap' && isDays(g), say: `${a.say} กับ ${b.say}` }); }   // g = the one to change: what a person placed, else the later of the two · cap = the captions could step aside for it · packs = the picture under the packs can do without captions
    } });
    const need = Math.max(v.capPx, 66), lowest = (Math.floor((v.bottom - (need * 0.78) / v.H) * 100) / 100).toFixed(2);   // for captions of the size they should have
    const listOf = a => `${a.slice(0, 4).map(x => `${mss(x.t0)} ${x.say}`).join(' · ')}${a.length > 4 ? ' …' : ''}`;
    const above = (v.cap?.y ?? 0.75) < 0.5;   // captions over the head instead of under the chest (captions.y below 0.5)
    if (v.cap) {
      const under = (v.capPx * 0.78) / v.H, low = (v.cap.y ?? 0.75) + under, high = (v.cap.y ?? 0.75) - under, broad = v.caps.filter(p => p.secs > 0.02 && (p.em * v.capPx) / v.W > L.capWide);
      if (low > v.bottom + L.under) add('text', 'cap-low', low > v.bottom + L.underBad ? 'bad' : 'warn', `ซับต่ำไป (${Math.round(low * 100)}% ของจอ) ปุ่มและแคปชันของแอปจะบัง`, { fix: `--set captions.y=${lowest}`, bad: 'ซับต่ำ แอปบัง' });
      if (high < v.top - 0.005) add('text', 'cap-high', 'warn', `ซับเหนือหัวสูงไป (${Math.round(high * 100)}% ของจอ) แถบบนของแอปจะบัง`, { fix: `--set captions.y=${(Math.ceil((v.top + (need * 0.78) / v.H) * 100) / 100).toFixed(2)}`, bad: 'ซับสูง แอปบัง' });
      if (broad.length) add('text', 'cap-wide', 'warn', `ซับยาวชนขอบจอ ${broad.length} ท่อน: ${broad.slice(0, 3).map(p => `${mss(p.t0)} ${quote(p.text, 30)}`).join(' · ')}`, { t: broad[0].t0, fix: `ให้แต่ละท่อนสั้นลง: --set captions.reflow=true --set captions.maxChars=${Math.max(10, Math.floor((v.W * 0.9) / (0.55 * need)))}`, bad: 'ซับยาวชนขอบ' });
    }
    // the stylist keeps a pair under safe.top as long as the head leaves room for it, and a written pair does so without being told:
    // when one of those is too high, asking for it again changes nothing
    const down = v.title ? 0.05 : 0.1, high2 = out2.length > 0 && out2.every(x => x.duo), full = high2 && out2.every(x => byHand.has(x.g));
    if (out2.length) add('text', 'text-safe', 'warn', `นอกพื้นที่ปลอดภัย (${Math.round(v.top * 100)}–${Math.round(v.bottom * 100)}% ของจอ): ${listOf(out2)}`, { t: out2[0].t0, fix: full ? 'เหนือหัวไม่มีที่พอ: ใส่ "place": "low" ที่หัวคู่นั้นในใบกำกับ หรือตั้งกรอบช็อตนั้นใน edl.py ให้เหลือที่เหนือหัวมากขึ้น' : high2 && v.topSet < down ? `เลื่อนลงให้พ้นแถบบน: --set safe.top=${down}` : redo(out2), num: `หลุดกรอบ ${out2.length} ชิ้น` });
    else if (!out.some(r => /^cap-/.test(r.id))) add('text', 'text-safe', 'ok', 'ไม่มีชิ้นไหนหลุดกรอบ');
    if (over.length) add('text', 'text-face', 'bad', `ทับหน้าคน ${over.length} ชิ้น: ${listOf(over)}`, { t: over[0].t0, fix: over.every(p => p.g === 'cap') ? `${above ? 'ย้ายซับลงไปอยู่ใต้หน้า' : 'เลื่อนซับลงให้พ้นหน้า'}: --set captions.y=${lowest} หรือเลือกช็อตที่หน้าอยู่${above ? 'ต่ำ' : 'สูง'}กว่านี้` : redo(over.filter(p => p.g !== 'cap')), num: `ทับหน้า ${over.length} ชิ้น` });
    else if (v.faces) add('text', 'text-face', 'ok', 'ไม่มีอะไรทับหน้าคน');
    if (clash.length) add('text', 'text-clash', clash.some(x => x.share > L.clashBad) ? 'bad' : 'warn', `ตัวหนังสือซ้อนกัน ${clash.length} จุด: ${listOf(clash)}`, { t: clash[0].t0, fix: clash.every(x => x.cap) && !v.yields ? 'ให้ซับหลบตอนคำใหญ่ขึ้น: --set captions.yield=true' : redo(clash) + (clash.some(x => x.packs) ? ' · หรือปิดซับช่วงนั้น: "captions": false ที่ภาพแทรกข้างใต้' : ''), num: `ตัวหนังสือซ้อนกัน ${clash.length} จุด` });
    // the light shows the one line to read: with a text on that very line nobody can read either of them
    const onLight = v.lights.flatMap(l => l.keys).map(k => ({ t0: k.t, p: pieces.find(p => p.parts.some(x => { const t0 = Math.max(x.t0, k.t), t1 = Math.min(x.t1, k.t1); return (!x.it || TEXT.includes(x.it.type)) && t1 - t0 - (p.g === 'cap' ? muted(t0, t1) : 0) > 0.3 && overlap(x.b, k.b) / area(k.b) > L.clash; })) })).filter(x => x.p);
    if (onLight.length) add('text', 'text-light', 'warn', `ตัวหนังสือบังบรรทัดที่ไฟส่อง ${onLight.length} จุด: ${listOf(onLight.map(x => ({ t0: x.t0, say: x.p.say })))}`, { t: onLight[0].t0, fix: onLight.every(x => x.p.g === 'cap') ? 'เลื่อนกรอบภาพแทรกให้บรรทัดนั้นพ้นแถบซับ (แก้ "fy" แล้วแก้ "y" ของไฟตาม) หรือปิดซับช่วงนั้น: "captions": false ที่ภาพแทรก' : redo(onLight.map(x => x.p).filter(p => p.g !== 'cap')), num: `บังไฟส่อง ${onLight.length} จุด` });
    // (a headline that left early because of the next shot, why "cut", was up: the render says so itself)
    const gone = v.lost.filter(x => x.file), lost = [...v.noRoom.filter(n => n.why !== 'cut').map(n => `หัวคู่ ${quote(n.word, 24)} (${mss(n.t - v.off)})`), ...v.lost.map(x => `${x.file ? `ภาพแทรก ${quote(x.file, 30)}` : x.light ? 'ไฟส่อง' : x.days ? `ตาราง ${x.days} ซอง` : `คำชี้ ${quote(x.text, 24)}`} (${mss(x.t)})`), ...v.skipped.map(n => `ภาพแทรกที่ ${mss(n.t - v.off)}`), ...v.fxFailed.map(n => `ฉากพิเศษที่ ${mss((n.t0 ?? 0) - v.off)}`), ...v.editErrors.map(e => fit(String(e).replace(/\s*\([^)]*\)?\s*$/, ''), 50))];
    if (lost.length) add('text', 'text-missing', 'warn', `สั่งไว้แต่ไม่ขึ้นในคลิป: ${lost.slice(0, 4).join(' · ')}${lost.length > 4 ? ` และอีก ${lost.length - 4} ชิ้น` : ''}`, { fix: [gone.length && 'ภาพแทรก: ดูว่ามีไฟล์ชื่อนี้จริงไหม แล้วเรนเดอร์ใหม่', lost.length > gone.length && 'ย้ายเวลาไปช่วงที่ว่าง หรือเอาออกจากใบกำกับ'].filter(Boolean).join(' · '), num: `ไม่ขึ้น ${lost.length} ชิ้น` });
  }

  // ---------- 6. pictures match the words ----------
  if (v && kw) {
    const inHand = '(ถ้าถืออยู่ในมือให้เห็นชัดแล้ว ข้ามได้)';
    for (const q of cues) { const a = q.t - L.picBefore, b = q.t + L.picAfter, s = shown.filter(x => x.t0 <= b && x.t1 >= a); q.got = s.some(x => x.ids.includes(q.id)); q.maybe = !q.got && (s.some(x => x.vague) || secsIn(empty, a, b) > 0.2); }   // some other picture is up, and nothing says of what
    const byId = new Map();
    for (const q of cues) (byId.get(q.id) ?? byId.set(q.id, []).get(q.id)).push(q);
    const got = cues.filter(q => q.got).length, maybe = cues.filter(q => q.maybe).length, num = `เอ่ยชื่อสินค้า ${cues.length} ครั้ง มีภาพทัน ${got}${maybe ? ` ไม่แน่ใจ ${maybe}` : ''}`;
    const never = [...byId.values()].filter(a => a.every(q => !q.got && !q.maybe) && !shown.some(s => s.ids.includes(a[0].id)));
    for (const a of never) add('pics', 'pic-never', 'warn', `พูดถึง ${a[0].label} ${a.length} ครั้ง (${a.slice(0, 3).map(q => mss(q.t)).join(' ')}${a.length > 3 ? ' …' : ''}) ไม่มีภาพสินค้านี้เลย`, { t: a[0].t, fix: `เอาภาพ ${a[0].label} ขึ้นตอนพูดชื่อครั้งแรก ${inHand}`, num });
    const late = cues.filter(q => !q.got && !q.maybe && !never.some(a => a[0].id === q.id)), firstLate = late.some(q => byId.get(q.id)[0] === q);
    const which = late.length ? `ตอนพูดชื่อยังไม่มีภาพ: ${late.slice(0, 5).map(q => `${mss(q.t)} ${q.label}`).join(' · ')}${late.length > 5 ? ` และอีก ${late.length - 5}` : ''}` : '', slow = firstLate || late.length > cues.length / 2;
    if (late.length && slow) add('pics', 'pic-late', 'warn', which, { t: late[0].t, fix: `เลื่อนภาพให้ขึ้นพร้อมคำ (ก่อน ${L.picBefore} ถึงหลัง ${L.picAfter} วิ) ${inHand}`, num });
    add('pics', 'pic-names', 'ok', cues.length ? num + (late.length && !slow ? ` (${which})` : '') : 'ไม่มีชื่อสินค้าในคำพูด', { num: cues.length ? num : 'ไม่มีชื่อสินค้าในคำพูด' });
    // A clip about products has to show them big at least now and then: a card that pops up beside the speaker is not a close look.
    // Counted is what is known to show a product. A shot nobody can name (nobody in it, a file name that says nothing) may be one:
    // it is said, never held against the clip
    const apart = list => list.filter(([a, b], i, all) => !all.slice(0, i).some(([c, d]) => Math.min(b, d) - Math.max(a, c) > 0.2)), aways = shown.filter(x => x.away), sure = aways.filter(x => x.ids.length).map(x => [x.t0, x.t1]), close = apart(sure);
    const dim = apart([...sure, ...[...aways.filter(x => !x.ids.length && x.vague).map(x => [x.t0, x.t1]), ...empty.filter(([a, b]) => secsIn(aways.map(x => [x.t0, x.t1]), a, b) < 0.2)].sort((x, y) => x[0] - y[0])]).slice(close.length), need = Math.floor(body / L.shotEvery);
    if (cues.length >= L.shotNames && need) {
      const few = close.length + dim.length < need, l = !few ? 'ok' : !close.length && !dim.length && got + maybe < cues.length / 2 ? 'bad' : 'warn', n = `ช็อตสินค้าเต็มจอ ${close.length} ครั้งใน ${mss(body).replace(/\.\d$/, '')} นาที`, may = dim.length ? ` อีก ${dim.length} ช็อตไม่รู้ว่าเป็นภาพอะไร (${dim.slice(0, 5).map(x => mss(x[0])).join(' ')}${dim.length > 5 ? ' …' : ''})` : '';
      add('pics', 'pic-close', l, few ? `${close.length || may ? n + may : `ไม่มีช็อตสินค้าเต็มจอเลย${aways.length ? '' : ' ทุกภาพมีคนพูดอยู่ในกรอบ'}`} ทั้งที่พูดชื่อสินค้า ${cues.length} ครั้ง` : n + may, { fix: `แทรกช็อตใกล้ของสินค้าอย่างน้อย ${need} ครั้ง (ราวทุก ${L.shotEvery} วิ)${broll ? ' หาช็อต: ./dk108plus broll for <โปรเจกต์> <ตอน>' : ''}`, bad: n });
    }

    // "ตามภาพ": the viewer is told to look, so a picture has to be there for the whole sentence. Whoever says it of a thing ("หน้าตาแบบนี้")
    // may be holding it up: a shot of the speaker is then no picture of it, but no fault either, and the advice says so
    const up = [...v.covers, ...v.pics, ...v.days].map(x => [x.t0, x.t1]).concat(empty), things = [...v.covers.filter(c => !people(c)), ...v.pics, ...v.days].map(x => [x.t0, x.t1]).concat(empty);
    for (const l of lines) {
      const m = lookAt(l.text); if (!m || l.t0 >= body) continue;
      const share = secsIn(m.picture ? up : things, l.t0, l.t1) / Math.max(0.1, l.t1 - l.t0), only = !m.picture && secsIn(up, l.t0, l.t1) > 0.2;
      if (share < L.promise) add('pics', 'pic-promise', share < 0.05 && m.picture ? 'bad' : 'warn', `พูดว่า ${quote(m.say)} แต่${share >= 0.05 ? `ภาพขึ้นแค่ ${Math.round(share * 100)}% ของประโยค` : only ? 'บนจอมีแต่คนพูด' : 'ไม่มีภาพขึ้นเลย'} · ${quote(l.text, 50)}`, { t: l.t0, t1: l.t1, fix: m.picture ? 'ใส่ภาพคลุมทั้งประโยค เริ่มก่อนคำนั้นเล็กน้อย หรือตัดประโยคนี้ออก' : `ใส่ภาพของนั้นคลุมทั้งประโยค ${inHand}`, num: `${quote(m.say, 16)} ไม่มีภาพ` });
    }
    // "แบบนี้" and a pause ("รูปแบบนี้" is a word of its own)
    const words = lines.flatMap(l => l.words), like = [];
    words.forEach((w, i) => { if (!/นี้$/.test(tidy(w.w)) || !/(?<!รูป|ต้น)(แบบ|อย่าง|ประมาณ)นี้$/.test(words.slice(Math.max(0, i - 3), i + 1).map(x => x.w).join('').replace(/\s+/g, ''))) return; const next = words.slice(i + 1).find(x => x.w.trim() && !/^(ค่ะ|คะ|ครับ|นะ|นะคะ|นะครับ|เลย)$/.test(tidy(x.w))); if (w.t < body && next && next.t - w.t > L.pause + 0.4 && !secsIn(things, w.t - 0.5, w.t + 1)) like.push(w.t); });
    if (like.length) add('pics', 'pic-like-this', 'warn', `พูดว่า “แบบนี้” แล้วเว้นจังหวะ แต่บนจอไม่มีภาพ: ${like.slice(0, 5).map(mss).join(' ')}`, { t: like[0], fix: `ถ้ากำลังชี้ให้ดูของ ให้ใส่ภาพของนั้น ${inHand}` });
    // a panel that comes in with the last word of its sentence is gone before anyone has seen it
    const hasty = v.covers.flatMap(c => playsOf(c, dur)).filter(p => p.no && p.t > 0.1 && r1(p.t1 - p.t0) < L.bigShort);
    if (hasty.length) add('pics', 'pic-panel', 'warn', `${hasty.every(p => p.scene) ? 'ฉากโมชัน' : 'ภาพหลายช่อง'}: ${hasty.slice(0, 4).map(p => `${p.scene ? 'ชิ้น' : 'ช่อง'}ที่ ${p.no} ขึ้นที่ ${mss(p.t0)} อยู่แค่ ${say1(p.t1 - p.t0)} วิ`).join(' · ')}`, { t: hasty[0].t0, fix: 'ยืด "until" หรือ "for" ของภาพหรือฉากนั้น หรือให้ขึ้นเร็วกว่านี้ (ใส่ "-0.5" ท้ายคำใน "at")' });
    // a shot the product library marks as not usable (a misprinted sachet, a claim on screen): one line for each problem, at the
    // very second it is on screen. DK-103 does not write down which seconds of a file it plays: when nobody knows, one line for all of them
    const unsure = [];
    for (const p of v.covers.flatMap(c => playsOf(c, dur))) {
      const s = shotsOf(p, broll), of = (s?.marks ?? []).filter((m, i, a) => a.findIndex(x => x.flag === m.flag) === i);
      if (s && !s.known) { if (of.length) unsure.push({ t: p.t0, flags: of.map(m => m.flag) }); continue; }
      for (const y of of) add('pics', 'pic-flag', ['misprint', 'claim', 'private', 'ai'].includes(y.flag) ? 'bad' : 'warn', `ภาพแทรก${p.no ? `ช่องที่ ${p.no} ` : ''}ใช้ช็อตที่${y.flag === 'hold' ? 'ทีมยังไม่ตกลงว่าใช้ได้ไหม' : `ห้ามใช้: ${MARK[y.flag] ?? y.flag}`}${y.why ? ` · ${tidy(y.why)}` : ''}`, { t: y.ss != null && p.ss != null ? Math.max(p.t0, p.t0 + (y.ss - p.ss) / p.rate) : p.t0, t1: y.to != null && p.ss != null ? Math.min(p.t1, p.t0 + (y.to - p.ss) / p.rate) : p.t1, fix: `${y.flag === 'hold' ? 'ถามผู้รับผิดชอบก่อนส่ง หรือ' : ''}เปลี่ยนช็อต: ./dk108plus broll for <โปรเจกต์> <ตอน>`, bad: y.flag === 'hold' ? 'มีช็อตที่ยังไม่ตกลงว่าใช้ได้' : MARK[y.flag] ?? 'ใช้ช็อตที่ห้ามใช้' });
    }
    if (unsure.length) add('pics', 'pic-flag', 'warn', `ภาพแทรก ${unsure.length} ชิ้น (${unsure.slice(0, 5).map(x => mss(x.t)).join(' ')}${unsure.length > 5 ? ' …' : ''}) มาจากไฟล์ที่มีช่วงห้ามใช้: ${[...new Set(unsure.flatMap(x => x.flags))].map(f => MARK[f] ?? f).join(' · ')} ยังไม่รู้ว่าใช้ช่วงนั้นไหม`, { t: unsure[0].t, fix: 'ดูว่าคลิปใช้วินาทีไหนของไฟล์: ./dk108plus broll check <โปรเจกต์> <ตอน>', bad: 'อาจใช้ช็อตที่ห้ามใช้' });
  }

  // seconds of the tape or of a film that somebody wrote down as never to be seen (<project>/avoid.json, lib/avoid.mjs). The list knows
  // seconds, not pictures: somebody has to look, so it is not a "must" by itself
  for (const h of never) add('pics', 'pic-avoid', 'warn', h.say, { t: h.t, t1: h.t1, fix: h.fix, num: 'มีช่วงที่จดไว้ว่าห้ามโชว์' });

  // ---------- 7. the label warning ----------
  // what is named or shown tells whether this is about food. The brand only says it for a clip that names nothing: DK-103 writes
  // "habix" into every clip nobody gave a brand
  const isFood = id => FOOD.includes(prods.find(p => p.id === id)?.brand), food = v && ([...cues.map(q => q.id), ...shown.flatMap(x => x.ids)].some(isFood) || (!cues.length && FOOD.includes(v.brand)));
  if (food) {
    const need = Math.round(v.H * L.warnHeight), on = secsIn(v.warn.map(w => [w.t0, w.t1]), 0, dur), tall = Math.min(...v.warn.map(w => (w.size ?? 60) * v.scale * L.warnLetter));
    const all = squash([...v.warn.map(w => w.text), ...(v.end?.warn || [])].join('')), full = ['เด็กและสตรีมีครรภ์', 'ไม่มีผลในการป้องกัน', 'อ่านคำเตือน'].every(s => all.includes(squash(s)));
    const heard = /ไม่มีผลในการป้องกัน/.test(lines.map(l => l.text).join('')), card = v.end?.warn ? dur - v.end.t0 : 0, secs = Math.max(on, card);
    const how = `ถ้าจะยิงแอดต้องมี: ขึ้นจอ ${L.warnSecs} วิขึ้นไป ตัวสูงอย่างน้อย 1/25 ของจอ`, fix = v.end?.kind === 'card' ? 'เปิด fda_warning ใน project.json ของ DK-103 หรือใส่ "warning" ในใบกำกับคลิป (วางบนภาพสินค้าที่ไม่มีหน้าคน)' : 'ใส่ "warning" ในใบกำกับคลิป หรือ --set warning=true (วางบนภาพสินค้าที่ไม่มีหน้าคน)';
    if (heard) add('law', 'label', 'ok', 'อ่านคำเตือนบนฉลากในคลิป');
    else if (!secs) add('law', 'label', 'warn', `ไม่มีคำเตือนบนฉลาก${v.end?.small ? ' (มีแต่ตัวเล็กบนการ์ดท้าย)' : ''} ${how}`, { fix });
    else if (secs < L.warnSecs - 0.05) add('law', 'label', 'warn', `คำเตือนบนฉลากอยู่แค่ ${say1(secs)} วิ ${how}`, { t: v.warn[0]?.t0 ?? v.end.t0, fix: 'ให้ค้างครบ 5 วิ' });
    else if (!card && tall < need - 0.5) add('law', 'label', 'warn', `คำเตือนบนฉลากตัวเล็กไป (สูง ${Math.round(tall)} px ต้อง ${need}) ${how}`, { t: v.warn[0].t0, fix: `ใช้ขนาด ${Math.ceil(need / L.warnLetter / v.next)} ขึ้นไป` });
    else if (!full) add('law', 'label', 'warn', `คำเตือนบนฉลากไม่ครบ 3 เรื่อง (เด็กและสตรีมีครรภ์ · ไม่มีผลในการป้องกันหรือรักษาโรค · อ่านคำเตือนในฉลาก)`, { t: v.warn[0]?.t0 ?? v.end?.t0, fix: 'ใช้ข้อความมาตรฐานของระบบ ไม่ต้องใส่ lines เอง' });
    else add('law', 'label', labelOnFace ? 'bad' : 'ok', labelOnFace ? 'คำเตือนบนฉลากทับหน้าคน' : `คำเตือนบนฉลาก ${say1(secs)} วิ`, { t: v.warn[0]?.t0 ?? v.end?.t0, fix: 'ให้มีภาพสินค้าเต็มจออยู่ข้างใต้ตลอดช่วงนั้น' });
    // a caption right above or under the warning is read as one more line of it ("1 กล่องไม่ได้หมายความว่า / เด็กและสตรีมีครรภ์…")
    const wy = v.warn.map(w => w.y).filter(Number.isFinite), half = (v.capPx * 0.5) / v.H, wh = (Math.max(0, ...v.warn.map(w => (w.size ?? 60) * v.scale)) * 0.5) / v.H;
    const close = !wy.length || !v.cap ? [] : v.caps.filter(p => { const y = p.y ?? v.cap.y ?? 0.75; return p.secs > 0.3 && v.warn.some(w => w.t0 < p.t1 - 0.2 && w.t1 > p.t0 + 0.2) && y + half > Math.min(...wy) - wh - L.warnRoom && y - half < Math.max(...wy) + wh + L.warnRoom; });
    if (close.length) add('law', 'label-crowd', 'warn', `ซับชิดคำเตือนบนฉลาก อ่านติดกันเป็นเรื่องเดียว: ${close.slice(0, 3).map(p => `${mss(p.t0)} ${quote(p.text, 30)}`).join(' · ')}`, { t: close[0].t0, fix: 'ให้คำเตือนไปอยู่ช่วงที่พูดเรื่องอื่น หรือเลื่อนความสูงด้วย "y" ของ "warning" ให้ห่างซับอย่างน้อย 6% ของจอ' });
  }

  // ---------- 8. the ending ----------
  if (file.audio && snd && lines.length) {
    // a noisy room or music that runs on past the cut is not a word cut in half
    const runsOn = snd.after != null && snd.tail - snd.after < L.tailOn, l = runsOn ? 'ok' : lv(snd.tail, L.tail, L.tailBad), less = say1(Math.max(0, -snd.tail));
    add('end', 'end-tail', l, l === 'ok' ? 'เสียงคำสุดท้ายจบก่อนตัด' : `${l === 'bad' ? 'คำสุดท้ายโดนตัดกลางเสียง' : `คำสุดท้ายจบห้วน เสียงตอนตัดเบากว่าเสียงพูดแค่ ${less} dB`} · ${quote(said(body - 2.5, body), 40)}`, { t: snd.tailAt, fix: 'ฟังท้ายคลิป ถ้าคำขาดให้ขยายท้ายช็อตสุดท้ายอีก 0.1–0.2 วิ', bad: l === 'bad' ? 'คำสุดท้ายโดนตัด' : 'คำสุดท้ายจบห้วน' });
  }
  if (v && lines.length) {
    const last = Math.min(lines.at(-1).t1, dur), gap = body - last;
    if (v.end) add('end', 'end-card', 'ok', `จบด้วย${v.end.kind === 'logo' ? 'โลโก้' : 'การ์ดท้าย'} ${say1(dur - v.end.t0)} วิ`, { num: `จบด้วย${v.end.kind === 'logo' ? 'โลโก้' : 'การ์ดท้าย'} ${say1(dur - v.end.t0)} วิ` });
    else { const l = lv(gap, L.gap, L.gap * 3); add('end', 'end-gap', l, l === 'ok' ? `จบหลังคำสุดท้าย ${say1(Math.max(0, gap))} วิ` : `พูดจบแล้วคลิปค้างอีก ${say1(gap)} วิ`, { t: last, t1: body, fix: 'ตัดให้จบทันทีที่พูดจบ', num: `จบหลังคำสุดท้าย ${say1(Math.max(0, gap))} วิ` }); }
  }
  if (pic && v?.goesRound) {
    const same = pic.ends.diff <= L.loop && pic.ends.share <= L.loopShare;
    if (v.loop) add('end', 'end-loop', same ? 'ok' : 'warn', same ? 'ภาพท้ายต่อกับภาพแรกเนียน' : `คลิปวน แต่ภาพท้ายยังไม่เหมือนภาพแรก (ต่างกัน ${Math.round(pic.ends.share * 100)}% ของจอ)`, { t: dur, fix: 'เรนเดอร์ใหม่ทั้งคลิป: ./dk108plus edit <โปรเจกต์> <ตอน> --seed <เลข> --full หรือให้ละลายนานขึ้น: --set ending.loopSecs=0.8', bad: 'วนกลับไม่เนียน' });
    else add('end', 'end-loop', 'ok', same ? 'ภาพท้ายต่อกับภาพแรกเนียน' : `จบแล้ววนกลับเป็นคัท${v.cutLoop ? ' ตามที่ตั้งไว้' : ' (อยากให้ละลายกลับ: --set ending.loop=true)'}`);
  }

  // ---------- 9. risky words ----------
  if (risk) {
    const hits = lvl => risk.filter(h => h.level === lvl), when = h => (h.t == null ? h.where : mss(h.t - (v?.off ?? 0))), t = h => (h.t == null ? {} : { t: h.t - (v?.off ?? 0) }), inn = h => (h.also ? ` ทั้งใน${!h.where || h.where === 'ซับ/เสียงพูด' ? 'ซับ' : h.where}และ${h.also}` : h.where && h.where !== 'ซับ/เสียงพูด' ? ` ใน${h.where}` : '');   // a word written on the picture: looking for it in the captions finds nothing
    for (const h of hits('red')) add('law', 'risk-red', 'bad', `คำที่ห้ามใช้ในโฆษณา ${quote(h.word)} (${h.label})${inn(h)}`, { ...t(h), fix: `${tidy(h.fix) || 'ตัดออก'} · ถ้าไม่ใช่ความหมายนั้นจริง ให้ผู้รับผิดชอบดูและยืนยันก่อนส่ง` });
    for (const h of hits('amber')) add('law', 'risk-amber', 'warn', `คำที่ต้องให้ผู้รับผิดชอบดูก่อน ${quote(h.word)} (${h.label})${inn(h)}`, { ...t(h), fix: tidy(h.fix) });
    const y = hits('yellow'), how = new Map();   // one line for all of them, and every kind of word gets its own way out
    for (const h of y.slice(0, 5)) if (tidy(h.fix) && !how.has(tidy(h.fix))) how.set(tidy(h.fix), h);
    if (y.length) add('law', 'risk-yellow', 'warn', `คำที่ควรดูอีกครั้ง ${y.length} คำ: ${y.slice(0, 5).map(h => `${when(h)} ${quote(h.word, 20)} (${h.label})${h.t == null ? '' : inn(h)}`).join(' · ')}`, { ...t(y[0]), fix: how.size > 1 ? [...how].slice(0, 3).map(([f, h]) => `${quote(h.word, 20)} ${f}`).join(' · ') : [...how.keys()][0] });
    if (!risk.length) add('law', 'risk', 'ok', 'ไม่พบคำเสี่ยง');
  }

  // ---------- in order, and the six lines on top ----------
  const place = r => GROUPS.findIndex(([g]) => g === r.group), when = r => (r.id === 'pace-more' ? 1e9 : r.t ?? -1);   // inside a group: what is true of the whole clip, then by time, then "and N more"
  const results = out.map((r, i) => ({ r, i })).sort((a, b) => RANK[b.r.level] - RANK[a.r.level] || place(a.r) - place(b.r) || (a.r.level === 'ok' ? 0 : when(a.r) - when(b.r)) || a.i - b.i).map(x => x.r);
  const MAIN = { hook: ['hook-change'], pace: ['pace-still'], text: ['text-size'], pics: ['pic-names'], sound: ['sound-loud'], end: ['end-card', 'end-gap'] };
  const summary = GROUPS.slice(0, 6).map(([g, name]) => {
    const mineG = out.filter(r => r.group === g || r.also === g), worst = mineG.reduce((a, r) => (RANK[r.level] > RANK[a] ? r.level : a), 'ok');
    const pick = worst === 'ok' ? mineG.find(r => MAIN[g].includes(r.id)) ?? mineG.find(r => r.num) ?? mineG[0] : mineG.find(r => r.level === worst && r.num) ?? mineG.find(r => r.level === worst);
    return { id: g, name, level: mineG.length ? worst : null, num: pick ? pick.num ?? pick.say : 'ไม่ได้ตรวจ (ไม่มีแผนของคลิปนี้)' };
  });
  const count = l => results.filter(r => r.level === l).length;
  return { ready: !count('bad'), bad: count('bad'), warn: count('warn'), summary, results, stats: { duration: r2(dur), body: r2(body), changes: ch.picture.map(x => ({ t: r2(x.t), why: x.why })), shots: shots.length, average: r2(body / Math.max(1, shots.length)), longest: { t: r2(top.t0), t1: r2(top.t1), secs: top.secs } } };
}

// ---------- words for people ----------
const ICON = { ok: '✓', warn: '⚠', bad: '✗' };
const wide = s => [...String(s).replace(MARKS, '')].length;
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - wide(s)));
export function reportText(res, { head = '', all = false } = {}) {
  const L = [head, res.bad ? `✗ ยังไม่พร้อมส่ง: ต้องแก้ ${res.bad} ข้อ${res.warn ? ` · ควรดู ${res.warn} ข้อ` : ''}` : res.warn ? `⚠ ส่งได้ แต่ควรดูก่อน ${res.warn} ข้อ` : '✓ พร้อมส่ง ไม่พบอะไรต้องแก้', ''].filter((x, i) => x || i);
  for (const s of res.summary) L.push(`  ${s.level ? ICON[s.level] : '–'} ${pad(s.name, 11)} ${s.num}`);
  for (const [lvl, name] of [['bad', 'ต้องแก้'], ['warn', 'ควรดู']]) {
    const list = res.results.filter(r => r.level === lvl);
    if (!list.length) continue;
    L.push('', name);
    for (const r of list) { L.push(`  ${ICON[lvl]} ${r.t == null ? '' : `${r.t1 != null && r.t1 - r.t > 0.6 ? span(r.t, r.t1) : mss(r.t)}  `}${r.say}`); if (r.fix) L.push(`      แก้: ${r.fix}`); }
  }
  const fine = res.results.filter(r => r.level === 'ok');
  if (fine.length) { L.push('', 'ผ่าน'); for (const [g, name] of GROUPS) { const a = fine.filter(r => r.group === g).map(r => r.say); if (a.length) L.push(`  ✓ ${name}: ${a.join(' · ')}`); } }
  return L.join('\n');
}

// ---------- the picture: which moments, and one sheet of them ----------
// First row = the first 3 seconds, half a second apart. Then the moment half a second after every big text lands, after the last
// call-out of a picture has and after the light has come to a new line (a person placed those two by eye), the middle of the longest
// still stretch, and the last frame. A clip with little big text is filled up with the middle of its longest shots.
export function pickFrames(v, res, duration) {
  const last = Math.max(0, duration - 0.06), out = [0, 0.5, 1, 1.5, 2, 2.5, 3].filter(t => t < last).map(t => ({ t, why: 'start' }));
  const free = (t, d = 0.45) => t > 3.3 && t < last - 0.4 && !out.some(x => Math.abs(x.t - t) < d);
  const { longest, changes, body } = res.stats, q = (longest.t + longest.t1) / 2;
  if (longest.secs > LIMITS.still && free(q)) out.push({ t: q, why: 'still' });
  const notes = (v?.labels ?? []).filter((l, i, a) => !a.slice(i + 1).some(m => m.t0 < l.t1));   // a list that builds up: the last line, when all of it is there
  const lit = (v?.lights ?? []).flatMap(l => l.keys.map(k => ({ t0: k.t, t1: k.t1 })));
  const room = () => LIMITS.frames - out.length - 1, some = (list, n) => {   // n of them, spread over the clip
    const a = [...new Set(list.map(b => r2(Math.min(b.t0 + 0.5, Math.max(b.t0, b.t1 - 0.1)))))].filter(t => free(t)).sort((x, y) => x - y);
    for (let i = 0; i < Math.min(a.length, n); i++) { const t = a[a.length <= n ? i : Math.round((i * (a.length - 1)) / Math.max(1, n - 1))]; if (free(t)) out.push({ t, why: 'big' }); }
  };
  // no number can tell that a light is on the wrong line (it was, in the first clip that used one): those moments come first
  const hand = out.length + Math.ceil(room() * LIMITS.framesHand);
  const packs = (v?.days ?? []).map(d => { const s = d.sets.at(-1); return { t0: s ? s.t + 0.034 * s.n : d.t0, t1: d.t1 }; });   // the last group is in: one pack every 0.034 s (days() in engine.js)
  some([...lit, ...packs], hand - out.length); some(notes, hand - out.length); some(v?.big ?? [], room());
  const mids = stretches(changes.map(c => c.t), 0, body).sort((a, b) => b.secs - a.secs).map(s => (s.t0 + s.t1) / 2), even = Array.from({ length: 12 }, (_, i) => (duration * (i + 0.5)) / 12);
  for (const t of [...mids, ...even]) if (out.length < LIMITS.framesMin - 1 && free(t, 0.3)) out.push({ t, why: 'fill' });
  out.push({ t: last, why: 'end' });
  const [a, b] = [out.filter(x => x.why === 'start'), out.filter(x => x.why !== 'start').sort((x, y) => x.t - y.t)];
  return [...a, ...b].map(x => ({ ...x, t: r2(x.t) }));
}

// ffmpeg here is built without drawtext, so the times are drawn from this 5×7 set (one number per row, 5 bits)
const GLYPH = { 0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12], ':': [0, 4, 4, 0, 4, 4, 0], '.': [0, 0, 0, 0, 0, 12, 12] };
export const INK = { start: [255, 255, 255], big: [150, 225, 130], still: [255, 150, 60], fill: [170, 170, 170], end: [130, 190, 255] };   // the colour of the time says why the frame is there
export function sheetOf(frames, { w = 270, h = 480, cols = 7, bar = 40, gap = 6 } = {}) {   // frames: [{ t, why, rgb }] → one raw rgb24 picture
  const rows = Math.ceil(frames.length / cols), W = cols * (w + gap) + gap, H = rows * (h + bar) + gap, W2 = W + (W % 2), H2 = H + (H % 2), px = Buffer.alloc(W2 * H2 * 3, 24);
  frames.forEach((f, i) => {
    const x0 = gap + (i % cols) * (w + gap), y0 = gap + Math.floor(i / cols) * (h + bar);
    if (f.rgb?.length >= w * h * 3) for (let y = 0; y < h; y++) f.rgb.copy(px, ((y0 + y) * W2 + x0) * 3, y * w * 3, (y + 1) * w * 3);
    const text = mss(f.t), z = 3, tw = text.length * 6 * z - z, ink = INK[f.why] ?? INK.start;
    [...text].forEach((ch, k) => (GLYPH[ch] ?? []).forEach((row, gy) => { for (let gx = 0; gx < 5; gx++) if (row & (16 >> gx)) for (let a = 0; a < z; a++) for (let b = 0; b < z; b++) { const p = ((y0 + h + 9 + gy * z + a) * W2 + x0 + Math.round((w - tw) / 2) + k * 6 * z + gx * z + b) * 3; px[p] = ink[0]; px[p + 1] = ink[1]; px[p + 2] = ink[2]; } }));
  });
  return { width: W2, height: H2, rgb: px };
}

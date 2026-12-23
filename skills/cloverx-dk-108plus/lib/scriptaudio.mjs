// The sound of a script before the clip exists: how long each part will be, where a cut lands on speech, and the
// "radio edit" the reviewer listens to while reading (the voice of every piece in the order of the edit).
// It cuts the tape's sound the way DK-103's build.py will cut the clip, from the same file (work/audio/a16.wav, the
// 16 kHz mono track `rv prep` makes):
//   voiced      which 10 ms steps are speech: level over the 8th percentile + 36% of the way to the 95th (build.py _voiced)
//   snapPiece   in and out points moved onto the start and the end of speech, within 0.35 s (build.py snap)
//   keepSpans   pauses of 0.26 s or more taken out, 0.07 s left on each side (build.py speech_spans)
//   cutPlan     every piece of a clip → the stretches kept, each one's place in the clip at the project's speed and
//               frame rate, and what the level says about the cut going into the piece (a word cut into, no gap)
// So the length is the clip's own, to a frame, and a cut that sounds wrong in the radio edit will sound wrong in the
// clip. Nothing here guesses: no sound file → no lengths, no warnings, no radio edit, and the draft says so.
// Pure logic except readWav / writeRadio. Tests: tools/selftest.mjs (group scriptaudio).
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export const RADIO = { kbps: [32, 24], max: 4_000_000 };   // AAC mono; a long clip drops to 24 kbps to stay under 4 MB
const HOP = 0.01;

// ---------- the tape's sound ----------
// a PCM .wav (16 / 24 / 32 bit or float) → { sr, x: Float32Array (first channel, −1 … 1) }
export async function readWav(file) {
  const b = await readFile(file);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error('ไม่ใช่ไฟล์ WAV');
  let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') { data = b.subarray(p + 8, Math.min(b.length, p + 8 + n)); break; }
    p += 8 + n + (n % 2);
  }
  if (!fmt || !data) throw new Error('ไฟล์ WAV ไม่มีส่วน fmt หรือ data');
  const bytes = fmt.bits / 8, step = bytes * fmt.ch, n = Math.floor(data.length / step), x = new Float32Array(n);
  const float = fmt.tag === 3 || (fmt.tag === 0xfffe && fmt.bits === 32 && false);
  for (let i = 0, o = 0; i < n; i++, o += step) {
    x[i] = float ? (bytes === 8 ? data.readDoubleLE(o) : data.readFloatLE(o))
      : bytes === 2 ? data.readInt16LE(o) / 32768 : bytes === 3 ? data.readIntLE(o, 3) / 8388608 : bytes === 4 ? data.readInt32LE(o) / 2147483648 : (data[o] - 128) / 128;
  }
  return { sr: fmt.sr, x };
}

// numpy's percentile (linear between the two nearest)
function percentile(sorted, q) {
  const k = (sorted.length - 1) * q / 100, f = Math.floor(k), c = Math.min(sorted.length - 1, f + 1);
  return sorted[f] + (sorted[c] - sorted[f]) * (k - f);
}
// speech / not speech every 10 ms around [a, b] (3 s of margin on each side sets the levels, as in DK-103)
export function voiced({ sr, x }, a, b) {
  const a0 = Math.max(0, a - 3), b0 = Math.min(x.length / sr, b + 3);
  const i0 = Math.trunc(a0 * sr), i1 = Math.trunc(b0 * sr), hop = Math.trunc(HOP * sr), n = Math.max(0, Math.floor((i1 - i0) / hop));
  const raw = new Float64Array(n);
  for (let k = 0; k < n; k++) { let s = 0; const o = i0 + k * hop; for (let j = 0; j < hop; j++) s += x[o + j] * x[o + j]; raw[k] = 20 * Math.log10(Math.sqrt(s / hop + 1e-12)); }
  const db = new Float64Array(n);                      // a 5-step mean, zeros beyond the ends (numpy convolve "same")
  for (let k = 0; k < n; k++) { let s = 0; for (let j = -2; j <= 2; j++) if (k + j >= 0 && k + j < n) s += raw[k + j]; db[k] = s / 5; }
  if (!n) return { a0, v: new Uint8Array(0), db, th: 0 };
  const sorted = Float64Array.from(db).sort(), lo = percentile(sorted, 8), hi = percentile(sorted, 95), th = lo + 0.36 * (hi - lo);
  const v = new Uint8Array(n);
  for (let k = 0; k < n; k++) v[k] = db[k] > th ? 1 : 0;
  return { a0, v, db, th };
}

// in point onto the start of speech, out point just past its end; where there is no such edge within 0.35 s the point stays
export function snapPiece(audio, a, b) {
  const { a0, v } = voiced(audio, a, b);
  const edge = (t, rising) => {
    const i = Math.trunc((t - a0) / HOP);
    let best = null;
    for (let j = Math.max(1, i - 35); j < Math.min(v.length - 1, i + 35); j++) {
      if ((rising && v[j] && !v[j - 1]) || (!rising && !v[j] && v[j - 1])) if (best === null || Math.abs(j - i) < Math.abs(best - i)) best = j;
    }
    return best === null ? null : a0 + best * HOP;
  };
  const ea = edge(a, true), eb = edge(b, false);
  return { a: ea !== null ? ea - 0.07 : a, b: eb !== null ? eb + 0.10 : b, snappedIn: ea !== null, snappedOut: eb !== null };
}

// the stretches of [a, b] that stay when the pauses go
export function keepSpans(audio, a, b, minGap = 0.26, margin = 0.07) {
  const { a0, v: all } = voiced(audio, a, b);
  const i0 = Math.trunc((a - a0) / HOP), v = all.subarray(i0, i0 + Math.trunc((b - a) / HOP)), n = v.length;
  if (n < 30) return [[a, b]];
  const cuts = [];
  for (let i = 0; i < n;) {
    if (!v[i]) {
      let j = i; while (j < n && !v[j]) j++;
      if ((j - i) * HOP >= minGap && i > 0 && j < n) cuts.push([a + i * HOP + margin, a + j * HOP - margin]);
      i = j;
    } else i++;
  }
  let keep = [], s = a;
  for (const [c0, c1] of cuts) if (c1 > c0) { keep.push([s, c0]); s = c1; }
  keep.push([s, b]);
  keep = keep.filter(([p, q]) => q - p > 0.03);
  const merged = [];
  for (const [p, q] of keep) {
    if (merged.length && (q - p < 0.35 || merged.at(-1)[1] - merged.at(-1)[0] < 0.35)) merged.at(-1)[1] = q;
    else merged.push([p, q]);
  }
  return merged;
}

// Python's round(): halves go to the even number
const pyRound = x => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 ? r - 1 : r; };

// pieces: [{ a, b, snap (default true), tight (default true) }] in the order of the edit
// → { pieces: [{ a, b, spans: [{ u0, u1, o, d }], o0, o1, warn }], total } — times u on the tape, o in the clip
export function cutPlan(audio, pieces, { speed = 1.12, fps = 30 } = {}) {
  let t = 0;
  const out = pieces.map(p => {
    const s = p.snap === false ? { a: p.a, b: p.b, snappedIn: false, snappedOut: false } : snapPiece(audio, p.a, p.b);
    const spans = (p.tight === false ? [[s.a, s.b]] : keepSpans(audio, s.a, s.b)).map(([u0, u1]) => {
      const nf = Math.max(2, pyRound((u1 - u0) / speed * fps)), d = nf / fps, seg = { u0, u1: u0 + d * speed, o: t, d };
      t += d;
      return seg;
    });
    return { a: s.a, b: s.b, spans, o0: spans[0].o, o1: t, snappedIn: s.snappedIn, snappedOut: s.snappedOut };
  });
  // what the level says about the cut going into each piece: its own first step, and the last step of what came before
  out.forEach((p, n) => {
    const why = [], prev = out[n - 1];
    // a point DK-103 could put on an edge of speech sits 70–100 ms clear of it: speech there is the neighbouring word;
    // a point it could not move (no edge within 0.35 s) with speech on it is a cut inside a word
    if (speechAt(audio, p.spans[0].u0, +1)) why.push(p.snappedIn ? 'ต้นช่วงนี้มีหางคำก่อนหน้าติดมา' : n ? 'ช่วงนี้เริ่มกลางเสียงพูด (ไม่มีช่องเงียบ)' : 'คลิปเริ่มกลางเสียงพูด (ไม่มีช่องเงียบ)');
    if (prev && speechAt(audio, prev.spans.at(-1).u1, -1)) why.push(prev.snappedOut ? 'ท้ายช่วงก่อนหน้ามีคำถัดไปติดมา' : 'ช่วงก่อนหน้าจบกลางเสียงพูด (ไม่มีช่องเงียบ)');
    p.warn = why.join(' · ');
  });
  const last = out.at(-1);
  return { pieces: out, total: t, endWarn: last && speechAt(audio, last.spans.at(-1).u1, -1) ? (last.snappedOut ? 'ท้ายคลิปมีคำถัดไปติดมา (เว้นหลังคำสุดท้ายไม่ถึง 0.1 วิ): ฟังท้าย radio edit' : 'คลิปจบกลางเสียงพูด (ไม่มีช่องเงียบหลังคำสุดท้าย): ฟังท้าย radio edit') : '' };
}
// is there speech in the 30 ms on the kept side of a cut at tape time t? (dir +1: after t, −1: before t)
// DK-103 leaves 70–100 ms of quiet at a cut it could snap, so speech here means the cut went into a word.
function speechAt(audio, t, dir) {
  const { a0, v } = voiced(audio, t, t);
  const i = Math.trunc((t - a0) / HOP);
  let hit = 0;
  for (let k = 0; k < 3; k++) { const j = dir > 0 ? i + k : i - 1 - k; if (j >= 0 && j < v.length && v[j]) hit++; }
  return hit === 3;
}

// tape time → time in the clip, for a piece of the plan (a moment inside a pause that was taken out → where the clip goes on)
export function clipTime(piece, tape) {
  for (const s of piece.spans) {
    if (tape < s.u0) return s.o;
    if (tape <= s.u1) return s.o + (tape - s.u0) / ((s.u1 - s.u0) / s.d);
  }
  return piece.o1;
}

// ---------- the radio edit ----------
// the kept stretches one after another, each with 12 ms fades as DK-103 joins them (still at tape speed)
export function radioSamples({ sr, x }, plan) {
  const parts = [];
  let n = 0;
  for (const p of plan.pieces) for (const s of p.spans) {
    const i0 = Math.round(s.u0 * sr), len = Math.max(0, Math.min(x.length - i0, Math.round((s.u1 - s.u0) * sr)));
    const part = Float32Array.from(x.subarray(i0, i0 + len)), f = Math.min(Math.trunc(0.012 * sr), len >> 1);
    for (let k = 0; k < f; k++) { part[k] *= k / Math.max(1, f - 1); part[len - 1 - k] *= k / Math.max(1, f - 1); }
    parts.push(part); n += len;
  }
  const out = new Float32Array(n);
  let o = 0;
  for (const part of parts) { out.set(part, o); o += part.length; }
  return out;
}
// → <file>.m4a: the project's speed, AAC mono. Lower bit rate when the file would pass what the room takes.
export function writeRadio({ samples, sr, speed = 1.12, file, ffmpeg = 'ffmpeg' }) {
  const pcm = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  let why = '';
  for (const kbps of RADIO.kbps) {
    const r = spawnSync(ffmpeg, ['-v', 'error', '-f', 'f32le', '-ar', String(sr), '-ac', '1', '-i', 'pipe:0', '-af', `atempo=${speed}`, '-ac', '1', '-c:a', 'aac', '-b:a', `${kbps}k`, '-movflags', '+faststart', '-y', file],
      { input: pcm, maxBuffer: 1 << 26, timeout: 300000 });
    if (r.error) return { ok: false, why: r.error.code === 'ENOENT' ? 'ไม่มี ffmpeg ในเครื่อง' : `ffmpeg: ${r.error.message}` };
    if (r.status !== 0 || !existsSync(file)) return { ok: false, why: String(r.stderr || '').trim().split('\n').at(-1) || 'ffmpeg ทำไฟล์เสียงไม่ได้' };
    const bytes = statSync(file).size;
    if (bytes <= RADIO.max) return { ok: true, bytes, kbps };
    why = `ไฟล์เสียง ${(bytes / 1e6).toFixed(1)} MB เกิน ${RADIO.max / 1e6} MB แม้ลดเป็น ${kbps} kbps (คลิปยาวเกินไปสำหรับ radio edit)`;
  }
  return { ok: false, why };
}

"""dialogue + SFX (mono, centred) + music bed from <project>/music (stereo) -> mix.wav (stereo, -14 LUFS)"""
import os, math, json, re, subprocess
import numpy as np, soundfile as sf

import common

def bed_file():
    """music bed: the first audio file in <project>/music/ (bed.* wins). None = no music."""
    d = os.path.join(common.PROJ, "music")
    if not os.path.isdir(d): return None
    fs = sorted(f for f in os.listdir(d) if f.lower().endswith((".wav", ".mp3", ".m4a", ".aac", ".flac")))
    fs.sort(key=lambda f: not f.lower().startswith("bed"))
    return os.path.join(d, fs[0]) if fs else None

def _decode(path, sr):
    """any audio file -> float stereo at sr (through ffmpeg, so mp3/m4a work too)"""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "2", "-ar", str(sr), "-af", "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02",
                          "-f", "f32le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)

def loop_point(bed, sr):
    """(seconds, seconds): how long the music really plays before it dies away, and where its next round may start so that the beat goes on.
    23 ธ.ค. 69: the kit's own music dies away at 91.4 s and its file is silent until 95.0. Every clip longer than that lost its music for three and a
    half seconds, and then it came back in the middle of a bar."""
    x = bed.mean(axis=1); hop = int(sr * 0.01); n = len(x) // hop
    if n < 800: return len(x) / sr, len(x) / sr
    e = np.sqrt(np.mean(x[:n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    slow = np.sqrt(np.convolve(e ** 2, np.ones(100) / 100, "same")); body = float(np.median(slow))
    alive = np.nonzero(slow > body * 10 ** (-9 / 20))[0]; end = (int(alive[-1]) + 1) / 100
    if end > n / 100 - 0.6 and slow[-60:].min() > body * 10 ** (-9 / 20): end = n / 100     # plays to its last second: a loop as it is
    # the beat: how the loudness jumps, and after how long the same pattern comes back (4 to 45 s = a few bars, up to a verse)
    o = np.maximum(0, np.diff(np.log(e + 1e-5), prepend=np.log(e[0] + 1e-5))); m = int(end * 100); o = o[:m] - o[:m].mean()
    k = 1
    while k < 2 * m: k *= 2
    ac = np.fft.irfft(np.abs(np.fft.rfft(o, k)) ** 2, k)[:m]; lags = np.arange(m); r = ac / np.maximum(1, m - lags) / (ac[0] / m + 1e-12)
    lo, hi = 400, int(min(4500, m * 0.5))
    if hi <= lo or r[lo:hi].max() < 0.25: return end, end           # no beat to hold on to
    top = lo + int(np.argmax(r[lo:hi]))
    # the shortest stretch that repeats nearly as well: a verse of 8 bars may be 2 bars four times over
    for d in (8, 6, 4, 3, 2):
        q = top / d
        if q >= 100:
            j = int(round(q)); w = r[max(1, j - 2): j + 3]
            if w.max() > 0.75 * r[top]: top = top / d; break
    # its exact length, read off the longest round that still fits: a hundredth of a second would add up over many rounds
    rounds = int(m * 0.6 / top)
    if rounds >= 2:
        j = int(round(top * rounds)); a = max(1, j - 12); top = (a + int(np.argmax(r[a: j + 13]))) / rounds
    at = math.floor((end + 0.12) / (top / 100)) * top / 100
    return end, (at if at > 0.6 * end else end)

def loop_bed(bed, sr, N):
    """the music as long as the clip: every new round starts on the beat, and the last notes of the round before ring out under it"""
    if len(bed) >= N:
        end, at = loop_point(bed, sr)
        if end * sr >= N - 0.05 * sr: return bed[:N]
    else: end, at = loop_point(bed, sr)
    step = int(round(at * sr)); head = int(0.004 * sr)
    tail = bed[step: step + int((1.2 if end - at < 0.25 else 0.03) * sr)].copy()   # only what is dying away rings on; music that still plays is just crossed over
    one = bed[:step].copy(); ring = np.zeros_like(one)
    if len(tail):
        tail *= (np.linspace(1, 0, len(tail)) ** 2)[:, None]; ring[:min(len(tail), step)] = tail[:step]
    else: one[-head:] *= np.linspace(1, 0, head)[:, None]                     # nothing left to ring: a clean edge
    out = np.zeros((N, bed.shape[1])); i = 0; k = 0
    while i < N:
        part = one if k == 0 else one + ring
        m = min(step, N - i); out[i:i + m] = part[:m]; i += step; k += 1
    return out

def _load(path, sr, mono=True):
    x, xsr = sf.read(path, always_2d=True)
    if mono: x = x.mean(axis=1, keepdims=True)
    if xsr != sr:
        idx = np.arange(0, len(x), xsr / sr); x = np.stack([np.interp(idx, np.arange(len(x)), x[:, c]) for c in range(x.shape[1])], axis=1)
    return x

def sfx_file(sfx_dir, name):
    """the kit ships its effects as .flac (the office repo keeps .wav out of git); a .wav of the same name also works.
    22 ธ.ค. 69: a sound of this project (<project>/sfx/tear.wav, a real tear or pour) wins over the kit's"""
    for d in (os.path.join(common.PROJ, "sfx"), sfx_dir):
        for ext in (".flac", ".wav"):
            p = os.path.join(d, name + ext)
            if os.path.exists(p): return p
    raise SystemExit(f"ไม่พบเสียงเอฟเฟกต์ {name} ใน {sfx_dir} (ต้องมี {name}.flac) ลองโหลดการ์ดสกิลใหม่ แล้วรัน rv doctor")

def ride(out, tl, k):
    """a hand on the voice's fader (project.json "voice_ride": 0.6, 0 = off): what was said softly comes up, what was said loudly comes down,
    phrase by phrase, k of the way to the middle of the clip and never more than 3 dB. 23 ธ.ค. 69: the closing line, the one the speaker had
    chosen to end on, was 4 dB under everything before it"""
    f = os.path.join(out, "dial.wav"); x, sr = sf.read(f); total = len(x) / sr
    marks = sorted({0.0, total, *(p["o0"] for p in tl["pieces"]), *(s["t0"] for s in tl["subs"])}); marks = [m for m in marks if 0 <= m <= total]
    parts = []                                                           # a phrase under a third of a second is no measure of anything: it goes with the one before
    for a, b in zip(marks, marks[1:]):
        if parts and (b - a < 0.35 or parts[-1][1] - parts[-1][0] < 0.35): parts[-1][1] = b
        else: parts.append([a, b])
    hop = int(0.02 * sr)
    def loud(a, b):
        y = x[int(a * sr):int(b * sr)]; n = len(y) // hop
        if n < 8: return None
        r = np.sort(np.mean(y[:n * hop].reshape(n, hop) ** 2, axis=1))[int(n * 0.4):]      # the pauses are left out
        db = 10 * np.log10(r.mean() + 1e-12); return db if db > -45 else None
    L = [(a, b, loud(a, b)) for a, b in parts]; known = sorted((l, b - a) for a, b, l in L if l is not None)
    if len(known) < 3: return
    half = sum(d for _, d in known) / 2; run_ = 0.0
    for mid, d in known:
        run_ += d
        if run_ >= half: break
    g = np.zeros(len(x)); up = down = 0.0
    for a, b, l in L:
        v = 0.0 if l is None else float(np.clip((mid - l) * k, -3, 3)); g[int(a * sr):int(b * sr) + 1] = v; up = max(up, v); down = min(down, v)
    w = int(0.08 * sr); g = np.convolve(np.pad(g, w // 2, mode="edge"), np.ones(w) / w, "valid")[:len(x)]      # 80 ms from one level to the next
    sf.write(f, np.clip(x * 10 ** (g / 20), -0.98, 0.98), sr)
    print(f"  voice ride ok (เบาสุดดันขึ้น {up:.1f} dB · ดังสุดกดลง {-down:.1f} dB)")

def mix(out, tl, sfx_dir):
    dial, sr = sf.read(os.path.join(out, "dial.wav"))
    N = int(round(tl["total"] * sr))
    m = np.zeros(N + sr); m[:min(len(dial), N)] += dial[:N]
    for n, t, g in tl["sfx"]:
        x = _load(sfx_file(sfx_dir, n), sr)[:, 0]
        i0 = max(0, int(t * sr)); seg = x[: max(0, min(len(x), len(m) - i0))] * (10 ** (g / 20))
        m[i0:i0 + len(seg)] += seg
    st = np.stack([m[:N], m[:N]], axis=1)
    bedf = bed_file()
    if bedf:
        bed = _decode(bedf, sr)
        bed = loop_bed(bed, sr, N)
        t = np.arange(N) / sr; body = tl["body"]
        # under the voice: low; lifts into the end card; fades to silence
        # music rides a fixed distance under THIS clip's voice (18 dB by default), not a fixed file gain
        nb = int(tl["body"] * sr); act = m[:nb][np.abs(m[:nb]) > 10 ** (-45 / 20)]
        dial_db = 20 * np.log10(np.sqrt(np.mean(act ** 2)) + 1e-12) if len(act) > sr else -20.0
        bed_rms = 20 * np.log10(np.sqrt(np.mean(bed[:nb, 0] ** 2)) + 1e-12)
        under = tl.get("music_under_db", 20)
        g = np.full(N, 10 ** ((dial_db - under - bed_rms) / 20))
        tl["_bed_gain_db"] = round(dial_db - under - bed_rms, 1); tl["_dial_db"] = round(dial_db, 1)
        if tl.get("end"):                              # DK-103 loop: no lift into an end card, only a short tail so the loop joins softly
            lift = np.clip((t - (body - 0.4)) / 0.6, 0, 1); g *= 10 ** (lift * 12 / 20)
        # a clip that goes straight back to its first shot (project.json "loop_xf": 0) keeps its music up to the last frame: a dip there would give the join away
        straight = tl.get("loop") and float(common.config().get("loop_xf", 0.35)) == 0
        g *= np.clip(t / (0.03 if straight else 0.25), 0, 1) * np.clip((tl["total"] - t) / (0.03 if straight else 0.35 if tl.get("loop") else 1.3), 0, 1)
        st += bed * g[:, None]
    raw = os.path.join(out, "mix_raw.wav")
    sf.write(raw, st, sr, subtype="FLOAT")
    # two-pass loudness: measure, then one linear gain to -14 LUFS with a peak limiter
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", raw, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    js = json.loads(re.search(r"\{[^{}]*\}", r.stderr[r.stderr.rfind("Parsed_loudnorm"):], re.S).group(0))
    gain = -14.0 - float(js["input_i"])
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af", f"volume={gain:.2f}dB,alimiter=limit=0.84:attack=2:release=40:level=disabled",
                        "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", os.path.join(out, "mix.wav")], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode: raise SystemExit(r.stderr[-2000:])
    os.remove(raw)
    print(f"  mix ok (voice {tl.get('_dial_db', '-')} dB, music {tl.get('_bed_gain_db', 'ไม่มีเพลง')} dB, master {gain:+.1f} dB)")

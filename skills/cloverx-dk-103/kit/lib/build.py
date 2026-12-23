"""Cutter: source ranges -> tightened, face-following base video + dialogue + timeline.json
usage (through rv): build <CLIP...|ALL> [--skip-video] [--subs-only]
"""
import sys, os, re, json, subprocess, math, zlib
import numpy as np, soundfile as sf, cv2

import common
from common import T, PROJ, BUILD, A16, A48, SFX
edl = common.load_edl()
import subs as SUBS
import mixer
import inserts as INS

CFG = common.config()
SRC = CFG["source_path"]
SPEED, FPS, W, H = float(CFG["speed"]), int(CFG["fps"]), 1080, 1920
LEN_MIN, LEN_MAX = float(CFG.get("len_min", 45)), float(CFG.get("len_max", 60))   # DK-05 29 พ.ย. 69: ทุกคลิป 45–60 วิ รวมฉากปิด (ตั้งใน project.json ได้)
# DK-05 30 พ.ย. 69 (พิณ: ภาพเหวี่ยงไปมา ปวดหัว / ซูมตอนเปลี่ยนฉากกระตุก): "steady" = one fixed framing per shot (no face-following,
# no zoom change inside a shot, no punch-in), and at every cut the zoom/position eases from the previous shot's framing over EASE s.
# project.json "framing": "track" brings back the old moving frame.
STEADY = CFG.get("framing", "steady") == "steady"
_src = common.probe(SRC) or dict(w=W, h=H, matrix="bt709")
SRC_W, SRC_H, SRC_MAT = _src["w"], _src["h"], common.matrix_in(_src)
_f = max(W / SRC_W, H / SRC_H)                          # source -> 1080x1920 scale (before the centre crop)
SRC_K = 1 / _f                                          # source pixels per frame pixel (2 for a 4K vertical source)
SRC_OX, SRC_OY = (SRC_W * _f - W) / 2, (SRC_H * _f - H) / 2
EASE = float(CFG.get("zoom_ease", 0.6))
JUMP_ZOOM = float(CFG.get("jump_zoom", 0) or 0)   # 22 ธ.ค. 69: 0.06 = every other trimmed pause inside a shot sits 6% closer, so the jump reads as a cut and not as a glitch
def _sfx_gain(key, d):                              # project.json "cut_sfx" / "open_sfx" / "insert_sfx": false = silent · a number = dB
    v = CFG.get(key, d)
    return None if v is False or v is None else float(d if v is True else v)
OPEN_ENDS = ("แล้วก็", "แล้ว ก็", "แต่", "แต่ว่า", "เพราะ", "เพราะว่า", "ว่า", "ก็คือ", "คือ", "และ", "ที่", "ของ", "กับ", "ให้", "ถ้า", "ซึ่ง", "หรือ", "ตอนที่")   # ซับบรรทัดสุดท้ายของช็อตที่ลงท้ายแบบนี้ = จบกลางประโยค
END_PLAIN, END_WARN = 3.8, 5.8
GRADE = CFG.get("grade", "eq=contrast=1.05:saturation=1.10,vignette=PI/7")
def _split_grade(g):
    """(colour filters, finishing filters) of a grade string: a vignette or grain must see the finished frame, colour may sit on the tape alone"""
    parts = [x for x in re.split(r"(?<!\\),", g or "") if x.strip() and x.strip() != "none"]
    end = lambda x: x.strip().startswith(("vignette", "noise", "unsharp"))
    return ",".join(x for x in parts if not end(x)), ",".join(x for x in parts if end(x))
GRADE_COLOR, GRADE_FINISH = _split_grade(GRADE)
GRADE_INS = CFG.get("grade_insert")   # 22 ธ.ค. 69: colour of the inserts. Not set = the tape's grade covers everything (as before) · "none" = as shot · or a filter string
FACES = json.load(open(common.FACES)) if os.path.exists(common.FACES) else {}
PEOPLE = getattr(edl, "PEOPLE", {})
VIDEO_EXT = (".mp4", ".mov", ".m4v", ".webm", ".mkv")

def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        print(" ".join(cmd)); print(r.stderr[-3000:]); sys.exit(1)

# ---------------- face track ----------------
def track(a, b, x):
    """smoothed (t, cx, cy) samples of the wanted face across the piece [a,b]. x = 'L' | 'R' | 0..1 | None (biggest)"""
    ts, pts = [], []
    t = math.floor((a - 1.0) * 2) / 2
    while t <= b + 1.0:
        fs = [f for f in FACES.get(f"{t:.1f}", []) if 0.10 < f[1] < 0.66 and f[2] > 0.13]
        if fs:
            if x == "L": f = min(fs, key=lambda f: f[0])
            elif x == "R": f = max(fs, key=lambda f: f[0])
            elif isinstance(x, (int, float)):
                f = min(fs, key=lambda f: abs(f[0] - x))
                if abs(f[0] - x) > 0.2: t += 0.5; continue
            else: f = max(fs, key=lambda f: f[2])
            ts.append(t); pts.append((f[0], f[1]))
        t += 0.5
    if len(ts) < 2: return None
    ts = np.array(ts); p = np.array(pts)
    keep = np.ones(len(ts), bool)            # drop samples that jump away from the local median (the other person, a passer-by)
    for i in range(len(ts)):
        m = np.abs(ts - ts[i]) <= 3.0
        if abs(p[i, 0] - np.median(p[m, 0])) > 0.16 or abs(p[i, 1] - np.median(p[m, 1])) > 0.12: keep[i] = False
    if keep.sum() < 2: return None
    ts, p = ts[keep], p[keep]
    g = np.arange(ts[0], ts[-1] + 0.01, 0.1)
    X = np.interp(g, ts, p[:, 0]); Y = np.interp(g, ts, p[:, 1])
    k = np.hanning(17); k /= k.sum()
    X = np.convolve(np.pad(X, 8, mode="edge"), k, "valid"); Y = np.convolve(np.pad(Y, 8, mode="edge"), k, "valid")
    return g, X, Y

# ---------------- speech / silence ----------------
audio16, sr16 = sf.read(A16)
def _voiced(a, b):
    a0, b0 = max(0, a - 3), min(len(audio16) / sr16, b + 3)
    x = audio16[int(a0 * sr16):int(b0 * sr16)]; hop = int(0.01 * sr16); n = len(x) // hop
    rms = np.sqrt(np.mean(x[:n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    db = np.convolve(20 * np.log10(rms), np.ones(5) / 5, "same")
    lo, hi = np.percentile(db, [8, 95])
    return a0, db > lo + 0.36 * (hi - lo)

def snap(a, b):
    """move the in point onto the start of speech and the out point just past its end (within 0.35 s)"""
    a0, v = _voiced(a, b)
    def edge(t, rising):
        i = int((t - a0) / 0.01); best = None
        for j in range(max(1, i - 35), min(len(v) - 1, i + 35)):
            if (rising and v[j] and not v[j - 1]) or (not rising and not v[j] and v[j - 1]):
                if best is None or abs(j - i) < abs(best - i): best = j
        return None if best is None else a0 + best * 0.01
    ea, eb = edge(a, True), edge(b, False)
    return (ea - 0.07 if ea is not None else a), (eb + 0.10 if eb is not None else b)

def speech_spans(a, b, min_gap=0.26, margin=0.07):
    a0, vall = _voiced(a, b)
    i0 = int((a - a0) / 0.01); n = int((b - a) / 0.01); voiced = vall[i0:i0 + n]; n = len(voiced)
    if n < 30: return [(a, b)]
    cuts, i = [], 0
    while i < n:
        if not voiced[i]:
            j = i
            while j < n and not voiced[j]: j += 1
            if (j - i) * 0.01 >= min_gap and i > 0 and j < n: cuts.append((a + i * 0.01 + margin, a + j * 0.01 - margin))
            i = j
        else: i += 1
    keep, s = [], a
    for c0, c1 in cuts:
        if c1 > c0: keep.append((s, c0)); s = c1
    keep.append((s, b))
    keep = [[p, q] for p, q in keep if q - p > 0.03]
    merged = []
    for p, q in keep:
        if merged and ((q - p) < 0.35 or (merged[-1][1] - merged[-1][0]) < 0.35): merged[-1][1] = q
        else: merged.append([p, q])
    return [tuple(x) for x in merged]

# ---------------- inserts (round 2) ----------------
class Insert:
    """a picture or a clip shown over the speaker for a few seconds while the voice goes on"""
    PANEL = (60, 452, 960, 760)     # x, y, w, h of the safe box between the headline and the subtitles
    GAP = 24                        # space between the BF and AF pictures of a pair
    FRAME = (52, 168, 63)           # BGR frame colour, set per clip in build()
    def __init__(self, spec, t0, dur, grade=""):
        self.t0, self.dur, self.grade = t0, dur, grade
        self.file = spec["file"] if os.path.isabs(spec["file"]) else os.path.join(PROJ, spec["file"])
        if not os.path.exists(self.file): sys.exit(f"ไม่พบไฟล์ insert: {spec['file']}")
        self.video = self.file.lower().endswith(VIDEO_EXT)
        info = common.probe(self.file)
        if not info: sys.exit(f"อ่านขนาดไฟล์ insert ไม่ได้: {self.file}")
        w, h = info["w"], info["h"]; self.mat = common.matrix_in(info)
        self.rate = max(0.05, float(spec.get("rate") or 1))   # 22 ธ.ค. 69: 0.5 = half speed (slow motion), 1.2 = as fast as a clip cut at 1.2
        # DK-05 30 พ.ย. 69 (พิณ): every insert fills the whole screen (cover, centre-cropped); "panel" (shrunk into a box) only when asked with fit="panel"
        self.fit = "pair" if spec.get("file2") else (spec.get("fit") or "cover")
        self.fin, self.fout = spec.get("fin", True), spec.get("fout", True)   # DK-05: a picture run cuts hard inside, dissolves only at its ends
        self.ss = float(spec.get("ss", 0)); self.proc = None; self.img = None; self.last = None
        if self.fit == "pair":                     # V.2: BF (before) left + AF (after) right, side by side in one frame
            self.video = False; bx, by, bw, bh = self.PANEL; hw = (bw - self.GAP) // 2
            self.pair = []
            for f in (self.file, spec["file2"] if os.path.isabs(spec["file2"]) else os.path.join(PROJ, spec["file2"])):
                if not os.path.exists(f): sys.exit(f"ไม่พบไฟล์ insert: {f}")
                im = cv2.imdecode(np.fromfile(f, np.uint8), cv2.IMREAD_COLOR)
                if im is None: sys.exit(f"เปิดภาพ insert ไม่ได้: {f} (ภาพคู่ BF/AF ต้องเป็นภาพนิ่ง)")
                ih, iw = im.shape[:2]; k = min(hw / iw, bh / ih)
                self.pair.append(cv2.resize(im, (int(iw * k), int(ih * k)), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_LANCZOS4))
            return
        self.win = None
        if self.fit == "cover":
            self.tw, self.th = W, H; self._view(spec, w, h)
        else:
            bx, by, bw, bh = self.PANEL; k = min(bw / w, bh / h); self.tw, self.th = int(w * k) // 2 * 2, int(h * k) // 2 * 2
        if not self.video:
            im = cv2.imdecode(np.fromfile(self.file, np.uint8), cv2.IMREAD_COLOR)
            if im is None: sys.exit(f"เปิดภาพ insert ไม่ได้: {spec['file']}")
            if self.grade: im = self._graded(im)
            self.img = im[self.win["sy"]:self.win["sy"] + self.win["sh"], self.win["sx"]:self.win["sx"] + self.win["sw"]] if self.win else self._fit(im)
            if self.win: self.win["mx"] = self.win["my"] = 1.0
        else:
            left = info["dur"] - self.ss; need = dur * self.rate
            if info["dur"] and left + 0.05 < need: print(f"  ⚠ insert {spec['file']}: เหลือภาพ {max(0, left):.1f} วิ แต่ต้องใช้ {need:.1f} วิ ภาพสุดท้ายจะค้าง")
            if info["fps"] and self.rate < FPS / info["fps"] - 0.02:
                print(f"  ⚠ insert {spec['file']}: rate {self.rate:g} ช้ากว่าที่ไฟล์มีเฟรม ({info['fps']:.0f} fps) ภาพจะกระตุก ใช้ได้ไม่ต่ำกว่า {FPS / info['fps']:.2f}")
    # 22 ธ.ค. 69: a window into the picture instead of the whole of it. zoom = how close (1 = the whole height), fx fy = its centre (0-1);
    # to=(zoom, fx, fy) moves the window there while the insert is on screen, like a camera on a slider. Cut from the file's own pixels, so a 4K shot stays sharp to 2x.
    def _view(self, spec, w, h):
        v0 = (max(1.0, float(spec.get("zoom") or 1)), float(spec.get("fx", 0.5)), float(spec.get("fy", 0.5))); to = spec.get("to")
        if isinstance(to, dict): v1 = (max(1.0, float(to.get("zoom", v0[0]))), float(to.get("fx", v0[1])), float(to.get("fy", v0[2])))
        elif to is not None: v1 = (max(1.0, float(to[0])), float(to[1]), float(to[2]))
        else: v1 = v0
        if v0 == (1.0, 0.5, 0.5) and v1 == v0: return
        if to is None and not self.video: v1 = (v0[0] * 1.05, v0[1], v0[2])   # a still never stands still (the slow push it always had)
        k0 = max(W / w, H / h)
        self.win = g = dict(v0=v0, v1=v1, k0=k0, w=w, h=h, ease=spec.get("ease") or "")
        box = [self._at(p) for p in (0, .25, .5, .75, 1)]
        sx = max(0, int(min(b[0] for b in box)) - 4) // 2 * 2; sy = max(0, int(min(b[1] for b in box)) - 4) // 2 * 2
        sw = min(w - sx, int(math.ceil(max(b[0] + b[2] for b in box) - sx)) + 4) // 2 * 2; sh = min(h - sy, int(math.ceil(max(b[1] + b[3] for b in box) - sy)) + 4) // 2 * 2
        m = min(1.0, k0 * max(v0[0], v1[0]))                    # frame pixels per source pixel at the closest point (never enlarged here)
        g.update(sx=sx, sy=sy, sw=sw, sh=sh, bw=max(2, int(round(sw * m / 2)) * 2), bh=max(2, int(round(sh * m / 2)) * 2))
        g["mx"], g["my"] = g["bw"] / sw, g["bh"] / sh
        if self.video: self.tw, self.th = g["bw"], g["bh"]
    def _at(self, p):
        """the window at p (0..1) of the insert: x, y, width, height in source pixels"""
        g = self.win; p = 1 - (1 - p) ** 3 if g["ease"] == "out" else p * p * (3 - 2 * p) if g["ease"] == "inout" else p
        (z0, x0, y0), (z1, x1, y1) = g["v0"], g["v1"]
        z = z0 * (z1 / z0) ** p; ww, wh = W / (g["k0"] * z), H / (g["k0"] * z)
        return min(max((x0 + (x1 - x0) * p) * g["w"] - ww / 2, 0), g["w"] - ww), min(max((y0 + (y1 - y0) * p) * g["h"] - wh / 2, 0), g["h"] - wh), ww, wh
    def _graded(self, im):
        h, w = im.shape[:2]
        r = subprocess.run(["ffmpeg", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-i", "-", "-vf", f"{common.HD_IN},{self.grade},{common.TO_BGR}",
                            "-frames:v", "1", "-f", "rawvideo", "-"], input=np.ascontiguousarray(im).tobytes(), capture_output=True)
        if r.returncode or len(r.stdout) != w * h * 3: sys.exit(f"grade ของ insert ไม่ผ่าน: {self.grade} {r.stderr.decode('utf-8', 'replace')[-300:]}")
        return np.frombuffer(r.stdout, np.uint8).reshape(h, w, 3)
    def _fit(self, im):
        h, w = im.shape[:2]
        if self.fit == "cover":
            k = max(W / w, H / h); im = cv2.resize(im, (math.ceil(w * k), math.ceil(h * k)), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
            y0 = (im.shape[0] - H) // 2; x0 = (im.shape[1] - W) // 2
            return im[y0:y0 + H, x0:x0 + W]
        return cv2.resize(im, (self.tw, self.th), interpolation=cv2.INTER_AREA if self.tw < w else cv2.INTER_CUBIC)
    def _next(self):
        if not self.video: return self.img
        if self.proc is None:
            g = self.win; acc = common.ACC + self.mat
            vf = f"crop={g['sw']}:{g['sh']}:{g['sx']}:{g['sy']},scale={g['bw']}:{g['bh']}:{acc}" if g else f"scale={W}:{H}:force_original_aspect_ratio=increase:{acc},crop={W}:{H}" if self.fit == "cover" else f"scale={self.tw}:{self.th}:{acc}"
            vf += (f",setpts=(PTS-STARTPTS)/{self.rate:g}" if self.rate != 1 else "") + f",fps={FPS}" + (f",{common.HD_IN},{self.grade}" if self.grade else "") + "," + common.TO_BGR
            self.proc = subprocess.Popen(["ffmpeg", "-v", "error", *common.HWDEC, "-ss", f"{self.ss:.3f}", "-t", f"{(self.dur + 0.1) * self.rate:.3f}", "-i", self.file, "-vf", vf, "-an", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
        raw = self.proc.stdout.read(self.tw * self.th * 3)
        if len(raw) == self.tw * self.th * 3: self.last = np.frombuffer(raw, np.uint8).reshape(self.th, self.tw, 3)
        return self.last
    def draw(self, frame, t):
        q = t - self.t0
        if q < 0 or q >= self.dur: return frame
        if self.fit == "pair": return self._draw_pair(frame, q)
        im = self._next()
        if im is None: return frame
        a = min(1.0, q / 0.14 if self.fin else 1.0, (self.dur - q) / 0.14 if self.fout else 1.0)   # 4-frame dissolve in and out
        if self.fit == "cover":
            if self.win:                                            # the moving window
                g = self.win; x, y, ww, wh = self._at(min(1.0, q / self.dur)); kx, ky = W / (ww * g["mx"]), H / (wh * g["my"])
                im = cv2.warpAffine(im, np.float32([[kx, 0, -(x - g["sx"]) * g["mx"] * kx], [0, ky, -(y - g["sy"]) * g["my"] * ky]]), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
            elif not self.video:                                    # slow push on stills
                z = 1.0 + 0.05 * q / self.dur
                M = np.float32([[z, 0, -(z - 1) * W / 2], [0, z, -(z - 1) * H / 2]]); im = cv2.warpAffine(im, M, (W, H), flags=cv2.INTER_LINEAR)
            return cv2.addWeighted(frame, 1 - a, im, a, 0) if a < 1 else im
        bx, by, bw, bh = self.PANEL
        bg = cv2.GaussianBlur(cv2.resize(frame, (W // 4, H // 4)), (0, 0), 9); bg = cv2.resize(bg, (W, H)); bg = (bg * 0.55).astype(np.uint8)
        x0 = bx + (bw - self.tw) // 2; y0 = by + (bh - self.th) // 2
        cv2.rectangle(bg, (x0 - 6, y0 - 6), (x0 + self.tw + 5, y0 + self.th + 5), Insert.FRAME, 3, cv2.LINE_AA)   # thin HabiX-green frame (Xircle blue on Xircle clips)
        bg[y0:y0 + self.th, x0:x0 + self.tw] = im
        return cv2.addWeighted(frame, 1 - a, bg, a, 0) if a < 1 else bg
    def _draw_pair(self, frame, q):
        bx, by, bw, bh = self.PANEL; hw = (bw - self.GAP) // 2
        bg = cv2.GaussianBlur(cv2.resize(frame, (W // 4, H // 4)), (0, 0), 9); bg = cv2.resize(bg, (W, H)); bg = (bg * 0.55).astype(np.uint8)
        out = bg.copy()
        for i, im in enumerate(self.pair):                         # BF first, AF follows 0.35 s later
            th, tw = im.shape[:2]; x0 = bx + i * (hw + self.GAP) + (hw - tw) // 2; y0 = by + (bh - th) // 2
            k = max(0.0, min(1.0, (q - 0.35 * i) / 0.18, (self.dur - q) / 0.14))
            if k <= 0: continue
            tile = bg.copy()
            cv2.rectangle(tile, (x0 - 6, y0 - 6), (x0 + tw + 5, y0 + th + 5), Insert.FRAME, 3, cv2.LINE_AA)
            tile[y0:y0 + th, x0:x0 + tw] = im
            ys, xs = slice(max(0, y0 - 8), y0 + th + 8), slice(max(0, x0 - 8), x0 + tw + 8)
            out[ys, xs] = cv2.addWeighted(out[ys, xs], 1 - k, tile[ys, xs], k, 0)
        a = min(1.0, q / 0.14, (self.dur - q) / 0.14)
        return cv2.addWeighted(frame, 1 - a, out, a, 0) if a < 1 else out
    def close(self):
        if self.proc:
            while self.proc.stdout.read(1 << 20): pass         # let it finish its last frames instead of breaking its pipe
            self.proc.stdout.close(); self.proc.wait()

# ---------------- build ----------------
def person_of(p):
    return PEOPLE.get(p["who"]) if isinstance(p["who"], str) else None

def build(clip, skip_video=False):
    out = os.path.join(BUILD, clip["name"]); os.makedirs(out, exist_ok=True)
    segs, t_out, inserts = [], 0.0, []
    tl = dict(subs=[], chips=[], cards=[], tags=[], sfx=[], flashes=[], pieces=[], inserts=[], total=0, brand=clip.get("brand", "habix"), head=clip["head"],
              kicker=clip.get("kicker", "รีวิวจากผู้ใช้จริง"), note=clip.get("note", edl.NOTE), cuts=[])
    if "music_under_db" in clip: tl["music_under_db"] = clip["music_under_db"]
    Insert.FRAME = (244, 133, 66) if tl["brand"] == "xircle" else (52, 168, 63)   # DK-05: Xircle blue #4285F4
    zi = 0; INS_SFX = _sfx_gain("insert_sfx", -18)
    split = GRADE_INS is not None or any(sp.get("grade") for p in clip["pieces"] for sp in p.get("ins", ()))   # the tape and the inserts each keep their own colour
    for pi, p in enumerate(clip["pieces"]):
        per = person_of(p)
        x = p["x"] if p["x"] is not None else (per or {}).get("x", p["who"] if p["who"] in ("L", "R") else None)
        a, b = snap(p["a"], p["b"]) if p.get("snap", True) else (p["a"], p["b"])
        spans = speech_spans(a, b) if p["tight"] else [(a, b)]
        mapping, p_o0 = [], t_out
        tr = track(a, b, x)
        if STEADY and per and per.get("fx") is not None:   # PEOPLE fx/fy: a fixed frame centre for this person (face detection can grab the host)
            fy = per.get("fy") if per.get("fy") is not None else (float(np.median(tr[2])) if tr is not None else 0.40)
            tr = (np.array([a - 1.0, b + 1.0]), np.full(2, float(per["fx"])), np.full(2, float(fy)))
        elif STEADY and tr is not None:                  # one framing for the whole shot: the median face position
            g_, X_, Y_ = tr; dx, dy = (per or {}).get("dx", 0.0), (per or {}).get("dy", 0.0)   # PEOPLE dx/dy: move the frame off the face (e.g. to leave the host out)
            tr = (g_, np.full_like(X_, float(np.median(X_)) + dx), np.full_like(Y_, float(np.median(Y_)) + dy))
        if STEADY and (p.get("fx") is not None or p.get("fy") is not None):   # 22 ธ.ค. 69: a frame centre for this shot alone (the hands, the open box)
            old = (float(np.median(tr[1])), float(np.median(tr[2]))) if tr is not None else (0.5, 0.40)
            fx_, fy_ = p["fx"] if p.get("fx") is not None else old[0], p["fy"] if p.get("fy") is not None else old[1]
            tr = (np.array([a - 1.0, b + 1.0]), np.full(2, float(fx_)), np.full(2, float(fy_)))
        if p["z"] is not None: zb = p["z"]
        else: zb = edl.ZCYCLE[zi % len(edl.ZCYCLE)]; zi += 1
        for k, (u0, u1) in enumerate(spans):
            nf = max(2, round((u1 - u0) / SPEED * FPS)); u1 = u0 + nf / FPS * SPEED; d = nf / FPS
            z = zb * (1.0 if k % 2 == 0 else 1 + JUMP_ZOOM) if STEADY else zb * (1.0 if k % 2 == 0 else 1.09)
            segs.append(dict(a=u0, b=u1, nf=nf, z=round(z, 3), tr=tr, o0=t_out, dur=d, slam=bool(p["slam"]) and k == 0 and not STEADY, pi=pi, p0=p_o0,
                             push=float(p.get("push") or 0), ease=EASE if p.get("ease") is None else float(p["ease"])))
            mapping.append((u0, u1, t_out)); t_out += d
        p_o1 = t_out
        for s in segs:
            if s["pi"] == pi: s["p1"] = p_o1
        def m(src, mapping=mapping, p_o1=p_o1):
            for u0, u1, o in mapping:
                if src < u0: return o
                if src <= u1: return o + (src - u0) / SPEED
            return p_o1
        def at(v, p_o0=p_o0, m=m): return p_o0 + v if isinstance(v, (int, float)) else m(T(v))
        tl["cuts"].append(round(p_o0, 3))
        said = []
        for ph in SUBS.phrases(a, b, p.get("subs"), clip.get("kw", ())):
            t0 = m(ph["t0"]); ws = [dict(w=w["w"], t=round(max(t0, m(w["t"])), 3), k=w["k"]) for w in ph["words"]]
            q = bool(p.get("q")) or ph.get("q", False)
            tl["subs"].append(dict(t0=round(t0, 3), t1=0, words=ws, q=q, big=ph.get("big", False), pend=p_o1))
            if not q: said.append("".join(w["w"] for w in ws))
            if ph.get("big"):
                tl["sfx"].append(("cut_hit_punch", t0, -16)); tl["flashes"].append(round(t0, 3))
        # one slot per piece: where an insert of round 2 can go, and whose words they are
        tl["pieces"].append(dict(slot=f"{clip['name']}-{pi + 1}", person=p["who"] if isinstance(p["who"], str) and p["who"] in PEOPLE else None,
                                 q=bool(p.get("q")), o0=round(p_o0, 3), o1=round(p_o1, 3), a=round(a, 2), b=round(b, 2), text=" ".join(said)))
        for c in p.get("chips", ()):
            ct = at(c[1]); tl["chips"].append(dict(text=c[0], t0=round(ct, 3), dur=c[2] if len(c) > 2 else 2.4, kind=c[3] if len(c) > 3 else "")); tl["sfx"].append(("pro_pop_in_round", ct, -14))
        for c in p.get("cards", ()):
            ct = at(c[1]); img, nm, ln = edl.PRODUCTS[c[0]]
            px = (per or {}).get("x", 0.5) if isinstance(per, dict) else 0.5
            side = c[3] if len(c) > 3 else "center"   # V.2: centred above the subtitles with a green glow ("left"/"right" to move it)
            tl["cards"].append(dict(img=img, name=nm, line=ln, side=side, t0=round(ct, 3), dur=c[2] if len(c) > 2 else 2.8, o1=p_o1))   # pop sound added once its final time is known
        for n, s, g in p.get("sfx", ()): tl["sfx"].append((n, at(s), g))
        for f in p.get("flash", ()): tl["flashes"].append(round(at(f), 3))
        tag = p.get("tag")
        if tag is True and per: tag = (per["name"], per.get("age") or per.get("role", ""), per.get("job", ""))
        if tag and tag is not True and p_o1 - p_o0 >= 1.0:
            first = not tl["tags"]; d = min(2.7, p_o1 - p_o0 - (0.35 if first else 0.2))
            tl["tags"].append(dict(name=tag[0], role=tag[1], job=(tag[2] if len(tag) > 2 else ""), t0=round(p_o0 + (0.3 if first else 0.12), 3), dur=round(d, 3)))
        for sp in p.get("ins", ()):
            for fx in [sp["file"]] + ([sp["file2"]] if sp.get("file2") else []):
              owner = INS.person_of_path(fx)               # a file from one person's folder never lands on another person's shot
              if owner and owner != INS.SHARED and owner != p["who"]:
                sys.exit(f"หยุด: {sp['file']} อยู่ในโฟลเดอร์ของ {PEOPLE.get(owner, {}).get('name', owner)} แต่ถูกวางในช็อตของ {(per or {}).get('name', p['who'])} ({clip['name']}-{pi + 1})")
            it0 = at(sp.get("at", 0.25)) + float(sp.get("after", 0))
            idur = float(sp.get("dur", 2.2)) if sp.get("span") else min(float(sp.get("dur", 2.2)), p_o1 - it0 - 0.05)   # DK-05 runs may run on into the next piece
            if idur < 0.6: print(f"  ข้าม insert {sp['file']} (ช็อตสั้นเกินไป)"); continue
            g_ = sp.get("grade", GRADE_INS) if split else ""
            inserts.append(Insert(sp, it0, idur, "" if g_ in (None, "none") else g_))
            tl["inserts"].append(dict(slot=f"{clip['name']}-{pi + 1}", file=sp["file"] + (" + " + sp["file2"] if sp.get("file2") else ""), t0=round(it0, 3), dur=round(idur, 3), fit=inserts[-1].fit, warn=sp.get("warn", ""),
                                      bfaf=bool(re.match(r"(?i)(BF|AF)\d", os.path.basename(sp["file"])))))
            snd = sp.get("sfx", True)                         # sfx=False: a silent insert · "name" or ("name", dB): its own sound (kit/sfx or the project's sfx/)
            if snd is True:
                if sp.get("fin", True) and INS_SFX is not None: tl["sfx"].append(("swish_zing", max(0, it0 - 0.05), INS_SFX))
            elif snd: tl["sfx"].append((snd, it0, -16) if isinstance(snd, str) else (snd[0], it0, snd[1]))
        for ap in p.get("apps", ()):                         # DK-05: Xircle app screenshot in a phone mock-up + its scores as text
            owner = INS.person_of_path(ap["img"])
            if owner and owner != INS.SHARED and owner != p["who"]:
                sys.exit(f"หยุด: {ap['img']} อยู่ในโฟลเดอร์ของ {PEOPLE.get(owner, {}).get('name', owner)} แต่ถูกวางในช็อตของ {(per or {}).get('name', p['who'])}")
            if not os.path.exists(ap["img"] if os.path.isabs(ap["img"]) else os.path.join(PROJ, ap["img"])): sys.exit(f"ไม่พบภาพแอป: {ap['img']}")
            a0 = at(ap.get("at", 0.25)) + float(ap.get("after", 0))
            stats = [(k, ap[k.lower()]) for k in ("EAT", "MOVE", "SLEEP", "HABIT") if ap.get(k.lower()) not in (None, "")]
            tl.setdefault("apps", []).append(dict(img=ap["img"], t0=round(a0, 3), dur=float(ap.get("dur", 3.5)), stats=stats, title=ap.get("title", "Xircle App"),
                                                  label=ap.get("label", ""), note=ap.get("note", ""), card=ap.get("card", ""), cont=bool(ap.get("cont")), last=ap.get("last", True)))
            tl["inserts"].append(dict(slot=f"{clip['name']}-{pi + 1}", file=ap["img"] + " (mock-up โทรศัพท์)", t0=round(a0, 3), dur=float(ap.get("dur", 3.5)), fit="app"))
            if not ap.get("cont"): tl["sfx"].append(("pro_pop_in_round", a0, -14))
    # the name tag, a product card and an insert share one zone: later items wait for the tag to leave
    for g in tl["tags"]:
        te = g["t0"] + g["dur"]
        for c in tl["cards"]:
            if c["t0"] < te + 0.1 and c["t0"] + c["dur"] > g["t0"]: c["t0"] = round(te + 0.1, 3)
    # DK-05 30 พ.ย. 69 (พิณ): a product card never shares the screen with a text card ("Q : …" or a chip) or the name tag:
    # it waits until the text card has gone; if that pushes it past its own shot (or onto another text card), it is dropped
    for c in tl["cards"]:
        o1, want = c.pop("o1"), c["dur"]                   # stays inside its own shot; shortened, or dropped if under 1.2 s
        for _ in range(8):
            d = min(want, o1 - 0.05 - c["t0"])
            hit = [x for x in tl["chips"] + tl["tags"] + tl["inserts"] if c["t0"] < x["t0"] + x["dur"] + 0.1 and c["t0"] + d > x["t0"] - 0.1]
            if not hit: break
            first = min(hit, key=lambda x: x["t0"])
            if first["t0"] - 0.1 - c["t0"] >= 1.2: d = first["t0"] - 0.1 - c["t0"]; hit = []; break   # room before it: end early
            c["t0"] = round(max(x["t0"] + x["dur"] for x in hit) + 0.15, 3)                          # else wait until it has gone
        c["dur"] = round(d, 3)
        c["ok"] = not hit and d >= 1.2
        if not c["ok"]: print(f"  ข้ามการ์ดสินค้า {c['name']} (ไม่มีช่วงในช็อตที่ไม่ทับตัวหนังสือ)")
    tl["cards"] = [c for c in tl["cards"] if c.pop("ok")]
    tl["cards"] = [c for c in tl["cards"] if not any(c["t0"] < i["t0"] + i["dur"] and c["t0"] + c["dur"] > i["t0"] for i in tl["inserts"])]
    for c in tl["cards"]: tl["sfx"].append(("pro_pop_in_round", c["t0"], -15))
    S = tl["subs"]
    for i, s in enumerate(S):
        nxt = min(S[i + 1]["t0"], s["pend"]) if i + 1 < len(S) else s["pend"]
        last = s["words"][-1]["t"]
        s["t1"] = round(nxt if nxt - last <= 1.3 else last + 1.0, 3)
        del s["pend"]
    body = t_out
    e = dict(clip["end"]); e["t0"] = round(body, 3)
    if "bg" not in e and getattr(edl, "END_BG", ""): e["bg"] = edl.END_BG   # bg=None keeps the plain colour end (Xircle clips)   # V.2: end-card background picture
    tl["end"] = e
    # DK-103 (XVISOR): no brand end card. One of 5 endings x 5 colour sets, chosen from the XVISOR's name so
    # different XVISORs get different-looking clips. project.json: "xvisor": {"name", "contact", "cta"}, "end_variant" 1-5, "end_palette" 1-5
    xv = CFG.get("xvisor") or {}
    STYLE = CFG.get("end_style", "loop")             # DK-103 (พิณ 1 ธ.ค. 69): default = no ending, the clip loops back into its hook
    if STYLE == "xv":
        nm = str(xv.get("name", "")).strip(); h = zlib.crc32(nm.encode("utf-8")) if nm else 0
        tag = tl["tags"][0] if tl["tags"] else {}
        if not tag:                                    # no name tag shown (e.g. a name shot under 1 s): take the main speaker from PEOPLE
            keys = [pc["who"] for pc in clip["pieces"] if isinstance(pc["who"], str) and pc["who"] in PEOPLE]
            if keys:
                pp = PEOPLE[max(set(keys), key=keys.count)]; tag = dict(name=pp.get("name", ""), role=pp.get("age") or pp.get("role", ""))
        e["xv"] = dict(v=int(CFG.get("end_variant") or h % 5 + 1), pal=int(CFG.get("end_palette") or (h // 5) % 5 + 1),
                       text=str(xv.get("end_text", "")).strip(),   # name only picks the look; no contact / CTA on screen (พิณ 1 ธ.ค. 69)
                       head=clip["head"], who=tag.get("name", ""), role=tag.get("role", ""), last="last.jpg")
    if CFG.get("fda_warning") and tl["brand"] != "xircle" and not e.get("warn"): e["warn"] = edl.FDA_WARN
    if e.get("xv"): e.pop("warn", None)   # DK-103 (พิณ 1 ธ.ค. 69): the XVISOR ending is clean - no warning, no small print
    END_DUR = END_WARN if e.get("warn") else END_PLAIN      # the warning must stay readable for at least 5 seconds
    LOOP = STYLE == "loop"
    if LOOP: tl["end"] = None; tl["loop"] = True; END_DUR = 0.0   # no end card: viewers fall straight back into the hook
    t_out = body + END_DUR; tl["total"] = round(t_out, 3); tl["body"] = round(body, 3)
    if CFG.get("open_sfx", True): tl["sfx"] += [("whoosh_fast_whip", 0.0, -13), ("cut_hit_kick", 0.02, -10)]
    cg = _sfx_gain("cut_sfx", -19)
    if cg is not None:
        for c in tl["cuts"][1:]: tl["sfx"].append(("swish_zing", max(0, c - 0.06), cg))
    if not LOOP: tl["sfx"] += [("reverse_swell_short", max(0, body - 0.75), -13), ("pro_logo_sting_sweep_hit", body - 0.05, -10), ("pro_hover_tick_glass", body + 0.9, -17)]
    json.dump(tl, open(os.path.join(out, "timeline.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{clip['name']}: {len(segs)} segs, body {body:.2f}s total {t_out:.2f}s" + (f", {len(inserts)} insert" if inserts else ""), flush=True)
    # DK-05 (29 พ.ย. 69 พิณ): ทุกคลิปยาว 45–60 วิ (รวมฉากปิด) และทุกช็อตต้องจบตอนพูดจบประโยค
    if not (LEN_MIN <= t_out <= LEN_MAX):
        print(f"  ⚠ ความยาว {t_out:.1f} วิ ไม่อยู่ในช่วง {LEN_MIN}–{LEN_MAX} วิ", flush=True)
    for i, pc in enumerate(clip["pieces"], 1):
        last = (pc.get("subs") or [None])[-1]
        if isinstance(last, (tuple, list)): last = last[0]
        if isinstance(last, str):
            t = last.replace("*", "").rstrip(" …").strip()
            if t.endswith(OPEN_ENDS) and not t.endswith(("กว่า", "เวลา")) and not pc.get("cont"):
                print(f"  ⚠ ช็อตที่ {i} จบกลางประโยค: “{t}” (ลงท้ายด้วยคำเชื่อม) เลื่อนจุดจบไปที่จบประโยค", flush=True)
    with open(os.path.join(out, "subs.txt"), "w", encoding="utf-8") as f:
        for s in S: f.write(f"{s['t0']:6.2f}-{s['t1']:6.2f} {'[Q] ' if s['q'] else ''}{'[BIG] ' if s['big'] else ''}{''.join(('*'+w['w']+'*') if w['k'] else w['w'] for w in s['words'])}\n")
    if "--subs-only" in sys.argv: return

    if not skip_video:
        enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                                "-vf", ",".join(x for x in (common.HD_IN, GRADE_FINISH if split else GRADE, common.HD_TAG) if x and x != "none"), "-c:v", "libx264", "-crf", "13", "-preset", "fast", os.path.join(out, "base.mov")], stdin=subprocess.PIPE)
        tape_out = "," + (f"{common.HD_IN},{GRADE_COLOR}," if split and GRADE_COLOR else "") + common.TO_BGR
        last = None; prev_c = None; clean = None
        shown = None; ease_from = None; cur_pi = None          # STEADY: framing actually on screen, and where the current ease starts
        first = None; LOOP_XF = float(CFG.get("loop_xf", 0.35))  # DK-103 loop: seconds the tail blends into the first frame (project.json "loop_xf"; 0 = a straight cut back to the first shot)
        for s in segs:
            # pass 1: the framing (zoom z, centre cx/cy) of every frame of this segment
            fp = []
            for k in range(s["nf"]):
                ts_src = s["a"] + k / FPS * SPEED; tt = k / FPS
                z = s["z"] if STEADY else s["z"] * (1 + 0.022 * tt / max(s["dur"], 0.3))
                if s["slam"]: z += 0.30 * (1 - min(tt / 0.36, 1)) ** 3
                if s["tr"] is not None:
                    g, X, Y = s["tr"]; cx = float(np.interp(ts_src, g, X)); cy = float(np.interp(ts_src, g, Y))
                elif prev_c: cx, cy = prev_c
                else: cx, cy = 0.5, 0.36
                prev_c = (cx, cy)
                if STEADY:
                    if k == 0 and s["pi"] != cur_pi: cur_pi = s["pi"]; ease_from = shown if s["ease"] > 0 else None   # ease=0 on a piece: a straight cut to the new framing
                    tp = s["o0"] - s["p0"] + tt                  # seconds since this shot started
                    if s["push"]: z = max(1.0, z * (1 + s["push"] * min(1.0, tp / max(s["p1"] - s["p0"], 0.3))))   # push=0.06: 6% closer by the end of the shot, one steady speed
                    if ease_from is not None and tp < s["ease"]:
                        e = tp / s["ease"]; e = e * e * (3 - 2 * e)     # smoothstep
                        z = ease_from[0] + (z - ease_from[0]) * e; cx = ease_from[1] + (cx - ease_from[1]) * e; cy = ease_from[2] + (cy - ease_from[2]) * e
                    shown = (z, cx, cy)
                cw, ch = W / z, H / z
                x0 = min(max(cx * W - cw / 2, 0), W - cw); y0 = min(max(cy * H - 0.37 * ch, 0), H - ch)
                fp.append((z, x0, y0, cw, ch))
            zmax = max(q[0] for q in fp)
            # DK-05 30 พ.ย. 69: a zoomed shot is cropped from the source at its own resolution (sharp), not enlarged from the 1080 frame
            hires = STEADY and zmax > 1.02 and SRC_K > 1.02
            if hires:
                ux0 = min(q[1] for q in fp); uy0 = min(q[2] for q in fp)
                ux1 = max(q[1] + q[3] for q in fp); uy1 = max(q[2] + q[4] for q in fp)
                sx = max(0, int((ux0 + SRC_OX) * SRC_K) // 2 * 2); sy = max(0, int((uy0 + SRC_OY) * SRC_K) // 2 * 2)
                sw_ = min(SRC_W - sx, int(math.ceil((ux1 - ux0) * SRC_K / 2)) * 2); sh_ = min(SRC_H - sy, int(math.ceil((uy1 - uy0) * SRC_K / 2)) * 2)
                bx0, by0 = sx / SRC_K - SRC_OX, sy / SRC_K - SRC_OY        # buffer origin, in 1080-frame units
                m = min(zmax, SRC_K); bw, bh = int(round(sw_ / SRC_K * m / 2)) * 2, int(round(sh_ / SRC_K * m / 2)) * 2
                mx, my = bw / (sw_ / SRC_K), bh / (sh_ / SRC_K)
                vf = f"crop={sw_}:{sh_}:{sx}:{sy},scale={bw}:{bh}:{common.ACC.replace('bicubic', 'lanczos')}{SRC_MAT},setpts=(PTS-STARTPTS)/{SPEED},fps={FPS}{tape_out}"
                fw, fh = bw, bh
            else:
                vf = f"scale={W}:{H}:force_original_aspect_ratio=increase:{common.ACC}{SRC_MAT},crop={W}:{H},setpts=(PTS-STARTPTS)/{SPEED},fps={FPS}{tape_out}"
                fw, fh = W, H
            dec = subprocess.Popen(["ffmpeg", "-v", "error", *common.HWDEC, "-ss", f"{s['a']:.3f}", "-t", f"{s['b'] - s['a'] + 0.3:.3f}", "-i", SRC,
                                    "-vf", vf, "-frames:v", str(s["nf"]), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
            for k in range(s["nf"]):
                raw = dec.stdout.read(fw * fh * 3)
                z, x0, y0, cw, ch = fp[k]; tt = k / FPS
                if len(raw) == fw * fh * 3:
                    fr = np.frombuffer(raw, np.uint8).reshape(fh, fw, 3)
                    if hires:
                        sxk, syk = W / (cw * mx), H / (ch * my)
                        M = np.float32([[sxk, 0, -(x0 - bx0) * mx * sxk], [0, syk, -(y0 - by0) * my * syk]])
                        o = cv2.warpAffine(fr, M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
                    else:
                        M = np.float32([[z, 0, -x0 * z], [0, z, -y0 * z]])
                        o = fr if z <= 1.0005 else cv2.warpAffine(fr, M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
                else: o = clean
                clean = o; t_now = s["o0"] + tt
                for ins in inserts: o = ins.draw(o, t_now)
                if first is None: first = o.copy()
                if LOOP and LOOP_XF > 0 and t_now > body - LOOP_XF:
                    q = min(1.0, (t_now - (body - LOOP_XF)) / LOOP_XF); q = q * q * (3 - 2 * q)
                    o = cv2.addWeighted(o, 1 - q, first, q, 0)
                enc.stdin.write(np.ascontiguousarray(o).tobytes()); last = o
            dec.stdout.close(); dec.wait()
        for ins in inserts: ins.close()
        # DK-103: keep the last picture for the polaroid ending (cv2.imwrite cannot write Thai paths on Windows)
        cv2.imencode(".jpg", last, [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tofile(os.path.join(out, "last.jpg"))
        # end plate: the last frame melts into a dark blur
        bl = cv2.GaussianBlur(last, (0, 0), 30); bl = (bl.astype(np.float32) * 0.8).astype(np.uint8)
        for k in range(round(END_DUR * FPS)):
            q = min(k / (0.3 * FPS), 1.0); z = 1 + 0.03 * k / (END_DUR * FPS)
            fr = cv2.addWeighted(last, 1 - q, bl, q, 0) if q < 1 else bl
            M = np.float32([[z, 0, -(z - 1) * W / 2], [0, z, -(z - 1) * H / 2]])
            enc.stdin.write(cv2.warpAffine(fr, M, (W, H), flags=cv2.INTER_LINEAR).tobytes())
        enc.stdin.close(); enc.wait()
        # dialogue: source audio of every segment, joined with short fades, then one speed change
        sr = 48000; parts = []
        for s in segs:
            x, _ = sf.read(A48, start=int(round(s["a"] * sr)), frames=int(round((s["b"] - s["a"]) * sr)))
            f = int(0.012 * sr); x = x.copy(); x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f); parts.append(x)
        sf.write(os.path.join(out, "dial_src.wav"), np.concatenate(parts), sr)
        run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(out, "dial_src.wav"), "-ac", "1", "-ar", "48000",
             "-af", f"atempo={SPEED},highpass=f=95,afftdn=nr=14:nf=-42:tn=1,equalizer=f=3200:t=q:w=1.2:g=2.5,equalizer=f=280:t=q:w=1:g=-2,"
                    "acompressor=threshold=-22dB:ratio=3:attack=5:release=90:makeup=4dB,alimiter=limit=0.9", os.path.join(out, "dial.wav")])
        if float(CFG.get("voice_ride") or 0) > 0: mixer.ride(out, tl, float(CFG["voice_ride"]))
    mixer.mix(out, tl, SFX)

if __name__ == "__main__":
    names = [a for a in sys.argv[1:] if not a.startswith("--")]
    done = 0
    for c in edl.CLIPS:
        if c["name"] in names or "ALL" in names: build(c, skip_video="--skip-video" in sys.argv); done += 1
    if not done: sys.exit("ไม่พบตอนที่ระบุใน edl.py")

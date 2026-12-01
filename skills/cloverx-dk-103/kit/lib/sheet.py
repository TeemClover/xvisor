"""DK-05 (30 Nov 2026) cut-point sheet: for every shot of every episode, the words with their times around the in point and the out point,
plus the pauses there, so cuts can be set on word timings (event noise fools the silence detector).
usage (through rv): sheet [EP …]   -> build/sheet.txt and the same on screen.
Marks: ‖ = the cut. A word glued to ‖ on both sides (e.g. "เล็(93.51) ‖ ก(93.57)") means the cut splits a word.
Whisper spreads letters evenly over a word, so a ‖ inside a stretched word can still sit in silence: check the pauses list."""
import os, sys, json
import numpy as np, soundfile as sf
import common
from common import T, F
from pythainlp.tokenize import word_tokenize

sys.stdout.reconfigure(encoding="utf-8")
edl = common.load_edl()

def words():
    out = []
    for seg in json.load(open(common.WORDS, encoding="utf-8"))["segments"]:
        for w in seg.get("words", []): out.append((w["start"], w["end"], w["word"]))
    return out

class Audio:
    def __init__(self):
        x, sr = sf.read(common.A16)
        if x.ndim > 1: x = x.mean(1)
        hop = int(0.01 * sr); n = len(x) // hop
        rms = np.sqrt(np.mean(x[:n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
        self.db = np.convolve(20 * np.log10(rms), np.ones(5) / 5, "same")
    def voiced(self, a, b):
        a0, b0 = max(0, a - 3), min(len(self.db) * 0.01, b + 3)
        d = self.db[int(a0 * 100):int(b0 * 100)]
        lo, hi = np.percentile(d, [8, 95])
        return a0, d > lo + 0.36 * (hi - lo)
    def snap(self, a, b):                              # same rule as build.snap
        a0, v = self.voiced(a, b)
        def edge(t, rising):
            i = int((t - a0) / 0.01); best = None
            for j in range(max(1, i - 35), min(len(v) - 1, i + 35)):
                if (rising and v[j] and not v[j - 1]) or (not rising and not v[j] and v[j - 1]):
                    if best is None or abs(j - i) < abs(best - i): best = j
            return None if best is None else a0 + best * 0.01
        ea, eb = edge(a, True), edge(b, False)
        return (ea - 0.07 if ea is not None else a), (eb + 0.10 if eb is not None else b)
    def pauses(self, a, b, minlen=0.2):
        a0, v = self.voiced(a, b)
        i0, i1 = int((a - a0) * 100), int((b - a0) * 100)
        out, run = [], 0
        for k in range(i0, min(i1, len(v))):
            if not v[k]: run += 1
            else:
                if run * .01 >= minlen: out.append((a0 + (k - run) * .01, run * .01))
                run = 0
        if run * .01 >= minlen: out.append((a0 + (i1 - run) * .01, run * .01))
        return out

def toks(ws, a, b):
    cs = []
    for s, e, w in ws:
        n = max(1, len(w))
        for i, ch in enumerate(w): cs.append((ch, s + (max(e, s + .02) - s) * i / n))
    cs = [(c, t) for c, t in cs if a <= t < b]
    text = "".join(c for c, _ in cs); out, i = [], 0
    for tk in word_tokenize(text, engine="newmm", keep_whitespace=False):
        j = text.find(tk, i)
        if j < 0: continue
        if tk.strip(): out.append((tk, cs[j][1]))
        i = j + len(tk)
    return out

def main(names):
    ws, au = words(), Audio()
    lines = []
    for c in edl.CLIPS:
        if names and c["name"] not in names and "ALL" not in names: continue
        lines.append(f"===== {c['name']}")
        for i, p in enumerate(c["pieces"]):
            a, b = au.snap(p["a"], p["b"]) if p.get("snap", True) else (p["a"], p["b"])
            subs = p.get("subs") or []
            first = (subs[0] if isinstance(subs[0], str) else subs[0][0]) if subs else ""
            last = (subs[-1] if isinstance(subs[-1], str) else subs[-1][0]) if subs else ""
            fa = lambda L: " ".join(f"{w}({t:.2f})" for w, t in L)
            pa = " ".join(f"{t:.2f}+{d:.2f}" for t, d in au.pauses(a - 4, a + .5))
            pb = " ".join(f"{t:.2f}+{d:.2f}" for t, d in au.pauses(b - .5, b + 4))
            lines.append(f"[{i + 1}] {F(a)}–{F(b)} (a={a:.2f} b={b:.2f}) who={p['who']} snap={p.get('snap', True)}{' tag' if p.get('tag') else ''}{' cont' if p.get('cont') else ''}")
            lines.append(f"  IN : {fa(toks(ws, a - 3, a))} ‖ {fa(toks(ws, a, a + 1.6))}   pauses {pa}")
            lines.append(f"       ซับแรก: {first}")
            lines.append(f"  OUT: {fa(toks(ws, b - 2, b))} ‖ {fa(toks(ws, b, b + 3.5))}   pauses {pb}")
            lines.append(f"       ซับท้าย: {last}")
    os.makedirs(common.BUILD, exist_ok=True)
    open(os.path.join(common.BUILD, "sheet.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines)); print(f"\n→ {os.path.join(common.BUILD, 'sheet.txt')}")

if __name__ == "__main__":
    main(sys.argv[1:])

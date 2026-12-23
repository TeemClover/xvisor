"""Paths and project settings shared by every tool of the kit.
PROJECT = the folder the editor works in (RV_PROJECT or the current folder); KIT = this kit."""
import os, sys, json

KIT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROJ = os.path.abspath(os.environ.get("RV_PROJECT") or os.getcwd())
WORK = os.path.join(PROJ, "work")
BUILD = os.path.join(PROJ, "build")
EXPORTS = os.path.join(PROJ, "exports")
INSERTS = os.path.join(PROJ, "inserts")
A16 = os.path.join(WORK, "audio", "a16.wav")
A48 = os.path.join(WORK, "audio", "a48.wav")
FACES = os.path.join(WORK, "faces.json")
WORDS = os.path.join(WORK, "transcript", "a16.json")
PIECES = os.path.join(WORK, "transcript", "pieces.json")
SFX = os.path.join(KIT, "sfx")

def config():
    f = os.path.join(PROJ, "project.json")
    if not os.path.exists(f): sys.exit(f"ไม่พบ project.json ใน {PROJ} — สั่ง rv init <ไฟล์วิดีโอ> ก่อน")
    c = json.load(open(f, encoding="utf-8"))
    c.setdefault("speed", 1.12); c.setdefault("fps", 30)
    src = c["source"]; c["source_path"] = src if os.path.isabs(src) else os.path.join(PROJ, src)
    return c

def load_edl():
    """the project's edl.py (it imports edlkit from this kit)"""
    for p in (os.path.join(KIT, "lib"), PROJ):
        if p not in sys.path: sys.path.insert(0, p)
    import edl
    return edl

def asset(name):
    """project assets win over the kit's"""
    for base in (os.path.join(PROJ, "assets"), os.path.join(KIT, "assets")):
        p = os.path.join(base, name)
        if os.path.exists(p): return p
    return os.path.join(KIT, "assets", name)

def T(s):
    if isinstance(s, (int, float)): return float(s)
    m, x = s.split(":"); return int(m) * 60 + float(x)

def F(t): return f"{int(t // 60)}:{t % 60:05.2f}"

# Windows speed-up (29 Nov 2026): decode the 4K HEVC source on the GPU (d3d11va, ~1.9x faster,
# pixel-identical to CPU decode on the Intel Arc test). RV_HWDEC=off turns it off; RV_HWDEC=<method> picks another.
_hw = os.environ.get("RV_HWDEC", "d3d11va" if os.name == "nt" else "off")
HWDEC = [] if _hw == "off" else ["-hwaccel", _hw]

# 22 ธ.ค. 69: one colour standard for every file the kit writes: HD video (BT.709, limited range) with its tags on.
# Before this, base.mov and the finished clip were coded with the old SD matrix and no tags; an HD player guessed BT.709 and
# HabiX green, orange sachets and skin came out up to 18 levels off. accurate_rnd removes the faint green cast of each conversion.
ACC = "flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp"
HD_IN = f"scale=out_color_matrix=bt709:out_range=tv:{ACC},format=yuv444p"      # any picture -> HD colours, full chroma (filters go after this)
HD_TAG = "format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709"
TO_BGR = f"scale={ACC},format=bgr24"

def probe(path):
    """width, height (as shown, after rotation), frames per second, seconds, colour matrix of a video or picture"""
    import subprocess
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_streams", "-show_format", "-of", "json", path], capture_output=True, text=True, encoding="utf-8", errors="replace")
    try:
        d = json.loads(r.stdout); st = d["streams"][0]; w, h = int(st["width"]), int(st["height"])
    except Exception: return None
    rot = 0
    for sd in st.get("side_data_list") or []:
        if "rotation" in sd: rot = abs(int(sd["rotation"]))
    rot = rot or abs(int((st.get("tags") or {}).get("rotate", 0) or 0))
    if rot in (90, 270): w, h = h, w
    def num(x):
        try:
            a, _, b = str(x).partition("/"); return float(a) / float(b or 1)
        except Exception: return 0.0
    return dict(w=w, h=h, fps=num(st.get("avg_frame_rate")) or num(st.get("r_frame_rate")), dur=num((d.get("format") or {}).get("duration")), matrix=st.get("color_space") or "")

def matrix_in(info):
    """an HD video without a colour tag is BT.709; without this ffmpeg reads it as SD and the colours shift"""
    if info and info["matrix"] in ("", "unknown") and min(info["w"], info["h"]) >= 720: return ":in_color_matrix=bt709"
    return ""

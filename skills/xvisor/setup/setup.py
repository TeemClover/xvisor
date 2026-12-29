# -*- coding: utf-8 -*-
"""Lucky's one-run setup, the part that is the same on Mac and Windows. Started by setup.sh / setup.ps1 (they bring uv and Python).

  check | start | status | install | test | hear <clip> [out folder] | remove

One folder, ~/.lucky, holds the small programs, each fixed to one version and fingerprint (pins.json), and `lucky`, the
command that runs the cutting kits with them. The packages of the kits stay in the kits. The speech model, the Python
packages and the drawing browser go to their usual caches, so a computer that already has them downloads nothing twice.
No password, no administrator rights, nothing outside the person's own folder. Every step checks itself and is skipped
when it is done, so running it again continues where it stopped. Standard library only.
"""
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
KIT = HERE.parents[2]                                   # the whole X-VISOR kit (xvisor-kit/ in the person's folder)
PINS = json.loads((HERE / "pins.json").read_text(encoding="utf8"))
HOME = Path(os.environ.get("LUCKY_HOME") or Path.home() / ".lucky").resolve()
BIN, NODE, GIT = HOME / "bin", HOME / "node", HOME / "git"
STATE, LOG, MARK = HOME / "state.json", HOME / "install.log", HOME / ".lucky"   # only a folder with MARK is ever removed
SAMPLE = HOME / "sample"
WIN = platform.system() == "Windows"
ARM = platform.machine().lower() in ("arm64", "aarch64")
OS = "win-x64" if WIN else "mac-arm64" if ARM else "mac-x64"
EXE = ".exe" if WIN else ""
UV = BIN / f"uv{EXE}"
NEED_GB = 12
RV = KIT / "skills" / "cloverx-dk-103" / "kit"
KITS = [RV, KIT / "skills" / "cloverx-dk-108", KIT / "skills" / "cloverx-dk-108plus"]
PROFILE = Path.home() / ".zshenv"                       # Mac: read by every zsh, so an AI that calls the kit directly finds the programs too
BEGIN, END = "# >>> lucky >>>", "# <<< lucky <<<"
SAY = "สวัสดีค่ะ นี่คือคลิปทดสอบของลัคกี้ เครื่องนี้พร้อมตัดคลิปแล้วค่ะ ลองถ่ายคลิปแรกมาให้ลัคกี้ช่วยได้เลยนะคะ"

for stream in (sys.stdout, sys.stderr):
    stream.reconfigure(encoding="utf-8", line_buffering=True)


class Stop(Exception):
    """A step cannot go on, with the reason to tell the person."""


# ---------- small helpers ----------
def state():
    try:
        return json.loads(STATE.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {"done": {}}


def save(s):
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf8")
    tmp.replace(STATE)


def lock(wait=0):
    """The running install holds this file; None when another one already does. The system lets go of it if the process dies."""
    until = time.time() + wait
    while not (held := _lock()) and time.time() < until:
        time.sleep(0.2)
    return held


def _lock():
    f = open(HOME / "lock", "a+")
    try:
        if WIN:
            import msvcrt
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return f
    except OSError:
        f.close()
        return None


def environ():
    e = {**os.environ, **settings()}
    e["PATH"] = os.pathsep.join([*map(str, path_dirs()), e.get("PATH", "")])
    for k in ("VIRTUAL_ENV", "PYTHONHOME", "PYTHONPATH"):
        e.pop(k, None)
    return e


def path_dirs():
    return [BIN, NODE if WIN else NODE / "bin"]


def settings():
    """What the kits need to know, written to ~/.lucky/env."""
    s = {
        "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8",
        "UV_EXCLUDE_NEWER": PINS["python_packages_until"],     # the Python packages stay the ones that were tested together
        "RV_STT": "mlx" if apple_speech() else "fw",
    }
    own = own_browser()
    if own and not chrome():
        s["CHROME"] = str(own)
    return s


def apple_speech():
    """The Apple-chip speech engine needs macOS 14; everything else uses the engine that runs on any processor."""
    return OS == "mac-arm64" and int((platform.mac_ver()[0] or "0").split(".")[0]) >= 14


def run(cmd, cwd=None, env=None, minutes=90, quiet=False):
    exe = shutil.which(str(cmd[0]), path=environ()["PATH"]) or str(cmd[0])
    with open(LOG, "a", encoding="utf8") as f:
        f.write(f"\n$ {' '.join(map(str, cmd))}\n")
        f.flush()
        r = subprocess.run([exe, *map(str, cmd[1:])], cwd=cwd, env={**environ(), **(env or {})}, stdout=f,
                           stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=minutes * 60)
    if r.returncode and not quiet:
        raise Stop(f"คำสั่ง {Path(str(cmd[0])).name} ไม่สำเร็จ: {tail(4)}")
    return r.returncode


def tail(n=1):
    try:
        text = LOG.read_bytes()[-6000:].decode("utf8", "replace")
    except OSError:
        return ""
    return " | ".join([x.strip() for x in re.split(r"[\r\n]+", text) if x.strip()][-n:])[-500:]


def fetch(pin):
    """One file of pins.json, checked against its fingerprint. A cut connection continues where it stopped."""
    d = HOME / "download"
    d.mkdir(exist_ok=True)
    f = d / pin["url"].rsplit("/", 1)[1]
    for _ in range(2):
        if not f.exists() or f.stat().st_size < pin["size"]:
            run(["curl", "-fL", "--retry", "5", "--retry-delay", "2", "--connect-timeout", "30", "-C", "-", "-o", f, pin["url"]], quiet=True)
        if f.exists():
            with open(f, "rb") as h:
                if hashlib.file_digest(h, "sha256").hexdigest() == pin["sha256"]:
                    return f
            if f.stat().st_size >= pin["size"]:
                f.unlink()                              # whole but wrong: start over once
    raise Stop("โหลดไฟล์ไม่ครบหรือไฟล์ไม่ตรงลายนิ้วมือ ตรวจอินเทอร์เน็ตแล้วรันใหม่ (ทำต่อจากเดิม)")


def ok(cmd):
    try:
        return subprocess.run([str(c) for c in cmd], env=environ(), capture_output=True, stdin=subprocess.DEVNULL, timeout=60).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


# ---------- the steps: (ready?, do it) ----------
def ffmpeg_ready():
    return ok([BIN / f"ffmpeg{EXE}", "-version"]) and ok([BIN / f"ffprobe{EXE}", "-version"])


def ffmpeg_do():
    import gzip
    for name in ("ffmpeg", "ffprobe"):
        tmp = BIN / f"{name}.new"
        with gzip.open(fetch(PINS["files"][name][OS])) as src, open(tmp, "wb") as dst:
            shutil.copyfileobj(src, dst)
        tmp.chmod(0o755)
        tmp.replace(BIN / f"{name}{EXE}")


def node_ready():
    exe = NODE / "node.exe" if WIN else NODE / "bin" / "node"
    try:
        return subprocess.run([str(exe), "--version"], capture_output=True, text=True, timeout=60).stdout.strip() == "v" + PINS["node"]
    except (OSError, subprocess.SubprocessError):
        return False


def node_do():
    f = fetch(PINS["files"]["node"][OS])
    new = HOME / "node.new"
    shutil.rmtree(new, ignore_errors=True)
    if WIN:
        with zipfile.ZipFile(f) as z:
            z.extractall(new)
    else:
        with tarfile.open(f) as t:
            t.extractall(new, filter="data")
    shutil.rmtree(NODE, ignore_errors=True)
    for wait in (1, 2, 4, 8, 0):                         # a virus scanner may still be reading the new files
        try:
            next(new.iterdir()).rename(NODE)
            break
        except PermissionError:
            if not wait:
                raise
            time.sleep(wait)
    new.rmdir()


def git_bash():
    """Windows: the bash of Git for Windows. Never the `bash` on the PATH, which can be the Linux subsystem's."""
    env = os.environ
    git = shutil.which("git")
    seen = [env.get("CLAUDE_CODE_GIT_BASH_PATH"), GIT / "bin" / "bash.exe",
            *(Path(env[k]) / sub / "bin" / "bash.exe" for k, sub in (("PROGRAMFILES", "Git"), ("LOCALAPPDATA", "Programs/Git")) if env.get(k)),
            git and Path(git).resolve().parents[1] / "bin" / "bash.exe"]
    return next((Path(p) for p in seen if p and Path(p).is_file()), None)


def bash():
    b = git_bash() if WIN else Path("/bin/bash")
    if not b:
        raise Stop("ไม่พบ Git Bash")
    return b


def git_do():
    run([fetch(PINS["files"]["git"][OS]), "-y", f"-o{GIT}"])


def packages_ready():
    return all(_stamp(k).exists() and _stamp(k).read_text() == _lock_sum(k) for k in KITS)


def _stamp(kit):
    return kit / "node_modules" / ".lucky"


def _lock_sum(kit):
    return hashlib.sha256((kit / "package-lock.json").read_bytes()).hexdigest()


def packages_do():
    for k in KITS:
        if not (_stamp(k).exists() and _stamp(k).read_text() == _lock_sum(k)):
            run(["npm", "ci", "--no-audit", "--no-fund"], cwd=k)
            _stamp(k).write_text(_lock_sum(k))


def chrome():
    """Google Chrome in the places both DK-103 and DK-108 look."""
    if os.environ.get("LUCKY_NO_CHROME"):                # for testing a computer without Chrome
        return None
    places = [Path(b) / "Google/Chrome/Application/chrome.exe" for b in ("C:/Program Files", "C:/Program Files (x86)")] if WIN \
        else [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")]
    return next((p for p in places if p.exists()), None)


def own_browser():
    root = Path(os.environ["LOCALAPPDATA"]) / "ms-playwright" if WIN else Path.home() / "Library/Caches/ms-playwright"
    names = ("chrome.exe",) if WIN else ("Google Chrome for Testing", "Chromium")
    found = [p for n in names for p in root.glob(f"chromium-*/**/{n}") if p.is_file()]
    return max(found, key=lambda p: p.stat().st_mtime, default=None)


def browser_ready():
    return bool(chrome() or own_browser())


def browser_do():
    run(["node", RV / "node_modules" / "playwright" / "cli.js", "install", "chromium"])
    if not own_browser():
        raise Stop("ติดตั้งเบราว์เซอร์สำหรับวาดซับแล้วแต่หาไม่เจอ")


def write_launcher():
    q = lambda v: "'" + str(v).replace("'", "'\\''") + "'"
    lines = ["# written by setup.py; run it again instead of editing", f"export LUCKY_KIT={q(KIT.as_posix())}"]
    for d in reversed(path_dirs()):
        lines.append(f'export PATH="$(cygpath -u {q(d)}):$PATH"' if WIN else f'export PATH={q(d)}:"$PATH"')
    lines += [f"export {k}={q(v)}" for k, v in settings().items()]
    (HOME / "env").write_text("\n".join(lines) + "\n", encoding="utf8", newline="\n")
    shutil.copyfile(HERE / "lucky.sh", HOME / "lucky")
    (HOME / "lucky").chmod(0o755)
    if WIN:
        (HOME / "lucky.cmd").write_text(f'@echo off\r\nchcp 65001 >nul\r\nset "L=%~dp0lucky"\r\n"{bash()}" "%L:\\=/%" %*\r\n', encoding="utf8", newline="")
    else:
        profile(add=True)


def profile(add):
    old = PROFILE.read_text(encoding="utf8") if PROFILE.exists() else ""
    new = re.sub(rf"\n?{re.escape(BEGIN)}.*?{re.escape(END)}\n", "", old, flags=re.S)
    if add:
        new += f'\n{BEGIN}\nexport PATH="$PATH:{":".join(map(str, path_dirs()))}"\n{END}\n'
    if new != old:
        PROFILE.write_text(new, encoding="utf8") if new.strip() else PROFILE.unlink()


def lucky(*args, **k):
    return run([bash(), HOME / "lucky", *args], **k)


def make_tape():
    """A 1080x1920 test tape. A Mac reads a Thai line aloud with its own voice; without one there is only a tone."""
    SAMPLE.mkdir(exist_ok=True)
    wav, voice = SAMPLE / "voice.wav", False
    if not WIN and not os.environ.get("LUCKY_NO_VOICE") and shutil.which("say"):
        aiff = SAMPLE / "voice.aiff"
        aiff.unlink(missing_ok=True)
        voice = run(["say", "-v", "Kanya", "-o", aiff, SAY], quiet=True) == 0 and aiff.exists() and aiff.stat().st_size > 50000
    src = ["-i", SAMPLE / "voice.aiff"] if voice else ["-f", "lavfi", "-i", "sine=frequency=330:duration=9"]
    run(["ffmpeg", "-y", *src, "-af", "apad=pad_dur=0.6", "-ar", "48000", "-ac", "1", wav])
    run(["ffmpeg", "-y", "-loop", "1", "-framerate", "30", "-i", RV / "assets" / "endbg-paper.jpg", "-i", wav, "-vf",
         "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast",
         "-c:a", "aac", "-shortest", SAMPLE / "tape.mp4"])
    return voice


def duration(f):
    r = subprocess.run([str(BIN / f"ffprobe{EXE}"), "-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", str(f)],
                       capture_output=True, text=True, encoding="utf8", timeout=60)
    d = json.loads(r.stdout or "{}")
    v = next((s for s in d.get("streams", []) if s["codec_type"] == "video"), {})
    a = any(s["codec_type"] == "audio" for s in d.get("streams", []))
    return float(d.get("format", {}).get("duration", 0)), (v.get("width"), v.get("height")), a


def speech_ready():
    return state()["done"].get("speech", {}).get("for") == settings()["RV_STT"]


def speech_do():
    """The first run downloads the model; hearing the test line proves the ears work."""
    voice = make_tape()
    out = SAMPLE / "heard.json"
    out.unlink(missing_ok=True)
    listen(SAMPLE / "voice.wav", out)
    text = json.loads(out.read_text(encoding="utf8"))["text"].strip()
    if voice and "คลิป" not in text:
        raise Stop(f"ตัวถอดเสียงทำงานแต่ฟังประโยคทดสอบไม่ออก ได้: {text[:80]}")
    return {"for": settings()["RV_STT"], "heard": text[:120] if voice else ""}


def listen(src, out):
    pkg = "mlx-whisper" if settings()["RV_STT"] == "mlx" else "faster-whisper"
    run([UV, "run", "--quiet", "--python", "3.12", "--with", pkg, "--with", "numpy", "python", RV / "lib" / "stt.py", src, out], cwd=HOME,
        env={"PYTHONDONTWRITEBYTECODE": "1"}, minutes=240)


def clip_ready():
    s = state()["done"].get("clip", {})
    return s.get("kit") == kit_version() and Path(s.get("file", "")).is_file()


def kit_version():
    return json.loads((KIT / "manifest.json").read_text(encoding="utf8"))["version"]


def clip_do():
    """One real clip through the DK-103 cutter: tape in, finished file out. This is what 'ready' means."""
    make_tape()
    p = SAMPLE / "project"
    shutil.rmtree(p, ignore_errors=True)
    p.mkdir()
    shutil.copyfile(SAMPLE / "tape.mp4", p / "tape.mp4")
    end = duration(p / "tape.mp4")[0] - 0.4
    lucky("rv", "init", "tape.mp4", cwd=p)
    (p / "edl.py").write_text(
        "from edlkit import *\n"
        'PEOPLE = {"a1": dict(name="ลัคกี้", role="คู่หูของพี่", x=0.5)}\n'
        'GROUPS = [("G", "ทดสอบ", "คลิปทดสอบเครื่อง")]\n'
        'C("G01", ["เครื่องของพี่", "*พร้อมทำคลิป*"], [\n'
        f'    P("0:00.10", "0:{end:05.2f}", "a1", slam=True, tag=True, snap=False, subs=["นี่คือคลิปทดสอบ", "เครื่องนี้*พร้อมแล้ว*"]),\n'
        '  ], E_SET, title="คลิปทดสอบเครื่อง", kicker="ทดสอบเครื่อง ไม่ใช่รีวิว", product="-", level="G")\n', encoding="utf8")
    lucky("rv", "prep", cwd=p)
    lucky("rv", "make", "G01", cwd=p)
    made = p / "exports" / "G01.mp4"
    long, size, sound = duration(made) if made.exists() else (0, None, False)
    if long < 3 or size != (1080, 1920) or not sound:
        raise Stop(f"คลิปทดสอบออกมาไม่ครบ (ยาว {long:.1f} วิ ขนาด {size} เสียง {'มี' if sound else 'ไม่มี'})")
    out = SAMPLE / "คลิปทดสอบ.mp4"
    shutil.copyfile(made, out)
    shutil.rmtree(p, ignore_errors=True)
    return {"kit": kit_version(), "file": str(out), "seconds": round(long, 1)}


STEPS = [  # id, what the person is told, GB to download, ready?, do
    ("ffmpeg", "ตัวตัดต่อวิดีโอ", 0.05, ffmpeg_ready, ffmpeg_do),
    ("node", "ตัววาดซับและกราฟิก", 0.05, node_ready, node_do),
    *([("git", "ตัวสั่งงานชุดตัดบน Windows", 0.07, git_bash, git_do)] if WIN else []),
    ("packages", "ส่วนประกอบของชุดตัด", 0.1, packages_ready, packages_do),
    ("browser", "เบราว์เซอร์สำหรับวาดซับ", 0.3, browser_ready, browser_do),
    ("speech", "ตัวถอดเสียง", 3.5 if apple_speech() else 2.0, speech_ready, speech_do),
    ("clip", "ลองตัดคลิปจริง 1 คลิป", 0.2, clip_ready, clip_do),
]


# ---------- commands ----------
def free_gb():
    return shutil.disk_usage(HOME if HOME.exists() else Path.home()).free / 1e9


def cmd_check():
    todo = [s for s in STEPS if not s[3]()]
    print(f"เครื่อง: {'Windows' if WIN else 'Mac'} {platform.machine()} · {platform.release() if WIN else 'macOS ' + platform.mac_ver()[0]} · ว่าง {free_gb():.0f} GB")
    for s in STEPS:
        print(("ยังขาด  " if s in todo else "พร้อม   ") + s[1])
    if todo:
        print(f"ต้องโหลดเพิ่มไม่เกินราว {sum(s[2] for s in todo):.1f} GB")
    else:
        print("ครบ เครื่องนี้ตัดคลิปได้แล้ว")
    return 0


def cmd_install(force=()):
    held = lock(wait=3)                                  # `status` holds it for a moment too
    if not held:
        print("กำลังติดตั้งอยู่แล้ว ดูความคืบหน้าด้วย status")
        return 0
    s = state()
    s.update(kit=str(KIT), error=None, now=None)
    for f in force:
        s["done"].pop(f, None)
    save(s)
    todo = [x for x in STEPS if x[0] in force or not x[3]()]
    if any(x[2] > 0.25 for x in todo) and free_gb() < NEED_GB:
        s["error"] = f"ที่ว่างในเครื่องไม่พอ เหลือ {free_gb():.0f} GB ต้องว่างอย่างน้อย {NEED_GB} GB"
    for i, (key, label, _, ready, do) in enumerate(STEPS, 1):
        if s["error"]:
            break
        if key == "speech":
            write_launcher()                             # everything it needs is in place now; the last two steps run through it
        if key not in force and ready():
            s["done"].setdefault(key, {})
            print(f"[{i}/{len(STEPS)}] พร้อมอยู่แล้ว  {label}")
            continue
        s["now"], s["since"] = key, time.time()
        save(s)
        print(f"[{i}/{len(STEPS)}] กำลังทำ  {label} …")
        try:
            note = do() or {}
            if key not in ("speech", "clip") and not ready():
                raise Stop("ติดตั้งแล้วแต่เปิดไม่ขึ้น")
            s["done"][key] = {**note, "seconds_taken": round(time.time() - s["since"])}
        except (Stop, OSError, subprocess.SubprocessError, ValueError, tarfile.TarError, zipfile.BadZipFile) as e:
            s["error"] = f"{label}: {e}"
        save(s)
    s["now"] = None
    s["finished"] = not s["error"]
    save(s)
    if s["finished"]:
        shutil.rmtree(HOME / "download", ignore_errors=True)
    held.close()
    return cmd_status()


def cmd_start():
    if state().get("finished") and all(x[3]() for x in STEPS):
        return cmd_status()
    held = lock()
    if not held:
        return cmd_status()
    s = state()
    s.update(error=None, finished=False, now="start", since=time.time())
    save(s)
    held.close()
    how = {"creationflags": subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP} if WIN else {"start_new_session": True}
    with open(HOME / "progress.log", "w", encoding="utf8") as f:
        subprocess.Popen([sys.executable, str(HERE / "setup.py"), "install"], cwd=HOME, stdin=subprocess.DEVNULL, stdout=f, stderr=f, **how)
    print("เริ่มติดตั้งแล้ว ทำงานอยู่เบื้องหลัง ดูความคืบหน้าด้วยคำสั่ง status")
    return 0


def cmd_status():
    s = state()
    held = lock()
    running = not held
    if held:
        held.close()
    names = {x[0]: x[1] for x in STEPS}
    for x in STEPS:
        mark = "กำลังทำ " if running and s.get("now") == x[0] else "เสร็จแล้ว" if x[0] in s["done"] else "รอ      "
        print(f"{mark}  {x[1]}")
    if s.get("error"):
        print(f"ติดปัญหา  {s['error']}\nแก้แล้วสั่ง start ใหม่ได้ ทำต่อจากเดิม · บันทึก: {LOG}")
        return 1
    if s.get("finished"):
        c = s["done"].get("clip", {})
        print(f"ครบ เครื่องนี้ตัดคลิปได้แล้ว\nคลิปทดสอบ: {c.get('file')} ({c.get('seconds')} วิ)")
        return 0
    if running:
        if s.get("now") in names:
            got = loaded_gb(s["since"]) if s["now"] == "speech" else 0
            print(f"ขั้นนี้ใช้เวลาไปแล้ว {(time.time() - s['since']) / 60:.0f} นาที" + (f" · โหลดแล้ว {got:.1f} GB จากราว {dict((x[0], x[2]) for x in STEPS)['speech']:.1f} GB" if got else ""))
    elif s.get("now") == "start" and time.time() - s["since"] < 20:
        print("กำลังเริ่ม")
    else:
        print("ยังไม่จบ และไม่มีตัวติดตั้งทำงานอยู่ สั่ง start อีกครั้ง ทำต่อจากเดิม")
        return 1
    return 0


def loaded_gb(since):
    """How much of the speech model has arrived, from the files written since the step began."""
    total = 0
    for f in (Path.home() / ".cache" / "huggingface").rglob("*"):
        try:
            st = f.lstat()
            total += st.st_size if f.is_file() and not f.is_symlink() and st.st_mtime >= since else 0
        except OSError:
            pass                                         # a part file was just renamed
    return total / 1e9


def cmd_hear(args):
    if not args:
        print("ใช้: hear <ไฟล์คลิปหรือเสียง> [โฟลเดอร์เก็บผล]")
        return 2
    src = Path(args[0]).expanduser().resolve()
    if not src.is_file():
        print(f"ไม่พบไฟล์ {src}")
        return 2
    out = Path(args[1]).expanduser().resolve() if len(args) > 1 else src.parent / "ถอดเสียง"
    out.mkdir(parents=True, exist_ok=True)
    j, t = out / f"{src.stem}.json", out / f"{src.stem}.txt"
    with tempfile.TemporaryDirectory() as d:
        wav = Path(d) / "a.wav"                          # both engines then hear exactly the same sound
        run(["ffmpeg", "-y", "-i", src, "-vn", "-ac", "1", "-ar", "16000", wav])
        listen(wav, j)
    segs = json.loads(j.read_text(encoding="utf8"))["segments"]
    t.write_text("".join(f"{int(x['start'] // 60)}:{x['start'] % 60:04.1f}–{int(x['end'] // 60)}:{x['end'] % 60:04.1f}  {x['text'].strip()}\n" for x in segs), encoding="utf8")
    print(t.read_text(encoding="utf8") + f"\nเก็บไว้ที่ {t}")
    return 0


def cmd_remove():
    if not MARK.exists():
        print("ไม่มีอะไรให้ลบ")
        return 0
    held = lock()
    if not held:
        print("กำลังติดตั้งอยู่ รอให้จบก่อนแล้วค่อยลบ")
        return 1
    held.close()
    if not WIN:
        profile(add=False)
    for k in KITS:
        if _stamp(k).exists():
            shutil.rmtree(k / "node_modules", ignore_errors=True)
    shutil.rmtree(HOME, ignore_errors=True)
    print("ลบชุดโปรแกรมของลัคกี้แล้ว คลิปและไฟล์ของพี่ไม่ถูกแตะ")
    print("ที่ยังอยู่ (โปรแกรมอื่นอาจใช้ร่วมกัน ถามพี่ก่อนลบ): โมเดลถอดเสียงใน .cache/huggingface · แพ็กเกจของ uv · เบราว์เซอร์ใน ms-playwright")
    return 0


def main():
    a = sys.argv[1:] or ["check"]
    cmds = {"check": cmd_check, "start": cmd_start, "status": cmd_status, "install": cmd_install, "remove": cmd_remove,
            "test": lambda: cmd_install(force=("clip",)), "hear": lambda: cmd_hear(a[1:])}
    if a[0] not in cmds:
        print(__doc__)
        return 2
    if a[0] != "remove":
        BIN.mkdir(parents=True, exist_ok=True)
        MARK.touch()
    try:
        return cmds[a[0]]()
    except Stop as e:
        print(f"ติดปัญหา  {e}")
        return 1


if __name__ == "__main__":
    sys.exit(main())

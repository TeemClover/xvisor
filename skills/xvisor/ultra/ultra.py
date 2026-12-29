#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Lucky Ultra: puts the 15 tools of catalog.json on this computer, in one folder of its own (~/.lucky-ultra).

  python3 ultra.py check                     what this computer has and which tools fit it (changes nothing)
  python3 ultra.py install --clips 7         install everything that fits; safe to run again, finished tools are skipped
  python3 ultra.py install --clips 7 --only hyperframes,yt-dlp
  python3 ultra.py extras                    the optional tools: what each is for, its cost, ready or not
  python3 ultra.py add humanizer --clips 7   one optional tool, only when the X-VISOR asked for it
  python3 ultra.py status [--json]           what is ready, and the SKILL.md files to read
  python3 ultra.py remove                    take it all out again

--clips is the number of finished clips the team's system reports for this X-VISOR; below 7 nothing is installed.
Every download is fixed to the version that was looked through on the date in catalog.json. Nothing here needs a
password, and nothing is registered with the AI app: Lucky opens the right SKILL.md itself, so these tools never take
over the DK recipes. Standard library only, Python 3.9+.
"""
import argparse
import base64
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
CAT = json.loads((HERE / "catalog.json").read_text(encoding="utf8"))
HOME = Path(os.environ.get("LUCKY_ULTRA_HOME") or Path.home() / ".lucky-ultra").resolve()
STATE = HOME / "state.json"
MARK = HOME / ".lucky-ultra"          # only a folder with this mark is ever removed
WIN = platform.system() == "Windows"
BIN = HOME / "venv" / ("Scripts" if WIN else "bin")
STUDIO = HOME / "studio"
NEED_GB = 8  # the set itself is about 5 GB; the rest is for speech models on first use
# no usage statistics are sent from the tools that collect them
ENV = {**os.environ, "DO_NOT_TRACK": "1", "HYPERFRAMES_NO_TELEMETRY": "1", "REMOTION_TELEMETRY_DISABLED": "1", "PYTHONUTF8": "1"}
ENV["PATH"] = str(BIN) + os.pathsep + ENV.get("PATH", "")

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8", line_buffering=True)
    except AttributeError:
        pass


class Skip(Exception):
    """This tool cannot go on this computer, and why (said to the person)."""


def which(name):
    return shutil.which(name, path=ENV["PATH"])


def systems():
    s = {"Darwin": "mac", "Windows": "win"}.get(platform.system(), "linux")
    return {s, "mac-arm"} if s == "mac" and platform.machine() == "arm64" else {s}


def os_key():
    return "mac" if "mac" in systems() else next(iter(systems()))


def free_gb():
    p = HOME
    while not p.exists():
        p = p.parent
    return shutil.disk_usage(p).free / 1e9


def node_ok():
    n = which("node")
    if not n or not which("npm"):
        return False
    try:
        v = subprocess.run([n, "--version"], capture_output=True, text=True, timeout=20).stdout.strip().lstrip("v").split(".")
        return (int(v[0]), int(v[1])) >= (22, 19)
    except (ValueError, IndexError, OSError, subprocess.SubprocessError):
        return False


LUCKY_SETUP = "ลงด้วยตัวติดตั้งของลัคกี้ (setup-machine.md ข้อ 4) แล้วเรียกใหม่ผ่าน ~/.lucky/lucky ultra"
FIX = {
    "uv": {"mac": LUCKY_SETUP, "win": LUCKY_SETUP, "linux": "pipx install uv"},
    "node": {"mac": LUCKY_SETUP, "win": LUCKY_SETUP, "linux": "ติดตั้ง Node.js 22.19 ขึ้นไป"},
    "ffmpeg": {"mac": LUCKY_SETUP, "win": LUCKY_SETUP, "linux": "sudo apt install ffmpeg"},
}


def missing():
    have = {"uv": bool(which("uv")), "node": node_ok(), "ffmpeg": bool(which("ffmpeg") and which("ffprobe"))}
    return [k for k, ok in have.items() if not ok]


def fits(item):
    """'' when the tool can run here, else the reason in Thai."""
    if not systems() & set(item["os"]):
        only = {"win": "ใช้ได้เฉพาะ Windows", "mac": "ใช้ได้เฉพาะ Mac และ Linux", "mac-arm": "ใช้ได้เฉพาะ Mac ชิป Apple"}
        return only.get(item["os"][0], "เครื่องนี้ไม่รองรับ")
    if "codex" in item.get("needs", []) and not which("codex"):
        return "ต้องมี Codex ที่ล็อกอินบัญชี ChatGPT ก่อน"
    return ""


def state():
    try:
        return json.loads(STATE.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {}


def save(s):
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf8")
    tmp.replace(STATE)


def run(cmd, cwd=None, minutes=40):
    exe = which(cmd[0]) or cmd[0]
    log = HOME / "install.log"
    with open(log, "a", encoding="utf8") as f:
        f.write(f"\n$ {' '.join(map(str, cmd))}\n")
        f.flush()
        r = subprocess.run([exe, *map(str, cmd[1:])], cwd=cwd, env=ENV, stdout=f, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=minutes * 60)
    if r.returncode:
        tail = log.read_text(encoding="utf8", errors="replace").strip().splitlines()[-4:]
        raise RuntimeError(f"คำสั่ง {cmd[0]} ไม่สำเร็จ: " + " | ".join(tail)[-400:])


def fetch(url, dst):
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "lucky-ultra"})
            with urllib.request.urlopen(req, timeout=60) as r, open(dst, "wb") as f:
                shutil.copyfileobj(r, f)
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))


def unpack(archive, dst):
    """The archive's single top folder becomes dst. Anything pointing outside it is refused."""
    with tempfile.TemporaryDirectory(dir=HOME) as t:
        root = Path(t).resolve()
        with tarfile.open(archive) as tar:
            members = []
            for m in tar.getmembers():
                target = (root / m.name).resolve()
                if root != target and root not in target.parents:
                    raise RuntimeError(f"ไฟล์ในชุดชี้ออกนอกโฟลเดอร์: {m.name}")
                if m.issym() or m.islnk():
                    link = (target.parent / m.linkname).resolve() if m.issym() else (root / m.linkname).resolve()
                    if root not in link.parents:
                        continue
                    if WIN:
                        continue
                elif not (m.isfile() or m.isdir()):
                    continue
                m.mode = (m.mode & 0o755) | 0o600 if m.isfile() else 0o755
                members.append(m)
            if hasattr(tarfile, "data_filter"):
                tar.extractall(root, members=members, filter="data")
            else:
                tar.extractall(root, members=members)
        tops = [p for p in root.iterdir() if p.is_dir()]
        if len(tops) != 1:
            raise RuntimeError("ชุดที่โหลดมาไม่สมบูรณ์")
        if dst.exists():
            shutil.rmtree(dst)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(tops[0]), str(dst))


def python():
    exe = BIN / ("python.exe" if WIN else "python")
    if not exe.exists():
        if not which("uv"):
            raise Skip("ต้องมี uv ก่อน")
        run(["uv", "venv", "--seed", "--python", "3.12", str(HOME / "venv")])
    return exe


def pip(*args):
    exe = python()
    run(["uv", "pip", "install", "--python", str(exe), *args])


def npm(*packages):
    if not node_ok():
        raise Skip("ต้องมี Node.js 22.19 ขึ้นไปก่อน")
    STUDIO.mkdir(parents=True, exist_ok=True)
    if not (STUDIO / "package.json").exists():
        (STUDIO / "package.json").write_text('{"name":"lucky-ultra-studio","private":true}\n', encoding="utf8")
    run(["npm", "install", "--save-exact", "--no-audit", "--no-fund", *packages], cwd=STUDIO)


def place(item):
    """Where the tool lives, and the file that proves it is there."""
    i = item["install"]
    if i["kind"] == "npm":
        base = STUDIO / "node_modules" / i["package"]
        return base, base / i.get("file", "package.json")
    if i["kind"] in ("github", "npm-tar", "file"):
        base = HOME / "tools" / item["id"]
        return base, base / i["file"]
    return None, None


def works(item):
    i = item["install"]
    if i.get("check"):
        exe = which(i["check"][0])
        if not exe:
            return False
        try:
            return subprocess.run([exe, *i["check"][1:]], env=ENV, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180).returncode == 0
        except (OSError, subprocess.SubprocessError):
            return False
    return place(item)[1].exists()


def version(item):
    i = item["install"]
    return i.get("commit") or i.get("version") or CAT["checked"]


def install(item):
    i = item["install"]
    kind = i["kind"]
    base, _ = place(item)
    if kind == "system":
        if not works(item):
            raise Skip(f"ต้องติดตั้งก่อน: {i[os_key()]}")
    elif kind == "pip":
        pip(*i["packages"])
    elif kind == "npm":
        npm(f"{i['package']}@{i['version']}")
    elif kind == "file":
        base.mkdir(parents=True, exist_ok=True)
        fetch(i["url"], base / i["file"])
    else:
        with tempfile.TemporaryDirectory(dir=HOME) as t:
            a = Path(t) / "a.tgz"
            if kind == "npm-tar":
                fetch(f"https://registry.npmjs.org/{i['package']}/-/{i['package']}-{i['version']}.tgz", a)
                got = "sha512-" + base64.b64encode(hashlib.sha512(a.read_bytes()).digest()).decode()
                if got != i["integrity"]:
                    raise RuntimeError("ไฟล์ที่โหลดมาไม่ตรงกับที่ตรวจไว้ จึงไม่ติดตั้ง")
            else:
                fetch(f"https://codeload.github.com/{i['repo']}/tar.gz/{i['commit']}", a)
            unpack(a, base)
        if i.get("npm"):
            npm(*i["npm"])
        if i.get("packages"):
            pip(*i["packages"])
        if i.get("requirements"):
            pip("-r", str(base / i["requirements"]))
        if i.get("run"):
            fill = {"{python}": str(python()) if any("{python}" in c for c in i["run"]) else "", "{npm}": "npm"}
            if "{npm}" in str(i["run"]) and not node_ok():
                raise Skip("ต้องมี Node.js 22.19 ขึ้นไปก่อน")
            for c in i["run"]:
                run([fill.get(x, x) for x in c], cwd=base / i.get("cwd", ""))
    if not works(item):
        raise RuntimeError("ติดตั้งแล้วแต่ยังเปิดใช้ไม่ได้")


def pick(only):
    if not only:
        return CAT["items"]
    ids = {x.strip() for x in only.split(",") if x.strip()}
    unknown = ids - {x["id"] for x in CAT["items"]}
    if unknown:
        sys.exit(f"ไม่รู้จัก: {', '.join(sorted(unknown))}")
    return [x for x in CAT["items"] if x["id"] in ids]


def cmd_check(_):
    print(f"เครื่อง: {platform.system()} {platform.machine()} · ที่ว่าง {free_gb():.0f} GB (ควรว่างอย่างน้อย {NEED_GB} GB)")
    for k in missing():
        print(f"ยังขาด  {k}: {FIX[k][os_key()]}")
    s = state()
    for x in CAT["items"]:
        why = fits(x)
        mark = "มีแล้ว" if s.get(x["id"], {}).get("ok") else "ลงไม่ได้" if why else "ลงได้"
        print(f"{x['no']:02d} {mark:8} {x['name']}" + (f" · {why}" if why else ""))


def cmd_install(a):
    if a.clips < CAT["clips"]:
        sys.exit(f"ยังไม่เปิด: ทำคลิปแล้ว {a.clips} คลิป เหลืออีก {CAT['clips'] - a.clips} คลิปครับ")
    if HOME.exists() and any(HOME.iterdir()) and not MARK.exists():
        sys.exit(f"{HOME} มีของอื่นอยู่ ไม่แตะ")
    todo = [x for x in pick(a.only) if not fits(x)]
    s = state()
    left = [x for x in todo if not (s.get(x["id"], {}).get("ok") and s[x["id"]].get("version") == version(x))]
    if left and not a.only and free_gb() < NEED_GB:
        sys.exit(f"ที่ว่างเหลือ {free_gb():.0f} GB ควรว่างอย่างน้อย {NEED_GB} GB ย้ายไฟล์เก่าออกก่อนครับ")
    HOME.mkdir(parents=True, exist_ok=True)
    MARK.write_text("Lucky Ultra\n", encoding="utf8")
    for x in pick(a.only):
        why = fits(x)
        if why:
            s[x["id"]] = {"ok": False, "skip": why}
            print(f"ข้าม   {x['name']} · {why}")
            save(s)
    # small and useful first, so a slow connection still leaves something that works
    for x in sorted(left, key=lambda x: (x["set"] == "studio", x["no"])):
        t = time.time()
        print(f"กำลังลง {x['name']} …")
        # written down before the tool runs, so a folder left by a broken install is still ours to remove,
        # and one that was there before us never is
        new = [p for p in x["install"].get("makes", []) if not Path(p).expanduser().exists()]
        made = sorted(set(s.get(x["id"], {}).get("made", [])) | set(new))
        s[x["id"]] = {"ok": False, "error": "ติดตั้งยังไม่จบ", "made": made}
        save(s)
        try:
            install(x)
            s[x["id"]] = {"ok": True, "version": version(x), "made": made}
            print(f"เสร็จ   {x['name']} · {time.time() - t:.0f} วิ")
        except Skip as e:
            s[x["id"]] = {"ok": False, "skip": str(e), "made": made}
            print(f"รอ      {x['name']} · {e}")
        except Exception as e:  # noqa: BLE001  one tool that fails never stops the others
            s[x["id"]] = {"ok": False, "error": str(e)[:400], "made": made}
            print(f"ไม่สำเร็จ {x['name']} · {str(e)[:300]}")
        save(s)
    ready = sum(1 for x in CAT["items"] if s.get(x["id"], {}).get("ok"))
    print(f"พร้อมใช้ {ready} จาก {len(CAT['items'])}")
    if any("error" in v for v in s.values()):
        sys.exit(1)


def extras():
    return [x for x in CAT.get("extras", []) if "in" not in x]


def cmd_extras(_):
    s = state()
    for x in extras():
        web = x["install"]["kind"] == "connect"
        mark = "มีแล้ว" if s.get(x["id"], {}).get("ok") else "ต่อผ่านเว็บ" if web else "ลงได้"
        print(f"{x['id']:16} {mark:10} {x['when']} · {x['cost']}")


def cmd_add(a):
    x = next((x for x in extras() if x["id"] == a.id), None)
    if not x:
        sys.exit(f"ไม่รู้จัก {a.id} · ดูรายชื่อด้วย extras")
    if a.clips < CAT["clips"]:
        sys.exit(f"ยังไม่เปิด: ทำคลิปแล้ว {a.clips} คลิป เหลืออีก {CAT['clips'] - a.clips} คลิปครับ")
    i = x["install"]
    if i["kind"] == "connect":
        # an online service: the person signs in and pays (if at all) themselves, so nothing is run here
        print(f"{x['name']} เป็นบริการออนไลน์ · {x['cost']}\nที่อยู่สำหรับเชื่อม: {i['url']}")
        print("พี่ล็อกอินเองในหน้าของเขา" if i["via"] == "oauth" else "พี่สร้างกุญแจและใส่ในหน้าตั้งค่าเอง ห้ามวางในแชต")
        return
    if HOME.exists() and any(HOME.iterdir()) and not MARK.exists():
        sys.exit(f"{HOME} มีของอื่นอยู่ ไม่แตะ")
    HOME.mkdir(parents=True, exist_ok=True)
    MARK.write_text("Lucky Ultra\n", encoding="utf8")
    s = state()
    if s.get(x["id"], {}).get("ok") and s[x["id"]].get("version") == version(x):
        print(f"มีแล้ว  {x['name']}")
        return
    try:
        install(x)
        s[x["id"]] = {"ok": True, "version": version(x), "made": []}
        print(f"เสร็จ   {x['name']}")
    except Exception as e:  # noqa: BLE001  the reason goes to the person as it is
        s[x["id"]] = {"ok": False, "error": str(e)[:400], "made": []}
        save(s)
        sys.exit(f"ไม่สำเร็จ {x['name']} · {str(e)[:300]}")
    save(s)


def cmd_status(a):
    s = state()
    rows = []
    for x in CAT["items"] + [x for x in extras() if x["id"] in s]:
        v = s.get(x["id"], {})
        base, _ = place(x)
        skills = []
        if v.get("ok") and base:
            hits = [p for p in base.rglob("SKILL.md") if "node_modules" not in p.relative_to(base).parts]
            skills = sorted(str(p) for p in hits)
        rows.append({"id": x["id"], "name": x["name"], "ok": bool(v.get("ok")), "why": v.get("skip") or v.get("error") or "", "path": str(base) if v.get("ok") and base else "", "skills": skills})
    if a.json:
        print(json.dumps({"home": str(HOME), "bin": str(BIN), "studio": str(STUDIO), "tools": rows}, ensure_ascii=False, indent=1))
        return
    for r in rows:
        print(("พร้อม   " if r["ok"] else "ยังไม่มี ") + r["name"] + (f" · {r['why']}" if r["why"] else ""))


def cmd_remove(_):
    if not MARK.exists():
        sys.exit("ไม่มี Lucky Ultra ในเครื่องนี้")
    for v in state().values():
        for p in v.get("made", []):
            shutil.rmtree(Path(p).expanduser(), ignore_errors=True)
    shutil.rmtree(HOME)
    print("เอาออกหมดแล้ว งานและคลิปของพี่ไม่ถูกแตะ")


def main():
    ap = argparse.ArgumentParser(description="Lucky Ultra")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").set_defaults(f=cmd_check)
    p = sub.add_parser("install")
    p.add_argument("--clips", type=int, required=True)
    p.add_argument("--only", default="")
    p.set_defaults(f=cmd_install)
    p = sub.add_parser("status")
    p.add_argument("--json", action="store_true")
    p.set_defaults(f=cmd_status)
    sub.add_parser("extras").set_defaults(f=cmd_extras)
    p = sub.add_parser("add")
    p.add_argument("id")
    p.add_argument("--clips", type=int, required=True)
    p.set_defaults(f=cmd_add)
    sub.add_parser("remove").set_defaults(f=cmd_remove)
    a = ap.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()

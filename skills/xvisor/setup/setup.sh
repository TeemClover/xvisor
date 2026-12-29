#!/bin/bash
# Lucky's one-run setup for Mac: everything needed to turn an X-VISOR's clip into a finished file, on their own computer.
#   bash setup.sh check      what is here and how much will be downloaded (changes nothing)
#   bash setup.sh start      install in the background and come back at once; follow it with: bash setup.sh status
#   bash setup.sh install    install and wait
#   bash setup.sh status | test | remove
# This file only brings uv (one program, checked against its fingerprint); setup.py does the rest, the same on Mac and Windows.
# Nothing asks for the computer's password, nothing goes outside the person's own folder. Safe to run again: it continues.
set -e
UV_VERSION=0.14.0
UV_ARM=9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1
UV_X64=07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LUCKY="${LUCKY_HOME:-$HOME/.lucky}"
cmd="${1:-check}"

if [ "$(uname -s)" != Darwin ]; then
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) exec powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$HERE/setup.ps1")" "$@" ;;
  esac
  echo "ที่นี่ไม่ใช่ Mac หรือ Windows ของพี่โดยตรง ($(uname -sm)) อาจเป็นเครื่องจำลองของแอป AI ติดตั้งตรงนี้ไม่ได้"
  echo "ให้เปิดโฟลเดอร์ของพี่ในแอปแบบที่รันคำสั่งบนคอมจริงได้ (Claude แท็บ Code หรือ Codex) แล้วสั่งใหม่"
  exit 2
fi
[ "$(id -u)" != 0 ] || { echo "ห้ามรันด้วย sudo ตัวติดตั้งนี้ไม่ต้องใช้รหัสผ่านเครื่อง"; exit 2; }

UV="$LUCKY/bin/uv"
if [ ! -x "$UV" ]; then
  case "$cmd" in
    check)
      echo "เครื่อง: Mac $(uname -m) · macOS $(sw_vers -productVersion)"
      echo "ที่ว่างในเครื่อง: $(df -k "$HOME" | awk 'NR==2 {printf "%.0f", $4/1000000}') GB (ต้องว่างอย่างน้อย 12 GB)"
      echo "ยังไม่เคยติดตั้งชุดตัดคลิปของลัคกี้ในเครื่องนี้"
      exit 0 ;;
    status) echo "ยังไม่เคยติดตั้ง"; exit 1 ;;
    remove) echo "ไม่มีอะไรให้ลบ"; exit 0 ;;
  esac
  arch=aarch64; sum=$UV_ARM; [ "$(uname -m)" = arm64 ] || { arch=x86_64; sum=$UV_X64; }
  mkdir -p "$LUCKY/bin"; touch "$LUCKY/.lucky"
  T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
  curl -fsSL --retry 3 -o "$T/uv.tar.gz" "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-$arch-apple-darwin.tar.gz" \
    || { echo "โหลดไม่ได้ ตรวจอินเทอร์เน็ตแล้วรันใหม่"; exit 1; }
  echo "$sum  $T/uv.tar.gz" | shasum -a 256 -c - >/dev/null || { echo "ไฟล์ uv ไม่ตรงลายนิ้วมือ ไม่ติดตั้ง"; exit 1; }
  tar -xzf "$T/uv.tar.gz" -C "$T"
  mv "$T/uv-$arch-apple-darwin/uv" "$UV.new"; chmod +x "$UV.new"; mv "$UV.new" "$UV"
  rm -rf "$T"; trap - EXIT
fi
exec "$UV" run --quiet --no-project --no-config --python 3.12 "$HERE/setup.py" "$@"

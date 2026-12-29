#!/bin/bash
# Runs one of Lucky's tools with the programs setup.py installed. setup.py copies this file to ~/.lucky/lucky.
#   bash ~/.lucky/lucky rv <...>            the DK-103 cutter, in the clip's project folder
#   bash ~/.lucky/lucky dk108 <...>         DK-108 · dk108plus <...> for DK-108 Plus
#   bash ~/.lucky/lucky hear <clip> [out]   what is said in a clip, with times: <clip>.ถอดเสียง.json and .txt
#   bash ~/.lucky/lucky ultra <...>         Lucky Ultra
#   bash ~/.lucky/lucky status | test       the setup itself
#   bash ~/.lucky/lucky ffmpeg <...>        any program: node, ffmpeg, ffprobe, uv …
D="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$D/env"
S="$LUCKY_KIT/skills"
[ -d "$S" ] || { echo "ไม่พบชุดลัคกี้ที่ $LUCKY_KIT (ย้ายหรือเปลี่ยนชื่อโฟลเดอร์แล้ว) ให้รันตัวติดตั้งจากโฟลเดอร์ใหม่อีกครั้ง"; exit 1; }
c="$1"; [ $# -gt 0 ] && shift
py() { "$D/bin/uv" run --quiet --no-project --no-config --python 3.12 "$@"; }
case "$c" in
  rv)        exec bash "$S/cloverx-dk-103/kit/rv" "$@" ;;
  dk108)     exec bash "$S/cloverx-dk-108/dk108" "$@" ;;
  dk108plus) exec bash "$S/cloverx-dk-108plus/dk108plus" "$@" ;;
  ultra)     py "$S/xvisor/ultra/ultra.py" "$@" ;;
  check|start|install|status|test|remove|hear) py "$S/xvisor/setup/setup.py" "$c" "$@" ;;
  "")        sed -n '2,10p' "$D/lucky" ;;
  *)         exec "$c" "$@" ;;
esac

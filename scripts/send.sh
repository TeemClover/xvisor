#!/usr/bin/env bash
# ส่งไฟล์ทั้งโฟลเดอร์เข้าแฟ้มของพี่ในไดรฟ์ CloverX (คำสั่ง ฝากไฟล์ / ส่งรีวิว ของคู่หู X-VISOR)
# ใช้: bash xvisor-kit/scripts/send.sh "<ลิงก์ send: จาก LATEST.md>" <รหัสแนะนำ> "<โฟลเดอร์ชุดไฟล์ใน ส่งบริษัท/>"
# ใช้ได้บน Mac และ Windows (Git Bash) ต้องมี curl ไม่ต้องล็อกอิน Google
# ชื่อโฟลเดอร์ชุดไฟล์ = ชื่องานในไดรฟ์ · ส่งซ้ำได้ ไฟล์ที่ขึ้นแล้วระบบข้ามให้
set -u
SEND="${1:-}"; REF="${2:-}"; DIR="${3:-}"
if [ -z "$SEND" ] || [ -z "$REF" ] || [ ! -d "$DIR" ]; then
  echo "ใช้: bash send.sh <ลิงก์ส่ง> <รหัสแนะนำ> <โฟลเดอร์ชุดไฟล์>" >&2; exit 2
fi
JOB="$(basename "$DIR")"

mime_of() {
  case "$(printf '%s' "${1##*.}" | tr 'A-Z' 'a-z')" in
    jpg|jpeg) echo image/jpeg ;; png) echo image/png ;; heic) echo image/heic ;; heif) echo image/heif ;;
    webp) echo image/webp ;; gif) echo image/gif ;; mp4) echo video/mp4 ;; mov) echo video/quicktime ;;
    m4v) echo video/x-m4v ;; webm) echo video/webm ;; mp3) echo audio/mpeg ;; m4a) echo audio/mp4 ;;
    wav) echo audio/wav ;; txt) echo 'text/plain' ;; pdf) echo application/pdf ;; *) echo application/octet-stream ;;
  esac
}

ok=0; skip=0; fail=0
while IFS= read -r -d '' F; do
  NAME="$(basename "$F")"
  case "$NAME" in .*|desktop.ini|Thumbs.db) continue ;; esac
  SIZE="$(wc -c < "$F" | tr -d ' ')"
  MIME="$(mime_of "$NAME")"
  # ขอที่อัปโหลด (POST แบบฟอร์ม, -L ตามไปรับคำตอบ) ได้ลิงก์เป็นข้อความ
  URL="$(curl -sSL --max-time 90 "$SEND" \
    --data-urlencode action=start --data-urlencode "ref=$REF" --data-urlencode "job=$JOB" \
    --data-urlencode "name=$NAME" --data-urlencode "mime=$MIME" --data-urlencode "size=$SIZE" \
    --data-urlencode format=text 2>&1)"
  case "$URL" in
    SKIP) skip=$((skip+1)); echo "ข้าม (ขึ้นแล้ว): $NAME" ;;
    https://*)
      if curl -sS -f --retry 3 --retry-delay 3 -X PUT -H "Content-Type: $MIME" --upload-file "$F" "$URL" -o /dev/null; then
        ok=$((ok+1)); echo "ส่งแล้ว: $NAME"
      else
        fail=$((fail+1)); echo "ส่งไม่สำเร็จ: $NAME" >&2
      fi ;;
    *) fail=$((fail+1)); echo "ส่งไม่สำเร็จ: $NAME · $(printf '%s' "$URL" | head -c 200)" >&2 ;;
  esac
done < <(find "$DIR" -maxdepth 1 -type f -print0 | sort -z)

echo "สรุป: ส่งแล้ว $ok · ข้าม $skip · ไม่สำเร็จ $fail · งาน \"$JOB\""
[ "$fail" -eq 0 ]

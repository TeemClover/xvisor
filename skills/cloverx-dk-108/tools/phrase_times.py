#!/usr/bin/env python3
"""หาเวลาของวลีในคลิป จากไฟล์ถอดเสียงแบบ DK-103 (segments → words ที่เป็นเศษตัวอักษรไทย)

ใช้: python3 tools/phrase_times.py <transcript.json> <วินาทีเริ่มของคลิปในเทป> [--to ความยาวคลิป] [--pieces 5.0-11.6,13.55-28.22] <วลี> [วลี ...]
--pieces = ช่วงเทปที่ตัดมาต่อกัน (แบบ DK-103) เวลาที่ได้เป็นเวลาในคลิปที่ต่อแล้ว (ใช้คู่กับวินาทีเริ่ม 0)
ตัวอย่าง: python3 tools/phrase_times.py a16.json 5.0 รูทีน "6 เดือน" 180
ได้: วลี  เริ่ม–จบ (วินาทีในคลิป) ใช้ใส่ t0 ของตัวหนังสือในแผน
"""
import json
import sys


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(2)
    args = sys.argv[1:]
    until = float('inf')
    if '--to' in args:
        i = args.index('--to'); until = float(args[i + 1]); del args[i:i + 2]
    pieces = None
    if '--pieces' in args:
        i = args.index('--pieces')
        pieces = [tuple(map(float, x.split('-'))) for x in args[i + 1].split(',')]
        del args[i:i + 2]
    data = json.load(open(args[0], encoding='utf-8'))
    offset = float(args[1])
    def cut(t):
        if not pieces:
            return t
        acc = 0.0
        for a, b in pieces:
            if a - 0.15 <= t <= b + 0.15:
                return acc + min(max(t - a, 0), b - a)
            acc += b - a
        return -999.0

    chars = []
    for seg in data.get('segments', []):
        for w in seg.get('words', []):
            text = w.get('word', '')
            for c in text:
                chars.append((c, cut(w['start']) - offset, cut(w['end']) - offset))
        chars.append((' ', cut(seg['end']) - offset, cut(seg['end']) - offset))
    flat = ''.join(c for c, _, _ in chars)
    squeezed = [(i, c) for i, (c, _, _) in enumerate(chars) if c != ' ']
    joined = ''.join(c for _, c in squeezed)
    for phrase in args[2:]:
        key = phrase.replace(' ', '')
        found = False
        start = 0
        while True:
            j = joined.find(key, start)
            if j < 0:
                break
            a, b = squeezed[j][0], squeezed[j + len(key) - 1][0]
            if -0.05 <= chars[a][1] <= until:
                print(f'{phrase}\t{chars[a][1]:.2f}–{chars[b][2]:.2f}')
                found = True
            start = j + 1
        if not found:
            print(f'{phrase}\tไม่เจอ (ลองคำที่ถอดเสียงผิด เช่น ลัพธ์ → ลับ)')
    _ = flat


if __name__ == '__main__':
    main()

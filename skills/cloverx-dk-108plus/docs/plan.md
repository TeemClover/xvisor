# งานที่ไม่ผ่าน DK-103: job.json และแผนวางมือ

## 1. job.json (คลิปคนพูดทั่วไป ระบบเลือกแบบให้เอง)
```json
{
  "video": "clip.mp4", "videoStart": 0, "duration": 18.5,
  "brand": "habix", "cutout": true,
  "title": { "lead": "6 เดือน", "key": "ผม*กินอะไร*บ้าง", "sub": "เจ้าของแบรนด์เล่าเอง" },
  "nameTag": { "name": "คุณทอม", "role": "เจ้าของแบรนด์ HabiX", "t0": 5.5, "dur": 2.6 },
  "nameTags": [ { "name": "คุณทอม", "role": "เจ้าของแบรนด์ HabiX", "t0": 5.5 }, { "name": "พี่อุ๋ม", "role": "ผู้ร่วมกิจกรรม", "t0": 15.2 } ],
  "cuts": [6.6, 12.1],
  "lines": [
    { "text": "หลังจากที่ผมทาน *RoutineX*", "t0": 0.06, "t1": 1.48 },
    { "text": "มาประมาณ *6 เดือน*แล้ว", "t0": 1.48, "t1": 3.94, "big": true }
  ],
  "force": [ { "t": 9.8, "word": "โปรตีน", "look": "hero-behind", "t1": 11.5 } ],
  "images": [ { "t": 9.85, "product": "protein" } ],
  "settings": { "mood": "premium" }
}
```
- `lines` = ซับ 1 บรรทัดต่อ 1 วรรคพูด เวลาเป็นวินาทีในคลิป `*คำ*` = คำสำคัญ (ขึ้นสีเน้น และเป็นตัวเลือกคำใหญ่) ถ้ามีเวลารายคำให้ใส่ `words: [{w, t, k}]` แทน `text`
- `big: true` = บรรทัดที่ควรมีคำใหญ่แน่ ๆ · `cuts` = เวลาที่ภาพตัดชน (ใส่ลูกเล่นคัทให้)
- `force` = บังคับคำใหญ่ที่เวลานั้น (เลือก `look` จาก `docs/library.md` ได้) · `images` = บังคับภาพสินค้า (`product` = id ใน `library/keywords.json` หรือ `src` = ไฟล์ข้าง job)
- ระบบหาเองอยู่แล้ว: ตัวเลข + หน่วย → นับขึ้น · ชื่อสินค้า → ภาพสินค้า · "ไม่มี" → ขีดฆ่า/แถบ · คำถาม → ? ยักษ์ · คำเน้นในพจนานุกรม → คำใหญ่
- หาเวลาคำ: `python3 tools/phrase_times.py <transcript.json> <วินาทีเริ่มในเทป> --to <ความยาว> "วรรค 1" "วรรค 2"` (คลิปตัดจากหลายช่วงใช้ `--pieces a-b,c-d`) หรือใช้ `rv transcript` ของ DK-103

## 2. แผนวางมือ (มี `items` = ไม่ใช้ระบบเลือกแบบ)
ใช้เมื่ออยากคุมทุกชิ้นเอง หรือทำ motion ล้วนแบบ One Dot ตัวอย่าง `samples/tom-editorial.json` `samples/lucky-dot.json` `samples/tom-s01.json`

```json
{
  "width": 1080, "height": 1920, "fps": 30, "duration": 8.5,
  "video": "clip.mp4", "videoStart": 0, "cutout": true,
  "grain": 0, "vignette": 0.2, "scrim": { "bottom": 0.6, "top": 0.35 },
  "colors": { "ink": "#ffffff", "accent": "#ff3b30", "accent2": "#ffd166", "dot": "#ff2d87" },
  "cuts": [ { "t": 3.2, "fx": "whip", "dir": 1 } ], "punchIn": true, "cutStrength": 1,
  "bg": [ { "t": 0, "color": "#a8124b" }, { "t": 2.8, "color": "#f6f4f1", "wipe": "circle", "x": 0.8, "y": 0.4 } ],
  "sfx": [ ["pro_pop_in_round", 1.1, -21] ],
  "items": [ { "type": "text", "text": "คำ", "x": 0.5, "y": 0.2, "t0": 1.1, "t1": 2.7 } ]
}
```
ตำแหน่ง `x` `y` เป็นสัดส่วนของจอ (0–1) เวลาเป็นวินาที ทุกชิ้นมี `t0` `t1` `layer` (`behind` = หลังตัวคน) `opacity`

| type | ช่องหลัก |
|---|---|
| `text` | `text` `size` `fitW` (ย่อให้กว้างไม่เกิน) `weight` `color` `anchor` (left/center/right) `font` (`serif` = Trirong) `anim` (pop bump drop zoom rise slide blur flip fade mask words letters type) `out` (fade up down blur cut) `rotate` `stroke` `box` (`{color}` / `{glass:true}`) `fill: "gradient"` `glow` `bob` `swing` `drift` `cursor` |
| `count` | `from` `to` `countDur` `prefix` `suffix` + ช่องของ text |
| `caption` | `style` (premium karaoke pop box highlight word glass minimal) `lines: [{text|words, t0, t1}]` `y` `size` `maxChars` |
| `title` | `lead` `key` `sub` `size` |
| `nametag` | `name` `role` `look` (line glass chip) |

**คลิปหลายคน** ใส่ `nameTags` (ทุกคนตามเวลาที่เริ่มพูด) แทน `nameTag` คนเดียว: ทุกคนได้ป้ายแบบเดียวกัน ป้ายละ `dur` วิ (ค่าเริ่ม 2.6) และป้ายหนึ่งหายก่อนป้ายถัดไปขึ้น จากงาน DK-103 ระบบเอาทุกคนที่ตั้ง `tag=True` ไว้ใน edl.py มาให้เอง (ชื่อ อายุ อาชีพ จาก `PEOPLE`) ชื่อผิดแก้ที่ DK-103 ไม่ใช่ที่ DK-108 Plus
| `image` | `src` `w` (กล่องจัตุรัส) `rotate` `anim` `glow` `card` `label` `bob` `swing` |
| `shape` | `kind` (arc burst brackets halo) `r` `w` `h` `value` `fillDur` |
| `ring` | `text` `x` `y` (จุดกลาง) `r` `size` `spin` |
| `bar` | `x` `y` (มุมซ้ายบน) `w` `h` `from` |
| `note` | `text` `width` `size` |
| `dot` | `keys: [{t, x, y, r, ease, color}]` |
| `grid` | `cols` `rows` `w` `h` `r` `highlight` `stagger` |
| `halftone` | `image` `cutout` `w` `h` `cell` `contrast` `revealDur` |

คัทชน `fx`: punch whip flash shake zoom glitch blur spin dip mono none

## One Dot (motion ล้วน)
- ไม่มี `video` ใช้ `bg` เป็นสีพื้นตามเวลา ฉากละ 2–3 วิ รวม 8–15 วิ เปลี่ยนฉากด้วย `wipe: "circle"` ขยายจากตำแหน่งจุด
- จุด (`dot`) ตัวเดียวเดินเรื่องทั้งคลิป · คำหลักใช้ `anim: "letters"` · ตัวเลขใช้ `grid` + `count` · ปิดด้วย `halftone` ภาพคน + ประโยคชวนทำต่อ

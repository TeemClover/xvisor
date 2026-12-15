# ค่าตั้ง DK-108 Plus

ลำดับ: ค่าเริ่ม (library/settings.default.json) ← ค่าของโทนที่เลือก ← ค่าที่คนตั้ง (บรรทัด `dk108plus {...}` จากหน้าเว็บ, `--settings`, `--set`, หรือ `settings` ใน job.json)

ส่งเฉพาะค่าที่ต่างจากค่าเริ่ม หน้าเว็บ www.myclover.com/xvisor/108plus ทำบรรทัดนี้ให้

```
/cloverx-dk-09
งาน: <โฟลเดอร์งาน> ตอน <ตอน> (ต่อจาก DK-103)
dk108plus {"mood":"premium","density":0.9,"allow":["title-behind"],"block":["cap-karaoke"]}
```
รันเป็น `./dk108plus make <โปรเจกต์> S01 --settings 'dk108plus {...}'` (ส่งทั้งบรรทัด)

## ค่าเริ่ม
```json
{
 "mood": "auto",
 "density": 0.6,
 "variety": 0.6,
 "seed": null,
 "safe": {
  "bottom": 0.78
 },
 "variants": 1,
 "title": {
  "on": true,
  "secs": 3,
  "card": false
 },
 "captions": {
  "on": true,
  "style": "auto",
  "size": 50,
  "y": 0.755,
  "maxChars": 18,
  "yield": false
 },
 "hero": {
  "on": true,
  "behind": true,
  "kicker": true,
  "topics": false
 },
 "lines": "auto",
 "numbers": true,
 "products": true,
 "accents": true,
 "nameTag": true,
 "cuts": {
  "on": true,
  "fx": "auto",
  "punchIn": "auto",
  "strength": 1
 },
 "fx": {
  "on": true,
  "max": 1,
  "gap": 8
 },
 "background": "off",
 "sfx": {
  "on": true,
  "volume": 0
 },
 "brand": "auto",
 "palette": null,
 "finish": {
  "grain": 0,
  "vignette": 0,
  "scrim": false
 },
 "allow": [],
 "block": [],
 "quality": "final",
 "grade": {
  "light": 0,
  "contrast": 0,
  "saturation": 0,
  "warmth": 0,
  "gamma": 0,
  "sharp": 0
 },
 "roles": null,
 "once": [],
 "lookWhen": {},
 "ending": {
  "logo": false,
  "secs": 0.8,
  "src": "cloverx-logo.svg"
 }
}
```

## ความหมาย
| ค่า | ใช้ทำอะไร |
|---|---|
| `mood` | auto | premium | punchy | calm | fun | news | minimal | interview — โทนรวมของคลิป (auto = สุ่มโทนที่เข้ากับแบรนด์) · interview = สัมภาษณ์ (เลือกเองเท่านั้น ไม่อยู่ในสุ่ม) |
| `density` | 0–1 ความถี่ของคำใหญ่ (0.3 = เฉพาะจุดสำคัญ, 0.9 = แทบทุกประโยค) |
| `variety` | 0–1 ความกล้าในการสุ่ม (0 = ใช้แต่แบบที่ปลอดภัยตามโทน, 1 = ทุกแบบในคลังมีสิทธิ์) |
| `seed` | ตัวเลข = ได้งานเดิมซ้ำทุกครั้ง, null = สุ่มใหม่ทุกครั้ง |
| `variants` | จำนวนเวอร์ชันที่เรนเดอร์ต่อหนึ่งตอน (1–3) แต่ละเวอร์ชันคนละ seed |
| `title.on / title.secs` | หัวเรื่องขึ้นต้นคลิปกี่วินาที |
| `captions.on / style / size / y / maxChars` | ซับตามเสียงพูด style = auto หรือ id ซับในคลัง (cap-premium …) |
| `hero.on / behind / kicker` | คำใหญ่, ยอมให้วางหลังตัวคน, มีคำเกริ่นเหนือคำใหญ่ |
| `background` | `off` / `check` / `on` แบบที่เล่นกับพื้นหลังหรือวางชั้นหลังตัวคน (ป้าย `bg` ในคลัง 36 แบบ) ค่าเริ่ม `off` = ระบบไม่เลือกเอง · `check` = วัดทุกช็อตก่อน ใช้เฉพาะช็อตที่ผ่าน · `on` = ทุกช็อต · ดู `docs/background.md` |
| `lines` | auto | on | off — คำรองข้างตัวคน (auto = ใช้เมื่อปิดซับ) |
| `numbers / products / accents / nameTag` | เปิดปิดตัวเลขนับขึ้น ภาพสินค้า ของประดับ ป้ายชื่อ |
| `cuts.on / fx / punchIn / strength` | ลูกเล่นตอนเปลี่ยนช็อต fx = auto หรือรายการ id (cut-whip …), punchIn = auto|true|false, strength 0.5–1.5 |
| `sfx.on / volume` | เสียงประกอบตอนคำใหญ่ ตัวเลข สินค้า (volume = dB บวกลบจากค่ากลาง) |
| `brand` | auto | habix | routinex | xircle | cloverx | lucky — สีและภาพสินค้า |
| `palette` | ["#hex", "#hex"] บังคับสีเน้นเอง |
| `finish.grain / vignette / scrim` | เกรน (ค่าเริ่ม 0 ห้ามเกิน 0.05) ขอบมืด (ค่าเริ่ม 0) เงาไล่ดำบนล่าง (ค่าเริ่มปิด ตั้งแต่ 14 ธ.ค. 2569: ทีมไม่เอา เงาลงในที่ที่ไม่ควรมี) |
| `fx.on / max / gap` | ฉากพิเศษทั้งเฟรมจากชุด CloverX FX 46  (ต้องติดตั้งชุดนั้นก่อน) ใส่กี่จุดต่อคลิป ห่างกันอย่างน้อยกี่วิ · ช้ากว่าแบบอื่น ราว 1–2 นาทีต่อจุด · `fx.matte` fast/best · `fx.force` ฉากที่เลือกเอง (docs/fx46.md) |
| `allow / block` | id ในคลังที่บังคับใช้เท่านั้น / ห้ามใช้ |
| `quality` | preview (540p เร็ว 4 เท่า ไว้ดูก่อน) | final (1080p) |
| `title.card` | true = หัวเรื่องเป็นการ์ดคำถาม 3 บรรทัดกลางจอ ภาพข้างหลังเบลอเรืองแสงจนหัวเรื่องหาย (โทนสัมภาษณ์เปิดให้) |
| `captions.yield / keyFont` | yield = true: ซับเล็กหายช่วงที่คำใหญ่อยู่บนจอ ไม่ขึ้นซ้อนกัน · keyFont = same: คำเด่นในซับใช้ฟอนต์เดียวกับซับ (ไม่ใช้ตัวมีหัว) |
| `hero.topics` | true = คำที่ผู้พูดพูดซ้ำหลายประโยค (คำแก่นของเรื่อง เช่น ความสำเร็จ ผู้นำ) ได้เป็นคำใหญ่ด้วย ไม่ต้องรอเครื่องหมายจาก DK-103 (โทนสัมภาษณ์เปิดให้) |
| `roles` | {key, box, ask, neg} สีตามหน้าที่ของคำ: key = คำแก่น, box = กล่อง/ป้าย, ask = คำถาม, neg = คำลบและเส้นขีดฆ่า · null = ใช้สีแบรนด์ตามเดิม |
| `once` | รายการ id ที่ใช้ได้ครั้งเดียวต่อคลิป (ท่าเด็ด เช่น hero-strike cut-mono) |
| `lookWhen` | {id: [สถานการณ์]} แบบนั้นขึ้นได้เฉพาะคำที่เข้าสถานการณ์ เช่น {"hero-neon": ["negative"]} = นีออนเฉพาะคำลบ |
| `ending.logo / secs / src` | การ์ดขาวโลโก้ตอนจบ ขึ้นหลังคำสุดท้าย ยาวสุด secs วินาที (ไม่มีที่ว่างหลังคำสุดท้ายพอ = ไม่ใส่ และบอกใน log) · src = ไฟล์ใน assets/logos |

## โทน (mood)
| id | ชื่อ | เป็นยังไง | ปรับค่าให้ |
|---|---|---|---|
| `auto` | 🎲 อัตโนมัติ | สุ่มโทนที่เข้ากับแบรนด์และเนื้อหา | - |
| `premium` | 💎 หรู | นิ่ง เรียบ โผล่จากเส้น คัทนุ่ม (ตัวมีหัวเฉพาะคำอังกฤษ) | `{"density":0.5,"cuts":{"strength":0.7}}` |
| `punchy` | ⚡ มันส์ | คำใหญ่ถี่ เด้ง ซูมกระแทก ปัดกล้อง | `{"density":0.8,"cuts":{"strength":1.2}}` |
| `calm` | 🌿 สบาย | ช้า อ่านง่าย คำใหญ่น้อย | `{"density":0.35,"cuts":{"strength":0.6}}` |
| `fun` | 🎉 สนุก | สีสด สติกเกอร์ ประกาย คาราโอเกะ | `{"density":0.75}` |
| `news` | 📰 ข่าว | กล่อง แถบ ตัวเลขชัด แบบรายการข่าว | `{"density":0.6}` |
| `minimal` | ◻️ มินิมอล | น้อยแต่คม ขาวล้วน จุดสีเดียว | `{"density":0.4,"cuts":{"strength":0.6},"accents":true}` |
| `interview` | 🎙️ สัมภาษณ์ | คำแก่นตัวใหญ่ สีตามหน้าที่ ซับหลบคำใหญ่ ท่าเด็ดครั้งเดียว การ์ดคำถามเปิด โลโก้จบ (เลือกเองเท่านั้น ไม่อยู่ในสุ่ม · ต้นแบบ: คลิปพี่ทอม ผู้นำที่สร้างผู้นำ `~/Claude/refs/event-ref-1214`) | `{"density":0.5,"variety":0.45,"title":{"secs":3.2,"card":true},"captions":{"yield":true,"keyFont":"same"},"hero":{"kicker":true,"topics":true},"roles":{"key":"#b8e35a","box":"#2f9e46","ask":"#ffd23f","neg":"#ff3b30"},"once":["hero-strike","hero-neon","hero-giant","hero-letters","cut-mono","cut-glitch"],"lookWhen":{"hero-neon":["negative"],"hero-question":["question"]},"block":["hero-serif","title-stack","line-quote","hero-sticker","hero-gradient"],"ending":{"logo":true},"cuts":{"strength":0.9,"punchIn":true,"fx":["cut-none","cut-punch","cut-zoom","cut-flash","cut-whip","cut-blur","cut-mono"]}}` |

โทนเพิ่มน้ำหนักให้แบบในคลังที่มีแท็กตรงกัน (tagBoost) `variety` สูง = โทนมีผลน้อยลง แบบอื่นมีสิทธิ์มากขึ้น

## สีตามแบรนด์
- `habix` HabiX: #43b649 · #43b649 + #ffd166 · #9be15d + #43b649
- `routinex` RoutineX: #43b649 · #ff8a3d + #43b649 · #43b649 + #ff8a3d
- `xircle` Xircle: #4388fd · #7cc4ff + #4388fd · #4388fd + #ffffff
- `cloverx` CloverX: #4388fd · #3fd37a + #4388fd
- `lucky` LUCKY: #3fd37a · #ffd166 + #3fd37a · #3fd37a + #ffd166
- `john` แดง John: #ff3b30

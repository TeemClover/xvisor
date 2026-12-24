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
  "bottom": 0.78,
  "top": null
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
  "size": 54,
  "y": 0.755,
  "maxChars": 18,
  "yield": true,
  "reflow": false
 },
 "hero": {
  "on": true,
  "behind": true,
  "kicker": true,
  "topics": false,
  "hold": null,
  "holdMax": 9,
  "countWords": false,
  "kickerTitle": false,
  "fill": false
 },
 "headlines": [],
 "chapters": [],
 "labels": [],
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
  "src": "cloverx-logo.svg",
  "loop": false,
  "loopSecs": 0.5
 },
 "pick": {},
 "behind": [],
 "warning": false,
 "gradient": null,
 "type": {
  "scale": 1.15,
  "medium": true
 }
}
```

## ความหมาย
| ค่า | ใช้ทำอะไร |
|---|---|
| `mood` | auto | premium | punchy | calm | fun | news | minimal | interview | duo — โทนรวมของคลิป (auto = สุ่มโทนที่เข้ากับแบรนด์) · interview = สัมภาษณ์ · duo = หัวคู่ (สองโทนนี้เลือกเองเท่านั้น ไม่อยู่ในสุ่ม) |
| `density` | 0–1 ความถี่ของคำใหญ่ (0.3 = เฉพาะจุดสำคัญ, 0.9 = แทบทุกประโยค) |
| `variety` | 0–1 ความกล้าในการสุ่ม (0 = ใช้แต่แบบที่ปลอดภัยตามโทน, 1 = ทุกแบบในคลังมีสิทธิ์) |
| `seed` | ตัวเลข = ได้งานเดิมซ้ำทุกครั้ง, null = สุ่มใหม่ทุกครั้ง |
| `variants` | จำนวนเวอร์ชันที่เรนเดอร์ต่อหนึ่งตอน (1–3) แต่ละเวอร์ชันคนละ seed |
| `title.on / title.secs` | หัวเรื่องขึ้นต้นคลิปกี่วินาที |
| `captions.on / style / size / y / maxChars` | ซับตามเสียงพูด style = auto หรือ id ซับในคลัง (cap-premium …) · y ต่ำกว่า 0.5 = ซับอยู่เหนือหัว ในแถบเดียวกับหัวคู่ (ดู docs/direct.md) |
| `hero.on / behind / kicker` | คำใหญ่, ยอมให้วางหลังตัวคน, มีคำเกริ่นเหนือคำใหญ่ |
| `background` | `off` / `check` / `on` แบบที่เล่นกับพื้นหลังหรือวางชั้นหลังตัวคน (ป้าย `bg` ในคลัง 36 แบบ) ค่าเริ่ม `off` = ระบบไม่เลือกเอง · `check` = วัดทุกช็อตก่อน ใช้เฉพาะช็อตที่ผ่าน · `on` = ทุกช็อต · ดู `docs/background.md` |
| `lines` | auto | on | off — คำรองข้างตัวคน (auto = ใช้เมื่อปิดซับ) |
| `numbers / products / accents / nameTag` | เปิดปิดตัวเลขนับขึ้น ภาพสินค้า ของประดับ ป้ายชื่อ |
| `cuts.on / fx / punchIn / strength` | ลูกเล่นตอนเปลี่ยนช็อต fx = auto หรือรายการ id (cut-whip …), punchIn = auto|true|false, strength 0.5–1.5 |
| `cuts.at` | all = ลูกเล่นทุกคัท · parts = เฉพาะคัทที่ขึ้นหัวคู่หรือช่วงใหม่ คัทอื่นตัดตรง · chapters = เฉพาะตอนเริ่มช่วงใหม่ · null = ระบบเลือก (คลิปที่มีหัวคู่เขียนเองในใบกำกับ = parts · ไม่มี = all) แฟลชขาวทุก 3 วิ คนดูล้าและไม่รู้ว่าตรงไหนขึ้นเรื่องใหม่ |
| `sfx.on / volume` | เสียงประกอบตอนคำใหญ่ ตัวเลข สินค้า (volume = dB บวกลบจากค่ากลาง) |
| `brand` | auto | habix | routinex | xircle | cloverx | lucky — สีและภาพสินค้า |
| `palette` | ["#hex", "#hex"] บังคับสีเน้นเอง หรือชื่อชุดสี: gold (ทอง) · silver (เงิน) |
| `finish.grain / vignette / scrim` | เกรน (ค่าเริ่ม 0 ห้ามเกิน 0.05) ขอบมืด (ค่าเริ่ม 0) เงาไล่ดำบนล่าง (ค่าเริ่มปิด ตั้งแต่ 14 ธ.ค. 2569: ทีมไม่เอา เงาลงในที่ที่ไม่ควรมี) |
| `fx.on / max / gap` | ฉากพิเศษทั้งเฟรมจากชุด CloverX FX 46  (ต้องติดตั้งชุดนั้นก่อน) ใส่กี่จุดต่อคลิป ห่างกันอย่างน้อยกี่วิ · ช้ากว่าแบบอื่น ราว 1–2 นาทีต่อจุด · `fx.matte` fast/best · `fx.force` ฉากที่เลือกเอง (docs/fx46.md) |
| `allow / block` | id ในคลังที่บังคับใช้เท่านั้น / ห้ามใช้ |
| `quality` | preview (540p เร็ว 4 เท่า ไว้ดูก่อน) | final (1080p) |
| `title.card` | true = หัวเรื่องเป็นการ์ดคำถาม 3 บรรทัดกลางจอ ภาพข้างหลังเบลอเรืองแสงจนหัวเรื่องหาย (โทนสัมภาษณ์เปิดให้) |
| `captions.yield / keyFont` | yield = true: ซับเล็กหายช่วงที่คำใหญ่อยู่บนจอ ไม่ขึ้นซ้อนกัน · keyFont = same: คำเด่นในซับใช้ฟอนต์เดียวกับซับ (ไม่ใช้ตัวมีหัว) |
| `type.scale / medium` | scale = ตัวหนังสือทุกชิ้น (หัวเรื่อง คำใหญ่ ซับ ป้ายชื่อ ตัวเลข) × ค่านี้ ค่าเริ่ม 1.15 · medium = true: ไม่ใช้ตัวอ้วน · ฟอนต์บริษัทเป็น Medium ทุกตัว · Kanit ใช้ Medium 500 เป็นหลัก (ซับ ข้อความ) คำเด่น ป้ายชื่อ และป้ายกำกับ 600 คำใหญ่กับตัวเลข 700 ไม่มี 800/900 (ทีม 24 ธ.ค. 2569) · ค่าเริ่มของ yield เป็น true: คำใหญ่ขึ้นแล้วซับไม่ขึ้นซ้ำ (ทีม 18 ธ.ค. 2569) |
| `type.lift` | true = ตัวหนังสือที่ลอยอยู่บนภาพสว่าง (ซองขาว ผนังขาว ช็อตสินค้า) ได้เงาชิดตัวอักษรเข้มขึ้นเองเท่าที่จำเป็น วัดจากภาพจริงใต้ตัวหนังสือทุกเฟรม บนภาพมืดไม่เพิ่มอะไร ไม่มีแถบมืดทับภาพ · false = เงาเดิมทุกที่ |
| `type.ink` | auto = ตัวหนังสือที่อยู่บนภาพแทรกเต็มจอพื้นสว่างเรียบ เป็นสีเข้มของแบรนด์แทนสีขาว (HabiX RoutineX กรม + เขียวเข้ม · Xircle CloverX น้ำเงินเข้ม) วัดจากภาพแทรกจริงทั้งช่วง ซับของภาพเดียวกันได้สีเดียวกันทุกบรรทัด · light = ขาวทุกที่ |
| `safe.top` | ขอบบนที่ปลอดภัย (สัดส่วนความสูงจอ) แถบบนของ TikTok กับ IG ทับตัวหนังสือที่อยู่สูงกว่านี้ · null = หัวคู่ที่คนเขียนเองเริ่มที่ 0.1 (192px) ส่วนคำใหญ่ที่ระบบเลือกอยู่ที่เดิม · จะยิงแอด ใช้ 0.15 |
| `labels` | คำชี้ข้างของในภาพ [{t, t1, text, n, x, y}] ปกติเขียนในใบกำกับคลิป (docs/direct.md) |
| `headlines / chapters` | หัวคู่และช่วงของคลิปที่คนเขียนเอง [{t, t1, big, small}] · [{t, n, of, name}] ปกติเขียนในใบกำกับ dk09/<ตอน>.json (docs/direct.md) ซึ่งบอกเวลาด้วยคำที่พูดได้ · ใส่แล้วระบบไม่เลือกคำใหญ่เอง |
| `chapter.tag` | true = คลิปที่แบ่งช่วงมีเลข (`chapters`) มีป้ายเล็กมุมซ้ายบนบอกว่าอยู่ชิ้นไหน "2/3 Core Duo" · false = ไม่ขึ้น |
| `hero.fill` | true = มีหัวคู่ที่คนเขียนแล้ว ยังให้ระบบเติมคำใหญ่ในช่วงว่าง (ค่าเริ่ม false) |
| `warning` | คำเตือนบนฉลากอาหารเสริม ขึ้นในตัวคลิป 5 วิ ตัวสูงพอตามประกาศ อย. 2569 (true หรือ {t, secs, y}) ใช้เมื่อคลิปจบแบบวนไม่มีการ์ดท้าย · วางบนภาพสินค้าที่ไม่มีหน้าคน |
| `hero.topics` | true = คำที่ผู้พูดพูดซ้ำหลายประโยค (คำแก่นของเรื่อง เช่น ความสำเร็จ ผู้นำ) ได้เป็นคำใหญ่ด้วย ไม่ต้องรอเครื่องหมายจาก DK-103 (โทนสัมภาษณ์เปิดให้) |
| `roles` | {key, box, ask, neg} สีตามหน้าที่ของคำ: key = คำแก่น, box = กล่อง/ป้าย, ask = คำถาม, neg = คำลบและเส้นขีดฆ่า · null = ใช้สีแบรนด์ตามเดิม |
| `once` | รายการ id ที่ใช้ได้ครั้งเดียวต่อคลิป (ท่าเด็ด เช่น hero-strike cut-mono) |
| `lookWhen` | {id: [สถานการณ์]} แบบนั้นขึ้นได้เฉพาะคำที่เข้าสถานการณ์ เช่น {"hero-neon": ["negative"]} = นีออนเฉพาะคำลบ |
| `ending.logo / secs / src` | การ์ดขาวโลโก้ตอนจบ ขึ้นหลังคำสุดท้าย ยาวสุด secs วินาที (ไม่มีที่ว่างหลังคำสุดท้ายพอ = ไม่ใส่ และบอกใน log) · src = ไฟล์ใน assets/logos |
| `ending.loop / loopSecs` | loop = true: ตอนจบวนกลับ: ช่วงท้าย loopSecs วินาที (ค่าเริ่ม 0.5) ภาพละลายกลับเป็นเฟรมแรกของคลิป หัวเรื่องกลับมาก่อนจบ และตอนเริ่มหัวเรื่องอยู่บนจอตั้งแต่เฟรมแรก คลิปจึงเล่นซ้ำต่อกันได้โดยไม่เห็นรอยต่อ (ไม่ใช้คู่กับการ์ดโลโก้ · หัวเรื่องแบบการ์ดคำถามไม่กลับมา) · loopSecs 0 = ไม่ละลาย ตัดกลับช็อตแรกตรง ๆ ใช้เมื่อช็อตสุดท้ายกับช็อตแรกเป็นคนเดียวกันในกรอบเดียวกัน (ละลายแล้วเห็นหน้าซ้อนสองหน้า) |
| `hero.hold / holdMax / countWords` | hold = shot: คำใหญ่แบบหัวคู่ค้างจนจบช็อต หรือจนคำใหญ่ถัดไปมา ไม่เกิน holdMax วินาที (ค่าเริ่ม 9) · countWords = true: ตัวเลขขึ้นเป็นคำใหญ่ ("70 คลิป") แทนตัวเลขนับขึ้น ใช้คู่กับ numbers = false (โทนหัวคู่เปิดให้) |
| `hero.kickerTitle` | true = คำใหญ่ที่ไม่มีคำนำในประโยคของมันเอง ใช้หัวเรื่องของคลิปเป็นบรรทัดเล็กแทน (เหมือนชื่อรายการที่อยู่เหนือทุกช่วง) โทนหัวคู่เปิดให้ |
| `pick` | {หมวด: [id]} โทนที่เป็นหน้าตาเดียวกำหนดแบบที่ใช้ต่อหมวดเอง (title hero nametag product) ต่างจาก allow ตรงที่ระบบเช็คพื้นหลังยังทำงานกับแบบพวกนี้ |
| `behind` | [{file, t, dur, as, ss, rate}] ภาพหรือคลิปที่แทรกเข้ามา: file = ที่อยู่จากโฟลเดอร์โปรเจกต์ · t = วินาทีในคลิปที่เริ่ม · dur = กี่วินาที (ค่าเริ่ม 3.5) · as = full (ขึ้นหลังตัวคน แทนพื้นหลังทั้งจอ ค่าเริ่ม) | card (การ์ดลอยหลังหัว) | cover (เต็มจอทับคนพูด แบบ insert ปกติ ถ้าสั่งให้เริ่มหรือจบชิดคัต จะต่อคัตนั้นพอดีไม่มีละลาย) · fade = วินาทีที่ละลายเข้าออก (0 = ตัดตรง ค่าเริ่ม 0.25) · span = true ให้ภาพเต็มจอยาวข้ามคัตของคนพูดได้ · zoom fx fy to ease push = กล้องในภาพแทรก (docs/direct.md) · ss = เริ่มจากวินาทีไหนของไฟล์ · rate = ความเร็วของ insert (คลิปที่เร่ง 1.2 ใส่ 1.2 ให้มุมกล้องที่ซิงก์กันยังตรงปาก) · บรรทัดคำสั่ง: --behind 'ไฟล์@12.5+4' · 'ไฟล์@12.5+4:card' · --insert 'ไฟล์#30@12.5+4' (cover) · แบบหลังตัวคนต้องอยู่ในช็อตเดียวที่มีคนพูด และช็อตควรนิ่ง (./dk108plus bg บอกให้) |
| `captions.reflow` | true = จัดบรรทัดซับใหม่ตามวลี ไม่ตัดกลางคำหรือกลางความ (ชื่ออังกฤษ ตัวเลขกับหน่วย คำเด่น อยู่ด้วยกัน · ไม่ขึ้นบรรทัดด้วย ที่สุด ครับ ไหน อยู่ · ไม่จบบรรทัดด้วย ที่ ของ ใน การ ความ) คำและเวลาไม่เปลี่ยน เปลี่ยนแค่จุดขึ้นบรรทัด · maxChars = ตัวอักษรมากสุดต่อบรรทัด (โทนหัวคู่เปิดให้) |
| `gradient` | brand = สีเน้นเป็นไล่สีของแบรนด์ (อ่อน → เข้ม) แทนการสุ่มชุดสีของแบรนด์ (โทนหัวคู่เปิดให้) · null = ตามเดิม |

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
| `interview` | 🎙️ สัมภาษณ์ | คำแก่นตัวใหญ่ สีตามหน้าที่ ซับหลบคำใหญ่ ท่าเด็ดครั้งเดียว การ์ดคำถามเปิด โลโก้จบ (เลือกเองเท่านั้น ไม่อยู่ในสุ่ม · ต้นแบบ: คลิปคนพูด A ผู้นำที่สร้างผู้นำ `~/Claude/refs/event-ref-1214`) | `{"density":0.5,"variety":0.45,"title":{"secs":3.2,"card":true},"captions":{"yield":true,"keyFont":"same"},"hero":{"kicker":true,"topics":true},"roles":{"key":"#b8e35a","box":"#2f9e46","ask":"#ffd23f","neg":"#ff3b30"},"once":["hero-strike","hero-neon","hero-giant","hero-letters","cut-mono","cut-glitch"],"lookWhen":{"hero-neon":["negative"],"hero-question":["question"]},"block":["hero-serif","title-stack","line-quote","hero-sticker","hero-gradient"],"ending":{"logo":true},"cuts":{"strength":0.9,"punchIn":true,"fx":["cut-none","cut-punch","cut-zoom","cut-flash","cut-whip","cut-blur","cut-mono"]}}` |
| `duo` | ✨ หัวคู่ | หัวคู่บนสุด คำเอียงไล่สีแบรนด์ค้างทั้งช่วง ซับขาวตัดบรรทัดตามวลี คำเด่นเอียงไล่สี ป้ายชื่อกระจกดำ ตัดนุ่ม ทุกอย่างออกจากเบลอ ไม่มีอะไรเด้ง (สีทอง: palette gold · เปิดเช็คพื้นหลัง = หัวคู่ไปอยู่หลังหัวคนได้ · ใส่ insert หลังคนได้) (เลือกเองเท่านั้น ไม่อยู่ในสุ่ม · ต้นแบบ: คลิปรีวิวผู้เรียนของครูนิดหน่อย `~/Claude/refs/ai-edit-reel-1216`) | `{"density":0.55,"variety":0.3,"title":{"secs":3.2},"captions":{"style":"luxe","size":60,"maxChars":20,"keyFont":"same","reflow":true},"hero":{"kicker":true,"hold":"shot","holdMax":9,"countWords":true,"topics":true,"kickerTitle":true},"numbers":false,"accents":false,"pick":{"title":["title-duo"],"hero":["hero-duo","hero-duo-behind"],"nametag":["tag-dark"],"product":["prod-float","prod-row"]},"cuts":{"strength":1,"punchIn":false,"fx":["cut-mist"]},"fx":{"on":false},"gradient":"brand"}` |

โทนเพิ่มน้ำหนักให้แบบในคลังที่มีแท็กตรงกัน (tagBoost) `variety` สูง = โทนมีผลน้อยลง แบบอื่นมีสิทธิ์มากขึ้น

## สีตามแบรนด์
- `habix` HabiX: #43b649 · #43b649 + #ffd166 · #9be15d + #43b649
- `routinex` RoutineX: #43b649 · #ff8a3d + #43b649 · #43b649 + #ff8a3d
- `xircle` Xircle: #4388fd · #7cc4ff + #4388fd · #4388fd + #ffffff
- `cloverx` CloverX: #4388fd · #3fd37a + #4388fd
- `lucky` LUCKY: #3fd37a · #ffd166 + #3fd37a · #3fd37a + #ffd166
- `john` แดง John: #ff3b30

## คู่สีไล่ของแบรนด์ (โทนหัวคู่) และชุดสีที่เรียกชื่อได้
- `habix` HabiX: #c4f27e → #43b649
- `routinex` RoutineX: #c4f27e → #43b649
- `xircle` Xircle: #a9d8ff → #4388fd
- `cloverx` CloverX: #a9d8ff → #4388fd
- `lucky` LUCKY: #ffe08a → #3fd37a
- `john` แดง John: #ff9d8f → #ff3b30
- `palette=gold`: #f5dfae → #b98548
- `palette=silver`: #ffffff → #b9c2cc

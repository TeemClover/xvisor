// Draws the text layer (headline, subtitles, name tags, product cards, end card) for one clip.
// usage (through rv): node render.mjs <project>/build/<CLIP> [t1,t2,...]   times -> PNG stills, no times -> overlay.mov
import { chromium } from 'playwright';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const dir = path.resolve(process.argv[2]);
const kit = path.dirname(fileURLToPath(import.meta.url));
const proj = path.resolve(process.env.RV_PROJECT || path.join(dir, '..', '..'));
const TL = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
const FPS = 30, N = Math.round(TL.total * FPS);
// pictures named in the timeline: the project's assets/ wins over the kit's
const names = new Set(['habix-white.png', 'habix-mark.png', TL.klogo, TL.end?.logo, TL.end?.img, TL.end?.bg, 'habix-dark.png', ...(TL.cards || []).map(c => c.img)].filter(Boolean));
const ASSET = {};
for (const n of names) {
  const hit = [path.join(proj, 'assets', n), path.join(kit, 'assets', n)].find(p => fs.existsSync(p));
  if (!hit) { console.error('ไม่พบภาพ ' + n + ' ใน assets/ ของโปรเจ็กต์หรือของ kit'); process.exit(1); }
  ASSET[n] = pathToFileURL(hit).href;
}
if (TL.end?.xv) { const lj = path.join(dir, 'last.jpg'); if (fs.existsSync(lj)) ASSET['last.jpg'] = pathToFileURL(lj).href; }   // DK-103 polaroid ending
for (const a of TL.apps || []) ASSET[a.img] = pathToFileURL(path.isAbsolute(a.img) ? a.img : path.join(proj, a.img)).href;   // DK-05 phone mock-up
// Playwright's own Chromium if it was installed (npx playwright install chromium), else the Google Chrome on this machine
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'chrome' }); }
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
await page.addInitScript(`window.TL=${JSON.stringify(TL)};window.ASSET=${JSON.stringify(ASSET)}`);
await page.goto(pathToFileURL(path.join(kit, 'overlay.html')).href);
await page.evaluate(() => document.fonts.ready);
await page.evaluate(async () => { await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))); });
await page.waitForTimeout(300);
if (process.argv[3] !== undefined) {
  for (const t of process.argv[3].split(',').map(Number)) {
    await page.evaluate(t => window.render(t), t);
    await page.screenshot({ path: path.join(dir, `ov_${t.toFixed(2)}.png`), omitBackground: true });
  }
  await browser.close(); process.exit(0);
}
const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
  // 22 ธ.ค. 69: HD colours (BT.709) with accurate rounding, so HabiX green on the clip is the same green as on the page
  '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp,format=yuva444p10le,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0', path.join(dir, 'overlay.mov')], { stdio: ['pipe', 'inherit', 'inherit'] });
for (let i = 0; i < N; i++) {
  await page.evaluate(t => window.render(t), i / FPS);
  // DK-05 30 พ.ย. 69: on a busy machine (RAM full) a frame can take >30 s; wait longer and retry instead of failing the whole episode
  let buf;
  for (let k = 0; ; k++) {
    try { buf = await page.screenshot({ omitBackground: true, type: 'png', timeout: 120000 }); break; }
    catch (e) { if (k >= 2) throw e; console.error(`frame ${i}: screenshot retry ${k + 1} (${e.name})`); await page.waitForTimeout(2000); }
  }
  if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
}
ff.stdin.end();
await new Promise(r => ff.on('close', r));
await browser.close();
console.log('overlay done', path.basename(dir), N);

// The Xircle app in motion, drawn in code (docs/xircle-ui.md)
//   dk09 xircle new <file.json>                  a data file to fill in from the person's screenshot
//   dk09 xircle sheet <file.json> [--wide]       12 stills in one picture: look before rendering
//   dk09 xircle make <file.json> [--wide|--both] [--out clip.mp4]    the clip, 30 frames per second, no sound; loops
//   dk09 xircle page <file.json|demo> [--out page.html]              one file that plays on a phone and can save the video itself
// opts: --screen <picture of the app> · --seconds N · --fps 30
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, resolve, basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../lib/chrome.mjs';
import { toHd, HD_ARGS } from '../lib/color.mjs';
import '../ui/xircle-ui.js';

const DIR = dirname(dirname(fileURLToPath(import.meta.url))), UI = globalThis.XircleUI;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const dataUrl = f => { const m = MIME[extname(f).toLowerCase()]; if (!m) throw new Error(`ใช้ภาพนี้ไม่ได้: ${basename(f)} (ใช้ PNG JPG หรือ WEBP)`); return `data:${m};base64,${readFileSync(f).toString('base64')}`; };

// the page with everything inside it; `</` in the data must not end the script
export function pageOf(data, pics = {}) {
  const js = v => JSON.stringify(v).replace(/</g, '\\u003c'), font = [[400, 'Regular'], [500, 'Medium'], [600, 'SemiBold']].map(([w, n]) => `@font-face{font-family:Kanit;font-weight:${w};src:url(data:font/ttf;base64,${readFileSync(join(DIR, `fonts/Kanit-${n}.ttf`)).toString('base64')})}`).join('\n');
  const put = { '/*FONT*/': font, '/*ENGINE*/': readFileSync(join(DIR, 'ui/xircle-ui.js'), 'utf8'), '/*DATA*/null': js(data), '/*LOGO*/': dataUrl(join(DIR, 'ui/xircle-logo-light.svg')), '/*PICS*/{}': js(pics) };
  return readFileSync(join(DIR, 'ui/page.html'), 'utf8').replace(/\/\*(FONT|ENGINE|LOGO)\*\/|\/\*DATA\*\/null|\/\*PICS\*\/\{\}/g, k => put[k]);
}
// pictures named in the data (screen, a card's photo or src) → data URLs; paths are read from the data file's folder
export function picsOf(data, base) {
  const pics = {}, add = (k, f) => { const p = resolve(base, f); if (!existsSync(p)) throw new Error(`ไม่พบภาพ ${f}`); pics[k] = dataUrl(p); };
  if (data.screen) add('screen', data.screen); for (const c of data.cards || []) for (const k of ['photo', 'src']) if (c[k] && c[k] !== 'screen') add(c[k], c[k]); return pics;
}

async function main(a) {
  const val = n => { const i = a.indexOf('--' + n); return i < 0 ? null : a.splice(i, 2)[1]; }, flag = n => { const i = a.indexOf('--' + n); if (i < 0) return false; a.splice(i, 1); return true; };
  const out = val('out'), back = val('back'), secs = val('seconds'), screen = val('screen'), fps = +(val('fps') || 30), wide = flag('wide'), both = flag('both'), [cmd, file] = a;
  if (cmd === 'new') { if (!file) throw new Error('บอกชื่อไฟล์ด้วย: dk09 xircle new งาน.json'); if (existsSync(file)) throw new Error(`มี ${file} อยู่แล้ว`); copyFileSync(join(DIR, 'ui/demo.json'), file); console.log(`${resolve(file)}\nแก้ตัวเลขทุกตัวให้ตรงกับภาพหน้าจอ ลบส่วนที่ภาพไม่มี (docs/xircle-ui.md) แล้ว dk09 xircle sheet`); return; }
  if (!['sheet', 'make', 'page'].includes(cmd) || !file) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport')[0].replace(/^\/\/ ?/gm, '')); return; }
  const src = file === 'demo' ? join(DIR, 'ui/demo.json') : resolve(file), data = JSON.parse(readFileSync(src, 'utf8')); if (secs) data.seconds = +secs; if (screen) data.screen = resolve(screen);
  const bad = UI.problems(data); if (bad.length) throw new Error(bad.join('\n')); const pics = picsOf(data, dirname(src)), html = pageOf(data, pics), stem = out ? resolve(out).replace(/\.\w+$/, '') : join(dirname(resolve(file)), basename(file, '.json'));
  if (cmd === 'page') { writeFileSync(stem + '.html', back ? html.replace('<!--BACK-->', `<p style="margin:0 0 12px"><a href="${back}" style="display:inline-block;padding:10px 0;text-decoration:none">← กลับ</a></p>`) : html); console.log(stem + '.html'); return; }
  const chrome = findChrome(); if (!chrome) throw new Error('ไม่พบ Chrome (dk09 doctor)');
  const { default: puppeteer } = await import('puppeteer-core');   // only here: the selftest reads this file on machines without it
  const b = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 0, timeout: 180000 });
  try {
    const p = await b.newPage(); p.on('pageerror', e => { throw e; }); await p.setContent(html.replace('requestAnimationFrame(loop)', '0'), { waitUntil: 'load' });
    await p.evaluate(async (data, pics) => { const im = s => new Promise((r, e) => { const i = new Image(); i.onload = () => r(i); i.onerror = e; i.src = s; }), logo = document.documentElement.innerHTML.match(/LOGO = "([^"]+)"/)[1], images = { logo: await im(logo) }; for (const k in pics) images[k] = await im(pics[k]); await Promise.all([400, 500, 600].map(w => document.fonts.load(w + ' 20px Kanit', 'กA1')));
      window.UI = XircleUI.make(data, { images }); window.CV = document.createElement('canvas'); window.shot = (W, H, t, blur, q) => { if (CV.width !== W || CV.height !== H) { CV.width = W; CV.height = H; } UI.draw(CV.getContext('2d'), W, H, t, { blur }); return CV.toDataURL('image/jpeg', q); }; }, data, pics);
    for (const w of both ? [false, true] : [wide]) {
      const [W, H] = w ? [1920, 1080] : [1080, 1920], T = await p.evaluate((W, H) => UI.seconds(W, H), W, H), name = stem + (both ? (w ? '-16x9' : '-9x16') : '');
      const grab = async (t, blur = 14) => Buffer.from((await p.evaluate((W, H, t, bl) => shot(W, H, t, bl, .96), W, H, t, blur)).split(',')[1], 'base64');
      mkdirSync(dirname(name), { recursive: true });
      const N = cmd === 'sheet' ? 12 : Math.round(T * fps), to = cmd === 'sheet' ? name + '-sheet.jpg' : name + '.mp4';
      const args = cmd === 'sheet' ? ['-vf', `scale=${w ? 640 : 400}:-2,tile=${w ? '3x4' : '6x2'}:padding=6`, '-frames:v', '1', '-q:v', '3'] : ['-vf', toHd, '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-r', String(fps), ...HD_ARGS, '-movflags', '+faststart'];
      const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(cmd === 'sheet' ? 1 : fps), '-i', '-', ...args, to], { stdio: ['pipe', 'inherit', 'inherit'] }), end = once(ff, 'close');
      for (let i = 0; i < N; i++) if (!ff.stdin.write(await grab(cmd === 'sheet' ? (i + .5) / N * T : i / fps, cmd === 'sheet' ? 1 : 14))) await once(ff.stdin, 'drain'); ff.stdin.end();
      const [code] = await end; if (code) throw new Error('ffmpeg ทำไม่สำเร็จ'); console.log(`${to}  ${W}×${H} · ${T} วินาที`);
    }
  } finally { await b.close(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(e => { console.error('✗ ' + e.message); process.exit(1); });

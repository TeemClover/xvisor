#!/usr/bin/env node
// Install the special-scene engine (CloverX FX 46) for DK-108 Plus on Windows or Mac, without admin rights:
//   1. uv (Python installer)             → ~/.local/bin (official installer from astral.sh, only if missing)
//   2. the scene engine                  → ~/tools/CloverX-FX-46/skills/_fx-engine (zip from the xvisor repo's release)
//   3. Python 3.12 + torch + earshot     → ~/tools/earshot/.venv (CPU torch, earshot 0.4.1 pinned)
// lib/fx46.mjs finds both places by itself. Safe to run again: finished steps are skipped (--force redoes them).
//   4. IS-Net person model (170 MB)      → ~/tools/cutout (DK-108 Plus looks for it before it uses the engine)
//   node tools/install-fx.mjs [--force]
import { existsSync } from 'node:fs';
import { mkdir, rm, rename, readdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir, platform } from 'node:os';
import { join } from 'node:path';

const H = homedir(), WIN = platform() === 'win32';
const FORCE = process.argv.includes('--force');
const ENGINE_URL = process.env.FX46_ZIP_URL || 'https://github.com/TeemClover/xvisor/releases/download/fx46-v1/CloverX-FX-46-engine-v1.zip';
const EARSHOT = 'earshot @ https://github.com/Leonxlnx/earshot/archive/4ac3d2ac2b151e1c23376f9ce7f3047a17050013.zip';   // v0.4.1, MIT
const TORCH_INDEX = 'https://download.pytorch.org/whl/cpu';
const ISNET_URL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx';
const ISNET_SHA256 = '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a';
const engineDir = join(H, 'tools', 'CloverX-FX-46', 'skills', '_fx-engine');
const venv = join(H, 'tools', 'earshot', '.venv');
const py = WIN ? join(venv, 'Scripts', 'python.exe') : join(venv, 'bin', 'python');

const say = m => console.log(m);
const fail = m => { console.error('✗ ' + m); process.exit(1); };
function run(bin, args, opts = {}) {
  say(`  $ ${[bin, ...args].map(a => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
  const r = spawnSync(bin, args, { stdio: 'inherit', shell: false, ...opts });
  if (r.error || r.status !== 0) fail(`คำสั่งไม่ผ่าน: ${bin} ${args[0] ?? ''} (${r.error?.message ?? 'exit ' + r.status})`);
}
const ok = (bin, args) => { const r = spawnSync(bin, args, { stdio: 'ignore' }); return !r.error && r.status === 0; };

async function download(url, file) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) fail(`โหลดไม่ได้ (${r.status}) ${url}`);
  const buf = Buffer.from(await r.arrayBuffer());
  await writeFile(file, buf);
  return createHash('sha256').update(buf).digest('hex');
}

// ---------- 1. uv ----------
say('1) ตัวติดตั้ง Python (uv)');
let uv = ['uv', join(H, '.local', 'bin', WIN ? 'uv.exe' : 'uv'), join(H, '.cargo', 'bin', WIN ? 'uv.exe' : 'uv')].find(b => ok(b, ['--version']));
if (!uv) {
  if (WIN) run('powershell', ['-NoProfile', '-ExecutionPolicy', 'ByPass', '-c', 'irm https://astral.sh/uv/install.ps1 | iex']);
  else run('sh', ['-c', 'curl -LsSf https://astral.sh/uv/install.sh | sh']);
  uv = [join(H, '.local', 'bin', WIN ? 'uv.exe' : 'uv'), 'uv'].find(b => ok(b, ['--version']));
  if (!uv) fail('ติดตั้ง uv ไม่สำเร็จ ปิดหน้าต่างคำสั่งแล้วลองใหม่');
}
say('  ✓ uv');

// ---------- 2. the scene engine ----------
say('2) ชุดฉากพิเศษ (CloverX FX 46)');
if (FORCE || !existsSync(join(engineDir, 'apply.py'))) {
  const tmp = join(tmpdir(), 'fx46-' + Date.now());
  await mkdir(tmp, { recursive: true });
  const zip = join(tmp, 'engine.zip');
  say('  กำลังโหลด ' + ENGINE_URL);
  const sum = await download(ENGINE_URL, zip);
  const expect = await fetch(ENGINE_URL + '.sha256').then(r => (r.ok ? r.text() : '')).catch(() => '');
  if (expect && !expect.toLowerCase().includes(sum)) fail('ไฟล์ชุดฉากพิเศษไม่ตรง SHA256 (ไม่ได้ใช้ไฟล์นี้)');
  run('tar', ['-xf', zip, '-C', tmp]);   // bsdtar: Windows 10+ and macOS both read zip
  const src = existsSync(join(tmp, '_fx-engine', 'apply.py')) ? join(tmp, '_fx-engine') : null;
  if (!src) fail('ในไฟล์ zip ไม่มีโฟลเดอร์ _fx-engine');
  await rm(engineDir, { recursive: true, force: true });
  await mkdir(join(engineDir, '..'), { recursive: true });
  await rename(src, engineDir).catch(async () => { run(WIN ? 'robocopy' : 'cp', WIN ? [src, engineDir, '/E', '/NFL', '/NDL'] : ['-R', src, engineDir]); });
  await rm(tmp, { recursive: true, force: true }).catch(() => {});
}
if (!existsSync(join(engineDir, 'apply.py'))) fail('ไม่เจอ apply.py หลังแตกไฟล์');
say('  ✓ ' + engineDir);

// ---------- 3. Python + torch + earshot ----------
say('3) Python 3.12 + torch + earshot (ครั้งแรกโหลดราว 1–2 GB ใช้ 5–20 นาที)');
if (FORCE && existsSync(venv)) await rm(venv, { recursive: true, force: true });
if (!existsSync(py)) run(uv, ['venv', venv, '--python', '3.12']);
const have = mod => ok(py, ['-I', '-c', `import ${mod}`]);
if (FORCE || !have('torch')) run(uv, ['pip', 'install', '--python', py, 'torch', '--index-url', TORCH_INDEX]);
if (FORCE || !['numpy', 'scipy', 'PIL', 'soundfile', 'onnxruntime', 'earshot'].every(have)) {
  run(uv, ['pip', 'install', '--python', py, 'numpy', 'scipy', 'pillow', 'soundfile', 'onnxruntime', EARSHOT, '--extra-index-url', TORCH_INDEX, '--index-strategy', 'unsafe-best-match']);
}
const missing = ['torch', 'numpy', 'scipy', 'PIL', 'soundfile', 'onnxruntime', 'earshot'].filter(m => !have(m));
if (missing.length) fail('ยังขาด: ' + missing.join(', '));
say('  ✓ ' + py);

// ---------- 4. IS-Net person model (needed to use the engine; also fx.matte = "best") ----------
{
  say('4) โมเดลตัดคน (IS-Net 170 MB)');
  const dir = join(H, 'tools', 'cutout'), f = join(dir, 'isnet-general-use.onnx');
  await mkdir(dir, { recursive: true });
  const cur = existsSync(f) ? createHash('sha256').update(await readFile(f)).digest('hex') : '';
  if (cur !== ISNET_SHA256) {
    const sum = await download(ISNET_URL, f + '.part');
    if (sum !== ISNET_SHA256) { await rm(f + '.part', { force: true }); fail('โมเดล IS-Net ไม่ตรง SHA256'); }
    await rename(f + '.part', f);
  }
  say('  ✓ ' + f);
}

// ---------- check: the engine imports in its own python ----------
const r = spawnSync(py, ['-I', '-c', 'import sys; sys.path[:0] = [sys.argv[1]]; import fx; print("ok")', join(engineDir, 'engine')], { encoding: 'utf8' });
if (r.status !== 0) fail('เอนจินเปิดไม่ได้:\n' + (r.stderr || '').split('\n').slice(-6).join('\n'));
say('\n✅ ติดตั้งฉากพิเศษเสร็จ ตรวจอีกครั้งด้วย ./dk108plus doctor');

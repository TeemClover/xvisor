// Runs effects from "CloverX FX 46" pack (Python + torch engine, IS-Net person matte) on short windows
// of the clip and hands DK-108 Plus the frames + sounds to splice in. The pack stays as made it: DK-108 Plus only
// prepares a mini clip (picture, silent voice, words, matte) the way its prep.py would, then calls apply.py.
// Install the pack with its own installer (Windows) or see docs/fx46.md (Mac).
import { existsSync } from 'node:fs';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { shiftParams } from './fx46-params.mjs';
import { toWork, toJpeg, HD_TAGS, HD_ARGS, matrixOf } from './color.mjs';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));

const H = homedir();
export function findFx46() {
  const engine = [process.env.FX46_ENGINE, join(H, '.claude/skills/_fx-engine'), join(H, 'tools/CloverX-FX-46/skills/_fx-engine')].find(p => p && existsSync(join(p, 'apply.py')));
  const py = [process.env.FX46_PY, join(H, 'tools/earshot/.venv/bin/python'), join(H, 'tools/earshot/.venv/Scripts/python.exe')].find(p => p && existsSync(p));
  const isnet = [process.env.FX_ISNET, join(H, 'tools/cutout/isnet-general-use.onnx'), join(H, '.rembg/models/isnet-general-use/isnet-general-use.onnx')].find(p => p && existsSync(p));
  return engine && py && isnet ? { engine, py, isnet } : null;
}

const hash = v => createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 12);

// matte: 'fast' = DK-108 Plus's MediaPipe cut-out (seconds, needs maskFrames from render.mjs) · 'best' = the pack's IS-Net (minutes)
export async function renderFx46(job, list, { ffmpeg, work, chrome, fps = 30, log = console.log, matte = 'fast', maskFrames = null }) {
  const env = findFx46();
  if (!env || !list?.length) return [];
  const run = (bin, args, extra = {}) => {
    const r = spawnSync(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...extra } });
    if (r.status) throw new Error(`${args[1] ?? bin}: ${String(r.stderr || r.stdout).slice(-800)}`);
    return String(r.stdout);
  };
  const out = [], probe = ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  for (const fx of list) {
    const a = Math.max(0, fx.t0 - 0.25), b = Math.min(job.duration, fx.t1 + 0.25);
    const clip = join(work, 'fx46', 'clip-' + hash([job.video, a, b, 'hd1']));
    const P = shiftParams(fx.params, a);
    const dir = join(work, 'fx46', `${fx.engine}-${hash([clip, fx.engine, P])}`), seg = join(dir, 'seg.mp4'), frames = join(dir, 'frames');
    await mkdir(clip, { recursive: true }); await mkdir(dir, { recursive: true });
    if (!existsSync(seg)) {
      const t = Date.now();
      // mini clip, laid out like the pack's prep.py: proxy.mp4, audio.wav (silent: only the effect's sounds come back), words.json, matte.mkv
      if (!existsSync(join(clip, 'proxy.mp4')))
        run(ffmpeg, ['-v', 'error', '-y', '-ss', a.toFixed(3), '-t', (b - a).toFixed(3), '-i', job.video, '-vf', `${toWork(matrixOf(job.video, probe, !!job.bridge), '1080:1920:force_original_aspect_ratio=increase')},crop=1080:1920,fps=${fps},format=yuv420p,${HD_TAGS}`,
          '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-g', '15', ...HD_ARGS, '-an', join(clip, 'proxy.mp4')]);
      if (!existsSync(join(clip, 'audio.wav'))) run(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', (b - a).toFixed(3), join(clip, 'audio.wav')]);
      const rows = [];
      for (const l of job.lines || []) l.words?.forEach((w, i) => { if (w.w.trim()) rows.push([w.t - a, (l.words[i + 1]?.t ?? l.t1) - a, w.w.trim()]); });
      for (const l of job.lines || []) rows.push([l.t0 - a, l.t1 - a, (l.words ? l.words.map(w => w.w).join('') : l.text).trim()]);
      await writeFile(join(clip, 'words.json'), JSON.stringify(rows.filter(r => r[1] > -1 && r[0] < b - a + 1).map(r => [+r[0].toFixed(3), +r[1].toFixed(3), r[2]])));
      if (!existsSync(join(clip, 'matte.mkv'))) {
        if (matte === 'fast' && maskFrames) {
          const fr = join(clip, 'frames'), mk = join(clip, 'mask');
          await mkdir(fr, { recursive: true }); await mkdir(mk, { recursive: true });
          run(ffmpeg, ['-v', 'error', '-y', '-i', join(clip, 'proxy.mp4'), '-q:v', '3', join(fr, 'f%05d.jpg')]);
          await maskFrames(fr, mk);
          run(ffmpeg, ['-v', 'error', '-y', '-framerate', String(fps), '-i', join(mk, 'm%05d.png'), '-vf', 'scale=1080:1920:flags=bicubic,format=gray', '-c:v', 'ffv1', '-pix_fmt', 'gray', join(clip, 'matte.mkv')]);
        } else run(env.py, ['-I', join(env.engine, 'engine/matte.py'), join(clip, 'proxy.mp4'), join(clip, 'matte.mkv'), '--step', '2'], { FX_ISNET: env.isnet });
      }
      await writeFile(join(dir, 'params.json'), JSON.stringify(P, null, 1));
      // through tools/fx_apply.py: the pack's own apply.py plus one fix-up for torch on this machine (god_rays stopped with a dtype error)
      run(env.py, ['-I', join(HERE, '..', 'tools', 'fx_apply.py'), env.engine, fx.engine, join(dir, 'params.json'), seg], {
        FX_CLIP: clip, FX_ISNET: env.isnet, FX_CACHE: join(work, 'fx46', 'cache'), FX_THREADS: String(Math.max(2, (await import('node:os')).cpus().length - 1)), FX_NODE: process.execPath,
        CHROME: chrome, PATH: `${dirname(process.execPath)}:${dirname(ffmpeg)}:${process.env.PATH}`, PYTHONIOENCODING: 'utf-8',
      });
      log(`  ฉาก ${fx.id} (ชุด) ${((Date.now() - t) / 1000).toFixed(0)} วิ`);
    }
    if (!existsSync(frames)) {
      await mkdir(frames, { recursive: true });
      run(ffmpeg, ['-v', 'error', '-y', '-i', seg, '-vf', `fps=${fps},${toJpeg(matrixOf(seg, probe, true), `${job.width}:${job.height}`)}`, '-q:v', '2', join(frames, 'f%05d.jpg')]);
    }
    const files = (await readdir(frames)).filter(f => f.endsWith('.jpg')).sort();
    out.push({ id: fx.id, t0: fx.t0, n: files.length, frames, files, audio: seg });
  }
  return out;
}

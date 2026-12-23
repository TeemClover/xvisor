// Storyboard pictures of a script draft: cut the frames out of the footage, and send them to the review room.
//   grabFrames   one JPEG per board, 360x640, the clip's own 9:16 frame: the tape is scaled to cover the frame and
//                cropped at the centre, which is what DK-103 does before it zooms a shot in (a zoomed shot is tighter
//                in the clip than in its storyboard picture). An insert is its own file, covered the same way.
//   uploadBoards POST <url>&n=<board> with the bytes of the JPEG, as the room asks (content-type application/octet-stream: on Vercel the bytes arrive whole that way; at most
//                120 KB a picture, sending a board again replaces its picture)
// The frame list comes from lib/script.mjs (picJobs). ffmpeg is needed for the frames only; a board whose frame
// cannot be cut (no ffmpeg, footage not on this machine) simply goes without a picture, and the draft says why.
import { readFile, mkdir, rm, rename, readdir } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, isAbsolute } from 'node:path';
import { PIC } from './script.mjs';

export const FFMPEG = () => process.env.FFMPEG || (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const IMAGE = /\.(jpe?g|png|webp|bmp|gif)$/i;
export const isJpeg = buf => buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
export const boardsDirOf = scriptFile => scriptFile.replace(/(\.script)?\.json$/i, '') + '.boards';
export const radioFileOf = scriptFile => scriptFile.replace(/(\.script)?\.json$/i, '') + '.radio.m4a';

const sizeOf = f => { try { return statSync(f).size; } catch { return 0; } };
// one frame → file. Smaller quality steps until it fits what the room takes.
function frame(ffmpeg, src, at, fit, out) {
  const vf = (fit === 'inside'
    ? `scale=${PIC.w}:${PIC.h}:force_original_aspect_ratio=decrease,pad=${PIC.w}:${PIC.h}:(ow-iw)/2:(oh-ih)/2:color=black`
    : `scale=${PIC.w}:${PIC.h}:force_original_aspect_ratio=increase,crop=${PIC.w}:${PIC.h}`) + ',format=yuvj420p';
  let err = '';
  for (const t of IMAGE.test(src) ? [null] : [at, 0]) {          // a clip shorter than `at`: its first frame
    for (const q of [5, 9, 14, 22]) {
      const r = spawnSync(ffmpeg, ['-v', 'error', ...(t === null ? [] : ['-ss', Math.max(0, t).toFixed(2)]), '-i', src, '-frames:v', '1', '-vf', vf, '-q:v', String(q), '-f', 'image2', '-update', '1', '-y', out],
        { encoding: 'utf8', timeout: 60000 });
      if (r.error) return { ok: false, why: r.error.code === 'ENOENT' ? 'ไม่มี ffmpeg ในเครื่อง' : `ffmpeg: ${r.error.message}` };
      if (r.status !== 0 || !existsSync(out)) { err = (r.stderr || '').trim().split('\n').at(-1) || 'ffmpeg ไม่ให้ภาพ'; break; }
      const size = sizeOf(out);
      if (!size) { err = 'ไม่มีเฟรมที่เวลานั้น'; break; }
      if (size <= PIC.max) return { ok: true, bytes: size };
    }
    if (sizeOf(out) > PIC.max) return { ok: false, why: `ภาพใหญ่เกิน ${Math.round(PIC.max / 1000)} KB แม้ลดคุณภาพแล้ว` };
  }
  return { ok: false, why: err || 'ตัดเฟรมไม่ได้' };
}

// jobs = picJobs(info): [{ tape: seconds } | { file, at, fit } | null]. Frames go to <tmp>/<job>.jpg.
// source = the tape DK-103 cuts from (project.json "source"), dir = the project.
export async function grabFrames({ dir, source, jobs, tmp, ffmpeg = FFMPEG() }) {
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  const tape = source ? (isAbsolute(source) ? source : resolve(dir, source)) : null;
  const out = [];
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    if (!j) { out.push({ ok: false, why: 'ไม่มีเฟรมของฟุตให้ตัด (ภาพที่ระบบวาดเอง)' }); continue; }
    const src = j.file ? (isAbsolute(j.file) ? j.file : resolve(dir, j.file)) : tape;
    if (!src || !existsSync(src)) { out.push({ ok: false, why: `ไม่พบไฟล์ ${src ?? 'ฟุตหลัก (project.json ไม่มี source)'}` }); continue; }
    const file = join(tmp, `${i}.jpg`);
    const r = frame(ffmpeg, src, j.file ? j.at ?? 0 : j.tape, j.fit ?? 'cover', file);
    out.push(r.ok ? { ok: true, file, bytes: r.bytes } : { ok: false, why: r.why });
    if (!r.ok && r.why === 'ไม่มี ffmpeg ในเครื่อง') { for (let k = i + 1; k < jobs.length; k++) out.push({ ok: false, why: r.why }); break; }
  }
  return out;
}

// the frames that made it, under the names the upload uses: <boards dir>/<board index>.jpg (the folder is made new each time)
export async function placeFrames({ frames, from, boardsDir, tmp }) {
  await rm(boardsDir, { recursive: true, force: true });
  const files = [];
  if (from.some(x => x !== null)) await mkdir(boardsDir, { recursive: true });
  for (let n = 0; n < from.length; n++) {
    if (from[n] === null) continue;
    const to = join(boardsDir, `${n}.jpg`);
    await rename(frames[from[n]].file, to);
    files.push(to);
  }
  await rm(tmp, { recursive: true, force: true });
  return files;
}

// ---------- upload ----------
// Only the review room takes these pictures: https://www.myclover.com/api/tom-content?board=…&u=… (the line
// "อัปรูป storyboard:" in the answer of add_content_script). A local address is allowed for tests.
export function checkBoardUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return { error: 'ไม่ใช่ URL: วางบรรทัด "อัปรูป storyboard:" จากคำตอบของ add_content_script ทั้ง URL (ครอบด้วย \' \')' }; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (!local && !(u.protocol === 'https:' && u.hostname === 'www.myclover.com' && u.pathname === '/api/tom-content')) return { error: `URL นี้ไม่ใช่ของห้องตรวจงาน (${u.origin}${u.pathname}): ส่งรูปได้เฉพาะ https://www.myclover.com/api/tom-content` };
  if (!local && (!u.searchParams.get('board') || !u.searchParams.get('u'))) return { error: 'URL ไม่ครบ: ต้องมี board=<clip id> และ u=<รหัส> (คัดลอกมาไม่ครบ หรือ shell ตัดตรง & เพราะไม่ได้ครอบด้วย \' \')' };
  u.searchParams.delete('n'); u.searchParams.delete('a');   // either line of the answer will do: the pictures' link, or the sound's (…&a=1)
  return { url: u, shown: `${u.origin}${u.pathname}?board=${u.searchParams.get('board') ?? ''}` };   // never print the key
}

// boards of the script that say pic: true → their files → the room. Returns one line of result per board.
export async function uploadBoards({ script, boardsDir, url, fetchFn = fetch, tries = 2 }) {
  const c = checkBoardUrl(url);
  if (c.error) throw new Error(c.error);
  const want = (script.boards || []).map((b, n) => ({ n, text: b.text, pic: b.pic === true })).filter(b => b.pic);
  const out = [];
  for (const b of want) {
    const file = join(boardsDir, `${b.n}.jpg`);
    if (!existsSync(file)) { out.push({ ...b, ok: false, why: `ไม่มีไฟล์ ${file} (สั่ง script ใหม่ให้ตัดเฟรม)` }); continue; }
    const buf = await readFile(file);
    if (!isJpeg(buf)) { out.push({ ...b, ok: false, why: 'ไฟล์ไม่ใช่ JPEG' }); continue; }
    if (buf.length > PIC.max) { out.push({ ...b, ok: false, why: `ใหญ่ ${Math.round(buf.length / 1000)} KB เกิน ${Math.round(PIC.max / 1000)} KB` }); continue; }
    const to = new URL(c.url); to.searchParams.set('n', String(b.n));
    let res = null;
    for (let k = 0; k < tries && !(res && res.ok); k++) {
      try {
        const r = await fetchFn(to, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf, signal: AbortSignal.timeout(30000) });
        let j = null; try { j = await r.json(); } catch { /* not JSON: the status says enough */ }
        res = r.ok && j?.ok ? { ok: true, bytes: j.bytes ?? buf.length } : { ok: false, why: `${r.status} ${j?.message ?? j?.error ?? r.statusText ?? ''}`.trim(), final: r.status >= 400 && r.status < 500 };
      } catch (e) { res = { ok: false, why: `ต่อห้องตรวจไม่ได้: ${e.cause?.code ?? e.name ?? e.message}` }; }
      if (res.final) break;                              // the room said no: sending it again changes nothing
    }
    out.push({ ...b, ok: res.ok, ...(res.ok ? { bytes: res.bytes } : { why: res.why }) });
  }
  // pictures in the folder that no board asks for: a draft made after the script was sent
  const stray = existsSync(boardsDir) ? (await readdir(boardsDir)).filter(f => /^\d+\.jpg$/.test(f) && !want.some(b => `${b.n}.jpg` === f)) : [];
  return { sent: out, stray, shown: c.shown };
}

// the radio edit of a script that says audio: true → POST <url>&a=1, the bytes of the file
export async function uploadRadio({ file, url, fetchFn = fetch, tries = 2, max = 4_000_000 }) {
  const c = checkBoardUrl(url);
  if (c.error) throw new Error(c.error);
  if (!existsSync(file)) return { ok: false, why: `ไม่มีไฟล์ ${file} (สั่ง script ใหม่ให้ตัดเสียง)` };
  const buf = await readFile(file);
  if (buf.length > max) return { ok: false, why: `ใหญ่ ${(buf.length / 1e6).toFixed(1)} MB เกิน ${max / 1e6} MB` };
  if (buf.length < 200) return { ok: false, why: 'ไฟล์เสียงว่าง' };
  const to = new URL(c.url); to.searchParams.set('a', '1');
  let res = null;
  for (let k = 0; k < tries && !(res && res.ok); k++) {
    try {
      const r = await fetchFn(to, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf, signal: AbortSignal.timeout(120000) });
      let j = null; try { j = await r.json(); } catch { /* not JSON: the status says enough */ }
      res = r.ok && j?.ok ? { ok: true, bytes: j.bytes ?? buf.length } : { ok: false, why: `${r.status} ${j?.message ?? j?.error ?? r.statusText ?? ''}`.trim(), final: r.status >= 400 && r.status < 500 };
    } catch (e) { res = { ok: false, why: `ต่อห้องตรวจไม่ได้: ${e.cause?.code ?? e.name ?? e.message}` }; }
    if (res.final) break;
  }
  return res.ok ? { ok: true, bytes: res.bytes } : { ok: false, why: res.why };
}

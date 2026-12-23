// One colour standard for every picture that goes in and out of a render (22 ธ.ค. 2569).
// Frames live as JPEG between the source and Chrome, and a JPEG is always BT.601 full range; a finished clip is HD video:
// BT.709, limited range, with its tags on. Before this, frames of an HD phone clip or an insert went into the JPEG without
// the conversion (greens and oranges up to 20 levels off), and the finished file left as full-range BT.601, which phones and
// social apps that ignore the tags show 18 levels off. ACC removes the faint green cast every conversion used to add.
import { spawnSync } from 'node:child_process';

export const ACC = 'flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp';
export const HD_TAGS = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';

// which matrix a video was written with. ours = a file DK-103 or a scene engine wrote without a tag (always BT.601);
// any other HD file without a tag is BT.709, the way every player reads it
export function matrixFrom({ color_space: m, width = 0, height = 0 } = {}, ours = false) {
  if (m === 'bt709') return 'bt709';
  if (m && m !== 'unknown' && m !== 'unspecified') return m.startsWith('bt2020') ? 'bt2020' : m === 'gbr' ? '' : 'bt601';
  return ours ? 'bt601' : Math.min(width, height) >= 720 ? 'bt709' : 'bt601';
}
export function matrixOf(file, ffprobe = 'ffprobe', ours = false) {
  const r = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,color_space', '-of', 'json', file], { encoding: 'utf8' });
  try { return matrixFrom(JSON.parse(r.stdout).streams[0], ours); } catch { return ours ? 'bt601' : ''; }
}
const into = m => (m ? `in_color_matrix=${m}:` : '');

// size = the scale filter's own size part ('1080:1920:force_original_aspect_ratio=increase'); '' keeps the size
// video picture → the colours a grade filter works on (HD, full chroma)
export const toWork = (m, size = '') => `scale=${size ? size + ':' : ''}${into(m)}out_color_matrix=bt709:out_range=tv:${ACC},format=yuv444p`;
// … → JPEG frame. from = the matrix of what comes in ('bt709' after toWork)
export const toJpeg = (from = 'bt709', size = '') => `scale=${size ? size + ':' : ''}${into(from)}out_color_matrix=bt601:out_range=pc:${ACC},format=yuvj420p`;
// JPEG frames → the finished picture, tagged
export const toHd = `scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv:${ACC},format=yuv420p,${HD_TAGS}`;
// the same tags for encoders that read them from the options and not from the frames (ffmpeg 6 and older)
export const HD_ARGS = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];

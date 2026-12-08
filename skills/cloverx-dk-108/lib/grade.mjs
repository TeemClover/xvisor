// Picture adjustments (settings.grade): six sliders, each -100 … 100 (0 = untouched), like the colour panel of a phone
// editor. Applied once, when the frames are taken out of the clip, so the person cut-out and every seed see the same
// picture. The web panel previews the same numbers with CSS filters (cssFilter), close enough to choose by eye.
//   light (brightness) · contrast · saturation (colour) · warmth (orange ↔ blue) · gamma (mid-tones) · sharp (sharpness)
export const GRADE_KEYS = ['light', 'contrast', 'saturation', 'warmth', 'gamma', 'sharp'];

const num = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(-100, Math.min(100, n)) / 100 : 0; };
export function cleanGrade(g = {}) {
  const out = {};
  for (const k of GRADE_KEYS) { const v = Math.round(num(g?.[k]) * 100); if (v) out[k] = v; }
  return out;
}
export const isNeutral = g => Object.keys(cleanGrade(g)).length === 0;

// ffmpeg filter chain ('' when nothing changes)
export function gradeFilter(g = {}) {
  const v = Object.fromEntries(GRADE_KEYS.map(k => [k, num(g?.[k])]));
  const parts = [];
  if (v.light || v.contrast || v.saturation || v.gamma)
    parts.push(`eq=brightness=${(v.light * 0.15).toFixed(3)}:contrast=${(1 + v.contrast * 0.35).toFixed(3)}:saturation=${(1 + v.saturation * 0.6).toFixed(3)}:gamma=${(1 + v.gamma * 0.4).toFixed(3)}`);
  if (v.warmth) parts.push(`colortemperature=temperature=${Math.round(6500 - v.warmth * 2500)}`);   // lower kelvin = warmer
  if (v.sharp) parts.push(`unsharp=5:5:${(v.sharp * 1.2).toFixed(2)}:5:5:0`);   // below 0 softens
  return parts.join(',');
}

// CSS for the web preview (approximate)
export function cssFilter(g = {}) {
  const v = Object.fromEntries(GRADE_KEYS.map(k => [k, num(g?.[k])]));
  const f = [];
  if (v.light) f.push(`brightness(${(1 + v.light * 0.3).toFixed(3)})`);
  if (v.contrast) f.push(`contrast(${(1 + v.contrast * 0.35).toFixed(3)})`);
  if (v.saturation) f.push(`saturate(${(1 + v.saturation * 0.6).toFixed(3)})`);
  if (v.gamma) f.push(`brightness(${(1 + v.gamma * 0.12).toFixed(3)})`);
  if (v.warmth > 0) f.push(`sepia(${(v.warmth * 0.35).toFixed(3)})`);
  if (v.warmth < 0) f.push(`hue-rotate(${(v.warmth * 12).toFixed(1)}deg) saturate(${(1 - v.warmth * 0.1).toFixed(3)})`);
  return f.join(' ');
}

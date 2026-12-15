// DK-108 Plus engine: draws one frame at time t from a plan. Deterministic (no CSS transitions, no clocks):
// the same plan and t always give the same picture, so headless Chrome can capture frame by frame.
// Layers, back to front: bg (colour fields) · base (video frame) · behind (text the person stands in front of)
// · person (the person cut out of the frame with MediaPipe) · front (text over everything) · fx (grain, vignette).

const $ = id => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, p) => a + (b - a) * p;
const E = {
  linear: p => p,
  out: p => 1 - Math.pow(1 - p, 3),
  outExpo: p => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)),
  inOut: p => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  back: p => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); },
  bounce: p => {
    const n = 7.5625, d = 2.75;
    if (p < 1 / d) return n * p * p;
    if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
    if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
    return n * (p -= 2.625 / d) * p + 0.984375;
  },
};
const graphemes = s => [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)].map(x => x.segment);

let P, W, H, items = [], bgLayers = [], seg = null, prevMask = null, invertMask = false;
const imgCache = new Map();

function col(c) { return (P.colors && P.colors[c]) || c || P.colors.ink; }
// is a #hex colour light enough that white text on it would be hard to read?
function isLight(c) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(c).trim());
  if (!m) return false;
  const n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

function loadImage(url) {
  if (imgCache.has(url)) return imgCache.get(url);
  const pr = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  imgCache.set(url, pr);
  return pr;
}

// in/out progress of an item at time t
function life(it, t) {
  const t0 = it.t0 ?? 0, t1 = it.t1 ?? P.duration + 1;
  const inDur = it.inDur ?? 0.35, outDur = it.outDur ?? (it.out === 'blur' ? 0.4 : 0.22);
  return {
    visible: t >= t0 && t < t1 + outDur,
    pin: clamp((t - t0) / inDur),
    pout: it.t1 == null ? 0 : clamp((t - t1) / outDur),
    local: t - t0,
  };
}

function place(el, it) {
  const x = (it.x ?? 0.5) * W, y = (it.y ?? 0.5) * H;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.textAlign = it.anchor === 'right' ? 'right' : it.anchor === 'left' ? 'left' : 'center';
}
function anchorShift(it) { return it.anchor === 'left' ? '0%' : it.anchor === 'right' ? '-100%' : '-50%'; }

const TH = /[\u0E00-\u0E7F]/;
const words = s => [...new Intl.Segmenter('th', { granularity: 'word' }).segment(s)].map(x => x.segment).reduce((out, p) => {
  const last = out.at(-1);
  if (last && p.trim() && last.trim() && !TH.test(p) && !TH.test(last)) out[out.length - 1] = last + p; else out.push(p);
  return out;
}, []);
// Thai is always set in Kanit (no loops): a looped Thai serif reads badly on a phone and sinks into the picture (Teem
// 14 ธ.ค. 2569). The serif stays for Latin-only text ("Core Duo", "G.U.S.+").
const THAI = /[\u0E00-\u0E7F]/;
function fontOf(it) { return it.font === 'serif' && !THAI.test(it.text ?? '') ? 'Trirong, "Noto Serif Thai", serif' : 'Kanit, sans-serif'; }

// Reveal from below while keeping the paint area above the line box open for Thai marks.
function revealWord(span, progress, scale = 1) {
  span.parentElement.style.clipPath = progress < 1 ? 'inset(-0.5em -0.25em -0.24em)' : '';
  const shift = lerp(165, 0, E.outExpo(progress));
  span.style.transform = `translateY(${shift}%) scale(${scale})`;
}

function makeText(it) {
  const el = document.createElement('div');
  el.className = 'it';
  el.style.fontFamily = fontOf(it);
  el.style.fontSize = (it.size ?? 90) + 'px';
  el.style.fontWeight = it.weight ?? 800;
  el.style.color = col(it.color ?? 'ink');
  el.style.letterSpacing = (it.tracking ?? -0.02) + 'em';
  el.style.lineHeight = it.lineHeight ?? 1.12;
  if (it.shadow !== false && !it.box) el.style.textShadow = it.shadow || '0 4px 22px rgba(0,0,0,.42)';
  if (it.stroke) { el.style.color = 'transparent'; el.style.webkitTextStroke = `${it.stroke}px ${col(it.strokeColor ?? it.color ?? 'ink')}`; el.style.textShadow = 'none'; }
  if (it.glow) { const c = col(it.glow === true ? (it.color ?? 'accent') : it.glow); el.style.textShadow = `0 0 .08em #fff, 0 0 .25em ${c}, 0 0 .6em ${c}, 0 0 1.2em ${c}`; }
  if (it.fill === 'gradient') {
    // gradient text: a span inside takes the clip so the outer element can still carry transforms
    el.style.textShadow = 'none';
    el.style.filter = 'drop-shadow(0 6px 22px rgba(0,0,0,.28))';
  }
  if (it.opacity != null) el.dataset.op = it.opacity;
  if (it.box) {
    const b = it.box === true ? {} : it.box;
    el.style.background = b.glass ? 'rgba(255,255,255,.14)' : col(b.color ?? 'accent');
    if (!b.glass && !it.textColor && isLight(col(b.color ?? 'accent'))) el.style.color = '#141414';
    if (b.glass) { el.style.backdropFilter = 'blur(18px) saturate(1.3)'; el.style.border = '1px solid rgba(255,255,255,.28)'; }
    el.style.padding = `${b.pad ?? 0.12}em ${b.padX ?? 0.32}em ${(b.pad ?? 0.12) + 0.04}em`;
    el.style.borderRadius = (b.radius ?? 0.18) + 'em';
    el.style.textShadow = 'none';
  }
  const parts = it.anim === 'letters' || it.anim === 'type' ? graphemes(it.text)
    : it.anim === 'words' || it.anim === 'mask' ? words(it.text) : null;
  if (parts) {
    el.innerHTML = '';
    it._chars = parts.map(g => {
      const wrap = document.createElement('span');
      wrap.className = 'ch';
      if (it.anim === 'mask') wrap.style.verticalAlign = 'top';
      const s2 = document.createElement('span');
      s2.className = 'ch';
      s2.textContent = g;
      wrap.appendChild(s2);
      el.appendChild(wrap);
      return s2;
    });
  } else el.textContent = it.text;
  if (it.fill === 'gradient') {
    const g = `linear-gradient(${it.gradAngle ?? 100}deg, ${col(it.color ?? 'accent')}, ${col(it.color2 ?? 'accent2')})`;
    const targets = it._chars || [el];
    for (const s of targets) { s.style.backgroundImage = g; s.style.webkitBackgroundClip = 'text'; s.style.backgroundClip = 'text'; s.style.color = 'transparent'; }
  }
  if (it.cursor) { const c = document.createElement('span'); c.className = 'ch'; c.textContent = '▍'; c.style.color = col('accent'); c.style.marginLeft = '.05em'; el.appendChild(c); it._cursor = c; }
  place(el, it);
  // text pinned to a side grows away from that side: a pop or bump no longer pushes it toward the frame edge
  if (!it.rotate && (it.anchor === 'left' || it.anchor === 'right')) el.style.transformOrigin = it.anchor === 'left' ? '0% 50%' : '100% 50%';
  return el;
}

const BUILD = {
  text: makeText,
  count(it) { const el = makeText({ ...it, text: String(it.to) }); return el; },
  note(it) {
    const el = document.createElement('div');
    el.className = 'it';
    el.style.whiteSpace = 'normal';
    el.style.width = (it.width ?? 0.7) * W + 'px';
    el.style.fontSize = (it.size ?? 26) + 'px';
    el.style.fontWeight = it.weight ?? 400;
    el.style.lineHeight = 1.4;
    el.style.color = col(it.color ?? 'ink');
    el.style.opacity = 0.9;
    el.textContent = it.text;
    place(el, it);
    return el;
  },
  title(it) {
    // "The SET transition" chip: lead word, a big key word in accent, a small line under the key
    const el = document.createElement('div');
    el.className = 'it';
    el.style.display = 'flex';
    el.style.alignItems = 'flex-start';
    el.style.gap = '0.32em';
    el.style.fontSize = (it.size ?? 64) + 'px';
    const lead = `<span style="font-weight:700;color:${col('ink')};margin-right:.3em">${it.lead ?? ''}</span>`;
    const key = `<span style="display:inline-flex;flex-direction:column;align-items:flex-start;line-height:.95">
      <span style="font-weight:900;color:${col('accent')};transform:skewX(-10deg);display:inline-block">${it.key ?? ''}</span>
      <span style="font-size:.42em;font-weight:500;color:${col('ink')};margin-top:.15em">${it.sub ?? ''}</span></span>`;
    el.innerHTML = lead + key;
    el.style.textShadow = '0 4px 24px rgba(0,0,0,.3)';
    place(el, it);
    return el;
  },
  ring(it) {
    // text running round a circle (e.g. round the head); repeats the text to fill the circumference
    const r = it.r ?? 220, size = it.size ?? 54;
    const el = document.createElement('div');
    el.className = 'it';
    const id = 'ring' + Math.random().toString(36).slice(2);
    const circ = 2 * Math.PI * r;
    el.innerHTML = `<svg width="${2 * r}" height="${2 * r}" viewBox="${-r} ${-r} ${2 * r} ${2 * r}">
      <defs><path id="${id}" d="M 0 ${-r} A ${r} ${r} 0 1 1 -0.01 ${-r}"/></defs>
      <g class="rot"><text font-family="Kanit" font-weight="${it.weight ?? 900}" font-size="${size}" fill="${col(it.color ?? 'accent')}" letter-spacing="2">
      <textPath href="#${id}" textLength="${circ - 4}" lengthAdjust="spacing">${it.text}</textPath></text></g></svg>`;
    el.style.left = ((it.x ?? 0.5) * W - r) + 'px';
    el.style.top = ((it.y ?? 0.3) * H - r) + 'px';
    it._g = el.querySelector('.rot');
    return el;
  },
  bar(it) {
    const el = document.createElement('div');
    el.className = 'it';
    el.style.left = (it.x ?? 0.1) * W + 'px';
    el.style.top = (it.y ?? 0.5) * H + 'px';
    el.style.width = (it.w ?? 0.5) * W + 'px';
    el.style.height = (it.h ?? 70) + 'px';
    el.style.background = col(it.color ?? 'accent');
    el.style.transformOrigin = it.from === 'right' ? 'right center' : 'left center';
    return el;
  },
  caption(it) {
    // speech captions: one short line at a time; word times spread over the line by character count
    const el = document.createElement('div');
    el.className = 'it';
    place(el, it);
    const max = it.maxChars ?? 16;
    it._lines = [];
    for (const ln of it.lines || []) {
      // words with times (DK-103 / director) or plain text (times spread by character count)
      let ws = ln.words;
      if (!ws?.length) {
        const parts = words(ln.text), total = parts.join('').length || 1;
        let a = 0;
        ws = parts.map(w => { const t = ln.t0 + (ln.t1 - ln.t0) * a / total; a += w.length; return { w, t, k: !!(ln.key && w.trim() && ln.key.includes(w.trim())) }; });
      }
      // a key phrase is one unit ("Core Duo", "6 เดือน", "G.U.S.+": DK-103 marks each word of it on its own): it never
      // splits across two caption lines, and the pill (highlight) and the one-word look show it as one piece
      const units = [];
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i], u = units.at(-1), last = u?.at(-1), sp = !w.w.trim(), nx = ws[i + 1];
        const joins = last && last.k && last.w.trim() && (sp ? !!(nx && nx.k && nx.w.trim()) : !!w.k) && graphemes(u.map(x => x.w).join('') + w.w + (sp ? nx.w : '')).length <= (it.keyJoin ?? 14);
        if (joins || (u && !last.w.trim() && u.length > 1 && w.k)) u.push(w); else units.push([w]);
      }
      // split long lines into chunks of ≤ max characters, one line on screen at a time
      const chunks = [], oneSpan = it.style === 'highlight' || it.style === 'word';
      let cur = [], curLen = 0;
      for (const u of units) {
        const text = u.map(x => x.w).join('');
        if (cur.length && curLen + text.length > max && text.trim()) { chunks.push(cur); cur = []; curLen = 0; }
        if (!cur.length && !text.trim()) continue;
        if (oneSpan && u.length > 1) cur.push({ ...u[0], w: text }); else cur.push(...u);
        curLen += text.length;
      }
      if (cur.length) chunks.push(cur);
      chunks.forEach((ch, ci) => {
        const t0 = ci === 0 ? ln.t0 : ch[0].t, t1 = ci === chunks.length - 1 ? ln.t1 : chunks[ci + 1][0].t;
        const line = document.createElement('div');
        line.style.cssText = 'position:absolute;left:0;top:0;white-space:pre;display:none';
        const spans = ch.map(w => {
          const wrap = document.createElement('span'); wrap.className = 'ch';
          if ((it.style ?? 'premium') === 'premium') wrap.style.verticalAlign = 'top';
          const s2 = document.createElement('span'); s2.className = 'ch'; s2.textContent = w.w;
          const isKey = !!(w.k && w.w.trim());
          if (isKey) { s2.style.color = col('accent'); if (it.keyFont !== 'same' && it.style !== 'highlight' && !THAI.test(w.w)) { s2.style.fontFamily = 'Trirong, serif'; s2.style.fontWeight = 800; } }
          wrap.appendChild(s2); line.appendChild(wrap);
          return { s: s2, at: Math.max(t0, w.t), key: isKey };
        });
        el.appendChild(line);
        it._lines.push({ el: line, t0, t1, spans });
      });
    }
    el.style.fontSize = (it.size ?? 54) * (it.style === 'word' ? 1.7 : 1) + 'px';
    el.style.fontWeight = it.weight ?? (it.style === 'word' ? 900 : 700);
    el.style.color = col(it.color ?? 'ink');
    el.style.textShadow = '0 3px 14px rgba(0,0,0,.45)';
    return el;
  },
  image(it) {
    // product photo or sticker: fits a square box of side w (tall sachets and wide boxes look the same size),
    // transforms on the wrapper, drop shadow (or a brand-colour glow) on the picture, optional glass card + label
    const el = document.createElement('div');
    el.className = 'it';
    const box = (it.w ?? 0.3) * W;
    const img = document.createElement('img');
    img.src = it.src;
    const glow = it.glow ? `drop-shadow(0 0 28px ${col(it.glow === true ? 'accent' : it.glow)}) ` : '';
    img.style.cssText = `display:block;margin:0 auto;max-width:${box}px;max-height:${box * (it.tall ?? 1.15)}px;width:auto;height:auto;filter:${it.shadow === false ? glow || 'none' : glow + 'drop-shadow(0 18px 30px rgba(0,0,0,.35))'}`;
    if (it.card) {
      el.style.padding = '28px 34px 22px';
      el.style.borderRadius = '34px';
      el.style.background = 'rgba(255,255,255,.14)';
      el.style.backdropFilter = 'blur(20px) saturate(1.3)';
      el.style.border = '1px solid rgba(255,255,255,.3)';
      el.style.boxShadow = '0 20px 60px rgba(0,0,0,.25)';
    }
    el.appendChild(img);
    if (it.label && it.card) {
      const l = document.createElement('div');
      l.textContent = it.label;
      l.style.cssText = `font:800 ${it.labelSize ?? 44}px Kanit;color:${col('ink')};text-align:center;margin-top:14px;letter-spacing:-.01em`;
      el.appendChild(l);
    }
    place(el, it);
    it._ready = img.decode().catch(() => {});
    return el;
  },
  shape(it) {
    // svg shapes: arc (a ring that fills like a dial), burst (spark lines), brackets (focus corners), halo (soft glow disc)
    const el = document.createElement('div');
    el.className = 'it';
    const c = col(it.color ?? 'accent');
    if (it.kind === 'arc') {
      const r = it.r ?? 170, sw = it.stroke ?? 18, L = 2 * Math.PI * r;
      el.innerHTML = `<svg width="${2 * r + sw}" height="${2 * r + sw}" viewBox="${-r - sw / 2} ${-r - sw / 2} ${2 * r + sw} ${2 * r + sw}">
        <circle r="${r}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="${sw}"/>
        <circle class="arc" r="${r}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="${L}" stroke-dashoffset="${L}"/></svg>`;
      it._arc = el.querySelector('.arc'); it._L = L;
    } else if (it.kind === 'burst') {
      const r = it.r ?? 160, n = it.n ?? 10;
      let lines = '';
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + (it.rot ?? 0.3); lines += `<line class="ray" x1="${Math.cos(a) * r * 0.55}" y1="${Math.sin(a) * r * 0.55}" x2="${Math.cos(a) * r}" y2="${Math.sin(a) * r}" stroke="${c}" stroke-width="${it.stroke ?? 9}" stroke-linecap="round"/>`; }
      el.innerHTML = `<svg width="${2 * r}" height="${2 * r}" viewBox="${-r} ${-r} ${2 * r} ${2 * r}"><g class="b">${lines}</g></svg>`;
      it._g = el.querySelector('.b');
    } else if (it.kind === 'brackets') {
      const w = (it.w ?? 0.5) * W, h = (it.h ?? 0.3) * H, k = it.len ?? 70, s = it.stroke ?? 7;
      const p = `M0 ${k}V0H${k} M${w - k} 0H${w}V${k} M${w} ${h - k}V${h}H${w - k} M${k} ${h}H0V${h - k}`;
      el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="overflow:visible"><path d="${p}" fill="none" stroke="${c}" stroke-width="${s}" stroke-linecap="round"/></svg>`;
    } else if (it.kind === 'halo') {
      const r = it.r ?? 260;
      el.style.width = el.style.height = 2 * r + 'px';
      el.style.borderRadius = '50%';
      el.style.background = `radial-gradient(circle, ${c} 0%, transparent 68%)`;
      el.style.opacity = 0.55;
    }
    place(el, it);
    return el;
  },
  nametag(it) {
    // lower third: name big, role small; look = line | glass | chip
    const el = document.createElement('div');
    el.className = 'it';
    const look = it.look ?? 'line';
    const name = `<div class="nt-name" style="font:800 ${it.size ?? 58}px Kanit;letter-spacing:-.01em;line-height:1.1">${it.name ?? ''}</div>`;
    const role = it.role ? `<div class="nt-role" style="font:500 ${(it.size ?? 58) * 0.52}px Kanit;opacity:.9;margin-top:.2em;line-height:1.2">${it.role}</div>` : '';
    el.style.textAlign = 'left';
    el.style.color = col('ink');
    if (look === 'line') { el.innerHTML = `<div style="border-left:8px solid ${col('accent')};padding:.1em 0 .1em 26px">${name}${role}</div>`; el.style.textShadow = '0 3px 16px rgba(0,0,0,.45)'; }
    if (look === 'glass') el.innerHTML = `<div style="padding:22px 34px 24px;border-radius:28px;background:rgba(255,255,255,.14);backdrop-filter:blur(18px) saturate(1.3);border:1px solid rgba(255,255,255,.3)">${name}${role}</div>`;
    if (look === 'chip') el.innerHTML = `<div style="display:inline-block;background:${col('accent')};color:${isLight(col('accent')) ? '#141414' : '#fff'};padding:.08em .45em .14em;border-radius:.25em">${name}</div>${role ? `<div style="text-shadow:0 3px 14px rgba(0,0,0,.5);margin-top:10px">${role}</div>` : ''}`;
    place(el, it);
    return el;
  },
  dot(it) {
    const el = document.createElement('div');
    el.className = 'it';
    el.style.borderRadius = '50%';
    el.style.background = col(it.color ?? 'dot');
    return el;
  },
  grid(it) {
    const el = document.createElement('div');
    el.className = 'it';
    const cols = it.cols ?? 4, rows = it.rows ?? 4;
    const gw = (it.w ?? 0.8) * W, gh = (it.h ?? 0.6) * H;
    el.style.left = ((it.x ?? 0.5) * W - gw / 2) + 'px';
    el.style.top = ((it.y ?? 0.5) * H - gh / 2) + 'px';
    el.style.width = gw + 'px';
    el.style.height = gh + 'px';
    it._dots = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const d = document.createElement('div');
      const i = r * cols + c, rad = it.r ?? 22;
      d.style.cssText = `position:absolute;width:${2 * rad}px;height:${2 * rad}px;border-radius:50%;left:${(cols === 1 ? 0.5 : c / (cols - 1)) * gw - rad}px;top:${(rows === 1 ? 0.5 : r / (rows - 1)) * gh - rad}px;background:${i === it.highlight ? col('dot') : col(it.color ?? 'ink')}`;
      el.appendChild(d);
      it._dots.push(d);
    }
    return el;
  },
  halftone(it) {
    const el = document.createElement('canvas');
    el.className = 'it';
    const w = Math.round((it.w ?? 0.8) * W), h = Math.round((it.h ?? 0.45) * H);
    el.width = w; el.height = h;
    el.style.left = ((it.x ?? 0.5) * W - w / 2) + 'px';
    el.style.top = ((it.y ?? 0.4) * H - h / 2) + 'px';
    it._ready = loadImage(it.image).then(img => {
      const cell = it.cell ?? 14, cw = Math.ceil(w / cell), ch = Math.ceil(h / cell);
      const c = document.createElement('canvas'); c.width = cw; c.height = ch;
      const g = c.getContext('2d');
      const s = Math.max(cw / img.width, ch / img.height);
      g.drawImage(img, (cw - img.width * s) / 2, (ch - img.height * s) / 2, img.width * s, img.height * s);
      const px = g.getImageData(0, 0, cw, ch).data;
      // cutout: keep only the person (background cells become paper)
      let keep = null;
      if (it.cutout && seg) {
        const m = seg.segment(img).confidenceMasks[0], mw = m.width, mh = m.height, f = m.getAsFloat32Array();
        const mc = document.createElement('canvas'); mc.width = mw; mc.height = mh;
        const mg = mc.getContext('2d'), mid = mg.createImageData(mw, mh);
        let center = 0;
        for (let y = Math.floor(mh * 0.4); y < mh * 0.6; y++) for (let x = Math.floor(mw * 0.4); x < mw * 0.6; x++) center += f[y * mw + x];
        const inv = center / (mw * mh * 0.04) < 0.5;
        for (let i = 0; i < f.length; i++) mid.data[i * 4 + 3] = (inv ? 1 - f[i] : f[i]) * 255;
        mg.putImageData(mid, 0, 0);
        const k = document.createElement('canvas'); k.width = cw; k.height = ch;
        const kg = k.getContext('2d');
        kg.drawImage(mc, (cw - img.width * s) / 2, (ch - img.height * s) / 2, img.width * s, img.height * s);
        keep = kg.getImageData(0, 0, cw, ch).data;
      }
      it._lum = [];
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const k = (y * cw + x) * 4;
        if (keep && keep[k + 3] < 128) continue;
        const lum = (0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2]) / 255;
        it._lum.push({ x, y, v: clamp((lum - 0.5) * (it.contrast ?? 1.4) + 0.5) });
      }
      it._cell = cell;
    });
    return el;
  },
};

const UPDATE = {
  text(el, it, t) {
    const L = life(it, t);
    el.style.display = L.visible ? '' : 'none';
    if (!L.visible) return;
    const a = it.anim ?? 'pop', p = L.pin, sh = anchorShift(it);
    let tr = `translate(${sh},-50%) rotate(${it.rotate ?? 0}deg)`, op = 1, blur = 0;
    if (a === 'pop') { tr += ` scale(${lerp(0.55, 1, E.back(p))})`; op = clamp(p * 3); }
    else if (a === 'bump') { const f = L.local * P.fps; const sc = f < 3 ? lerp(0.95, 1.05, E.out(f / 3)) : f < 5 ? lerp(1.05, 1, (f - 3) / 2) : 1; tr += ` scale(${sc})`; op = clamp(f / 2); }
    else if (a === 'drop') { tr += ` translateY(${lerp(-1.2, 0, E.bounce(p))}em)`; op = clamp(p * 4); }
    else if (a === 'zoom') { tr += ` scale(${lerp(2.2, 1, E.outExpo(p))})`; op = clamp(p * 2); blur = lerp(10, 0, E.out(p)); }
    else if (a === 'rise') { tr += ` translateY(${lerp(0.45, 0, E.out(p))}em)`; op = E.out(p); blur = lerp(8, 0, E.out(p)); }
    else if (a === 'slide') { tr += ` translateX(${lerp(it.from === 'right' ? 0.8 : -0.8, 0, E.outExpo(p))}em)`; op = clamp(p * 2); }
    else if (a === 'blur') { tr += ` scale(${lerp(1.25, 1, E.out(p))})`; op = E.out(p); blur = lerp(24, 0, E.out(p)); }
    else if (a === 'flip') { tr = `perspective(1200px) ${tr} rotateX(${lerp(-95, 0, E.back(p))}deg)`; op = clamp(p * 3); }
    else if (a === 'fade') { op = E.out(p); }
    else if (a === 'mask' || a === 'words') {
      const stag = it.stagger ?? 0.07;
      it._chars.forEach((s2, i) => {
        // ramp: later words come a little faster
        const at = i * stag * Math.pow(0.92, i);
        const q = clamp((L.local - at) / (it.wordDur ?? 0.38));
        if (a === 'mask') revealWord(s2, q);
        else { s2.style.transform = `translateY(${lerp(0.3, 0, E.out(q))}em)`; s2.style.filter = `blur(${lerp(8, 0, E.out(q))}px)`; }
        s2.style.opacity = a === 'mask' ? Number(q > 0) : E.out(q);
      });
    }
    else if (a === 'letters' || a === 'type') {
      const n = it._chars.length, stag = it.stagger ?? (a === 'type' ? 0.05 : 0.035);
      it._chars.forEach((s, i) => {
        const q = clamp((L.local - i * stag) / (a === 'type' ? 0.001 : 0.3));
        s.style.opacity = a === 'type' ? (q > 0 ? 1 : 0) : E.out(q);
        s.style.filter = a === 'type' ? '' : `blur(${lerp(10, 0, E.out(q))}px)`;
        s.style.transform = a === 'type' ? '' : `translateY(${lerp(0.35, 0, E.out(q))}em)`;
      });
      void n;
      if (it._cursor) it._cursor.style.opacity = Math.floor(L.local * 2.5) % 2 ? 0 : 1;
    }
    // slow continuous motion after the entrance: bob (float up/down, px) and swing (3D rock, degrees)
    if (it.bob) tr += ` translateY(${Math.sin(L.local * 2.2) * it.bob}px)`;
    if (it.swing) tr = `perspective(1400px) ${tr} rotateY(${Math.sin(L.local * 1.8) * it.swing}deg)`;
    if (it.drift) tr += ` scale(${1 + it.drift * L.local})`;
    if (L.pout > 0) {
      const o = it.out ?? 'fade';
      if (o === 'up') { tr += ` translateY(${lerp(0, -0.4, E.out(L.pout))}em)`; op *= 1 - E.out(L.pout); }
      else if (o === 'blur') { blur = lerp(0, 18, E.out(L.pout)); op *= 1 - E.out(L.pout); tr += ` scale(${lerp(1, 1.06, L.pout)})`; }
      else if (o === 'down') { tr += ` translateY(${lerp(0, 0.5, E.out(L.pout))}em)`; op *= 1 - E.out(L.pout); }
      else if (o === 'cut') op = 0;
      else op *= 1 - L.pout;
    }
    el.style.transform = tr;
    el.style.opacity = op * (it.opacity ?? 1);
    const base = it.fill === 'gradient' ? 'drop-shadow(0 6px 22px rgba(0,0,0,.28))' : '';
    el.style.filter = blur ? `blur(${blur}px) ${base}` : base;
  },
  shape(el, it, t) {
    const L = life(it, t);
    el.style.display = L.visible ? '' : 'none';
    if (!L.visible) return;
    const p = L.pin, fade = 1 - E.out(L.pout);
    let tr = `translate(-50%,-50%)`;
    if (it.kind === 'arc') { const q = E.inOut(clamp(L.local / (it.fillDur ?? 0.9))) * (it.value ?? 1); it._arc.setAttribute('stroke-dashoffset', it._L * (1 - q)); tr += ` scale(${lerp(0.8, 1, E.out(p))})`; el.style.opacity = E.out(p) * fade; }
    else if (it.kind === 'burst') { const q = E.outExpo(clamp(L.local / 0.45)); tr += ` scale(${lerp(0.4, 1.15, q)}) rotate(${L.local * 8}deg)`; el.style.opacity = clamp(1.6 - L.local / 0.4) * fade; }
    else if (it.kind === 'brackets') { tr += ` scale(${lerp(1.35, 1, E.outExpo(p))})`; el.style.opacity = clamp(p * 2) * fade * (it.opacity ?? 0.95); }
    else if (it.kind === 'halo') { tr += ` scale(${lerp(0.5, 1, E.out(p)) * (1 + Math.sin(L.local * 2.4) * 0.04)})`; el.style.opacity = 0.55 * E.out(p) * fade; }
    el.style.transform = tr;
  },
  nametag(el, it, t) { UPDATE.text(el, { ...it, anim: it.anim ?? (it.look === 'chip' ? 'slide' : 'rise'), from: 'left' }, t); },
  count(el, it, t) {
    const L = life(it, t);
    const p = clamp(L.local / (it.countDur ?? 0.6));
    const v = Math.round(lerp(it.from ?? 0, it.to, E.out(p)));
    el.textContent = (it.prefix ?? '') + v.toLocaleString('th-TH') + (it.suffix ?? '');
    UPDATE.text(el, { ...it, anim: it.anim ?? 'pop' }, t);
  },
  note(el, it, t) {
    const L = life(it, t);
    el.style.display = L.visible ? '' : 'none';
    el.style.transform = `translate(${anchorShift(it)},-50%)`;
    el.style.opacity = 0.9 * E.out(L.pin) * (1 - L.pout);
  },
  title(el, it, t) { UPDATE.text(el, { ...it, anim: it.anim ?? 'slide' }, t); },
  image(el, it, t) { UPDATE.text(el, { ...it, anim: it.anim ?? 'pop' }, t); },
  caption(el, it, t) {
    if (it.mute?.some(([a, b]) => t >= a && t < b)) { el.style.display = 'none'; return; }   // a whole-frame scene is on
    const st = it.style ?? 'premium', gap = 0.06;
    let any = false;
    it._lines.forEach((ln, li) => {
      // only one line at a time: the blur-out is cut short when the next line follows straight away
      const next = it._lines[li + 1], room = next ? next.t0 - ln.t1 : 9;
      const outDur = st === 'premium' ? clamp(room, 0, 0.35) : 0;
      const on = t >= ln.t0 - 0.02 && t < ln.t1 + (st === 'premium' ? outDur : gap) && !(next && t >= next.t0 - 0.02);
      ln.el.style.display = on ? '' : 'none';
      if (!on) return;
      any = true;
      ln.el.style.transform = 'translate(-50%,-50%)';
      const pout = outDur > 0 ? clamp((t - ln.t1) / outDur) : 0;
      ln.el.style.filter = pout > 0 ? `blur(${pout * 14}px)` : '';
      ln.el.style.opacity = 1 - pout;
      if (st === 'box') { ln.el.style.background = 'rgba(10,12,16,.42)'; ln.el.style.backdropFilter = 'blur(14px)'; ln.el.style.padding = '.18em .5em .24em'; ln.el.style.borderRadius = '.4em'; }
      if (st === 'glass') { ln.el.style.background = 'rgba(255,255,255,.16)'; ln.el.style.backdropFilter = 'blur(16px) saturate(1.3)'; ln.el.style.border = '1px solid rgba(255,255,255,.3)'; ln.el.style.padding = '.16em .55em .22em'; ln.el.style.borderRadius = '1em'; }
      if (st === 'minimal' || st === 'glass') { const q = clamp((t - ln.t0 + 0.02) / 0.22); ln.el.style.opacity = E.out(q) * (1 - pout); ln.el.style.transform = `translate(-50%,-50%) translateY(${lerp(10, 0, E.out(q))}px)`; }
      ln.spans.forEach((w, i) => {
        const since = t - (st === 'karaoke' ? w.at : ln.t0 + i * 0.045);
        const spoken = t >= w.at;
        const active = spoken && (i === ln.spans.length - 1 || t < ln.spans[i + 1].at);
        if (st === 'premium') {
          const q = clamp(since / 0.4);
          revealWord(w.s, q, active ? 1.06 : 1);
          w.s.style.opacity = spoken || q > 0 ? (spoken ? 1 : 0.72) : 0;
        } else if (st === 'karaoke') {
          w.s.style.opacity = spoken ? 1 : 0.45;
          w.s.style.color = active && !w.key ? col('accent') : '';
        } else if (st === 'pop') {
          const f = (t - w.at) * P.fps;
          const sc = f < 0 ? 0 : f < 3 ? lerp(0.95, 1.05, f / 3) : f < 5 ? lerp(1.05, 1, (f - 3) / 2) : 1;
          w.s.style.transform = `scale(${sc})`; w.s.style.opacity = f < 0 ? 0 : 1;
        } else if (st === 'highlight') {
          // the word being said sits on a brand-colour pill (Hormozi style)
          w.s.style.opacity = spoken ? 1 : 0.55;
          const on = active && w.s.textContent.trim();
          w.s.style.background = on ? col('accent') : 'transparent';
          if (w.base === undefined) w.base = w.s.style.color;
          w.s.style.color = on ? (isLight(col('accent')) ? '#141414' : '#ffffff') : w.base;
          w.s.style.borderRadius = '.18em';
          w.s.style.padding = '0 .1em';
          w.s.style.margin = '0 -.1em';
          w.s.style.transform = on ? 'scale(1.06)' : '';
          w.s.style.textShadow = on ? 'none' : '';
        } else if (st === 'word') {
          // one word at a time, big
          const show = active || (!spoken && i === 0 && t >= ln.t0);
          w.s.parentNode.style.display = show ? '' : 'none';
          const f = (t - w.at) * P.fps;
          const sc = f < 0 ? 1 : f < 3 ? lerp(0.9, 1.08, f / 3) : f < 5 ? lerp(1.08, 1, (f - 3) / 2) : 1;
          w.s.style.transform = `scale(${sc})`;
        } else if (st === 'minimal' || st === 'glass') {
          w.s.style.opacity = 1;
        } else {
          w.s.style.opacity = clamp((t - w.at + 0.1) / 0.15);
        }
      });
    });
    el.style.display = any ? '' : 'none';
  },
  ring(el, it, t) {
    const L = life(it, t);
    el.style.display = L.visible ? '' : 'none';
    el.style.opacity = E.out(L.pin) * (1 - L.pout);
    el.style.transform = `scale(${lerp(0.85, 1, E.out(L.pin))})`;
    it._g.setAttribute('transform', `rotate(${(it.start ?? 0) + (it.spin ?? 25) * L.local})`);
  },
  bar(el, it, t) {
    const L = life(it, t);
    el.style.display = L.visible ? '' : 'none';
    const out = L.pout > 0 ? 1 - E.out(L.pout) : 1;
    el.style.transform = `scaleX(${E.outExpo(L.pin) * out})`;
  },
  dot(el, it, t) {
    // keyframes: [{t, x, y, r, ease}] the dot travels between them
    const k = it.keys;
    let a = k[0], b = k[0];
    for (let i = 0; i < k.length; i++) { if (k[i].t <= t) { a = k[i]; b = k[i + 1] || k[i]; } }
    if (t < k[0].t) { el.style.display = 'none'; return; }
    el.style.display = '';
    const span = Math.max(0.0001, b.t - a.t);
    const p = b === a ? 1 : E[b.ease ?? 'inOut'](clamp((t - a.t) / span));
    const x = lerp(a.x, b.x, p) * W, y = lerp(a.y, b.y, p) * H, r = lerp(a.r ?? 24, b.r ?? a.r ?? 24, p);
    el.style.width = el.style.height = 2 * r + 'px';
    el.style.left = x - r + 'px';
    el.style.top = y - r + 'px';
    el.style.background = col(b.color ?? a.color ?? it.color ?? 'dot');
  },
  grid(el, it, t) {
    const L = life(it, t);
    el.style.display = L.visible ? '' : 'none';
    it._dots.forEach((d, i) => {
      const q = clamp((L.local - i * (it.stagger ?? 0.03)) / 0.3);
      d.style.transform = `scale(${E.back(q)})`;
      d.style.opacity = (1 - L.pout);
    });
  },
  halftone(el, it, t) {
    const L = life(it, t);
    el.style.display = L.visible ? '' : 'none';
    if (!L.visible || !it._lum) return;
    const g = el.getContext('2d');
    g.clearRect(0, 0, el.width, el.height);
    g.fillStyle = col(it.color ?? 'ink');
    const cell = it._cell, cx = el.width / 2, cy = el.height / 2, maxD = Math.hypot(cx, cy);
    const rev = (it.revealDur ?? 1.2);
    for (const q of it._lum) {
      const px = q.x * cell + cell / 2, py = q.y * cell + cell / 2;
      const d = Math.hypot(px - cx, py - cy) / maxD;
      const k = E.out(clamp((L.local - d * rev * 0.6) / (rev * 0.5)));
      const rad = (1 - q.v) * cell * 0.55 * k * (1 - L.pout);
      if (rad < 0.4) continue;
      g.beginPath(); g.arc(px, py, rad, 0, Math.PI * 2); g.fill();
    }
  },
};

// camera on the footage (base + person move together, text stays put):
// plan.cuts = [{t, fx}] fx = punch | whip | flash | shake | zoom | glitch | cut
// plan.punchIn = true: every other segment sits 9% closer, so jump cuts look intended
// plan.drift = 0.012: slow push-in inside each segment
function hash(n) { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }
function camera(t) {
  if (P.calm?.some(([a, b]) => t >= a - 0.05 && t < b + 0.05)) return { sc: 1, tx: 0, ty: 0, rot: 0, blur: 0, flash: 0, glitch: 0, mono: 0, dark: 0 };
  const cuts = (P.cuts || []).map(c => (typeof c === 'number' ? { t: c, fx: 'cut' } : c)).sort((a, b) => a.t - b.t);
  let seg = 0, last = null, next = null;
  for (const c of cuts) { if (c.t <= t) { seg++; last = c; } else if (!next) next = c; }
  const segStart = last ? last.t : 0;
  let sc = 1 + (P.drift ?? 0.012) * Math.min(t - segStart, 6), tx = 0, ty = 0, rot = 0, blur = 0, flash = 0, glitch = 0;
  if (P.punchIn && seg % 2 === 1) sc *= 1.09;
  const dt = last ? t - last.t : 99, pre = next ? next.t - t : 99;
  const fxIn = last?.fx, fxOut = next?.fx;
  if (fxIn === 'punch' && dt < 0.35) { const k = 1 - E.out(dt / 0.35); sc *= 1 + 0.16 * k; blur = 3 * k; }
  if (fxIn === 'whip' && dt < 0.3) { const k = 1 - E.outExpo(dt / 0.3); tx = (last.dir ?? 1) * -0.35 * W * k; blur = 26 * k; }
  if (fxOut === 'whip' && pre < 0.15) { const k = 1 - pre / 0.15; tx = (next.dir ?? 1) * 0.35 * W * k * k; blur = 26 * k; }
  if (fxIn === 'flash' && dt < 0.22) flash = 0.85 * (1 - dt / 0.22);
  if (fxIn === 'shake' && dt < 0.4) { const k = 1 - dt / 0.4, f = Math.floor(t * P.fps); tx = (hash(f) - 0.5) * 40 * k; ty = (hash(f + 7) - 0.5) * 40 * k; rot = (hash(f + 3) - 0.5) * 2 * k; }
  if (fxIn === 'zoom' && dt < 0.3) { const k = 1 - E.out(dt / 0.3); sc *= 1 + 0.45 * k; blur = 14 * k; }
  if (fxOut === 'zoom' && pre < 0.2) { const k = 1 - pre / 0.2; sc *= 1 + 0.35 * k * k; blur = 12 * k; }
  if (fxIn === 'glitch' && dt < 0.2) { glitch = 1 - dt / 0.2; tx = (hash(Math.floor(t * P.fps)) - 0.5) * 30 * glitch; }
  let mono = 0, dark = 0;
  if (fxIn === 'blur' && dt < 0.4) blur = 18 * (1 - E.out(dt / 0.4));
  if (fxOut === 'blur' && pre < 0.12) blur = 12 * (1 - pre / 0.12);
  if (fxIn === 'spin' && dt < 0.3) { const k = 1 - E.outExpo(dt / 0.3); rot = (last.dir ?? 1) * 14 * k; sc *= 1 + 0.25 * k; blur = 16 * k; }
  if (fxOut === 'spin' && pre < 0.12) { const k = 1 - pre / 0.12; rot = (next.dir ?? 1) * -10 * k * k; blur = 14 * k; }
  if (fxIn === 'dip' && dt < 0.16) dark = 1 - E.out(dt / 0.16);
  if (fxOut === 'dip' && pre < 0.1) dark = 1 - pre / 0.1;
  if (fxIn === 'mono' && dt < 0.7) mono = dt < 0.45 ? 1 : 1 - (dt - 0.45) / 0.25;
  // plan.veil [{t0, t1, blur}]: the picture sits blurred and glowing under a question card, then clears in 0.3 s
  let veil = 0;
  for (const v of P.veil || []) if (t >= v.t0 && t < v.t1 + 0.3) { veil = t < v.t1 ? 1 : 1 - E.out((t - v.t1) / 0.3); blur = Math.max(blur, (v.blur ?? 14) * veil); }
  // strength: settings cuts.strength scales every move (0.5 gentle … 1.5 wild)
  const s = P.cutStrength ?? 1;
  if (s !== 1) { tx *= s; ty *= s; rot *= s; blur *= s; flash = Math.min(1, flash * s); sc = 1 + (sc - 1) * (sc > 1.1 ? s : 1); }
  return { sc, tx, ty, rot, blur, flash, glitch, mono, dark, veil };
}
function applyCamera(t) {
  const c = camera(t);
  const tr = `translate(${c.tx}px,${c.ty}px) rotate(${c.rot}deg) scale(${c.sc})`;
  let f = c.blur ? `blur(${c.blur.toFixed(1)}px)` : '';
  if (c.glitch) f += ` drop-shadow(${-10 * c.glitch}px 0 0 rgba(255,0,60,.7)) drop-shadow(${10 * c.glitch}px 0 0 rgba(0,220,255,.7))`;
  if (c.mono) f += ` grayscale(${c.mono}) contrast(${1 + 0.15 * c.mono})`;
  if (c.veil) f += ` brightness(${1 + 0.1 * c.veil}) saturate(${1 + 0.15 * c.veil}) drop-shadow(${-6 * c.veil}px 0 0 rgba(255,0,60,.4)) drop-shadow(${6 * c.veil}px 0 0 rgba(0,220,255,.4))`;
  if (P.previewFilter) f = `${P.previewFilter} ${f}`;   // picture adjustments in the web preview (the renderer bakes them into the frames)
  for (const id of ['base', 'person']) { const el = $(id); el.style.transform = tr; el.style.filter = f; }
  return c;
}

// background colour fields: [{t, color, wipe:'cut'|'circle'|'up', x, y, dur}]
function buildBg() {
  const host = $('bg');
  host.innerHTML = '';
  bgLayers = (P.bg || []).map(b => {
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;inset:0;background:${col(b.color)}`;
    host.appendChild(d);
    return { el: d, b };
  });
}
function updateBg(t) {
  for (const { el, b } of bgLayers) {
    const p = clamp((t - (b.t ?? 0)) / (b.dur ?? 0.55));
    if (t < (b.t ?? 0)) { el.style.display = 'none'; continue; }
    el.style.display = '';
    const w = b.wipe ?? 'cut';
    if (w === 'circle') el.style.clipPath = `circle(${E.inOut(p) * 150}% at ${(b.x ?? 0.5) * 100}% ${(b.y ?? 0.5) * 100}%)`;
    else if (w === 'up') el.style.clipPath = `inset(${(1 - E.inOut(p)) * 100}% 0 0 0)`;
    else el.style.clipPath = '';
  }
}

// film grain and vignette, seeded per frame so renders repeat exactly
let fxNoise = null;
function drawFx(t) {
  const c = $('fx'), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  if (P.vignette) {
    const grd = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, `rgba(0,0,0,${P.vignette})`);
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
  }
  if (P.grain) {
    const s = 1.5, nw = Math.ceil(W / s), nh = Math.ceil(H / s);
    if (!fxNoise) { fxNoise = document.createElement('canvas'); fxNoise.width = nw; fxNoise.height = nh; }
    const ng = fxNoise.getContext('2d'), id = ng.createImageData(nw, nh);
    let seed = Math.floor(t * P.fps) * 9301 + 49297;
    for (let i = 0; i < id.data.length; i += 4) {
      seed = (seed * 9301 + 49297) % 233280;
      const v = 128 + (seed / 233280 - 0.5) * 255 * P.grain;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255;
    }
    ng.putImageData(id, 0, 0);
    const gc = $('grain').getContext('2d');
    gc.clearRect(0, 0, W, H);
    gc.imageSmoothingEnabled = true;
    gc.drawImage(fxNoise, 0, 0, W, H);
  }
}

async function initSegmenter() {
  const { FilesetResolver, ImageSegmenter } = await import('/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks('/node_modules/@mediapipe/tasks-vision/wasm');
  seg = await ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/models/selfie_segmenter.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true,
  });
}

// person cut-out: confidence mask → smoothed alpha → frame masked into the person layer
const maskCanvas = document.createElement('canvas');
function cutout(img) {
  const res = seg.segment(img);
  const m = res.confidenceMasks[0];
  const mw = m.width, mh = m.height, f = m.getAsFloat32Array();
  if (!prevMask) {
    // decide once which way the mask points: the middle of the frame should be the person
    let mid = 0, edge = 0;
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
      const v = f[y * mw + x];
      if (Math.abs(x - mw / 2) < mw * 0.12 && Math.abs(y - mh * 0.45) < mh * 0.12) mid += v; else if (x < 3 || x > mw - 4) edge += v;
    }
    invertMask = mid / (mw * mh * 0.0576) < edge / (6 * mh);
    prevMask = new Float32Array(f.length);
    for (let i = 0; i < f.length; i++) prevMask[i] = invertMask ? 1 - f[i] : f[i];
  }
  maskCanvas.width = mw; maskCanvas.height = mh;
  const g = maskCanvas.getContext('2d'), id = g.createImageData(mw, mh);
  const k = P.maskSmooth ?? 0.45;
  for (let i = 0; i < f.length; i++) {
    const v = invertMask ? 1 - f[i] : f[i];
    prevMask[i] = prevMask[i] * k + v * (1 - k);
    const a = clamp((prevMask[i] - 0.35) / 0.3);
    id.data[i * 4 + 3] = a * a * (3 - 2 * a) * 255;
  }
  g.putImageData(id, 0, 0);
  m.close?.();
  const pc = $('person'), pg = pc.getContext('2d');
  pg.globalCompositeOperation = 'source-over';
  pg.clearRect(0, 0, W, H);
  pg.drawImage(img, 0, 0, W, H);
  pg.globalCompositeOperation = 'destination-in';
  pg.filter = `blur(${P.maskFeather ?? 2}px)`;
  pg.drawImage(maskCanvas, 0, 0, W, H);
  pg.filter = 'none';
  pg.globalCompositeOperation = 'source-over';
}

window.DK = {
  async load(plan) {
    P = plan;
    P.colors = { ink: '#ffffff', accent: '#ff3b30', dot: '#ff2d87', paper: '#ffffff', ...(P.colors || {}) };
    W = P.width; H = P.height;
    const st = $('stage');
    st.style.width = W + 'px'; st.style.height = H + 'px';
    // resizing a canvas wipes it: only when the size really changes (the web preview reloads plans in place)
    for (const id of ['base', 'person', 'fx', 'grain']) if ($(id).width !== W || $(id).height !== H) { $(id).width = W; $(id).height = H; }
    buildBg();
    for (const id of ['behind', 'front']) $(id).innerHTML = '';
    if (P.cutout || (P.items || []).some(it => it.cutout)) await initSegmenter();
    items = (P.items || []).map(it => {
      const el = BUILD[it.type](it);
      $(it.layer === 'behind' ? 'behind' : 'front').appendChild(el);
      return { el, it };
    });
    await document.fonts.ready;
    await Promise.all(items.map(x => x.it._ready).filter(Boolean));
    // fitW: shrink the font until the text is no wider than fitW × frame width
    for (const { el, it } of items) {
      if (!it.fitW) continue;
      const w = el.getBoundingClientRect().width, max = it.fitW * W;
      if (w > max) el.style.fontSize = (parseFloat(el.style.fontSize) * max / w).toFixed(1) + 'px';
    }
    return true;
  },
  async renderAt(t, frameUrl) {
    if (frameUrl && P.video) {
      const img = await loadImage(frameUrl);
      imgCache.delete(frameUrl);
      const bg = $('base').getContext('2d');
      bg.drawImage(img, 0, 0, W, H);
      // scrim: dark gradients at the top/bottom so small text reads over bright footage
      for (const [edge, amt] of Object.entries(P.scrim || {})) {
        const h = H * (P.scrimSize?.[edge] ?? 0.28);
        const g = edge === 'top' ? bg.createLinearGradient(0, 0, 0, h) : bg.createLinearGradient(0, H, 0, H - h);
        g.addColorStop(0, `rgba(0,0,0,${amt})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        bg.fillStyle = g; bg.fillRect(0, edge === 'top' ? 0 : H - h, W, h);
      }
      if (seg && P.cutout) cutout(img);
    }
    const cam = P.video ? applyCamera(t) : { flash: 0 };
    updateBg(t);
    for (const { el, it } of items) UPDATE[it.type](el, it, t);
    drawFx(t);
    if (cam.flash) { const g = $('fx').getContext('2d'); g.fillStyle = `rgba(255,255,255,${cam.flash})`; g.fillRect(0, 0, W, H); }
    if (cam.dark) { const g = $('fx').getContext('2d'); g.fillStyle = `rgba(0,0,0,${cam.dark})`; g.fillRect(0, 0, W, H); }
    return true;
  },
  // person matte of one frame as a grey PNG (for FX engine, instead of its slow IS-Net pass)
  async maskAt(url, w = 540, h = 960) {
    if (!seg) await initSegmenter();
    const img = await loadImage(url); imgCache.delete(url);
    const m = seg.segment(img).confidenceMasks[0], mw = m.width, mh = m.height, f = m.getAsFloat32Array();
    let mid = 0; for (let y = Math.floor(mh * 0.35); y < mh * 0.65; y++) for (let x = Math.floor(mw * 0.4); x < mw * 0.6; x++) mid += f[y * mw + x];
    const inv = mid / (mw * mh * 0.06) < 0.5;
    const c = document.createElement('canvas'); c.width = mw; c.height = mh;
    const g = c.getContext('2d'), id = g.createImageData(mw, mh);
    for (let i = 0; i < f.length; i++) { const a = clamp(((inv ? 1 - f[i] : f[i]) - 0.3) / 0.4), v = a * a * (3 - 2 * a) * 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
    g.putImageData(id, 0, 0); m.close?.();
    const o = document.createElement('canvas'); o.width = w; o.height = h;
    const og = o.getContext('2d'); og.filter = 'blur(1.5px)'; og.drawImage(c, 0, 0, w, h);
    return o.toDataURL('image/png');
  },
  // where is the head? one segmentation per sample frame → top of the person, centre of the head band.
  // Returns [{t, x, y, top, w}] in 0–1 units (null where no person is found). Used to place text behind the head.
  // A sample with url2 (the same shot a few frames later) is also asked how well a cut-out would hold there
  // (lib/bgcheck.mjs): flick = how much the two mattes disagree, move = how much what is not the person changed,
  // soft = how much of the matte the model is unsure about.
  async probeHeads(samples) {
    if (!seg) await initSegmenter();
    const out = [];
    const grey = (img, w, h) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data, y = new Float32Array(w * h);
      for (let i = 0; i < y.length; i++) y[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      return y;
    };
    for (const { t, url, url2 } of samples) {
      const img = await loadImage(url); imgCache.delete(url);
      const m = seg.segment(img).confidenceMasks[0], mw = m.width, mh = m.height, f = Float32Array.from(m.getAsFloat32Array());
      let hold = null;
      if (url2) {
        const img2 = await loadImage(url2); imgCache.delete(url2);
        const m2 = seg.segment(img2).confidenceMasks[0], f2 = m2.getAsFloat32Array();
        let midA = 0; for (let y = Math.floor(mh * 0.35); y < mh * 0.65; y++) for (let x = Math.floor(mw * 0.4); x < mw * 0.6; x++) midA += f[y * mw + x];
        const invA = midA / (mw * mh * 0.06) < 0.5;
        const ya = grey(img, mw, mh), yb = grey(img2, mw, mh);
        let inter = 0, uni = 0, per = 0, unsure = 0, diff = 0, bgN = 0;
        const rows = Math.floor(mh * 0.76);   // below that: subtitles, cards and the platforms' own buttons
        for (let i = 0; i < f.length; i++) {
          const a = invA ? 1 - f[i] : f[i], b = invA ? 1 - f2[i] : f2[i], A = a > 0.5, B = b > 0.5;
          if (A && B) inter++;
          if (A || B) uni++;
          if (A) per++;
          if (a > 0.15 && a < 0.85) unsure++;
          if (i < rows * mw && a < 0.1 && b < 0.1) { diff += Math.abs(ya[i] - yb[i]); bgN++; }
        }
        hold = { flick: +(uni ? 1 - inter / uni : 0).toFixed(4), move: +(bgN ? diff / bgN / 255 : 0).toFixed(4), soft: +(per ? unsure / per : 0).toFixed(4) };
        m2.close?.();
      }
      // orientation: person = the side that owns the middle of the frame
      let mid = 0; for (let y = Math.floor(mh * 0.35); y < mh * 0.65; y++) for (let x = Math.floor(mw * 0.4); x < mw * 0.6; x++) mid += f[y * mw + x];
      const inv = mid / (mw * mh * 0.06) < 0.5;
      const v = i => (inv ? 1 - f[i] : f[i]) > 0.5;
      let top = -1;
      for (let y = 0; y < mh && top < 0; y++) { let n = 0; for (let x = 0; x < mw; x++) if (v(y * mw + x)) n++; if (n > mw * 0.04) top = y; }
      if (top < 0) { out.push({ t, x: null, ...(hold ?? {}) }); m.close?.(); continue; }
      const band = Math.round(mh * 0.11); let sx = 0, n = 0, minx = mw, maxx = 0;
      for (let y = top; y < Math.min(mh, top + band); y++) for (let x = 0; x < mw; x++) if (v(y * mw + x)) { sx += x; n++; minx = Math.min(minx, x); maxx = Math.max(maxx, x); }
      out.push({ t, x: +(sx / n / mw).toFixed(3), y: +((top + band * 0.75) / mh).toFixed(3), top: +(top / mh).toFixed(3), w: +((maxx - minx) / mw).toFixed(3), ...(hold ?? {}) });
      m.close?.();
    }
    return out;
  },
};
// preview player (web panel): loops the plan in real time over a still frame and a pre-cut person picture
window.DK.play = async function (plan, opts = {}) {
  await window.DK.load(plan);
  const pv = plan.preview || {};
  const base = pv.base ? await loadImage(pv.base) : null, person = pv.person ? await loadImage(pv.person) : null;
  // a moving clip: picture on top, person matte below (one video keeps them frame-locked); its clock drives the text
  let video = null, vw = 0, vh = 0, oc, om, ocg, omg;
  if (pv.video) {
    video = document.createElement('video');
    Object.assign(video, { src: pv.video, muted: true, loop: true, playsInline: true, preload: 'auto' });
    await new Promise(r => { video.oncanplay = r; video.onerror = r; video.load(); });
    vw = video.videoWidth; vh = video.videoHeight / 2;
    if (!vw) video = null;   // the clip did not load: fall back to the still picture (pv.base) below
  }
  if (video) {
    oc = document.createElement('canvas'); om = document.createElement('canvas');
    oc.width = om.width = vw; oc.height = om.height = vh;
    ocg = oc.getContext('2d', { willReadFrequently: true }); omg = om.getContext('2d', { willReadFrequently: true });
    video.play().catch(() => {});
  }
  const len = opts.loop ?? plan.duration;
  let t0 = performance.now() - (opts.start ?? 0) * 1000;   // start: open on a later moment (a card preview opens where its look shows)
  const tick = async () => {
    const t = video ? video.currentTime : ((performance.now() - t0) / 1000) % len;
    if (video && vw) {
      $('base').getContext('2d').drawImage(video, 0, 0, vw, vh, 0, 0, W, H);
      ocg.drawImage(video, 0, 0, vw, vh, 0, 0, vw, vh); omg.drawImage(video, 0, vh, vw, vh, 0, 0, vw, vh);
      const px = ocg.getImageData(0, 0, vw, vh), mk = omg.getImageData(0, 0, vw, vh).data;
      for (let i = 3; i < px.data.length; i += 4) px.data[i] = mk[i - 3];
      ocg.putImageData(px, 0, 0);
      const g = $('person').getContext('2d'); g.clearRect(0, 0, W, H); g.drawImage(oc, 0, 0, W, H);
    }
    if (base && !video) $('base').getContext('2d').drawImage(base, 0, 0, W, H);
    if (person && !video) { const g = $('person').getContext('2d'); g.clearRect(0, 0, W, H); g.drawImage(person, 0, 0, W, H); }
    const cam = applyCamera(t);
    updateBg(t);
    for (const { el, it } of items) UPDATE[it.type](el, it, t);
    drawFx(t);
    if (cam.flash) { const g = $('fx').getContext('2d'); g.fillStyle = `rgba(255,255,255,${cam.flash})`; g.fillRect(0, 0, W, H); }
    if (cam.dark) { const g = $('fx').getContext('2d'); g.fillStyle = `rgba(0,0,0,${cam.dark})`; g.fillRect(0, 0, W, H); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const layers = ['behind', 'front'].map($);
  for (const l of layers) l.style.transition = 'opacity .18s ease';
  const wait = ms => new Promise(r => setTimeout(r, ms));
  return {
    restart() { t0 = performance.now(); if (video) { video.currentTime = 0; video.play().catch(() => {}); } },
    // a new plan on the same picture and clock: the text fades out, is rebuilt, fades back in (no reload, no black frame)
    async update(next) {
      for (const l of layers) l.style.opacity = 0;
      await wait(140);
      await window.DK.load(next);
      for (const l of layers) l.style.opacity = 1;
    },
  };
};

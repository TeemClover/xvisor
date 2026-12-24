// The Xircle app, drawn in code and set in motion: rings fill, numbers count, the camera glides from the phone to the cards and back.
// One file, no packages, Canvas 2D. The same code runs in three places: the page people open on a phone (ui/page.html), the renderer
// that writes the MP4 (tools/ui.mjs) and the tests. A picture is a function of time only: XircleUI.make(data).draw(ctx, W, H, t).
//
// The rule that matters: a number is drawn only when it is in the data, and at rest it is the very text that was typed in. What the
// screenshot does not show is left out, never made up. Field names: docs/xircle-ui.md
(function (root) {
  'use strict';
  const C = { ink: '#f5f7fa', dim: '#939ba8', faint: '#5d6572', green: '#6edc7d', blue: '#21a0de', cyan: '#4cc4f0', sky: '#7fbbea', gold: '#e6b05c', red: '#ea6d52', violet: '#8f66d4', indigo: '#7d86ea', grey: '#6b727d', lime: '#a5cf5a' };
  const TONE = { good: C.green, ok: C.gold, low: C.red, none: C.grey, green: C.green, gold: C.gold, orange: C.gold, red: C.red, blue: C.blue, cyan: C.cyan, violet: C.violet, purple: C.violet, indigo: C.indigo, grey: C.grey, gray: C.grey, lime: C.lime, white: C.ink };
  const tone = (c, d) => TONE[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
  const CW = 400, GAP = 20, PHONE = { w: 410, h: 852 };            // a card's width, the space between cards, the phone
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, u) => a + (b - a) * u;
  const io = u => { u = clamp(u); return u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
  const soft = u => { u = clamp(u); return u * u * (3 - 2 * u); }, out = u => 1 - Math.pow(1 - clamp(u), 4);
  const has = v => v !== undefined && v !== null && v !== '';
  const nOf = v => { const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? +m[0] : 0; };

  // the text of a value while it counts up; at the end it is exactly what was typed in
  function counting(v, k) {
    const s = String(v); if (k >= 1) return s;
    const clock = s.match(/^(\d+):(\d\d)$/);
    if (clock) { const m = Math.round((+clock[1] * 60 + +clock[2]) * k); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); }
    const hm = s.match(/^(\d+)(\s*h\D*)(\d+)(\s*m.*)$/i);
    if (hm) { const m = Math.round((+hm[1] * 60 + +hm[3]) * k); return Math.floor(m / 60) + hm[2] + String(m % 60).padStart(hm[3].length, '0') + hm[4]; }
    const m = s.match(/^([^\d]*)([\d,]+(?:\.\d+)?)(\D*)$/); if (!m) return s;
    const dec = (m[2].split('.')[1] || '').length, n = +m[2].replace(/,/g, '') * k, t = n.toFixed(dec);
    return m[1] + (m[2].includes(',') || n >= 10000 ? t.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : t) + m[3];
  }
  const rng = seed => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  function make(data, opt = {}) {
    const d = data || {}, img = opt.images || {}, FONT = opt.font || 'Kanit, "Noto Sans Thai", sans-serif';
    // a screenshot that is shorter than a whole screen (cropped by its owner) gets a phone of its own height
    let g = null; const PH = !d.home && img.screen ? { w: PHONE.w, h: clamp((PHONE.w - 22) * img.screen.height / img.screen.width + 22, 420, PHONE.h) } : PHONE;
    // ---------- small tools ----------
    const rr = (x, y, w, h, r) => { r = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    const face = (size, w) => `${w} ${size}px ${FONT}`;
    const width = (s, size, w = 500) => { g.font = face(size, w); return g.measureText(s).width; };
    function text(s, x, y, size, w = 500, color = C.ink, align = 'left', max = 0) {
      s = String(s); g.font = face(size, w);
      if (max) { let m = g.measureText(s).width; if (m > max) { size = Math.max(size * .72, size * max / m); g.font = face(size, w); while (s.length > 2 && g.measureText(s).width > max) s = s.slice(0, -2) + '…'; } }
      g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillStyle = color; g.fillText(s, x, y); return g.measureText(s).width;
    }
    // a value with its small unit; right = the unit ends at x
    function value(v, unit, x, y, size, k, { color = C.ink, w = 600, right = false, max = 0, uc = C.dim } = {}) {
      const full = String(v), s = counting(v, k); let us = Math.max(10.5, size * (/^%$/.test(unit || '') ? .62 : .58)), gap = unit ? (unit === '%' ? 1 : size * .2) : 0;
      let vw = Math.max(width(full, size, w), width(s, size, w)), uw = unit ? width(unit, us, 400) : 0;
      if (max && vw + gap + uw > max) { const q = max / (vw + gap + uw); size *= q; us *= q; gap *= q; vw *= q; uw *= q; }
      const x0 = right ? x - vw - gap - uw : x;
      text(s, right ? x0 + vw : x0, y, size, w, color, right ? 'right' : 'left');
      if (unit) text(unit, x0 + vw + gap, y, us, 400, uc);
      return vw + gap + uw;
    }
    function panel(x, y, w, h, r = 26, lift = true) {
      if (lift) { g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 34 * g.__z; g.shadowOffsetY = 14 * g.__z; }
      const q = g.createLinearGradient(x, y, x + w * .35, y + h); q.addColorStop(0, lift ? '#262a33' : '#2a2e37'); q.addColorStop(1, lift ? '#191c22' : '#1f232a');
      g.fillStyle = q; rr(x, y, w, h, r); g.fill(); if (lift) g.restore();
      const l = g.createLinearGradient(x, y, x, y + h); l.addColorStop(0, 'rgba(255,255,255,.13)'); l.addColorStop(.35, 'rgba(255,255,255,.03)'); l.addColorStop(1, 'rgba(255,255,255,.02)');
      g.strokeStyle = l; g.lineWidth = 1; rr(x + .5, y + .5, w - 1, h - 1, r); g.stroke();
    }
    function ring(cx, cy, r, th, share, color, k, glow = true) {
      const a0 = -Math.PI / 2, a = clamp(share) * k * Math.PI * 2;
      g.lineWidth = th; g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,.09)'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke();
      if (a < .012) return;
      g.save(); if (glow) { g.shadowColor = color; g.shadowBlur = th * .8 * g.__z; }
      g.strokeStyle = color; g.beginPath(); g.arc(cx, cy, r, a0, a0 + Math.max(.02, a)); g.stroke(); g.restore();
      // a lighter head: the eye follows it while the ring fills
      const hx = cx + Math.cos(a0 + a) * r, hy = cy + Math.sin(a0 + a) * r, q = g.createRadialGradient(hx, hy, 0, hx, hy, th);
      q.addColorStop(0, `rgba(255,255,255,${.5 * (1 - k) + .16})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.save(); g.beginPath(); g.arc(hx, hy, th / 2, 0, 7); g.clip(); g.fillStyle = q; g.fillRect(hx - th, hy - th, th * 2, th * 2); g.restore();
    }
    const bar = (x, y, w, h, share, color, k, back = 'rgba(255,255,255,.09)') => { g.fillStyle = back; rr(x, y, w, h, h / 2); g.fill(); const f = clamp(share) * k * w; if (f > .5) { g.fillStyle = color; rr(x, y, Math.max(h, f), h, h / 2); g.save(); g.clip(); g.fillRect(x, y, f, h); g.restore(); } };
    const chev = (x, y, s = 5, dir = 1, c = C.dim) => { g.strokeStyle = c; g.lineWidth = 1.7; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x - s / 2 * dir, y - s); g.lineTo(x + s / 2 * dir, y); g.lineTo(x - s / 2 * dir, y + s); g.stroke(); };
    const dot = (x, y, c, r = 3.6) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    const pic = (im, x, y, w, h, r, sx = 0, sy = 0, sw = im.width, sh = im.height) => { g.save(); rr(x, y, w, h, r); g.clip(); const q = Math.max(w / sw, h / sh), cw = w / q, ch = h / q; g.drawImage(im, sx + (sw - cw) / 2, sy + (sh - ch) / 2, cw, ch, x, y, w, h); g.restore(); };
    const kk = (k, i, n) => out((k * (1 + .12 * n) - .12 * i));     // the i-th of n things in a card starts a little later
    const scoreColor = s => s >= 67 ? C.green : s >= 34 ? C.gold : C.red;

    // ---------- the cards: { h: its height, draw(w, h, k, t) at 0,0 } ----------
    const CARD = {
      // EAT / MOVE (a tile that fills up) and SLEEP / HABITS (a ring): a score and what it is made of
      score(c) {
        const rows = (c.rows || []).slice(0, 6), rh = 35, h = Math.max(206, 92 + rows.length * rh + 26), ringed = c.shape ? c.shape === 'ring' : /sleep|habit|นอน|นิสัย/i.test(c.title || '');
        return { h, draw(w, H, k, t) {
          panel(0, 0, w, H);
          const L = 142, s = nOf(c.score), col = tone(c.color, ringed ? scoreColor(s) : C.blue);
          if (ringed) { ring(24 + 58, H / 2, 54, 18, s / 100, col, out(k)); value(c.score, '%', 82 - width(String(c.score), 36, 600) / 2 - 8, H / 2 + 13, 36, out(k)); }
          else { const y = 26, th = H - 52, f = th * clamp(s / 100) * out(k); g.save(); rr(22, y, 116, th, 22); g.clip(); g.fillStyle = '#31363f'; g.fillRect(22, y, 116, th); const q = g.createLinearGradient(0, y + th - f, 0, y + th); q.addColorStop(0, col === C.blue ? '#2fb0ee' : col); q.addColorStop(1, col === C.blue ? '#1b8fcb' : col); g.fillStyle = q; rr(22, y + th - f, 116, f + 30, 20); g.fill(); g.restore();
            const vw = width(String(c.score), 44, 600) + width('%', 27, 400) + 1; value(c.score, '%', 80 - vw / 2, H / 2 + 16, 44, out(k), { uc: C.ink }); }
          const title = String(c.title || '').split(/\s+/), x = L + 22;
          text(title[0], x, 45, 19, 600); if (title.length > 1) text(title.slice(1).join(' '), x, 66, 19, 600);
          const py = title.length > 1 ? 80 : 62, ph = H - py - 20; if (!rows.length) return;
          panel(x - 6, py, w - x - 14, ph, 18, false);
          rows.forEach((r, i) => { const y = py + ph / rows.length * (i + .5), a = kk(k, i, rows.length); g.globalAlpha = .25 + .75 * a;
            dot(x + 11, y, tone(r[3], C.green)); text(r[0], x + 24, y + 5, 14, 400, '#c6ccd6', 'left', (w - x - 40) * .56); value(r[1], r[2], w - 34, y + 6, 17, a, { right: true, max: (w - x - 40) * .46 });
            if (i) { g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 8, py + ph / rows.length * i); g.lineTo(w - 34, py + ph / rows.length * i); g.stroke(); } g.globalAlpha = 1; });
        } };
      },
      food(c) {
        const ph = c.photo && img[c.photo], m = ['protein', 'carbs', 'fat'].filter(n => has(c[n])), kc = { protein: 4, carbs: 4, fat: 9 }, all = m.length === 3;
        const NAME = { protein: 'โปรตีน', carbs: 'คาร์บ', fat: 'ไขมัน' }, COL = { protein: C.lime, carbs: C.cyan, fat: C.gold };
        const top = ph ? 94 : 70, h = top + 24 + (has(c.kcal) ? 62 : 0) + (m.length ? 78 : 0) + (all ? 52 : 0);
        return { h, draw(w, H, k) {
          panel(0, 0, w, H); let y = 24, x = 24;
          if (ph) { pic(ph, 24, y, 76, 76, 16); x = 116; }
          text(c.head || 'มื้อนี้', x, y + 20, 14, 400, C.dim); if (c.time) text(c.time, w - 24, y + 20, 14, 400, C.dim, 'right');
          text(c.name || '', x, y + 50, 21, 600, C.ink, 'left', w - x - 24); y += top;
          if (has(c.kcal)) { value(c.kcal, 'kcal', 24, y + 40, 46, out(k)); y += 62; }
          if (m.length) { const cw = (w - 48 - 12 * (m.length - 1)) / m.length; m.forEach((n, i) => { const X = 24 + i * (cw + 12); panel(X, y, cw, 66, 14, false); text(NAME[n], X + 12, y + 23, 13.5, 400, '#c6ccd6'); value(c[n], 'g', X + 12, y + 53, 25, kk(k, i, 3), { color: COL[n], max: cw - 22 }); }); y += 78; }
          if (all) { const e = m.map(n => nOf(c[n]) * kc[n]), S = e.reduce((a, b) => a + b, 0) || 1, W = (w - 48) * out(k); let X = 24; g.save(); rr(24, y + 6, w - 48, 14, 7); g.clip(); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(24, y, w, 30); m.forEach((n, i) => { g.fillStyle = COL[n]; g.fillRect(X, y + 6, e[i] / S * W + 1, 14); X += e[i] / S * W; }); g.restore();
            let a = 24; m.forEach((n, i) => { const p = Math.round(e[i] / S * 100); if (e[i] / S > .1) text(Math.round(p * out(k)) + '%', a, y + 40, 13, 400, C.dim); a += e[i] / S * (w - 48); }); }
        } };
      },
      // rows of label + value, and the heart-rate zones of a training
      training(c) {
        const rows = (c.rows || []).slice(0, 5), z = (c.zones || []).slice(0, 5), h = 66 + rows.length * 34 + (z.length ? 14 + z.length * 41 : 0) + 14, ZC = ['#e4583c', '#f0a06a', '#4d6be8', '#8f97f0', '#7a818c'];
        return { h, draw(w, H, k) {
          panel(0, 0, w, H); text(c.title || 'TRAINING', 24, 44, 19, 600, C.ink, 'left', w - 150); if (c.sub) text(c.sub, w - 24, 43, 14, 400, C.dim, 'right');
          let y = 62; rows.forEach((r, i) => { const a = kk(k, i, rows.length + z.length); g.globalAlpha = .25 + .75 * a; text(r[0], 24, y + 24, 15, 400, '#c6ccd6'); value(r[1], r[2], w - 24, y + 25, 18, a, { right: true }); g.globalAlpha = 1; y += 34; });
          if (z.length) y += 14; const mx = Math.max(...z.map(q => nOf(q.pct)), 1);
          z.forEach((q, i) => { const a = kk(k, rows.length + i, rows.length + z.length); text(q.name || 'Z' + (z.length - i), 24, y + 12, 13, 600); text(counting(String(q.pct).replace('%', ''), a) + '%', 52, y + 12, 13, 400, tone(q.color, ZC[i])); if (q.time) text(q.time, w - 24, y + 12, 13, 600, C.ink, 'right'); bar(24, y + 18, w - 48, 12, nOf(q.pct) / Math.max(mx, 50), tone(q.color, ZC[i]), a); y += 41; });
        } };
      },
      // the night as steps: awake, light, REM, deep
      sleep(c) {
        const LV = { awake: 0, light: 1, rem: 2, deep: 3 }, LC = [C.gold, C.sky, C.indigo, C.violet], LN = ['Awake', 'Light', 'REM', 'Deep'], st = (c.stages || []).filter(s => s[0] in LV && s[1] > 0), tot = (c.totals || []).slice(0, 4), h = 66 + (st.length ? 172 : 0) + (tot.length ? 12 + Math.ceil(tot.length / 2) * 30 : 0) + 18;
        return { h, draw(w, H, k) {
          panel(0, 0, w, H); text(c.title || 'SLEEP TIMELINE', 24, 44, 19, 600); if (c.total) value(c.total, '', w - 24, 44, 19, out(k), { right: true, color: C.cyan });
          let y = 62;
          if (st.length) { const S = st.reduce((a, s) => a + s[1], 0), x0 = 74, W = w - x0 - 24, yy = i => y + 12 + i * 34; LN.forEach((n, i) => { text(n, 24, yy(i) + 15, 13, 400, C.dim); g.fillStyle = 'rgba(255,255,255,.045)'; rr(x0, yy(i), W, 20, 6); g.fill(); });
            g.save(); g.beginPath(); g.rect(x0, y, W * soft(k), 160); g.clip(); let x = x0; st.forEach((s, i) => { const l = LV[s[0]], ww = s[1] / S * W, nx = st[i + 1]; g.fillStyle = LC[l]; rr(x, yy(l), Math.max(ww, 2.5), 20, 5); g.fill();
              if (nx) { const m = LV[nx[0]], a = Math.min(l, m), b = Math.max(l, m), q = g.createLinearGradient(0, yy(a) + 10, 0, yy(b) + 10); q.addColorStop(0, LC[a]); q.addColorStop(1, LC[b]); g.fillStyle = q; g.fillRect(x + ww - 1, yy(a) + 10, 2, yy(b) - yy(a)); } x += ww; }); g.restore();
            if (c.from) text(c.from, x0, y + 166, 12.5, 400, C.dim); if (c.to) text(c.to, w - 24, y + 166, 12.5, 400, C.dim, 'right'); y += 172; }
          if (tot.length) { y += 12; tot.forEach((r, i) => { const X = 24 + (i % 2) * (w - 48) / 2, Y = y + Math.floor(i / 2) * 30 + 16, a = kk(k, i, 4); const l = LV[String(r[0]).toLowerCase()]; dot(X + 4, Y - 5, tone(r[2], l === undefined ? C.grey : LC[l])); const lw = text(r[0], X + 16, Y, 15, 400, '#c6ccd6'); value(r[1], '', X + 24 + lw, Y, 15.5, a); }); }
        } };
      },
      // energy in against energy out through the day
      balance(c) {
        const p = (c.points || []).filter(q => Array.isArray(q) && q.length > 1), h = 104 + (p.length > 1 ? 176 : 0) + (has(c.in) || has(c.out) ? 72 : 0);
        return { h, draw(w, H, k) {
          panel(0, 0, w, H); text(c.title || 'สมดุลพลังงาน', 24, 42, 19, 600); if (c.date) text(c.date, w - 24, 42, 15, 500, C.ink, 'right');
          if (has(c.net)) value(c.net, 'kcal', 24, 84, 32, out(k), { color: C.gold }); let y = 104;
          if (p.length > 1) { const X = q => 24 + (q - p[0][0]) / (p[p.length - 1][0] - p[0][0] || 1) * (w - 48), v = p.map(q => q[1]), hi = Math.max(...v, 0) * 1.18 + 1, lo = Math.min(...v, 0) * 1.3 - 1, Y = q => y + (hi - q) / (hi - lo) * 158;
            g.save(); rr(24, y, w - 48, 158, 14); g.clip(); g.fillStyle = 'rgba(210,92,70,.2)'; g.fillRect(24, y, w - 48, Y(0) - y); g.fillStyle = 'rgba(44,120,170,.24)'; g.fillRect(24, Y(0), w - 48, 160); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(24, Y(0)); g.lineTo(w - 24, Y(0)); g.stroke();
            g.beginPath(); g.rect(0, y - 4, 24 + (w - 48) * soft(k) + 1, 170); g.clip(); g.lineWidth = 3; g.lineJoin = g.lineCap = 'round'; for (let i = 1; i < p.length; i++) { g.strokeStyle = p[i][1] > p[i - 1][1] ? C.red : C.cyan; g.beginPath(); g.moveTo(X(p[i - 1][0]), Y(p[i - 1][1])); g.lineTo(X(p[i][0]), Y(p[i][1])); g.stroke(); } p.forEach((q, i) => dot(X(q[0]), Y(q[1]), i && q[1] > p[i - 1][1] ? C.red : C.cyan, 4)); g.restore(); y += 176; }
          const two = [has(c.in) && ['แคลอรีที่ได้รับ', c.in, C.red], has(c.out) && ['แคลอรีที่เผาผลาญ', c.out, C.cyan]].filter(Boolean); two.forEach((r, i) => { const Q = 24 + i * (w - 48) / 2; text(r[0], Q, y + 16, 14, 400, '#c6ccd6'); value(r[1], 'kcal', Q, y + 46, 25, kk(k, i, 2), { color: r[2] }); });
        } };
      },
      // small tiles: health numbers, body composition
      tiles(c) {
        const it = (c.items || []).slice(0, 12), n = c.cols || (it.length > 6 && it.every(q => String(q[1]).length < 6) ? 3 : 2), th = n === 3 ? 74 : 88, R = Math.ceil(it.length / n), h = 62 + R * (th + 10) + 10;
        return { h, draw(w, H, k) {
          panel(0, 0, w, H); text(c.title || 'MY HEALTH', 24, 42, 19, 600); if (c.sub) text(c.sub, w - 24, 42, 13.5, 400, C.dim, 'right');
          const cw = (w - 32 - (n - 1) * 10) / n; it.forEach((q, i) => { const x = 16 + (i % n) * (cw + 10), y = 60 + Math.floor(i / n) * (th + 10), a = kk(k, i, it.length); g.save(); g.translate(x + cw / 2, y + th / 2); g.scale(.94 + .06 * a, .94 + .06 * a); g.translate(-cw / 2, -th / 2); g.globalAlpha = .3 + .7 * a; panel(0, 0, cw, th, 16, false); text(q[0], 13, n === 3 ? 25 : 30, n === 3 ? 12.5 : 14, 400, '#aeb6c2', 'left', cw - 22); value(q[1], q[2], 13, th - (n === 3 ? 18 : 20), n === 3 ? 21 : 29, a, { max: cw - 24, color: tone(q[3], C.ink) }); g.restore(); g.globalAlpha = 1; });
        } };
      },
      // Bio Age and Max Age under a ribbon of light
      age(c) {
        const r = rng(7), P = Array.from({ length: 230 }, () => ({ u: r(), s: r() < .5 ? 0 : Math.PI, o: (r() + r() + r() - 1.5) * 15, z: .5 + r() * r() * 2.4, c: ['#7fc4ff', '#ffd39a', '#ff9d5c', '#ffffff', '#4b9fe0'][Math.floor(r() * 5)], v: r() })), two = has(c.bio) && has(c.max), h = 330 + (c.note || c.prev ? 34 : 0);
        return { h, draw(w, H, k, t) {
          panel(0, 0, w, H); g.save(); rr(1, 1, w - 2, H - 2, 25); g.clip(); const q = g.createLinearGradient(0, 0, 0, 230); q.addColorStop(0, '#05070b'); q.addColorStop(1, 'rgba(5,7,11,0)'); g.fillStyle = q; g.fillRect(0, 0, w, 230); g.globalCompositeOperation = 'lighter';
          for (const p of P) { const x = 14 + p.u * (w - 28), a = p.u * Math.PI * 2.4 + t * .5 + p.s, dep = Math.cos(a), y = 104 + Math.sin(a) * 40 * (1.15 - .4 * Math.abs(p.u - .5)) + p.o, tw = .55 + .45 * Math.sin(t * 2.6 + p.v * 20), al = clamp((.35 + .4 * dep) * tw + .16) * clamp(k * 3 - p.u * 1.6 + .2), R = p.z * (1 + .35 * dep); g.globalAlpha = al * .3; g.fillStyle = p.c; g.beginPath(); g.arc(x, y, R * 3, 0, 7); g.fill(); g.globalAlpha = al; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); }
          g.restore(); g.globalAlpha = 1;
          const X = two ? w - 24 : 24, al = two ? 'right' : 'left';
          if (has(c.bio)) { text('BIO AGE', 24, 224, 17, 600, C.cyan); value(c.bio, '', 24, 286, 62, out(k)); }
          if (has(c.max)) { text('MAX AGE', X, 224, 17, 600, C.gold, al); value(c.max, '', X, 286, 62, out(k), { right: two }); }
          let y = 304; if (c.note) { const nw = width(c.note, 14, 500) + 20; g.fillStyle = 'rgba(230,176,92,.17)'; rr(24, y, Math.min(nw, w - 48), 27, 8); g.fill(); text(c.note, 34, y + 19, 14, 500, C.gold, 'left', w - 68); } if (c.prev) text(c.prev, w - 24, y + 19, 13, 400, C.dim, 'right', c.note ? w - 80 - width(c.note, 14, 500) : w - 48);
        } };
      },
      // one number that deserves a card of its own
      big(c) {
        const b = (c.bars || []).map(Number), h = 150 + (b.length > 2 ? 112 : 0);
        return { h, draw(w, H, k) {
          panel(0, 0, w, H); text(c.title || '', 24, 44, 19, 600); value(c.value, c.unit, 24, 104, 56, out(k), { color: tone(c.color, C.cyan), max: w - 48 }); if (c.sub) text(c.sub, 24, 132, 15, 400, C.dim, 'left', w - 48);
          if (b.length > 2) { const mx = Math.max(...b, 1), bw = (w - 48) / b.length; b.forEach((v, i) => { const f = Math.max(4, v / mx * 92 * kk(k, i * 5 / b.length, 5)); g.fillStyle = i === b.length - 1 ? C.cyan : '#2f6076'; rr(24 + i * bw + bw * .16, H - 22 - f, bw * .68, f, 4); g.fill(); }); }
        } };
      },
      // a piece of the person's own screenshot, lifted off the screen
      crop(c) {
        const im = img[c.src || 'screen'], q = c.rect || [0, 0, 1, 1]; if (!im) return null; const f = q.every(v => v <= 1) ? [im.width, im.height, im.width, im.height] : [1, 1, 1, 1], s = q.map((v, i) => v * f[i]), h = CW * s[3] / s[2];
        return { h, draw(w, H, k) { g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 34 * g.__z; g.shadowOffsetY = 14 * g.__z; g.fillStyle = '#1b1e24'; rr(0, 0, w, H, 24); g.fill(); g.restore(); g.globalAlpha = .35 + .65 * out(k); pic(im, 0, 0, w, H, 24, ...s); g.globalAlpha = 1; g.strokeStyle = 'rgba(255,255,255,.1)'; g.lineWidth = 1; rr(.5, .5, w - 1, H - 1, 24); g.stroke(); } };
      },
    };

    // ---------- the phone: the home page from the data, or the person's screenshot ----------
    const home = d.home, shot = img.screen, phone = home || shot;
    function phoneDraw(k, t, T) {
      const { w, h } = PH, b = 11;
      g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 60 * g.__z; g.shadowOffsetY = 26 * g.__z; const m = g.createLinearGradient(0, 0, w, h); m.addColorStop(0, '#a9b0ba'); m.addColorStop(.18, '#3a3f47'); m.addColorStop(.5, '#8d949e'); m.addColorStop(.8, '#30343b'); m.addColorStop(1, '#a5acb6'); g.fillStyle = m; rr(0, 0, w, h, 66); g.fill(); g.restore();
      g.fillStyle = '#050608'; rr(3.5, 3.5, w - 7, h - 7, 63); g.fill(); g.save(); rr(b, b, w - 2 * b, h - 2 * b, 55); g.clip(); const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#262b34'); q.addColorStop(.3, '#191c21'); q.addColorStop(1, '#14171b'); g.fillStyle = q; g.fillRect(0, 0, w, h); g.translate(b, b);
      const W = w - 2 * b, HH = h - 2 * b; if (shot && !home) screenshot(W, HH, t, T); else homePage(W, HH, k); g.restore();
      if (home) { g.fillStyle = '#000'; rr(w / 2 - 55, 21, 110, 30, 15); g.fill(); }
    }
    function screenshot(W, H, t, T) { const s = W / shot.width, over = Math.max(0, shot.height * s - H), u = soft((t - .5) / Math.max(1, T * .5)); g.drawImage(shot, 0, -over * (over ? u : 0), W, shot.height * s); }
    function homePage(W, H, k) {
      const x = 20, w = W - 40, D = home; let y = 50;
      text('9:41', 44, 31, 15, 600); g.fillStyle = C.ink; [5, 8, 11, 14].forEach((v, i) => { rr(W - 92 + i * 5.4, 31 - v * .8, 3.6, v * .8, 1); g.fill(); }); g.strokeStyle = C.ink; g.lineWidth = 1.2; rr(W - 62, 19.5, 24, 12, 3.6); g.stroke(); rr(W - 60, 21.5, 20, 8, 2); g.fill();
      if (img.logo) g.drawImage(img.logo, x, y + 11, 88, 88 * img.logo.height / img.logo.width); else text('XIRCLE', x, y + 24, 20, 600);
      if (D.date) { const dw = 142; g.fillStyle = 'rgba(0,0,0,.28)'; rr(W - 20 - dw, y, dw, 35, 17); g.fill(); text(D.date, W - 20 - dw / 2, y + 23, 14, 600, C.ink, 'center', dw - 44); chev(W - 20 - dw + 15, y + 17.5, 4, -1); chev(W - 35, y + 17.5, 4); }
      y += 54;
      // how tall everything is, so that a page with few numbers is spread over the screen instead of leaving a hole at the bottom
      const days = (D.days || []).slice(0, 7), n = D.night, m = D.meal, s = D.step, two = [m && 'm', s && 's'].filter(Boolean), hasR = has(D.sleep) || has(D.habits) || has(D.eat) || has(D.move), nh = n ? ((n.stages || []).length ? 88 : 74) : 0;
      const mr = m ? ['protein', 'carbs', 'fat'].filter(q => has(m[q])).length : 0, tall = (m && mr) || (s && (s.bars || []).length > 2), wantH = tall ? 300 : 100 + (s && has(s.kcal) ? 26 : 0), title = D.title && two.length ? 34 : 0, blocks = [days.length, hasR, n, title, two.length].filter(Boolean).length;
      const spare = H - 94 - y - (days.length ? 46 : 0) - (hasR ? 148 : 0) - (nh ? nh + 14 : 0) - title - (two.length ? Math.min(wantH, 208) : 0), pad = clamp(spare / (blocks + 1), 0, 30); y += tall ? 0 : pad;
      const gap = tall ? 0 : pad, one = two.length === 1 && !tall; if (days.length) { days.forEach((q, i) => { const cx = x + 16 + i * (w - 32) / Math.max(1, days.length - 1), on = String(q) === String(D.today); g.lineWidth = 2; g.strokeStyle = on ? C.cyan : 'rgba(255,255,255,.13)'; g.beginPath(); g.arc(cx, y + 13, 14.5, 0, 7); g.stroke(); text(q, cx, y + 18, 12.5, on ? 600 : 400, on ? C.ink : '#b9c0ca', 'center'); }); y += 46 + gap; }
      const R = [has(D.sleep) && ['SLEEP', D.sleep], has(D.habits) && ['HABITS', D.habits]].filter(Boolean), Tt = [has(D.eat) && ['EAT', D.eat], has(D.move) && ['MOVE', D.move]].filter(Boolean);
      if (R.length || Tt.length) { const rad = 45, cy = y + 56, cx = R.length === 2 ? [x + 54, W - x - 54] : [Tt.length ? x + 62 : W / 2]; R.forEach((r, i) => { const a = kk(k, i, 3); ring(cx[i], cy, rad, 15, nOf(r[1]) / 100, scoreColor(nOf(r[1])), a); text(counting(r[1], a), cx[i], cy + 10.5, 30, 600, C.ink, 'center'); const lw = text(r[0], cx[i] - 5, cy + 74, 14, 400, C.ink, 'center'); chev(cx[i] + lw / 2 + 4, cy + 69, 4); });
        const tw = R.length === 2 ? 82 : 160, tx = R.length === 2 ? W / 2 - tw / 2 : R.length ? W - x - tw : W / 2 - tw / 2; Tt.forEach((r, i) => { const a = kk(k, i + 1, 3), ty = cy - 49 + i * 52; g.save(); rr(tx, ty, tw, 46, 12); g.clip(); g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(tx, ty, tw, 46); g.fillStyle = C.blue; rr(tx, ty, tw * clamp(nOf(r[1]) / 100) * a, 46, 12); g.fill(); g.restore(); text(r[0], tx + 9, ty + 28, 13, 400); text(counting(r[1], a), tx + tw - 9, ty + 28.5, 15.5, 600, C.ink, 'right'); }); y += 148 + gap; }
      if (n) { panel(x, y, w, nh, 18, false); text('LAST NIGHT', x + 15, y + 27, 15, 600); if (n.total) value(n.total, '', x + w - 15, y + 27, 15.5, kk(k, 1, 4), { right: true, color: C.cyan }); const st = n.stages || [], S = st.reduce((a, s) => a + s[1], 0); if (S) { const SC = { awake: C.gold, light: C.sky, rem: C.indigo, deep: C.violet }; g.save(); rr(x + 15, y + 40, (w - 30) * kk(k, 1, 4), 10, 5); g.clip(); let q = x + 15; st.forEach(s => { const ww = s[1] / S * (w - 30); g.fillStyle = SC[s[0]] || C.sky; g.fillRect(q, y + 40, ww + .6, 10); q += ww; }); g.restore(); }
        let q = x + 15; (n.rows || []).slice(0, 2).forEach((r, i) => { const Y = y + nh - 15, Q = x + 15 + i * (w - 30) / 2, lw = text(r[0], Q, Y, 12, 400, C.dim); value(r[1], r[2], Q + lw + 8, Y + .5, 15.5, kk(k, 2, 4)); }); y += nh + 14 + gap; }
      const cw = two.length === 2 ? (w - 11) / 2 : w, room = H - 92 - y; if (two.length && room > 90) { if (D.title && room > 230) { text(D.title, x, y + 19, 16.5, 600); y += 34; }
        const ch = Math.min(H - 94 - y, wantH), gapY = clamp((ch - 116) / 3, 32, 52); two.forEach((q, i) => { const X = x + i * (cw + 11); panel(X, y, cw, ch, 18, false); g.save(); g.translate(X, y);
          if (q === 'm') { text('MEAL', 14, 27, 14.5, 600); chev(cw - 17, 22, 4); const over = nOf(m.kcal) / (nOf(m.goal) || Infinity); if (has(m.goal)) { ring(33, 62, 15, 5, over, C.gold, kk(k, 2, 5), false); text(counting(Math.round(over * 100), kk(k, 2, 5)) + '%', 33, 65.5, 9, 600, C.ink, 'center'); } const tx = has(m.goal) ? 60 : 14; value(m.kcal, 'kcal', tx, 62, 20, kk(k, 2, 5), { max: cw - tx - 10 }); if (has(m.goal)) text('/ ' + m.goal, tx, 80, 12, 400, C.dim);
            [['โปรตีน', m.protein, m.proteinGoal], ['คาร์บ', m.carbs, m.carbsGoal], ['ไขมัน', m.fat, m.fatGoal]].filter(r => has(r[1])).forEach((r, j) => { const Y = 112 + j * gapY; if (Y + 12 > ch) return; const a = kk(k, 3 + j * .4, 5); text(r[0], 14, Y, 12, 400, '#c6ccd6'); value(r[1], 'g', cw - 14, Y, 13, a, { right: true, w: 500 }); if (has(r[2])) bar(14, Y + 6, cw - 28, 5, nOf(r[1]) / (nOf(r[2]) || 1), C.sky, a); }); }
          else { text('STEP', 14, 27, 14.5, 600); chev(cw - 17, 22, 4); value(s.value, '', 14, one ? 68 : 62, one ? 38 : 27, kk(k, 3, 5), { color: C.cyan, max: cw - 28 }); if (s.sub) text(s.sub, 14, one ? 88 : 82, 12, 400, C.dim, 'left', cw - 26); const B = (s.bars || []).map(Number); if (B.length > 2) { const mx = Math.max(...B, 1), bw = (cw - 28) / B.length; B.forEach((v, j) => { const f = Math.max(2.5, v / mx * (ch - 132) * kk(k, 3 + j / B.length, 5)); g.fillStyle = j === B.length - 1 ? C.cyan : '#2f6076'; rr(14 + j * bw + bw * .15, ch - 36 - f, bw * .7, f, 2.5); g.fill(); }); } if (has(s.kcal)) value(s.kcal, 'KCAL', 14, ch - 13, 14, kk(k, 4, 5)); }
          g.restore(); }); }
      // the bar at the bottom of the app
      g.fillStyle = 'rgba(74,78,86,.82)'; rr(14, H - 78, W - 28, 60, 30); g.fill(); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1; g.stroke(); const ic = i => 14 + (W - 28) * (i + .5) / 5, iy = H - 48; g.fillStyle = C.ink; g.beginPath(); g.moveTo(ic(0) - 12, iy); g.lineTo(ic(0), iy - 11); g.lineTo(ic(0) + 12, iy); g.lineTo(ic(0) + 8, iy); g.lineTo(ic(0) + 8, iy + 10); g.lineTo(ic(0) - 8, iy + 10); g.lineTo(ic(0) - 8, iy); g.closePath(); g.fill();
      g.fillStyle = '#9aa0aa'; rr(ic(1) - 11, iy - 8, 10, 16, 2); g.fill(); rr(ic(1) + 1, iy - 8, 10, 16, 2); g.fill(); g.fillStyle = 'rgba(255,255,255,.13)'; g.beginPath(); g.arc(ic(2), iy, 21, 0, 7); g.fill(); g.strokeStyle = C.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(ic(2) - 8, iy); g.lineTo(ic(2) + 8, iy); g.moveTo(ic(2), iy - 8); g.lineTo(ic(2), iy + 8); g.stroke(); g.fillStyle = '#9aa0aa'; rr(ic(3) - 7, iy - 7, 17, 11, 2); g.fill(); dot(ic(3) - 3, iy + 8, '#9aa0aa', 2.2); dot(ic(3) + 6, iy + 8, '#9aa0aa', 2.2); dot(ic(4), iy - 5, '#9aa0aa', 5.4); g.beginPath(); g.arc(ic(4), iy + 10, 10, Math.PI, 0); g.fill(); g.fillStyle = C.ink; rr(W / 2 - 46, H - 9, 92, 3.6, 2); g.fill();
    }

    // ---------- where things stand ----------
    const cards = (d.cards || []).map(c => { const f = CARD[c.type]; const q = f && f(c); return q && { ...q, type: c.type }; }).filter(Boolean), cols = [];
    for (const c of cards) { let q = cols[cols.length - 1]; if (!q || q.h + GAP + c.h > PHONE.h + 8) cols.push(q = { cards: [], h: -GAP }); q.cards.push(c); q.h += GAP + c.h; }
    // the phone in the middle, the first column on its left, the next on its right, and so on
    const L = [], Rr = []; if (phone) cols.forEach((c, i) => (i % 2 ? Rr : L).push(c)); else Rr.push(...cols);
    const step = CW + GAP + 6, half = phone ? PH.w / 2 + GAP + 6 : -CW / 2;
    L.forEach((c, i) => c.x = -half - CW - i * step); Rr.forEach((c, i) => c.x = half + i * step);
    for (const c of cols) { let y = -c.h / 2; for (const q of c.cards) { q.x = c.x; q.y = y; y += q.h + GAP; } }

    // ---------- the way of the camera: a list of stops, each { x, y0 → y1, view: world units across, hold } ----------
    const plans = {}, capSize = (W, H) => W > H ? H * .034 : W * .034, roomOf = (W, H) => d.caption ? H - capSize(W, H) * (W > H ? 2.2 : 3.4) : H;   // a line of text keeps its own strip at the bottom
    function planFor(W, H) {
      const ar = W / roomOf(W, H), key = ar.toFixed(3); if (plans[key]) return plans[key];
      const wide = ar > 1, S = [], span = L.length + Rr.length;
      const see = (list, w0) => { const near = wide && phone && list.length === 1 && Math.abs(list[0].x + CW / 2) < step + half, x0 = Math.min(...list.map(c => c.x), near ? -PH.w / 2 : 1e9), x1 = Math.max(...list.map(c => c.x + CW), near ? PH.w / 2 : -1e9), h = Math.max(...list.map(c => c.h)), view = Math.max(x1 - x0 + w0, Math.min(h + 60, wide ? 520 : 1e9) * ar * (wide ? 1 : .86)), vh = view / ar, p = Math.max(0, (h - vh) / 2 + 26); S.push({ x: (x0 + x1) / 2, y0: -p, y1: p, view, hold: 1.05 + Math.min(.9, p / 170), cards: list.flatMap(c => c.cards) }); };
      const over = phone && { x: 0, y0: 0, y1: 0, view: Math.max(PH.w + 40, (PH.h + 56) * ar), hold: 2.1, phone: true, cards: [] };
      if (over) S.push(over);
      if (wide) { for (const side of [L, Rr]) for (let i = 0; i < side.length; i += 2) see(side.slice(i, i + 2), 40); } else for (const c of [...L, ...Rr]) see([c], 44);
      if (!S.length) S.push({ x: 0, y0: 0, y1: 0, view: 500, hold: 3, cards: [] });
      if (S.length > 1) S.push(over ? { ...over, hold: .9, back: true } : { ...S[0], hold: .5, back: true });
      const move = i => S[i] && S[i + 1] ? .62 + Math.min(.4, Math.abs(S[i + 1].x - S[i].x) / 2600) : 0;
      let t = 0; S.forEach((s, i) => { s.at = t; t += s.hold; s.leave = t; t += move(i); }); const want = d.seconds ? clamp(+d.seconds, 3, 30) : clamp(Math.round(t * 2) / 2, 4, 15), q = want / t; S.forEach(s => { s.at *= q; s.leave *= q; });
      const start = new Map(); S.forEach(s => { if (!s.back) s.cards.forEach((c, i) => start.set(c, Math.max(.15, s.at - .42 + i * .22))); });
      return plans[key] = { S, T: want, start, q };
    }
    function camera(pl, t) {
      const { S } = pl; let i = S.length - 1; while (i > 0 && t < S[i].at) i--; const s = S[i], n = S[i + 1];
      const y = q => lerp(q.y0, q.y1, soft((Math.min(t, q.leave) - q.at) / (q.leave - q.at || 1))), part = q => soft((t - q.at) / (q.leave - q.at || 1)), drift = q => q.view * (q.back ? 1.022 - .022 * part(q) : 1 - .022 * part(q));   // never quite still
      if (!n || t <= s.leave) return { x: s.x, y: y(s), view: drift(s), r: 0 };
      const u = (t - s.leave) / (n.at - s.leave), e = io(u), far = Math.abs(n.x - s.x); return { x: lerp(s.x, n.x, e), y: lerp(s.y1, n.y0, e), view: lerp(s.view * .978, n.view * (n.back ? 1.022 : 1), e) * (1 + .1 * Math.sin(Math.PI * e) * Math.min(1, far / 500)), r: Math.sin(Math.PI * e) * .012 * Math.sign(n.x - s.x) };
    }
    // 1 at rest; just before its turn a card empties, then fills again: the first frame of the clip is already a full picture, and the end meets it
    const fill = (t, a, dur) => t <= a - .3 ? 1 : t < a ? 1 - soft((t - a + .3) / .3) : clamp((t - a) / dur);

    function once(ctx, W, H, t, pl, ct = t) {        // ct = where the camera is: in a soft trail only the camera moves, the numbers stay readable
      g = ctx; const c = camera(pl, ct), z = W / c.view; g.save(); g.globalAlpha = 1;
      const bg = g.createRadialGradient(W * (.5 - c.x / 5200), H * .46, 0, W * .5, H * .5, Math.hypot(W, H) * .62); bg.addColorStop(0, '#17364f'); bg.addColorStop(.55, '#0d1b28'); bg.addColorStop(1, '#080d13'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      const RH = roomOf(W, H); g.translate(W / 2, RH / 2); g.rotate(c.r); g.scale(z, z); g.translate(-c.x, -c.y); g.__z = z; const vw = W / z / 2 + 40, vh = H / z * .6 + 60;
      for (const q of cards) { if (q.x > c.x + vw || q.x + CW < c.x - vw || q.y > c.y + vh || q.y + q.h < c.y - vh) continue; g.save(); g.translate(q.x, q.y); q.draw(CW, q.h, fill(t, pl.start.get(q) ?? 0, 1.15), t); g.restore(); }
      if (phone && Math.abs(c.x) < vw + PH.w / 2) { g.save(); g.translate(-PH.w / 2, -PH.h / 2); phoneDraw(fill(t, .5, 1.35), t, pl.T); g.restore(); }
      g.restore();
      if (d.caption) { const q = capSize(W, H), y = (RH + H) / 2; g.fillStyle = '#0a1018'; g.fillRect(0, RH, W, H - RH + 1); text(d.caption, W / 2, y + q * .34, q, 400, '#c9d3de', 'center', W * .9); }
    }
    let acc = null;
    return {
      cards: cards.length, columns: cols.length, seconds: (W, H) => planFor(W, H).T, plan: planFor, camera: (W, H, t) => camera(planFor(W, H), t),
      // blur > 1: a fast camera leaves a soft trail instead of jumping (the renderer uses 10; a live page draws one)
      draw(ctx, W, H, t, { blur = 1, fps = 30 } = {}) {
        const pl = planFor(W, H); t = ((t % pl.T) + pl.T) % pl.T; const a = camera(pl, t), b = camera(pl, Math.min(pl.T, t + .5 / fps)), px = Math.hypot(a.x - b.x, a.y - b.y) * W / a.view, n = blur > 1 && px > 3 ? Math.min(blur, Math.ceil(px / 2)) : 1; if (n < 2) return once(ctx, W, H, t, pl);
        if (!acc || acc.width !== W || acc.height !== H) { acc = (opt.canvas || (() => document.createElement('canvas')))(); acc.width = W; acc.height = H; } const q = acc.getContext('2d'); ctx.save(); for (let i = 0; i < n; i++) { q.globalAlpha = 1; once(q, W, H, t, pl, Math.min(pl.T - 1e-6, t + i / n * .5 / fps)); ctx.globalAlpha = 1 / (i + 1); ctx.drawImage(acc, 0, 0); } ctx.restore();
      },
    };
  }

  // what is wrong with the data, in words the person can act on; nothing is guessed or filled in
  const TYPES = ['score', 'food', 'training', 'sleep', 'balance', 'tiles', 'age', 'big', 'crop'];
  function problems(d) {
    const p = []; if (!d || typeof d !== 'object' || Array.isArray(d)) return ['ข้อมูลต้องเป็น { ... }'];
    if (!d.home && !d.screen && !(d.cards || []).length) p.push('ยังไม่มีอะไรให้วาด: ใส่ home, cards หรือรูปหน้าจอ');
    if (d.cards && !Array.isArray(d.cards)) return ['cards ต้องเป็นรายการ [ ... ]'];
    (d.cards || []).forEach((c, i) => { const n = `การ์ดที่ ${i + 1}`; if (!c || !TYPES.includes(c.type)) return p.push(`${n}: ไม่รู้จักแบบ "${c && c.type}" (มี ${TYPES.join(' ')})`); if (c.type === 'score' && !(nOf(c.score) >= 0 && nOf(c.score) <= 100 && has(c.score))) p.push(`${n} (${c.title || ''}): score ต้องเป็น 0–100`); if (c.type === 'tiles' && !(c.items || []).length) p.push(`${n}: tiles ต้องมี items`); if (c.type === 'crop' && !c.src && !d.screen) p.push(`${n}: crop ต้องมีภาพหน้าจอ (screen หรือ src)`); if (c.type === 'big' && !has(c.value)) p.push(`${n}: big ต้องมี value`); if (c.type === 'age' && !has(c.bio) && !has(c.max)) p.push(`${n}: age ต้องมี bio หรือ max`); });
    if (d.home) for (const k of ['sleep', 'habits', 'eat', 'move']) if (has(d.home[k]) && !(nOf(d.home[k]) >= 0 && nOf(d.home[k]) <= 100)) p.push(`home.${k} ต้องเป็น 0–100`);
    return p;
  }
  const api = { make, problems, counting, TYPES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; root.XircleUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

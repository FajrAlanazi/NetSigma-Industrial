/* =====================================================================
 * NetSigma — AI Vision Cabinet Scanner (100% in-browser)
 *
 * Works on ANY photo (no colour assumptions):
 *  1. Luminance Sobel edge map → per-cell EDGE DENSITY
 *  2. Orientation histogram (8 bins centred on 0°/90°) → normalized
 *     ENTROPY + OFF-AXIS share (racks/ducts are axis-aligned, spaghetti
 *     is not)
 *  3. Cell tangle score → connected components → TANGLE ZONE boxes;
 *     dense + axis-aligned cells → STRUCTURED EQUIPMENT boxes
 *  4. HSV colour census of pixels inside tangle zones (incl. gray/white)
 *  5. Tangle Index → CTQ defect probabilities → est. DPMO / Sigma
 * ===================================================================== */
(function (NS) {
  'use strict';
  let canvas, ctx, src = null, result = null, layer = 'overlay';
  const AW = 640, CELL = 20, BINS = 8, EDGE_T = 70, TZ = 0.42;

  const PALETTE = [
    { k: 'Gray', hex: '#9ca3af' }, { k: 'Yellow', hex: '#eab308' }, { k: 'Orange', hex: '#f97316' }, { k: 'Blue', hex: '#3b82f6' },
    { k: 'Green', hex: '#22c55e' }, { k: 'Red', hex: '#ef4444' }, { k: 'Violet', hex: '#a855f7' }, { k: 'White', hex: '#f1f5f9' }
  ];
  function rgb2hsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) { if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
    return [h, max ? d / max : 0, max];
  }
  function colorClass(h, s, v) {
    if (v < 0.16) return -1;                       // too dark → background / shadow
    if (s < 0.22) return v > 0.82 ? 7 : (v > 0.28 ? 0 : -1);
    if (s < 0.35 && v < 0.45) return 0;
    if (h >= 345 || h < 15) return 5;
    if (h < 38) return 2;
    if (h < 70) return 1;
    if (h < 165) return 4;
    if (h < 255) return 3;
    return 6;
  }

  /* =================== realistic demo render (server room) ============ */
  function demoImage(organized) {
    const W = 1280, H = 820;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), r = NS.rng(organized ? 515 : 3141);
    const rnd = (a, b) => a + r() * (b - a);

    // room: cool ambient, ceiling light, raised-floor tiles
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#1b2330'); gr.addColorStop(.75, '#10151d'); gr.addColorStop(1, '#0a0d12');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(148,163,184,.08)'; g.lineWidth = 1;
    for (let i = 0; i < 14; i++) { const y = 700 + i * i * 1.2; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    for (let i = -10; i < 24; i++) { g.beginPath(); g.moveTo(W / 2 + i * 60, 700); g.lineTo(W / 2 + i * 140, H); g.stroke(); }
    const ceil = g.createRadialGradient(W / 2, -120, 50, W / 2, -120, 900); ceil.addColorStop(0, 'rgba(186,230,253,.28)'); ceil.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = ceil; g.fillRect(0, 0, W, H);

    const racks = [{ x: 70, w: 360 }, { x: 460, w: 360 }, { x: 850, w: 360 }];
    const TOP = 46, BOT = 700, U = 15.2;
    const ports = [], leds = [];

    racks.forEach((rk, ri) => {
      g.fillStyle = '#07090c'; g.fillRect(rk.x - 14, TOP - 18, rk.w + 28, BOT - TOP + 36);
      g.fillStyle = '#12161c'; g.fillRect(rk.x - 8, TOP - 10, rk.w + 16, BOT - TOP + 20);
      const inner = g.createLinearGradient(rk.x, 0, rk.x + rk.w, 0); inner.addColorStop(0, '#0b0e12'); inner.addColorStop(.5, '#151a21'); inner.addColorStop(1, '#0b0e12');
      g.fillStyle = inner; g.fillRect(rk.x, TOP, rk.w, BOT - TOP);
      [rk.x + 6, rk.x + rk.w - 20].forEach(rx => {
        g.fillStyle = '#2a3038'; g.fillRect(rx, TOP, 14, BOT - TOP);
        g.fillStyle = '#05070a'; for (let y = TOP + 4; y < BOT; y += U / 3) g.fillRect(rx + 4, y, 5, 3);
      });
      let y = TOP + 6, row = 0;
      const plan = ri === 1 ? ['pp', 'sw', 'pp', 'sw', 'mgr', 'pp', 'sw', 'srv2', 'srv2', 'srv1', 'pp', 'sw', 'pp', 'sw', 'srv2', 'srv2', 'ups'] :
        ['pp', 'sw', 'pp', 'sw', 'pp', 'sw', 'mgr', 'pp', 'sw', 'pp', 'sw', 'srv1', 'srv1', 'srv2', 'pp', 'sw', 'srv2', 'ups'];
      plan.forEach(t => {
        const hU = t === 'srv2' ? 2 : t === 'ups' ? 3 : 1, h = hU * U - 2, x0 = rk.x + 22, w0 = rk.w - 44;
        if (y + h > BOT - 6) return;
        if (organized && (t === 'pp' || t === 'sw') && row % 2 === 1) {
          g.fillStyle = '#0d1014'; g.fillRect(x0, y, w0, U - 2); g.fillStyle = '#1c2129'; for (let k = 0; k < 18; k++) g.fillRect(x0 + 6 + k * (w0 - 12) / 18, y + 2, 6, U - 6);
          y += U;
        }
        const body = g.createLinearGradient(0, y, 0, y + h);
        const tone = { pp: ['#1d2128', '#101317'], sw: ['#3b4350', '#232830'], mgr: ['#0d1014', '#0d1014'], ups: ['#22262d', '#16191e'] }[t] || ['#2e333b', '#1a1e24'];
        body.addColorStop(0, tone[0]); body.addColorStop(1, tone[1]);
        g.fillStyle = body; g.fillRect(x0, y, w0, h);
        g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x0, y, w0, 1);
        if (t === 'pp' || t === 'sw') {
          const n = 24, pw = (w0 - 40) / n;
          for (let k = 0; k < n; k++) {
            const px = x0 + 20 + k * pw, py = y + 3;
            g.fillStyle = '#030405'; g.fillRect(px, py, pw - 3, h - 6);
            if (t === 'sw') leds.push([px + 2, py - 1, r() < .8 ? '#22c55e' : '#f59e0b']);
            if (r() < (organized ? .8 : .93)) ports.push({ x: px + (pw - 3) / 2, y: py + h - 6, rack: ri, kind: t, row });
          }
          if (t === 'pp') { g.fillStyle = 'rgba(226,232,240,.55)'; g.font = '6px monospace'; for (let k = 0; k < 24; k += 2) g.fillText(k + 1, x0 + 20 + k * (w0 - 40) / 24, y + 2.5); }
          if (t === 'sw') { g.fillStyle = '#0e7490'; g.fillRect(x0 + 4, y + 3, 10, h - 6); leds.push([x0 + 9, y + h / 2, '#22d3ee']); }
          row++;
        } else if (t.startsWith('srv')) {
          g.fillStyle = '#0a0c0f'; for (let k = 0; k < 22; k++) g.fillRect(x0 + 60 + k * 11, y + 3, 7, h - 6);
          leds.push([x0 + 12, y + 5, '#60a5fa']); leds.push([x0 + 22, y + 5, r() < .2 ? '#f59e0b' : '#22c55e']);
          g.fillStyle = '#3f4651'; g.fillRect(x0 + w0 - 40, y + 3, 30, h - 6);
        } else if (t === 'ups') {
          g.fillStyle = '#0b0d10'; g.fillRect(x0 + 20, y + 8, 80, h - 16); g.fillStyle = '#22c55e'; g.fillRect(x0 + 26, y + 14, 30, 6);
          leds.push([x0 + w0 - 30, y + 12, '#22c55e']);
        }
        y += hU * U;
      });
    });

    const glow = (x, y, col, rad) => { g.save(); g.globalCompositeOperation = 'lighter'; const rg = g.createRadialGradient(x, y, 0, x, y, rad); rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore(); };
    leds.forEach(([x, y, col]) => { g.fillStyle = col; g.fillRect(x, y, 2.5, 2.5); glow(x + 1, y + 1, col + '88', 6); });

    const MESSY = [['#8b9097', 30], ['#a3a8ae', 12], ['#e2b007', 18], ['#f08a24', 14], ['#2f6fdf', 12], ['#e5e7eb', 5], ['#2fae5a', 4], ['#d63b3b', 3], ['#2a2d33', 2]];
    const pickW = list => { const t = list.reduce((a, b) => a + b[1], 0); let x = r() * t; for (const [col, w] of list) { if ((x -= w) <= 0) return col; } return list[0][0]; };
    function stroke(path, col, w) {
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = w + 2.2; path(1.2, 1.8); g.stroke();
      g.strokeStyle = col; g.lineWidth = w; path(0, 0); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = Math.max(.6, w * .28); path(-w * .22, -w * .22); g.stroke();
    }
    const bez = p => (ox, oy) => { g.beginPath(); g.moveTo(p[0] + ox, p[1] + oy); g.bezierCurveTo(p[2] + ox, p[3] + oy, p[4] + ox, p[5] + oy, p[6] + ox, p[7] + oy); };
    const poly = pts => (ox, oy) => { g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0] + ox, q[1] + oy) : g.moveTo(q[0] + ox, q[1] + oy))); };

    if (!organized) {
      // 1) cable waterfall: every port drops a cable that sags, droops and wanders
      ports.slice().sort(() => r() - .5).forEach(p => {
        let ex, ey; const mode = r();
        if (mode < .42) { const q = ports[Math.floor(r() * ports.length)]; ex = q.x; ey = q.y; }
        else if (mode < .8) { ex = p.x + rnd(-260, 260); ey = rnd(705, 820); }
        else { ex = rnd(0, W); ey = rnd(560, 760); }
        const sag = Math.min(H + 60, Math.max(p.y, ey) + rnd(40, 240));
        stroke(bez([p.x, p.y, p.x + rnd(-40, 40), p.y + rnd(40, 160), ex + rnd(-200, 200), sag, ex, ey]), pickW(MESSY), rnd(2.2, 3.6));
      });
      // 2) floor pile and hanging service loops
      for (let i = 0; i < 140; i++) {
        const cx = rnd(40, W - 40), cy = rnd(640, 800), rr = rnd(18, 70), a0 = rnd(0, 6.28), turns = rnd(.8, 2.2), pts = [];
        for (let k = 0; k <= 40; k++) { const t = a0 + k / 40 * turns * 6.283; pts.push([cx + Math.cos(t) * rr * (1 + k / 120), cy + Math.sin(t) * rr * .42]); }
        stroke(poly(pts), pickW(MESSY), rnd(2, 3.4));
      }
      // 3) bundles slung across the front between racks
      for (let i = 0; i < 70; i++) {
        const x1 = rnd(60, 420), x2 = rnd(860, 1220), y1 = rnd(80, 560), y2 = rnd(80, 560);
        stroke(bez([x1, y1, x1 + 200, y1 + rnd(120, 300), x2 - 200, y2 + rnd(120, 300), x2, y2]), pickW(MESSY), rnd(2, 3.2));
      }
    } else {
      // 5S: short patch to nearest vertical manager, colour-coded per row, labels
      const ROWC = ['#2f6fdf', '#e2b007', '#2fae5a', '#2f6fdf', '#f08a24', '#2f6fdf', '#a855f7', '#2f6fdf'];
      ports.forEach((p, i) => {
        const rk = racks[p.rack], left = p.x < rk.x + rk.w / 2, mx = left ? rk.x + 3 : rk.x + rk.w - 3;
        const dy = 5 + (i % 3);
        stroke(poly([[p.x, p.y], [p.x, p.y + dy], [mx, p.y + dy], [mx, BOT + 10]]), ROWC[p.row % ROWC.length], 2.4);
        if (i % 2 === 0) { g.fillStyle = '#f8fafc'; g.fillRect(p.x - 3, p.y + 1, 6, 3); }
      });
      racks.forEach(rk => [rk.x + 3, rk.x + rk.w - 3].forEach(mx => {
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(mx - 9, TOP, 18, BOT - TOP);
        g.fillStyle = '#1a1e25'; for (let yy = TOP; yy < BOT; yy += 16) g.fillRect(mx - 9, yy, 18, 4);
      }));
      g.fillStyle = '#111827'; g.fillRect(40, 16, W - 80, 14);
    }
    leds.forEach(([x, y, col], i) => { if (i % 3 === 0) glow(x + 1, y + 1, col + '55', 10); });
    const vg = g.createRadialGradient(W / 2, H / 2, 260, W / 2, H / 2, 820); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.6)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(30,64,110,.07)'; g.fillRect(0, 0, W, H);
    const id = g.getImageData(0, 0, W, H), dd = id.data;
    for (let i = 0; i < dd.length; i += 4) { const n = (r() - .5) * 10; dd[i] += n; dd[i + 1] += n; dd[i + 2] += n * 1.1; }
    g.putImageData(id, 0, 0);
    return c;
  }

  /* =========================== analysis =============================== */
  function analyze(img) {
    const W = AW, Hh = Math.max(CELL * 4, Math.round(AW * (img.height || img.naturalHeight) / (img.width || img.naturalWidth)));
    const c = document.createElement('canvas'); c.width = W; c.height = Hh;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, Hh);
    const d = g.getImageData(0, 0, W, Hh).data, n = W * Hh;
    const L = new Float32Array(n);
    for (let i = 0; i < n; i++) L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const B = new Float32Array(n);   // 3x3 Gaussian to suppress sensor / JPEG noise
    for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; B[i] = (L[i - W - 1] + 2 * L[i - W] + L[i - W + 1] + 2 * L[i - 1] + 4 * L[i] + 2 * L[i + 1] + L[i + W - 1] + 2 * L[i + W] + L[i + W + 1]) / 16; }
    // gradients + structure tensor (local line coherence) — only line-like edges vote on orientation
    const GX = new Float32Array(n), GY = new Float32Array(n), mag = new Float32Array(n);
    for (let y = 2; y < Hh - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      GX[i] = -B[i - W - 1] - 2 * B[i - 1] - B[i + W - 1] + B[i - W + 1] + 2 * B[i + 1] + B[i + W + 1];
      GY[i] = -B[i - W - 1] - 2 * B[i - W] - B[i - W + 1] + B[i + W - 1] + 2 * B[i + W] + B[i + W + 1];
      mag[i] = Math.hypot(GX[i], GY[i]);
    }
    const edge = new Uint8Array(n), bin = new Int8Array(n).fill(-1);
    let edges = 0;
    for (let y = 4; y < Hh - 4; y++) for (let x = 4; x < W - 4; x++) {
      const i = y * W + x; if (mag[i] <= EDGE_T) continue;
      edge[i] = 1; edges++;
      let jxx = 0, jyy = 0, jxy = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const j = i + dy * W + dx, a = GX[j], b = GY[j]; jxx += a * a; jyy += b * b; jxy += a * b; }
      const tr = jxx + jyy, coh = tr ? Math.sqrt((jxx - jyy) * (jxx - jyy) + 4 * jxy * jxy) / tr : 0;
      if (coh < 0.55) continue;                     // corners, port holes, noise blobs → no orientation vote
      const th = 0.5 * Math.atan2(2 * jxy, jxx - jyy); // dominant gradient orientation
      const a = (((th + Math.PI / BINS / 2) % Math.PI) + Math.PI) % Math.PI;
      bin[i] = Math.min(BINS - 1, Math.floor(a / Math.PI * BINS));
    }
    const cols = Math.floor(W / CELL), rows = Math.floor(Hh / CELL), cells = [];
    const gH = new Float32Array(BINS);
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const h = new Float32Array(BINS); let cnt = 0;
      for (let y = cy * CELL; y < (cy + 1) * CELL; y++) for (let x = cx * CELL; x < (cx + 1) * CELL; x++) {
        const i = y * W + x; if (!edge[i]) continue; cnt++; if (bin[i] < 0) continue; h[bin[i]] += mag[i]; gH[bin[i]] += mag[i];
      }
      const dens = cnt / (CELL * CELL), s = h.reduce((a, b) => a + b, 0);
      let H = 0; if (s) h.forEach(v => { if (v > 0) { const p = v / s; H -= p * Math.log(p); } });
      const Hn = s ? H / Math.log(BINS) : 0, oa = s ? 1 - (h[0] + h[BINS / 2]) / s : 0;
      const texture = Math.min(1, dens / 0.16);
      const disorder = 0.55 * Math.max(0, Math.min(1, (Hn - 0.5) / 0.4)) + 0.45 * Math.max(0, Math.min(1, (oa - 0.25) / 0.45));
      const hz = s ? h[BINS / 2] / s : 0;   // share of horizontal edges (rack units, device fronts)
      cells.push({ cx, cy, dens, Hn, oa, hz, score: disorder * texture, structured: dens > 0.12 && oa < 0.32 && Hn < 0.72 && hz > 0.25 });
    }
    function blobs(pred, minCells) {
      const seen = new Uint8Array(cells.length), out = [];
      for (let k = 0; k < cells.length; k++) {
        if (seen[k] || !pred(cells[k])) continue;
        const stack = [k]; seen[k] = 1; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, sum = 0, m = 0;
        while (stack.length) {
          const q = stack.pop(), cc = cells[q];
          x0 = Math.min(x0, cc.cx); y0 = Math.min(y0, cc.cy); x1 = Math.max(x1, cc.cx); y1 = Math.max(y1, cc.cy); sum += cc.score; m++;
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
            const nx = cc.cx + dx, ny = cc.cy + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) return;
            const j = ny * cols + nx; if (!seen[j] && pred(cells[j])) { seen[j] = 1; stack.push(j); }
          });
        }
        if (m >= minCells) out.push({ x: x0 * CELL, y: y0 * CELL, w: (x1 - x0 + 1) * CELL, h: (y1 - y0 + 1) * CELL, cells: m, score: sum / m });
      }
      return out.sort((a, b) => b.cells - a.cells);
    }
    const act = cells.filter(c => c.dens > 0.05).map(c => c.score).sort((a, b) => a - b);
    const zThr = Math.max(TZ, act.length ? act[Math.floor(act.length * 0.8)] : TZ); // worst 20% of textured cells
    const tangleZones = blobs(c => c.score > zThr, 3).slice(0, 8);
    cells.forEach(c => { let s2 = 0, m2 = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = c.cx + dx, ny = c.cy + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue; s2 += cells[ny * cols + nx].score; m2++; } c.nb = s2 / m2; });
    const equip = blobs(c => c.structured && c.score < 0.2 && c.nb < 0.18, 4).slice(0, 8);
    equip.forEach(b => { const ar = b.w / b.h; b.kind = ar > 4 ? 'Rack row / patch field' : ar > 1.6 ? 'Switch / equipment block' : 'Equipment / I/O block'; });

    const counts = new Array(PALETTE.length).fill(0); let tot = 0;
    cells.forEach(cc => {
      if (cc.score <= TZ) return;
      for (let y = cc.cy * CELL; y < (cc.cy + 1) * CELL; y += 2) for (let x = cc.cx * CELL; x < (cc.cx + 1) * CELL; x += 2) {
        const i = y * W + x, [h, s, v] = rgb2hsv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), k = colorClass(h, s, v);
        if (k >= 0) { counts[k]++; tot++; }
      }
    });
    const colorShare = PALETTE.map((p, k) => ({ k: p.k, hex: p.hex, share: tot ? counts[k] / tot : 0 }));

    const active = cells.filter(c => c.dens > 0.05);
    const mean = (arr, f) => arr.length ? arr.reduce((a, c) => a + f(c), 0) / arr.length : 0;
    const edgeDensity = edges / n, entropy = mean(active, c => c.Hn);
    const sH = gH.reduce((a, b) => a + b, 0) || 1, nonAxis = 1 - (gH[0] + gH[BINS / 2]) / sH;
    const tangleShare = cells.filter(c => c.score > TZ).length / cells.length;
    const meanScore = mean(active, c => c.score);
    const tangle = Math.max(0, Math.min(100, 100 * (0.55 * Math.min(1, meanScore / 0.55) + 0.45 * Math.min(1, tangleShare / 0.4))));
    const tq = Math.pow(tangle / 100, 1.6), graySh = colorShare[0].share;
    const probs = {
      'Routed in tray': Math.min(.95, tq * .9), 'Bend radius OK': Math.min(.9, tq * .6),
      'Color-compliant': Math.min(.9, .05 + graySh * .9 * (tangle / 100)), 'Labeled': tangle > 55 ? .65 : tangle > 30 ? .3 : .05
    };
    probs['Documented'] = probs['Labeled'] * .5;
    const dpmo = Object.values(probs).reduce((a, b) => a + b, 0) / 5 * 1e6;
    return { w: W, h: Hh, edge, cells, cols, rows, edgeDensity, entropy, nonAxis, tangleShare, tangle, tangleZones, equip, colorShare, probs, dpmo, sigma: NS.Sigma.level(dpmo) };
  }

  /* ============================ drawing =============================== */
  function draw() {
    if (!src) return;
    const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
    canvas.width = 1280; canvas.height = Math.round(1280 * sh / sw);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    if (!result || layer === 'raw') return;
    const k = canvas.width / result.w;
    if (layer === 'edges') {
      ctx.fillStyle = 'rgba(3,6,12,.88)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      const sm = document.createElement('canvas'); sm.width = result.w; sm.height = result.h;
      const sg = sm.getContext('2d'), sd = sg.createImageData(result.w, result.h);
      for (let i = 0; i < result.edge.length; i++) if (result.edge[i]) { sd.data[i * 4] = 34; sd.data[i * 4 + 1] = 211; sd.data[i * 4 + 2] = 238; sd.data[i * 4 + 3] = 255; }
      sg.putImageData(sd, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(sm, 0, 0, canvas.width, canvas.height); ctx.imageSmoothingEnabled = true;
      return;
    }
    const cs = CELL * k;
    result.cells.forEach(c => {
      if (c.score < (layer === 'heat' ? 0.05 : TZ)) return;
      const t = Math.min(1, c.score / 0.8), a = layer === 'heat' ? 0.25 + 0.4 * t : 0.16;
      ctx.fillStyle = `rgba(${Math.round(34 + 205 * t)},${Math.round(211 - 150 * t)},${Math.round(238 - 180 * t)},${a})`;
      ctx.fillRect(c.cx * cs, c.cy * cs, cs, cs);
    });
    if (layer === 'overlay') {
      ctx.font = '600 15px IBM Plex Mono, monospace'; ctx.lineWidth = 2.5;
      const tag = (x, y, txt, col) => { const tw = ctx.measureText(txt).width + 12, ty = y > 24 ? y - 22 : y + 2; ctx.fillStyle = 'rgba(11,15,23,.88)'; ctx.fillRect(x, ty, tw, 20); ctx.fillStyle = col; ctx.fillText(txt, x + 6, ty + 15); };
      result.equip.forEach((b, i) => {
        ctx.strokeStyle = '#22d3ee'; ctx.setLineDash([8, 5]); ctx.strokeRect(b.x * k, b.y * k, b.w * k, b.h * k); ctx.setLineDash([]);
        tag(b.x * k, b.y * k, `EQ${i + 1} ${b.kind}`, '#a5f3fc');
      });
      result.tangleZones.forEach((b, i) => {
        const col = b.score > 0.6 ? '#ef4444' : '#f59e0b';
        ctx.strokeStyle = col; ctx.strokeRect(b.x * k, b.y * k, b.w * k, b.h * k);
        ctx.fillStyle = col; [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, bb]) => ctx.fillRect(b.x * k + a * b.w * k - 4, b.y * k + bb * b.h * k - 4, 8, 8));
        tag(b.x * k, b.y * k, `TZ${i + 1} tangle ${(b.score * 100).toFixed(0)}%`, col);
      });
      const lvl = result.tangle > 55 ? '#ef4444' : result.tangle > 30 ? '#f59e0b' : '#22c55e';
      ctx.fillStyle = 'rgba(11,15,23,.9)'; ctx.fillRect(14, canvas.height - 46, 470, 32);
      ctx.fillStyle = lvl; ctx.font = '700 16px IBM Plex Mono, monospace';
      ctx.fillText(`TANGLE INDEX ${result.tangle.toFixed(0)}/100 · σ ${result.sigma.toFixed(2)} · ${result.tangleZones.length} zones`, 24, canvas.height - 24);
    }
  }

  function report(name) {
    const R = result, el = document.getElementById('visionResults');
    const lvl = R.tangle > 55 ? ['HIGH — spaghetti cabling', 't-bad', '#ef4444'] : R.tangle > 30 ? ['MEDIUM — partially routed', 't-warn', '#f59e0b'] : ['LOW — 5S compliant', 't-ok', '#22c55e'];
    const ang = Math.PI * (1 - R.tangle / 100), gx = 55 + 45 * Math.cos(ang), gy = 60 - 45 * Math.sin(ang);
    el.innerHTML = `<div class="info"><h3>Vision Scan Result</h3><div class="sub">${String(name).replace(/[<>&]/g, '')}</div>
      <div class="gauge"><svg viewBox="0 0 110 70"><path d="M10 60 A45 45 0 0 1 100 60" fill="none" stroke="#1f2a3a" stroke-width="10"/>
      <path d="M10 60 A45 45 0 0 1 ${gx.toFixed(1)} ${gy.toFixed(1)}" fill="none" stroke="${lvl[2]}" stroke-width="10"/></svg>
      <div><div class="gv" style="color:${lvl[2]}">${R.tangle.toFixed(0)}</div><span class="tag ${lvl[1]}">${lvl[0]}</span></div></div>
      <div class="metric-grid">
        <div class="metric"><div class="k">Edge density</div><div class="v">${(R.edgeDensity * 100).toFixed(1)}%</div></div>
        <div class="metric"><div class="k">Orientation entropy</div><div class="v">${R.entropy.toFixed(2)}</div></div>
        <div class="metric"><div class="k">Off-axis edges</div><div class="v">${(R.nonAxis * 100).toFixed(0)}%</div></div>
        <div class="metric"><div class="k">Tangled area</div><div class="v">${(R.tangleShare * 100).toFixed(0)}%</div></div>
        <div class="metric"><div class="k">Tangle zones</div><div class="v t-bad">${R.tangleZones.length}</div></div>
        <div class="metric"><div class="k">Equipment zones</div><div class="v t-info">${R.equip.length}</div></div>
        <div class="metric"><div class="k">Est. DPMO</div><div class="v">${Math.round(R.dpmo).toLocaleString('en-US')}</div></div>
        <div class="metric"><div class="k">Est. Sigma</div><div class="v">${R.sigma.toFixed(2)} σ</div></div>
      </div>
      <b style="font-size:12px">Cable colour census (inside tangle zones)</b>
      <div class="colors">${R.colorShare.filter(c => c.share > 0.005).sort((a, b) => b.share - a.share).map(c => `<div class="cr"><span><span class="swatch" style="background:${c.hex}"></span>${c.k}</span><div class="bar"><i style="width:${(c.share * 100).toFixed(1)}%;background:${c.hex}"></i></div><span class="mono">${(c.share * 100).toFixed(0)}%</span></div>`).join('') || '<span class="muted" style="font-size:12px">No tangle zones detected.</span>'}</div>
      <b style="font-size:12px">Estimated CTQ defect probability</b>
      <div class="colors">${Object.entries(R.probs).map(([k, v]) => `<div class="cr" style="grid-template-columns:110px 1fr 42px"><span>${k}</span><div class="bar"><i style="width:${(v * 100).toFixed(0)}%"></i></div><span class="mono">${(v * 100).toFixed(0)}%</span></div>`).join('')}</div>
      <p class="hint">Pixel-level analysis at ${R.w}×${R.h}: luminance Sobel edges, ${R.cols}×${R.rows} cell grid, orientation entropy and off-axis share per cell, connected-component boxes. Heuristic screening estimate; confirm with a physical CTQ audit.</p></div>`;
  }

  function run(img, name) {
    src = img;
    const sl = document.getElementById('scanline'); sl.classList.remove('run'); void sl.offsetWidth; sl.classList.add('run');
    result = null; layer = document.querySelector('#visionLayer button.active').dataset.layer; draw();
    setTimeout(() => {
      try { result = analyze(img); NS.State.vision = result; draw(); report(name); }
      catch (e) { console.error(e); NS.toast('Could not analyze this image: ' + e.message); }
    }, 450);
  }

  function init() {
    canvas = document.getElementById('visionCanvas'); ctx = canvas.getContext('2d');
    canvas.width = 1280; canvas.height = 820;
    ctx.fillStyle = '#0a0f18'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#5b6b82'; ctx.font = '22px "IBM Plex Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Load a demo scan or upload a real cabinet / server-room photo', canvas.width / 2, canvas.height / 2); ctx.textAlign = 'left';
    document.getElementById('btnDemoScan').addEventListener('click', () => run(demoImage(false), 'Demo · OT server room As-Is (high-density render)'));
    document.getElementById('btnDemoScanTobe').addEventListener('click', () => run(demoImage(true), 'Demo · same room after 5S (render)'));
    document.getElementById('visionFile').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => { run(img, `${f.name} (${img.naturalWidth}×${img.naturalHeight})`); URL.revokeObjectURL(url); };
      img.onerror = () => NS.toast('Could not read this image file.');
      img.src = url; e.target.value = '';
    });
    document.querySelectorAll('#visionLayer button').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('#visionLayer button').forEach(x => x.classList.toggle('active', x === b));
      layer = b.dataset.layer; draw();
    }));
  }

  NS.Vision = { init, analyze, demoImage, run };
})(window.NS = window.NS || {});

/* =====================================================================
 * NetSigma — AI Vision Cabinet Scanner (100% in-browser)
 * Pipeline: HSV cable segmentation → device band detection (row/column
 * projection of low-saturation bright pixels) → Sobel orientation entropy
 * per cell (Tangle Index) → estimated DPMO / Sigma level.
 * ===================================================================== */
(function (NS) {
  'use strict';
  let canvas, ctx, src = null, result = null, layer = 'overlay';
  const AW = 320; // analysis width

  const PALETTE = [
    { k: 'Red', h: [345, 15], hex: '#ef4444', std: 'SAFETY' },
    { k: 'Orange', h: [15, 40], hex: '#f97316', std: 'UPLINK' },
    { k: 'Yellow', h: [40, 70], hex: '#eab308', std: 'SCADA' },
    { k: 'Green', h: [70, 170], hex: '#22c55e', std: 'HMI' },
    { k: 'Blue', h: [170, 255], hex: '#3b82f6', std: 'CONTROL' },
    { k: 'Violet', h: [255, 345], hex: '#a855f7', std: 'VISION' }
  ];

  function rgb2hsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) { if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
    return [h, max ? d / max : 0, max];
  }
  function hueBucket(h) { return PALETTE.findIndex(p => p.h[0] > p.h[1] ? (h >= p.h[0] || h < p.h[1]) : (h >= p.h[0] && h < p.h[1])); }

  /* ---------- demo image generator (procedural cabinet photo) ------- */
  function demoImage(organized) {
    const c = document.createElement('canvas'); c.width = 960; c.height = 640;
    const g = c.getContext('2d'), r = NS.rng(organized ? 77 : 2024);
    const grd = g.createLinearGradient(0, 0, 960, 640); grd.addColorStop(0, '#3a3f47'); grd.addColorStop(1, '#25292f');
    g.fillStyle = grd; g.fillRect(0, 0, 960, 640);
    g.fillStyle = '#4b525c'; g.fillRect(30, 20, 900, 600);
    // DIN rails
    g.fillStyle = '#9aa3ad'; [110, 260, 420].forEach(y => g.fillRect(50, y, 860, 10));
    // ducts (organized only)
    if (organized) { g.fillStyle = '#7b828c'; [[50, 185, 860, 34], [50, 345, 860, 34], [50, 520, 860, 34], [42, 185, 34, 370], [884, 185, 34, 370]].forEach(a => g.fillRect(...a)); }
    // devices (light gray bodies)
    const dev = (x, y, w, h, col) => { g.fillStyle = col || '#d7dbe0'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, y + h - 6, w, 6); };
    dev(80, 80, 380, 70); for (let i = 0; i < 10; i++) { g.fillStyle = '#1f2329'; g.fillRect(100 + i * 34, 112, 24, 18); }
    dev(500, 80, 120, 70, '#c9d2c4'); dev(660, 80, 220, 70);
    dev(80, 235, 800, 50); for (let i = 0; i < 12; i++) { g.fillStyle = '#1f2329'; g.fillRect(110 + i * 62, 250, 26, 20); }
    for (let i = 0; i < 7; i++) dev(80 + i * 66, 395, 58, 110, i === 1 ? '#c7d4dd' : '#dfe3e7');
    dev(560, 395, 320, 110, '#cfd5db');
    const cols = organized ? ['#2563eb', '#2563eb', '#16a34a', '#2563eb', '#ca8a04', '#dc2626', '#2563eb', '#7c3aed', '#ea580c']
      : ['#2563eb', '#16a34a', '#ca8a04', '#dc2626', '#7c3aed', '#ea580c', '#6b7280', '#6b7280', '#e5e7eb', '#2563eb', '#6b7280'];
    const cable = (pts, col, w) => {
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = w + 3; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0] + 2, p[1] + 3) : g.moveTo(p[0] + 2, p[1] + 3)); g.stroke();
      g.strokeStyle = col; g.lineWidth = w; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = w * .3; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0] - 1, p[1] - 1) : g.moveTo(p[0] - 1, p[1] - 1)); g.stroke();
    };
    const bz = (p0, p1, p2, p3) => { const o = []; for (let i = 0; i <= 40; i++) { const t = i / 40, u = 1 - t; o.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]); } return o; };
    if (organized) {
      for (let i = 0; i < 9; i++) {
        const x = 112 + i * 34, tx = 123 + i * 62, dy = 196 + (i % 4) * 5;
        cable([[x, 130], [x, dy], [tx, dy], [tx, 250]], cols[i], 7);
        cable([[tx, 270], [tx, 356 + (i % 4) * 5], [900 - (i % 3) * 6, 356 + (i % 4) * 5], [900 - (i % 3) * 6, 530 + (i % 3) * 6], [520 + i * 40, 530 + (i % 3) * 6], [520 + i * 40, 615]], cols[i], 7);
        g.fillStyle = '#f8fafc'; g.fillRect(x - 12, 150, 24, 10); g.fillRect(tx - 12, 222, 24, 10);
      }
    } else {
      for (let i = 0; i < 26; i++) {
        const a = [100 + r() * 360, 110 + r() * 30], b = [80 + r() * 800, 240 + r() * 380];
        cable(bz(a, [r() * 960, r() * 640], [r() * 960, r() * 640], b), cols[Math.floor(r() * cols.length)], 6 + r() * 3);
      }
      for (let i = 0; i < 8; i++) { // loose loops
        const cx = 120 + r() * 720, cy = 300 + r() * 280, rr = 30 + r() * 40, pts = [];
        for (let k = 0; k <= 50; k++) { const t = k / 50 * Math.PI * 2.2; pts.push([cx + Math.cos(t) * rr * (1 + k / 90), cy + Math.sin(t) * rr * .6]); }
        cable(pts, cols[Math.floor(r() * cols.length)], 6);
      }
    }
    // photographic noise + vignette
    const id = g.getImageData(0, 0, 960, 640), dd = id.data;
    for (let i = 0; i < dd.length; i += 4) { const n = (r() - .5) * 14; dd[i] += n; dd[i + 1] += n; dd[i + 2] += n; }
    g.putImageData(id, 0, 0);
    const vg = g.createRadialGradient(480, 320, 200, 480, 320, 640); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.45)');
    g.fillStyle = vg; g.fillRect(0, 0, 960, 640);
    return c;
  }

  /* ---------- analysis --------------------------------------------- */
  function analyze(img) {
    const ah = Math.round(AW * img.height / img.width);
    const c = document.createElement('canvas'); c.width = AW; c.height = ah;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, AW, ah);
    const d = g.getImageData(0, 0, AW, ah).data, n = AW * ah;
    const cable = new Uint8Array(n), devm = new Uint8Array(n), gray = new Float32Array(n), bucket = new Int8Array(n).fill(-1);
    const counts = PALETTE.map(() => 0); let grayCable = 0;
    for (let i = 0; i < n; i++) {
      const R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2];
      const [h, s, v] = rgb2hsv(R, G, B); gray[i] = 0.299 * R + 0.587 * G + 0.114 * B;
      if (s > 0.42 && v > 0.28) { cable[i] = 1; const b = hueBucket(h); bucket[i] = b; if (b >= 0) counts[b]++; }
      else if (s < 0.14 && v > 0.74) devm[i] = 1;
    }
    // unlabeled / non-standard gray cable detection: mid-gray thin structures near cables are hard;
    // approximate with mid-value low-sat pixels that have strong gradient (cable edges)
    // Sobel on the smoothed cable mask (shape orientation, immune to photo texture/noise)
    const mk = new Float32Array(n);
    for (let y = 1; y < ah - 1; y++) for (let x = 1; x < AW - 1; x++) {
      const i = y * AW + x; let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += cable[i + dy * AW + dx];
      mk[i] = s * 28;
    }
    const mag = new Float32Array(n), ang = new Float32Array(n);
    for (let y = 1; y < ah - 1; y++) for (let x = 1; x < AW - 1; x++) {
      const i = y * AW + x;
      const gx = -mk[i - AW - 1] - 2 * mk[i - 1] - mk[i + AW - 1] + mk[i - AW + 1] + 2 * mk[i + 1] + mk[i + AW + 1];
      const gy = -mk[i - AW - 1] - 2 * mk[i - AW] - mk[i - AW + 1] + mk[i + AW - 1] + 2 * mk[i + AW] + mk[i + AW + 1];
      mag[i] = Math.hypot(gx, gy); ang[i] = Math.atan2(gy, gx);
      if (!cable[i]) {
        const g2x = -gray[i - AW - 1] - 2 * gray[i - 1] - gray[i + AW - 1] + gray[i - AW + 1] + 2 * gray[i + 1] + gray[i + AW + 1];
        const g2y = -gray[i - AW - 1] - 2 * gray[i - AW] - gray[i - AW + 1] + gray[i + AW - 1] + 2 * gray[i + AW] + gray[i + AW + 1];
        const [, s, v] = rgb2hsv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
        if (s < 0.12 && v > 0.35 && v < 0.62 && Math.hypot(g2x, g2y) > 90) grayCable++;
      }
    }
    // tangle: orientation entropy on cable pixels, per cell
    const CW = 20, cols = Math.ceil(AW / CW), rows = Math.ceil(ah / CW), cells = [];
    let wH = 0, wSum = 0;
    const BINS = 8, gHist = new Float32Array(BINS);
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const hist = new Float32Array(BINS); let cnt = 0, tot = 0;
      for (let y = cy * CW; y < Math.min(ah, (cy + 1) * CW); y++) for (let x = cx * CW; x < Math.min(AW, (cx + 1) * CW); x++) {
        const i = y * AW + x; tot++;
        if (!cable[i] || mag[i] < 40) continue;
        const a = (((ang[i] + Math.PI / BINS / 2) % Math.PI) + Math.PI) % Math.PI; // undirected, bins centred on 0°/90°
        const bi = Math.min(BINS - 1, Math.floor(a / Math.PI * BINS));
        hist[bi] += mag[i]; gHist[bi] += mag[i]; cnt++;
      }
      let H = 0; const s = hist.reduce((a, b) => a + b, 0);
      if (s > 0) hist.forEach(v => { if (v > 0) { const p = v / s; H -= p * Math.log(p); } });
      const Hn = H / Math.log(BINS), cov = cnt / tot;
      cells.push({ cx, cy, Hn, cov });
      if (cnt > 12) { wH += Hn * cnt; wSum += cnt; }
    }
    const entropy = wSum ? wH / wSum : 0;
    const coverage = cable.reduce((a, b) => a + b, 0) / n;
    // crossings proxy: cable pixels whose 5x5 neighborhood contains ≥2 different hue buckets
    let cross = 0;
    for (let y = 2; y < ah - 2; y += 2) for (let x = 2; x < AW - 2; x += 2) {
      const i = y * AW + x; if (!cable[i]) continue;
      const seen = new Set();
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const b = bucket[i + dy * AW + dx]; if (b >= 0) seen.add(b); }
      if (seen.size >= 2) cross++;
    }
    const crossRate = cross / Math.max(1, cable.reduce((a, b) => a + b, 0) / 4);
    const gTot = gHist.reduce((a, b) => a + b, 0) || 1;
    const nonAxis = 1 - (gHist[0] + gHist[BINS / 2]) / gTot;   // share of edges not aligned to ducts (0°/90°)
    const tangle = Math.max(0, Math.min(100, 100 * (0.45 * Math.max(0, (entropy - 0.3) / 0.6) + 0.4 * Math.max(0, (nonAxis - 0.15) / 0.6) + 0.15 * Math.min(1, coverage / 0.25))));

    // device bands: row projection of device mask
    const rowR = []; for (let y = 0; y < ah; y++) { let s = 0; for (let x = 0; x < AW; x++) s += devm[y * AW + x]; rowR.push(s / AW); }
    const bands = []; let start = -1;
    for (let y = 0; y <= ah; y++) {
      const on = y < ah && rowR[y] > 0.16;
      if (on && start < 0) start = y;
      if (!on && start >= 0) { if (y - start >= 6) bands.push([start, y]); start = -1; }
    }
    const boxes = [];
    bands.forEach(([y0, y1]) => {
      const colR = []; for (let x = 0; x < AW; x++) { let s = 0; for (let y = y0; y < y1; y++) s += devm[y * AW + x]; colR.push(s / (y1 - y0)); }
      let s0 = -1;
      for (let x = 0; x <= AW; x++) {
        const on = x < AW && colR[x] > 0.35;
        if (on && s0 < 0) s0 = x;
        if (!on && s0 >= 0) { if (x - s0 >= 8) boxes.push({ x: s0, y: y0, w: x - s0, h: y1 - y0 }); s0 = -1; }
      }
    });
    boxes.forEach(b => {
      const ar = b.w / b.h;
      b.kind = ar > 6 ? 'Patch panel' : ar > 3 ? 'Ethernet switch' : b.h > 22 && ar < 0.9 ? 'PLC / I/O module' : ar > 1.4 ? 'Power / DIN device' : 'DIN module';
    });
    const totalColor = counts.reduce((a, b) => a + b, 0) + grayCable;
    const colorShare = PALETTE.map((p, k) => ({ k: p.k, hex: p.hex, share: totalColor ? counts[k] / totalColor : 0 }));
    colorShare.push({ k: 'Gray/unk.', hex: '#6b7280', share: totalColor ? grayCable / totalColor : 0 });
    const nonStd = colorShare[colorShare.length - 1].share;
    // Six Sigma mapping: per-opportunity defect probability estimated from visual evidence
    const tq = Math.pow(tangle / 100, 2), pRoute = Math.min(0.95, tq * 0.9), pBend = Math.min(0.9, tq * 0.55), pColor = Math.min(0.9, nonStd * 1.4), pLabel = tangle > 55 ? 0.6 : tangle > 30 ? 0.3 : 0.05;
    const pDoc = 0.5 * pLabel;
    const p = (pRoute + pBend + pColor + pLabel + pDoc) / 5;
    const dpmo = p * 1e6;
    return { w: AW, h: ah, cable, cells, CW, entropy, nonAxis, coverage, crossRate, tangle, boxes, colorShare, dpmo, sigma: NS.Sigma.level(dpmo), probs: { 'Routed in tray': pRoute, 'Bend radius OK': pBend, 'Color-compliant': pColor, 'Labeled': pLabel, 'Documented': pDoc } };
  }

  function draw() {
    if (!src) return;
    canvas.width = 960; canvas.height = Math.round(960 * src.height / src.width);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    if (!result || layer === 'raw') return;
    const k = canvas.width / result.w;
    if (layer === 'mask') {
      ctx.fillStyle = 'rgba(5,8,14,.82)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const sm = document.createElement('canvas'); sm.width = result.w; sm.height = result.h;
      const sg = sm.getContext('2d'), sd = sg.createImageData(result.w, result.h);
      for (let i = 0; i < result.cable.length; i++) if (result.cable[i]) { sd.data[i * 4] = 34; sd.data[i * 4 + 1] = 211; sd.data[i * 4 + 2] = 238; sd.data[i * 4 + 3] = 255; }
      sg.putImageData(sd, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(sm, 0, 0, canvas.width, canvas.height); ctx.imageSmoothingEnabled = true;
      return;
    }
    if (layer === 'heat' || layer === 'overlay') {
      result.cells.forEach(c => {
        if (c.cov < 0.05) return;
        const t = Math.max(0, Math.min(1, (c.Hn - 0.3) / 0.6));
        const a = layer === 'heat' ? 0.55 : 0.22;
        ctx.fillStyle = `rgba(${Math.round(34 + 205 * t)},${Math.round(211 - 143 * t)},${Math.round(238 - 170 * t)},${a * Math.min(1, c.cov * 4)})`;
        ctx.fillRect(c.cx * result.CW * k, c.cy * result.CW * k, result.CW * k, result.CW * k);
      });
    }
    if (layer === 'overlay') {
      ctx.lineWidth = 2; ctx.font = '600 12px JetBrains Mono, monospace';
      result.boxes.forEach((b, i) => {
        ctx.strokeStyle = '#22d3ee'; ctx.setLineDash([6, 4]); ctx.strokeRect(b.x * k, b.y * k, b.w * k, b.h * k); ctx.setLineDash([]);
        let lbl = `#${i + 1} ${b.kind}`; let tw = ctx.measureText(lbl).width + 10; if (tw > b.w * k + 2) { lbl = `#${i + 1}`; tw = ctx.measureText(lbl).width + 10; }
        ctx.fillStyle = 'rgba(11,15,23,.85)'; ctx.fillRect(b.x * k, b.y * k - 18, tw, 17);
        ctx.fillStyle = '#a5f3fc'; ctx.fillText(lbl, b.x * k + 5, b.y * k - 5);
      });
      ctx.fillStyle = 'rgba(11,15,23,.85)'; ctx.fillRect(10, canvas.height - 36, 300, 26);
      ctx.fillStyle = result.tangle > 55 ? '#ef4444' : result.tangle > 30 ? '#f59e0b' : '#22c55e';
      ctx.fillText(`TANGLE INDEX ${result.tangle.toFixed(0)} / 100 · σ ${result.sigma.toFixed(2)}`, 18, canvas.height - 18);
    }
  }

  function report(name) {
    const R = result, el = document.getElementById('visionResults');
    const lvl = R.tangle > 55 ? ['HIGH — Spaghetti cabling', 't-bad', '#ef4444'] : R.tangle > 30 ? ['MEDIUM — partially routed', 't-warn', '#f59e0b'] : ['LOW — 5S compliant', 't-ok', '#22c55e'];
    const ang = Math.PI * (1 - R.tangle / 100), gx = 55 + 45 * Math.cos(ang), gy = 60 - 45 * Math.sin(ang);
    el.innerHTML = `<div class="info"><h3>Vision Scan Result</h3><div class="sub">${name}</div>
      <div class="gauge"><svg viewBox="0 0 110 70"><path d="M10 60 A45 45 0 0 1 100 60" fill="none" stroke="#1f2a3a" stroke-width="10"/>
      <path d="M10 60 A45 45 0 0 1 ${gx.toFixed(1)} ${gy.toFixed(1)}" fill="none" stroke="${lvl[2]}" stroke-width="10"/></svg>
      <div><div class="gv" style="color:${lvl[2]}">${R.tangle.toFixed(0)}</div><span class="tag ${lvl[1]}">${lvl[0]}</span></div></div>
      <div class="metric-grid">
        <div class="metric"><div class="k">Devices detected</div><div class="v">${R.boxes.length}</div></div>
        <div class="metric"><div class="k">Orientation entropy</div><div class="v">${R.entropy.toFixed(2)}</div></div>
        <div class="metric"><div class="k">Off-axis routing</div><div class="v">${(R.nonAxis * 100).toFixed(0)}%</div></div>
        <div class="metric"><div class="k">Cable coverage</div><div class="v">${(R.coverage * 100).toFixed(1)}%</div></div>
        <div class="metric"><div class="k">Est. DPMO</div><div class="v">${Math.round(R.dpmo).toLocaleString()}</div></div>
        <div class="metric"><div class="k">Est. Sigma</div><div class="v">${R.sigma.toFixed(2)} σ</div></div>
      </div>
      <b style="font-size:12px">Cable color distribution</b>
      <div class="colors">${R.colorShare.map(c => `<div class="cr"><span><span class="swatch" style="background:${c.hex}"></span>${c.k}</span><div class="bar"><i style="width:${(c.share * 100).toFixed(1)}%;background:${c.hex}"></i></div><span class="mono">${(c.share * 100).toFixed(0)}%</span></div>`).join('')}</div>
      <b style="font-size:12px">Estimated CTQ defect probability</b>
      <div class="colors">${Object.entries(R.probs).map(([k, v]) => `<div class="cr" style="grid-template-columns:110px 1fr 42px"><span>${k}</span><div class="bar"><i style="width:${(v * 100).toFixed(0)}%"></i></div><span class="mono">${(v * 100).toFixed(0)}%</span></div>`).join('')}</div>
      <p class="hint">Detected objects: ${R.boxes.map((b, i) => '#' + (i + 1) + ' ' + b.kind).join(', ') || 'none'}.<br>Heuristic computer vision (HSV segmentation, Sobel orientation entropy, projection profiles). Treat results as a screening estimate, then confirm with a physical CTQ audit.</p></div>`;
  }

  function run(img, name) {
    src = img;
    const sl = document.getElementById('scanline'); sl.classList.remove('run'); void sl.offsetWidth; sl.classList.add('run');
    result = null; layer = document.querySelector('#visionLayer button.active').dataset.layer; draw();
    setTimeout(() => { result = analyze(img); NS.State.vision = result; draw(); report(name); }, 450);
  }

  function init() {
    canvas = document.getElementById('visionCanvas'); ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0a0f18'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#5b6b82'; ctx.font = '16px Inter, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Load Demo Scan or upload a cabinet photo', canvas.width / 2, canvas.height / 2); ctx.textAlign = 'left';
    document.getElementById('btnDemoScan').addEventListener('click', () => run(demoImage(false), 'Demo · CAB-L2-01 As-Is photo (synthetic)'));
    document.getElementById('btnDemoScanTobe').addEventListener('click', () => run(demoImage(true), 'Demo · CAB-L2-01 after 5S (synthetic)'));
    document.getElementById('visionFile').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => { run(img, f.name); URL.revokeObjectURL(url); };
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

/* =====================================================================
 * NetSigma — Interactive cabinet cabling simulation (As-Is ⇄ To-Be)
 * Cables are resampled to equal arc-length polylines so the spaghetti
 * state can morph smoothly into the 5S standardized routing.
 * ===================================================================== */
(function (NS) {
  'use strict';
  const SVGNS = 'http://www.w3.org/2000/svg', N = 56;
  let svg, info, cabId = 'CAB-L2-01', mode = 'asis', model = [], selected = null, animId = null;

  const el = (tag, a, p) => { const e = document.createElementNS(SVGNS, tag); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
  const txt = (p, x, y, s, a) => { const t = el('text', Object.assign({ x, y }, a || {}), p); t.textContent = s; return t; };
  const d = pts => pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');

  function resample(pts, n) {
    const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const tot = L[L.length - 1] || 1, out = []; let j = 1;
    for (let k = 0; k < n; k++) {
      const s = (k / (n - 1)) * tot; while (j < L.length - 1 && L[j] < s) j++;
      const seg = L[j] - L[j - 1] || 1, t = (s - L[j - 1]) / seg;
      out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * t, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * t]);
    }
    return out;
  }
  function bez(p0, p1, p2, p3, n) {
    const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t;
      o.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]); }
    return o;
  }

  /* ---------- geometry ---------- */
  const portX = p => 112 + (parseInt(p.split('/').pop(), 10) - 1) * 37;
  const PORT_Y = 140, PATCH_Y = 252, GLAND_Y = 592;

  function messy(a, b, r, kink) {
    const rp = () => [80 + r() * 740, 90 + r() * 470];
    const mid = rp();
    let pts = bez(a, [a[0] + (r() - .5) * 300, a[1] + 120 + r() * 200], rp(), mid, 24)
      .concat(bez(mid, rp(), [b[0] + (r() - .5) * 260, b[1] - 60 - r() * 200], b, 24).slice(1));
    if (kink) { const k = Math.floor(pts.length * (0.35 + r() * 0.3)); pts[k] = [pts[k][0] + 38, pts[k][1] - 30]; }
    return pts;
  }

  function buildModel() {
    const cab = NS.CABINETS.find(c => c.id === cabId);
    const r = NS.rng(7 + NS.CABINETS.indexOf(cab) * 13);
    const cables = NS.State.cables.filter(c => c.cab === cabId);
    let pj = 0, gk = 0, lk = 0, i = 0;
    const out = [];
    const isLine = ['L1', 'L2', 'L3'].includes(cab.zone);
    const add = (c, ends, tobe, extra) => {
      const kink = c && c.defects && c.defects['Bend radius OK'];
      const m = messy(ends[0], ends[1], r, kink);
      out.push(Object.assign({ c, a: resample(m, N), b: resample(tobe, N), kink, i: i++ }, extra || {}));
    };
    if (isLine) {
      const px = portX('Gi1/1'), gx = 760;
      add(null, [[px, PORT_Y + 9], [gx, GLAND_Y]], [[px, PORT_Y + 9], [px, 203], [60, 203], [60, 512], [gx, 512], [gx, GLAND_Y]],
        { uplink: true, id: cab.id.replace('CAB-', '') + '-UPL', port: 'Gi1/1', color: NS.COLORS.UPLINK.hex, label: 'UPL' });
    }
    cables.forEach(c => {
      const px = portX(c.port), start = [px, PORT_Y + 9], dy = 199 + (i % 4) * 3;
      const dev = c.device;
      if (dev.type === 'SWITCH') {
        const gx = 130 + gk++ * 60;
        add(c, [start, [gx, GLAND_Y]], [start, [px, dy], [60 + (i % 3) * 3, dy], [60 + (i % 3) * 3, 512 + (i % 3) * 3], [gx, 512 + (i % 3) * 3], [gx, GLAND_Y]], { leg: 'uplink' });
      } else if (dev.loc === 'LOCAL') {
        const lx = lk === 0 ? 236 : 612 + ((lk - 1) % 4) * 52, ly = lk === 0 ? 378 : 372;
        lk++;
        add(c, [start, [lx, ly]], [start, [px, dy], [64 + (i % 3) * 3, dy], [64 + (i % 3) * 3, 316], [lx, 316], [lx, ly]], { local: [lx, ly] });
      } else {
        const tx = 120 + pj * 56; pj++;
        const gx = 470 + gk++ * 44;
        add(c, [start, [tx, PATCH_Y - 8]], [start, [px, dy], [tx, dy], [tx, PATCH_Y - 8]], { patch: tx });
        // field leg patch → gland (separate polyline)
        const fl = { c, field: true };
        const m2 = messy([tx, PATCH_Y + 26], [gx, GLAND_Y], r, false);
        const by = 314 + (pj % 4) * 3;
        out.push(Object.assign(fl, { a: resample(m2, N), b: resample([[tx, PATCH_Y + 26], [tx, by], [842 - (pj % 3) * 3, by], [842 - (pj % 3) * 3, 506 + (pj % 4) * 3], [gx, 506 + (pj % 4) * 3], [gx, GLAND_Y]], N), i: i++ }));
      }
    });
    return out;
  }

  function drawStatic(cab) {
    svg.innerHTML = '';
    const defs = el('defs', {}, svg);
    const g1 = el('linearGradient', { id: 'metal', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#2b3647' }, g1); el('stop', { offset: 1, 'stop-color': '#1a2230' }, g1);
    const duct = el('pattern', { id: 'duct', width: 14, height: 14, patternUnits: 'userSpaceOnUse' }, defs);
    el('rect', { width: 14, height: 14, fill: '#2a3343' }, duct); el('rect', { x: 5, width: 4, height: 14, fill: '#1c2431' }, duct);
    const ductV = el('pattern', { id: 'ductV', width: 14, height: 14, patternUnits: 'userSpaceOnUse' }, defs);
    el('rect', { width: 14, height: 14, fill: '#2a3343' }, ductV); el('rect', { y: 5, width: 14, height: 4, fill: '#1c2431' }, ductV);

    el('rect', { x: 0, y: 0, width: 900, height: 640, fill: '#0a0f18' }, svg);
    el('rect', { x: 24, y: 14, width: 852, height: 612, rx: 10, fill: 'url(#metal)', stroke: '#3b4b63', 'stroke-width': 3 }, svg);
    el('rect', { x: 40, y: 30, width: 820, height: 580, rx: 4, fill: '#111925', stroke: '#26324a' }, svg);
    txt(svg, 450, 28, `${cab.id} — ${cab.name}`, { 'text-anchor': 'middle', fill: '#64748b', 'font-size': 11, 'font-family': 'JetBrains Mono' });

    // ducts
    el('rect', { x: 52, y: 192, width: 800, height: 24, fill: 'url(#duct)', opacity: .9 }, svg);
    el('rect', { x: 52, y: 304, width: 800, height: 24, fill: 'url(#duct)', opacity: .9 }, svg);
    el('rect', { x: 52, y: 500, width: 800, height: 24, fill: 'url(#duct)', opacity: .9 }, svg);
    el('rect', { x: 48, y: 190, width: 26, height: 336, fill: 'url(#ductV)', opacity: .9 }, svg);
    el('rect', { x: 830, y: 190, width: 26, height: 336, fill: 'url(#ductV)', opacity: .9 }, svg);
    [['WIRING DUCT A', 205], ['WIRING DUCT B', 317], ['WIRING DUCT C', 513]].forEach(([t, y]) => txt(svg, 846, y + 3, t, { 'text-anchor': 'end', fill: '#475569', 'font-size': 8, 'font-family': 'JetBrains Mono' }));
    // DIN rails
    [118, 262, 410].forEach(y => el('rect', { x: 84, y: y, width: 740, height: 7, fill: '#64748b', opacity: .35 }, svg));

    // switch
    const sw = el('g', {}, svg);
    el('rect', { x: 84, y: 96, width: 400, height: 76, rx: 4, fill: '#1e293b', stroke: '#334155' }, sw);
    el('rect', { x: 84, y: 96, width: 400, height: 14, rx: 4, fill: '#0e7490' }, sw);
    txt(sw, 92, 106, 'cisco', { fill: '#fff', 'font-size': 10, 'font-weight': 700 });
    txt(sw, 476, 106, `${cab.model.replace('Cisco ', '')}  ·  ${cab.switch}`, { fill: '#e0f2fe', 'font-size': 8.5, 'text-anchor': 'end', 'font-family': 'JetBrains Mono' });
    const ports = cab.model.includes('4000') ? 10 : 10;
    for (let k = 1; k <= ports; k++) {
      const p = 'Gi1/' + k, x = portX(p);
      const sfp = !cab.model.includes('4000') && k <= 2;
      const pc = NS.State.cables.find(c => c.cab === cab.id && c.port === p);
      const used = pc || (k === 1 && ['L1', 'L2', 'L3'].includes(cab.zone));
      const g = el('g', { class: 'sim-port', 'data-port': p }, sw);
      el('rect', { x: x - 13, y: PORT_Y - 9, width: 26, height: 18, rx: 2, fill: sfp ? '#0b1220' : '#0f172a', stroke: '#475569' }, g);
      if (!sfp) el('rect', { x: x - 7, y: PORT_Y - 3, width: 14, height: 9, fill: '#020617' }, g);
      const ledc = !used ? '#334155' : pc && pc.device.type === 'UNKNOWN' ? '#f59e0b' : '#22c55e';
      el('circle', { cx: x - 9, cy: PORT_Y - 14, r: 2.6, fill: ledc, class: 'led-svg' + (used ? '' : ' off') }, g);
      el('circle', { cx: x + 9, cy: PORT_Y - 14, r: 2.6, fill: used ? '#f59e0b' : '#334155', class: 'led-svg' + (used ? ' fast' : ' off') }, g);
      txt(g, x, PORT_Y + 24, k, { 'text-anchor': 'middle', fill: '#94a3b8', 'font-size': 8, 'font-family': 'JetBrains Mono' });
      g.addEventListener('click', () => { const m = model.find(m => (m.c && m.c.port === p && !m.field) || (m.uplink && m.port === p)); if (m) select(m); });
    }
    // PSU
    el('rect', { x: 520, y: 96, width: 120, height: 76, rx: 4, fill: '#16a34a22', stroke: '#22c55e66' }, svg);
    txt(svg, 580, 128, 'PHOENIX QUINT', { 'text-anchor': 'middle', fill: '#86efac', 'font-size': 9, 'font-family': 'JetBrains Mono' });
    txt(svg, 580, 142, '24 V DC / 10 A', { 'text-anchor': 'middle', fill: '#86efac', 'font-size': 9, 'font-family': 'JetBrains Mono' });
    el('circle', { cx: 628, cy: 106, r: 3, fill: '#22c55e', class: 'led-svg' }, svg);
    el('rect', { x: 660, y: 96, width: 160, height: 76, rx: 4, fill: '#1e293b', stroke: '#334155' }, svg);
    txt(svg, 740, 130, 'MCB / SPD', { 'text-anchor': 'middle', fill: '#94a3b8', 'font-size': 9, 'font-family': 'JetBrains Mono' });
    for (let k = 0; k < 6; k++) el('rect', { x: 672 + k * 24, y: 140, width: 18, height: 24, rx: 2, fill: '#0f172a', stroke: '#475569' }, svg);

    // patch panel
    el('rect', { x: 84, y: 230, width: 740, height: 52, rx: 4, fill: '#1e293b', stroke: '#334155' }, svg);
    txt(svg, 90, 227, `PP-${cab.id.replace('CAB-', '')}-A · Cat6A DIN-rail patch panel`, { fill: '#64748b', 'font-size': 8.5, 'font-family': 'JetBrains Mono' });
    for (let j = 0; j < 12; j++) {
      const x = 120 + j * 56;
      el('rect', { x: x - 12, y: PATCH_Y - 8, width: 24, height: 20, rx: 2, fill: '#0f172a', stroke: '#475569' }, svg);
      txt(svg, x, PATCH_Y + 24, String(j + 1).padStart(2, '0'), { 'text-anchor': 'middle', fill: '#64748b', 'font-size': 8, 'font-family': 'JetBrains Mono' });
    }

    // PLC rack / server shelf
    const local = NS.State.cables.filter(c => c.cab === cab.id && c.device.loc === 'LOCAL');
    const rackDev = local[0] ? local[0].device : null;
    el('rect', { x: 84, y: 340, width: 470, height: 140, rx: 5, fill: '#172033', stroke: '#334155' }, svg);
    txt(svg, 92, 474, rackDev ? rackDev.model : 'Spare DIN rail', { fill: '#94a3b8', 'font-size': 9, 'font-family': 'JetBrains Mono' });
    const mods = rackDev && /ControlLogix/.test(rackDev.model) ? ['1756-PA72', '1756-L83E', '1756-EN2T', '1756-IB16', '1756-OB16', '1756-IF8', '1756-OF4']
      : rackDev && /S7-1500/.test(rackDev.model) ? ['PM 70W', 'CPU 151x', 'DI 32x24V', 'DQ 32x24V', 'AI 8xU/I', 'AQ 4xU/I', 'CM PtP']
      : rackDev && /M580/.test(rackDev.model) ? ['BMXCPS3500', 'BMEP582040', 'BMXDDI1602', 'BMXDDO1602', 'BMXAMI0810', 'BMXAMO0410', 'BMXNOR0200']
      : rackDev && /PowerEdge/.test(rackDev.model) ? ['R650', 'R650', 'NAS', 'UPS', '', '', '']
      : ['CPU', 'I/O', 'I/O', 'I/O', '', '', ''];
    mods.forEach((m, k) => {
      const x = 96 + k * 64;
      el('rect', { x, y: 352, width: 56, height: 106, rx: 3, fill: k === 1 ? '#1d3b4f' : '#1f2937', stroke: '#475569' }, svg);
      if (m) { const t = txt(svg, 0, 0, m, { fill: '#cbd5e1', 'font-size': 8, 'font-family': 'JetBrains Mono', transform: `translate(${x + 32},445) rotate(-90)` }); }
      el('circle', { cx: x + 10, cy: 362, r: 2.4, fill: k % 3 === 0 ? '#22c55e' : '#f59e0b', class: 'led-svg' + (k % 2 ? ' fast' : '') }, svg);
      el('rect', { x: x + 18, y: 368, width: 20, height: 14, rx: 1, fill: '#020617', stroke: '#64748b' }, svg);
    });
    // local devices zone
    el('rect', { x: 580, y: 340, width: 244, height: 140, rx: 5, fill: '#141c2b', stroke: '#2a3850', 'stroke-dasharray': '4 3' }, svg);
    txt(svg, 588, 474, 'Local devices / terminals', { fill: '#64748b', 'font-size': 9, 'font-family': 'JetBrains Mono' });
    local.slice(1).forEach((c, k) => {
      const x = 612 + (k % 4) * 52;
      el('rect', { x: x - 22, y: 352, width: 44, height: 90, rx: 3, fill: '#1f2937', stroke: '#475569' }, svg);
      txt(svg, 0, 0, c.device.name, { fill: '#cbd5e1', 'font-size': 7.5, 'font-family': 'JetBrains Mono', transform: `translate(${x + 4},436) rotate(-90)` });
    });
    // gland plate
    el('rect', { x: 84, y: 572, width: 740, height: 30, rx: 3, fill: '#0f1623', stroke: '#334155' }, svg);
    for (let k = 0; k < 16; k++) el('circle', { cx: 120 + k * 44, cy: GLAND_Y, r: 8, fill: '#020617', stroke: '#475569' }, svg);
    txt(svg, 820, 618, 'CABLE GLAND PLATE → FIELD TRAY', { 'text-anchor': 'end', fill: '#475569', 'font-size': 8.5, 'font-family': 'JetBrains Mono' });
  }

  function cableColor(m) {
    if (m.uplink) return m.color;
    const c = m.c;
    if (mode === 'tobe') return NS.COLORS[c.std].hex;
    return NS.COLORS[c.asIsColor].hex;
  }

  let gCables, gTags;
  function drawCables(t) {
    gCables.innerHTML = ''; gTags.innerHTML = '';
    model.forEach(m => {
      const pts = m.a.map((p, k) => [p[0] + (m.b[k][0] - p[0]) * t, p[1] + (m.b[k][1] - p[1]) * t]);
      m.pts = pts;
      const col = cableColor(m);
      const p = el('path', { d: d(pts), class: 'sim-cable', stroke: col, 'stroke-width': m.field ? 3 : 4, style: 'color:' + col }, gCables);
      el('path', { d: d(pts), fill: 'none', stroke: 'transparent', 'stroke-width': 14, style: 'cursor:pointer' }, gCables).addEventListener('click', () => select(m));
      p.addEventListener('click', () => select(m));
      m.node = p;
    });
    const showTags = t > 0.98;
    model.forEach(m => {
      const id = m.uplink ? m.label : m.c.id.split('-').pop();
      const labeled = showTags || (m.c && !m.c.defects['Labeled'] && !m.field);
      if (labeled && !(t < 0.02 && m.uplink)) {
        [m.pts[4], m.pts[N - 5]].forEach((q, k) => {
          if (m.field && k === 0 && !showTags) return;
          el('rect', { x: q[0] - 13, y: q[1] - 6, width: 26, height: 11, rx: 2, fill: '#f8fafc', stroke: cableColor(m), 'stroke-width': 1.5 }, gTags);
          txt(gTags, q[0], q[1] + 3, id, { 'text-anchor': 'middle', class: 'sim-label' });
        });
      }
      if (t < 0.02 && m.kink && !m.field) {
        const q = m.a[Math.floor(N / 2)];
        el('circle', { cx: q[0], cy: q[1], r: 8, fill: '#ef444433', stroke: '#ef4444' }, gTags);
        txt(gTags, q[0], q[1] + 4, '!', { 'text-anchor': 'middle', fill: '#fecaca', 'font-size': 11, 'font-weight': 700 });
      }
    });
    if (selected) applySel();
  }

  function animate(to) {
    cancelAnimationFrame(animId);
    const from = to === 'tobe' ? 0 : 1, target = 1 - from, t0 = performance.now(), dur = 1100;
    const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur);
      drawCables(from + (target - from) * ease(k));
      if (k < 1) animId = requestAnimationFrame(step);
    };
    animId = requestAnimationFrame(step);
  }

  function applySel() {
    model.forEach(m => {
      const on = selected && (m === selected || (m.c && selected.c && m.c.id === selected.c.id));
      m.node.classList.toggle('dim', !!selected && !on);
      m.node.classList.toggle('hl', !!on);
    });
  }

  function select(m) {
    selected = m; applySel();
    const cab = NS.CABINETS.find(c => c.id === cabId);
    if (m.uplink) {
      info.innerHTML = `<div class="info"><h3>${m.id}</h3><div class="sub">Fiber uplink · ${cab.switch} ${m.port} → IE4000-CORE-01</div>
        <dl class="kv"><dt>Media</dt><dd>OM3 multimode, LC-LC, 1000BASE-SX</dd><dt>Color std</dt><dd><span class="swatch" style="background:${m.color}"></span>Orange</dd>
        <dt>Role</dt><dd>802.1Q trunk (VLAN 10 mgmt + line VLAN)</dd><dt>Critical</dt><dd><span class="tag t-bad">CRITICAL · whole line depends on it</span></dd></dl></div>`;
      return;
    }
    const c = m.c, dv = c.device, tobe = mode === 'tobe';
    const pt = model.find(x => x.c === c && x.patch);
    info.innerHTML = `<div class="info"><h3>${c.id} ${dv.critical ? '<span class="tag t-bad">CRITICAL</span>' : ''}</h3>
      <div class="sub">${cab.switch} <b>${c.port}</b> ${pt ? '→ PP port ' + String((pt.patch - 120) / 56 + 1).padStart(2, '0') + ' ' : ''}→ ${dv.name || '<span class="t-warn">UNKNOWN DEVICE</span>'}</div>
      <dl class="kv"><dt>Device</dt><dd>${dv.model || '— not in register —'}</dd><dt>Type</dt><dd>${dv.type}</dd>
      <dt>IP / VLAN</dt><dd>${dv.ip || '?'} / ${dv.vlan}</dd><dt>MAC</dt><dd>${dv.mac || '?'}</dd><dt>Protocol</dt><dd>${dv.proto || '?'}</dd>
      <dt>Media</dt><dd>${c.media}</dd><dt>Tray</dt><dd>${c.tray}</dd>
      <dt>Color</dt><dd><span class="swatch" style="background:${NS.COLORS[tobe ? c.std : c.asIsColor].hex}"></span>${NS.COLORS[tobe ? c.std : c.asIsColor].name} ${!tobe && c.asIsColor !== c.std ? '<span class="t-bad">(std: ' + NS.COLORS[c.std].name + ')</span>' : ''}</dd>
      <dt>Status</dt><dd>${dv.type === 'UNKNOWN' ? '<span class="tag t-warn">UNDOCUMENTED · run AI discovery</span>' : '<span class="tag t-ok">LINK UP</span>'}</dd></dl>
      <b style="font-size:12px">CTQ checklist (${tobe ? 'To-Be' : 'As-Is'})</b>
      <ul class="ctq">${NS.CTQ.map(k => `<li class="${!tobe && c.defects[k] ? 'bad' : ''}">${k}</li>`).join('')}</ul>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm" data-goto="playbook" data-cable="${c.id}">5S SOP & QR →</button>
      ${dv.loc && dv.loc.startsWith('M-') ? `<button class="btn sm" data-goto="floor" data-cable="${c.id}">Trace on floor plan →</button>` : ''}</div></div>`;
  }

  function badge() {
    const st = (mode === 'tobe' ? NS.State.statsTobe : NS.State.stats).find(s => s.cab.id === cabId);
    const b = document.getElementById('simBadge');
    b.innerHTML = mode === 'tobe'
      ? `<span class="t-ok">σ ${st.sigma.toFixed(2)}</span> · DPMO ${Math.round(st.dpmo).toLocaleString()} · 100% labeled`
      : `<span class="t-bad">σ ${st.sigma.toFixed(2)}</span> · DPMO ${Math.round(st.dpmo).toLocaleString()} · ${st.defects} defects`;
  }

  function load(id, keepMode) {
    cabId = id || cabId; selected = null;
    const cab = NS.CABINETS.find(c => c.id === cabId);
    drawStatic(cab);
    gCables = el('g', {}, svg); gTags = el('g', { 'pointer-events': 'none' }, svg);
    model = buildModel();
    drawCables(mode === 'tobe' ? 1 : 0);
    badge();
    document.getElementById('simCabSel').value = cabId;
    info.innerHTML = '<p class="muted">Click any switch port or cable to trace its full path and see its technical card.</p>';
  }

  function init() {
    svg = document.getElementById('simSvg'); info = document.getElementById('simInfo');
    const sel = document.getElementById('simCabSel');
    sel.innerHTML = NS.CABINETS.map(c => `<option value="${c.id}">${c.id} — ${c.name}</option>`).join('');
    sel.addEventListener('change', () => load(sel.value));
    document.querySelectorAll('#simMode button').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.mode === mode) return;
      document.querySelectorAll('#simMode button').forEach(x => x.classList.toggle('active', x === b));
      mode = b.dataset.mode; animate(mode); badge();
      if (selected) select(selected);
    }));
    load(cabId);
  }

  NS.Sim = { init, load, selectCable: id => { const m = model.find(x => x.c && x.c.id === id && !x.field); if (m) select(m); } };
})(window.NS = window.NS || {});

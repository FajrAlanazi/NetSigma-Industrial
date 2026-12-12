/* =====================================================================
 * NetSigma — Interactive 2D factory floor plan (Digital Twin)
 * ===================================================================== */
(function (NS) {
  'use strict';
  const SVGNS = 'http://www.w3.org/2000/svg';
  let svg, layer, info;

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function txt(parent, x, y, s, attrs) { const t = el('text', Object.assign({ x, y }, attrs || {}), parent); t.textContent = s; return t; }
  const ptsToD = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  NS.ptsToD = ptsToD;

  function render() {
    svg = document.getElementById('floorSvg'); info = document.getElementById('floorInfo');
    svg.innerHTML = '';
    const defs = el('defs', {}, svg);
    const pat = el('pattern', { id: 'fpgrid', width: 20, height: 20, patternUnits: 'userSpaceOnUse' }, defs);
    el('path', { d: 'M20 0H0V20', fill: 'none', stroke: 'rgba(34,211,238,.05)' }, pat);
    const glow = el('filter', { id: 'glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: 3, result: 'b' }, glow);
    const mg = el('feMerge', {}, glow); el('feMergeNode', { in: 'b' }, mg); el('feMergeNode', { in: 'SourceGraphic' }, mg);
    el('rect', { x: 0, y: 0, width: 1200, height: 720, fill: '#0a0f18' }, svg);
    el('rect', { x: 0, y: 0, width: 1200, height: 720, fill: 'url(#fpgrid)' }, svg);
    el('rect', { x: 8, y: 8, width: 1184, height: 704, fill: 'none', stroke: '#2a3850', 'stroke-width': 2, rx: 4 }, svg);

    NS.ZONES.forEach(z => {
      el('rect', { x: z.x, y: z.y, width: z.w, height: z.h, rx: 6, class: 'fp-zone' }, svg);
      txt(svg, z.x + 10, z.y + z.h - 10, z.label, { class: 'fp-zone-label' });
    });
    // conveyor lines
    ['L1', 'L2', 'L3'].forEach(l => {
      const ms = NS.MACHINES.filter(m => m.line === l), y = ms[0].y;
      el('line', { x1: 400, y1: y, x2: 1140, y2: y, stroke: '#1e2a3d', 'stroke-width': 14 }, svg);
      el('line', { x1: 400, y1: y, x2: 1140, y2: y, stroke: '#2c3b55', 'stroke-width': 2, 'stroke-dasharray': '10 8' }, svg);
    });
    // trays
    const T = NS.TRAY, trays = el('g', {}, svg);
    el('line', { x1: T.trunkX, y1: T.lines.L1, x2: T.trunkX, y2: T.lines.L3, class: 'fp-tray' }, trays);
    Object.values(T.lines).forEach(y => el('line', { x1: T.trunkX, y1: y, x2: T.endX, y2: y, class: 'fp-tray' }, trays));
    [[255, 100], [255, 310], [255, 510]].forEach(([x, y]) => el('line', { x1: x, y1: y, x2: T.trunkX, y2: y, class: 'fp-tray' }, trays));
    el('line', { x1: T.trunkX, y1: T.lines.L1, x2: T.trunkX, y2: T.lines.L3, class: 'fp-tray-core' }, trays);
    Object.values(T.lines).forEach(y => el('line', { x1: T.trunkX, y1: y, x2: T.endX, y2: y, class: 'fp-tray-core' }, trays));
    txt(svg, 1060, T.lines.L1 - 10, 'TRAY-L1 300mm', { fill: '#4b5d78', 'font-size': 10, 'font-family': 'IBM Plex Mono' });
    txt(svg, 1060, T.lines.L2 - 10, 'TRAY-L2 300mm', { fill: '#4b5d78', 'font-size': 10, 'font-family': 'IBM Plex Mono' });
    txt(svg, 1060, T.lines.L3 - 10, 'TRAY-L3 300mm', { fill: '#4b5d78', 'font-size': 10, 'font-family': 'IBM Plex Mono' });
    const tt = txt(svg, 0, 0, 'TRUNK-V1', { fill: '#4b5d78', 'font-size': 10, 'font-family': 'IBM Plex Mono', transform: `translate(${T.trunkX - 6},250) rotate(-90)` }); tt.setAttribute('text-anchor', 'middle');

    // documented field cable "ghost" routes
    const ghosts = el('g', {}, svg);
    NS.State.cables.forEach(c => {
      const d = c.device; if (!d.loc || !d.loc.startsWith('M-')) return;
      const r = NS.AI.route(c.cab, d.loc); if (r) el('path', { d: ptsToD(r.path), class: 'fp-ghost' }, ghosts);
    });

    // machines
    NS.MACHINES.forEach(m => {
      const g = el('g', { class: 'fp-machine clickable-el', 'data-m': m.id, tabindex: 0 }, svg);
      el('rect', { x: m.x - 55, y: m.y - 18, width: 110, height: 36, rx: 5 }, g);
      const t = txt(g, m.x, m.y + 4, m.name.length > 17 ? m.name.slice(0, 16) + '…' : m.name, { 'text-anchor': 'middle' });
      el('title', {}, g).textContent = m.name;
      el('circle', { cx: m.x, cy: m.y - 18, r: 3.5, fill: '#334155' }, g);
      g.addEventListener('click', () => showMachine(m));
    });
    // cabinets
    NS.CABINETS.forEach(c => {
      const g = el('g', { class: 'fp-cab clickable-el', 'data-c': c.id, tabindex: 0 }, svg);
      el('rect', { x: c.x - 38, y: c.y - 16, width: 76, height: 32, rx: 4 }, g);
      txt(g, c.x, c.y + 4, c.id.replace('CAB-', ''), { 'text-anchor': 'middle' });
      const st = NS.State.stats.find(s => s.cab.id === c.id);
      const col = st.sigma < 2.5 ? '#ef4444' : st.sigma < 3.2 ? '#f59e0b' : '#22c55e';
      el('circle', { cx: c.x + 30, cy: c.y - 10, r: 3.5, fill: col, class: 'led-svg' + (st.sigma < 2.5 ? ' fast' : '') }, g);
      g.addEventListener('click', () => showCabinet(c));
    });
    // scale bar
    el('line', { x1: 40, y1: 690, x2: 140, y2: 690, stroke: '#64748b', 'stroke-width': 2 }, svg);
    txt(svg, 40, 683, '0', { fill: '#64748b', 'font-size': 10 }); txt(svg, 128, 683, '10 m', { fill: '#64748b', 'font-size': 10 });
    txt(svg, 1180, 708, 'N ↑  ·  Scale 1:100', { fill: '#4b5d78', 'font-size': 10, 'text-anchor': 'end' });

    layer = el('g', { id: 'fpLayer' }, svg);
    fillCableSelect();
  }

  function fillCableSelect() {
    const sel = document.getElementById('floorCableSel');
    sel.innerHTML = '<option value="">— select a field cable —</option>' + NS.State.cables
      .filter(c => c.device.loc && (c.device.loc.startsWith('M-') || c.device.loc.startsWith('CAB-')))
      .map(c => `<option value="${c.id}">${c.id} · ${c.port} → ${c.device.name}</option>`).join('');
  }

  function clear() { if (layer) { layer.innerHTML = ''; layer._rects = []; } }

  function drawRoute(path, color, opts) {
    opts = opts || {};
    const p = el('path', { d: ptsToD(path), class: 'fp-route anim', stroke: color, filter: 'url(#glow)' }, layer);
    if (opts.dash) p.setAttribute('stroke-dasharray', opts.dash);
    return p;
  }
  function marker(x, y, color, label, sub) {
    const g = el('g', {}, layer);
    el('circle', { cx: x, cy: y, r: 10, fill: 'none', stroke: color, 'stroke-width': 2, class: 'ping' }, g);
    el('circle', { cx: x, cy: y, r: 6, fill: color, filter: 'url(#glow)' }, g);
    if (label) {
      const w = Math.max(label.length, (sub || '').length) * 6.6 + 16, h = sub ? 34 : 20;
      const placed = layer._rects || (layer._rects = []);
      const opts = [[x + 12, y - 46], [x + 12, y + 14], [x - w - 12, y - 46], [x - w - 12, y + 14], [x + 12, y - 84], [x - w - 12, y - 84], [x + 12, y + 52]];
      let bx, by;
      for (const [ox, oy] of opts) {
        const cx = Math.max(12, Math.min(1190 - w, ox)), cy = Math.max(12, Math.min(706 - h, oy));
        if (!placed.some(r => cx < r[0] + r[2] + 4 && cx + w + 4 > r[0] && cy < r[1] + r[3] + 4 && cy + h + 4 > r[1])) { bx = cx; by = cy; break; }
      }
      if (bx === undefined) { bx = Math.min(1190 - w, x + 12); by = y - 46; }
      placed.push([bx, by, w, h]);
      el('rect', { x: bx, y: by, width: w, height: sub ? 34 : 20, rx: 4, fill: '#0b0f17', stroke: color }, g);
      txt(g, bx + 8, by + 14, label, { fill: color, 'font-size': 11, 'font-family': 'IBM Plex Mono', 'font-weight': 600 });
      if (sub) txt(g, bx + 8, by + 28, sub, { fill: '#94a3b8', 'font-size': 10, 'font-family': 'IBM Plex Mono' });
    }
  }

  function showCable(id) {
    const c = NS.State.cables.find(x => x.id === id); if (!c) return;
    clear();
    const d = c.device, r = NS.AI.route(c.cab, d.loc);
    const color = NS.COLORS[c.std].hex;
    if (r) { drawRoute(r.path, color); const end = r.path[r.path.length - 1]; marker(end[0], end[1], color, d.name, r.meters + ' m route'); }
    const cab = NS.CABINETS.find(x => x.id === c.cab);
    info.innerHTML = `<div class="info"><h3>${c.id}</h3><div class="sub">${cab.switch} ${c.port} → ${d.name}</div>
      <dl class="kv"><dt>Device</dt><dd>${d.model}</dd><dt>IP / VLAN</dt><dd>${d.ip} / ${d.vlan}</dd><dt>MAC</dt><dd>${d.mac}</dd>
      <dt>Protocol</dt><dd>${d.proto}</dd><dt>Tray</dt><dd>${c.tray}</dd><dt>Route length</dt><dd>${r ? r.meters + ' m (Dijkstra on tray graph)' : '—'}</dd>
      <dt>Color std</dt><dd><span class="swatch" style="background:${color}"></span>${NS.COLORS[c.std].name}</dd>
      <dt>Critical</dt><dd>${d.critical ? '<span class="tag t-bad">CRITICAL · Poka-Yoke locked</span>' : '<span class="tag t-ok">standard</span>'}</dd></dl>
      <button class="btn sm" data-goto="playbook" data-cable="${c.id}">Open 5S SOP →</button></div>`;
  }

  function showCabinet(c) {
    clear();
    const st = NS.State.stats.find(s => s.cab.id === c.id);
    const cables = NS.State.cables.filter(x => x.cab === c.id);
    cables.forEach(x => { if (x.device.loc && (x.device.loc.startsWith('M-') || x.device.loc.startsWith('CAB-'))) { const r = NS.AI.route(c.id, x.device.loc); if (r) drawRoute(r.path, NS.COLORS[x.std].hex); } });
    marker(c.x, c.y, '#22d3ee', c.id, c.switch);
    info.innerHTML = `<div class="info"><h3>${c.id}</h3><div class="sub">${c.name}</div>
      <dl class="kv"><dt>Switch</dt><dd>${c.switch}</dd><dt>Model</dt><dd>${c.model}</dd><dt>Mgmt IP</dt><dd>${c.mgmt}</dd>
      <dt>Cables</dt><dd>${cables.length}</dd><dt>DPMO</dt><dd>${Math.round(st.dpmo).toLocaleString('en-US')}</dd><dt>Sigma</dt><dd>${st.sigma.toFixed(2)} σ</dd>
      <dt>Delay</dt><dd>${st.delay} min/month</dd></dl>
      <table class="tbl"><tr><th>Port</th><th>Device</th></tr>${cables.map(x => `<tr><td class="mono">${x.port}</td><td>${x.device.name ? x.device.name : '<span class="tag t-warn">UNDOCUMENTED</span>'}</td></tr>`).join('')}</table>
      <div class="actions" style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm" data-goto="sim" data-cab="${c.id}">Open cabinet simulation →</button><button class="btn sm" data-goto="playbook" data-cab="${c.id}">5S Playbook →</button></div></div>`;
  }

  function showMachine(m) {
    clear();
    const devs = NS.State.cables.filter(c => c.device.loc === m.id);
    devs.forEach(c => { const r = NS.AI.route(c.cab, m.id); if (r) drawRoute(r.path, NS.COLORS[c.std].hex); });
    const adopted = (NS.State.located || []).filter(l => l.loc && l.loc.best && l.loc.best.m.id === m.id);
    marker(m.x, m.y, '#22d3ee', m.name, m.line);
    info.innerHTML = `<div class="info"><h3>${m.name}</h3><div class="sub">${m.id} · ${m.line}</div>
      <p class="muted" style="font-size:12px">Expected device classes: ${m.expects.map(e => NS.CLASS_LABEL[e]).join(', ')}</p>
      <table class="tbl"><tr><th>Cable</th><th>Device</th><th>Port</th></tr>${devs.map(c => `<tr><td class="mono">${c.id}</td><td>${c.device.name}</td><td class="mono">${c.port}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No documented devices</td></tr>'}
      ${adopted.map(a => `<tr><td class="mono">AI</td><td class="t-warn">${a.name}</td><td class="mono">${a.port.port}</td></tr>`).join('')}</table></div>`;
  }

  /* AI localization result → map */
  function showLocalization(item, append) {
    if (!append) clear();
    const L = item.loc; if (!L) return;
    if (L.fault) {
      drawRoute(L.path, '#ef4444', { dash: '6 5' });
      marker(L.point.x, L.point.y, '#ef4444', `${item.port.port} ${L.status.toUpperCase()} @ ${L.measured} m`, 'cable fault — inspect tray here');
    } else {
      drawRoute(L.path, '#f59e0b');
      marker(L.point.x, L.point.y, '#f59e0b', `${item.name}`, `${L.best.m.name} · ${(L.confidence * 100).toFixed(0)}% conf`);
    }
  }

  function smartScanDetail(items) {
    info.innerHTML = `<div class="info"><h3>AI Smart Scan — ${items[0] ? items[0].port.switch : ''}</h3>
      <div class="sub">TDR length × tray-graph routing × device fingerprint</div>
      ${items.map(it => {
        const L = it.loc;
        if (L.fault) return `<div class="ai-card" style="margin-bottom:8px"><h4>${it.port.port}<span class="tag t-bad">${L.status}</span></h4>
          <p class="muted" style="font-size:12px;margin:4px 0">Pairs report <b>${L.status}</b> at ${L.measured} ± ${L.tol} m → physical break located on the line tray.</p></div>`;
        return `<div class="ai-card clickable-el" data-goto="floor" data-loc="${it.port.port}" title="Show only this device" style="margin-bottom:8px"><h4>${it.port.port}<span class="tag t-warn">${NS.CLASS_LABEL[it.fp.best.cls]}</span></h4>
        <div class="name">${it.name}</div>
        <div style="font-size:12px" class="muted">TDR ${L.measured} m → <b style="color:#e2e8f0">${L.best.m.name}</b> (route ${L.best.meters} m, Δ ${L.best.resid} m)</div>
        <div class="conf"><i style="width:${(L.confidence * 100).toFixed(0)}%"></i></div><div class="mono" style="font-size:11px">${(L.confidence * 100).toFixed(1)}% confidence</div></div>`;
      }).join('')}</div>`;
  }

  NS.Floor = { render, showCable, showCabinet, showMachine, showLocalization, smartScanDetail, clear };
})(window.NS = window.NS || {});

/* =====================================================================
 * NetSigma — AI engine
 *  1) Device fingerprinting: naive-Bayes fusion of OUI vendor priors,
 *     observed industrial protocol ports, link speed and CDP presence.
 *  2) Spatial localization: Cisco TDR length vs. Dijkstra route lengths
 *     on the cable-tray graph → Bayesian posterior per machine drop.
 * ===================================================================== */
(function (NS) {
  'use strict';

  const CLASSES = ['PLC', 'HMI', 'RIO', 'VFD', 'SENSOR', 'CAMERA', 'GATEWAY', 'SAFETY', 'SERVER', 'SWITCH'];
  const LABEL = { PLC: 'PLC / Controller', HMI: 'Operator HMI', RIO: 'Remote I/O Adapter', VFD: 'Drive (VFD)', SENSOR: 'Industrial Sensor / Code Reader', CAMERA: 'Vision Camera', GATEWAY: 'Protocol Gateway / IO-Link Master', SAFETY: 'Safety Device', SERVER: 'Server / Workstation', SWITCH: 'Network Switch' };
  NS.CLASS_LABEL = LABEL;

  // P(class | vendor) — vendor portfolio priors (engineering judgement)
  const VENDOR_PRIOR = {
    SIE:   { PLC: .30, HMI: .16, RIO: .22, VFD: .18, SENSOR: .03, CAMERA: .01, GATEWAY: .03, SAFETY: .03, SERVER: .01, SWITCH: .03 },
    RA:    { PLC: .24, HMI: .16, RIO: .26, VFD: .24, SENSOR: .02, CAMERA: .01, GATEWAY: .02, SAFETY: .03, SERVER: .01, SWITCH: .01 },
    SICK:  { PLC: .01, HMI: .01, RIO: .02, VFD: .01, SENSOR: .62, CAMERA: .12, GATEWAY: .03, SAFETY: .17, SERVER: .005, SWITCH: .005 },
    COG:   { PLC: .01, HMI: .01, RIO: .01, VFD: .005, SENSOR: .12, CAMERA: .83, GATEWAY: .005, SAFETY: .005, SERVER: .005, SWITCH: .005 },
    IFM:   { PLC: .03, HMI: .01, RIO: .10, VFD: .01, SENSOR: .40, CAMERA: .05, GATEWAY: .38, SAFETY: .01, SERVER: .005, SWITCH: .005 },
    WAGO:  { PLC: .48, HMI: .02, RIO: .40, VFD: .01, SENSOR: .02, CAMERA: .005, GATEWAY: .05, SAFETY: .01, SERVER: .005, SWITCH: .005 },
    BKH:   { PLC: .58, HMI: .05, RIO: .30, VFD: .02, SENSOR: .01, CAMERA: .005, GATEWAY: .02, SAFETY: .01, SERVER: .005, SWITCH: .005 },
    SE:    { PLC: .36, HMI: .14, RIO: .14, VFD: .22, SENSOR: .02, CAMERA: .005, GATEWAY: .08, SAFETY: .02, SERVER: .005, SWITCH: .005 },
    PXC:   { PLC: .26, HMI: .04, RIO: .34, VFD: .01, SENSOR: .02, CAMERA: .005, GATEWAY: .10, SAFETY: .02, SERVER: .005, SWITCH: .20 },
    MOXA:  { PLC: .01, HMI: .01, RIO: .06, VFD: .005, SENSOR: .005, CAMERA: .005, GATEWAY: .62, SAFETY: .005, SERVER: .01, SWITCH: .28 },
    HIR:   { PLC: .005, HMI: .005, RIO: .005, VFD: .005, SENSOR: .005, CAMERA: .005, GATEWAY: .02, SAFETY: .005, SERVER: .005, SWITCH: .94 },
    CSCO:  { PLC: .005, HMI: .005, RIO: .005, VFD: .005, SENSOR: .005, CAMERA: .02, GATEWAY: .02, SAFETY: .005, SERVER: .03, SWITCH: .90 },
    DELL:  { PLC: .005, HMI: .04, RIO: .005, VFD: .005, SENSOR: .005, CAMERA: .005, GATEWAY: .005, SAFETY: .005, SERVER: .92, SWITCH: .005 },
    TURCK: { PLC: .05, HMI: .02, RIO: .45, VFD: .01, SENSOR: .30, CAMERA: .01, GATEWAY: .14, SAFETY: .01, SERVER: .005, SWITCH: .005 },
    KEY:   { PLC: .20, HMI: .02, RIO: .02, VFD: .01, SENSOR: .40, CAMERA: .33, GATEWAY: .01, SAFETY: .005, SERVER: .005, SWITCH: .005 }
  };
  const FLAT = CLASSES.reduce((o, c) => ((o[c] = 1 / CLASSES.length), o), {});

  // Likelihood multipliers for observed listening ports
  const PROTO = {
    'tcp/102':   { name: 'S7comm (ISO-TSAP 102)', fam: 'S7comm', w: { PLC: 4, HMI: 1.2, RIO: .3, VFD: .4, SENSOR: .3, CAMERA: .3, GATEWAY: .6, SAFETY: .3, SERVER: .2, SWITCH: .1 } },
    'udp/34964': { name: 'PROFINET CM / RPC (34964)', fam: 'PROFINET', w: { PLC: 1.6, HMI: .6, RIO: 1.6, VFD: 1.5, SENSOR: 1.2, CAMERA: 1.0, GATEWAY: 1.3, SAFETY: 1.2, SERVER: .2, SWITCH: .5 } },
    'tcp/44818': { name: 'EtherNet/IP explicit (44818)', fam: 'EtherNet/IP', w: { PLC: 1.3, HMI: .8, RIO: 1.3, VFD: 1.3, SENSOR: 1.3, CAMERA: 1.1, GATEWAY: 1.2, SAFETY: 1.0, SERVER: .3, SWITCH: .4 } },
    'udp/2222':  { name: 'EtherNet/IP implicit I/O (2222)', fam: 'EtherNet/IP', w: { PLC: .8, HMI: .15, RIO: 3.2, VFD: 2.0, SENSOR: 1.0, CAMERA: .7, GATEWAY: 1.1, SAFETY: 1.3, SERVER: .05, SWITCH: .05 } },
    'tcp/502':   { name: 'Modbus TCP (502)', fam: 'Modbus TCP', w: { PLC: 1.6, HMI: .5, RIO: 1.3, VFD: 1.2, SENSOR: .8, CAMERA: .3, GATEWAY: 2.2, SAFETY: .3, SERVER: .4, SWITCH: .2 } },
    'tcp/4840':  { name: 'OPC UA (4840)', fam: 'OPC UA', w: { PLC: 2.0, HMI: .8, RIO: .6, VFD: .4, SENSOR: .4, CAMERA: .5, GATEWAY: 1.2, SAFETY: .2, SERVER: 2.5, SWITCH: .1 } },
    'tcp/80':    { name: 'HTTP (80)', fam: 'HTTP', w: { PLC: 1, HMI: 1.4, RIO: 1, VFD: 1, SENSOR: 1, CAMERA: 1.3, GATEWAY: 1.3, SAFETY: .8, SERVER: 1.2, SWITCH: 1.3 } },
    'udp/47808': { name: 'BACnet/IP (47808)', fam: 'BACnet', w: { PLC: 1.5, HMI: .6, RIO: 1, VFD: 1.2, SENSOR: 1, CAMERA: .2, GATEWAY: 2, SAFETY: .2, SERVER: .6, SWITCH: .1 } }
  };
  NS.PROTO = PROTO;

  function vendorOf(mac) {
    if (!mac) return null;
    const o = NS.OUI[mac.substring(0, 8).toUpperCase()];
    return o ? Object.assign({ oui: mac.substring(0, 8).toUpperCase() }, o) : { oui: mac.substring(0, 8).toUpperCase(), vendor: 'Unknown vendor (OUI not in local registry)', code: 'UNK' };
  }

  function fingerprint(p) {
    const v = vendorOf(p.mac);
    const prior = (v && VENDOR_PRIOR[v.code]) || FLAT;
    const evidence = [];
    let post = {};
    CLASSES.forEach(c => (post[c] = prior[c] || 0.005));
    if (v) evidence.push({ k: 'OUI ' + v.oui, v: v.vendor });
    (p.protos || []).forEach(pr => {
      const P = PROTO[pr]; if (!P) { evidence.push({ k: 'Port ' + pr, v: 'unclassified' }); return; }
      CLASSES.forEach(c => (post[c] *= P.w[c]));
      evidence.push({ k: pr, v: P.name });
    });
    const sp = String(p.speed || '');
    if (/100$/.test(sp) && !/1000/.test(sp)) { ['SERVER', 'SWITCH'].forEach(c => (post[c] *= .3)); evidence.push({ k: 'Link', v: '100 Mb/s auto-negotiated → field device' }); }
    else if (/1000/.test(sp)) { ['SERVER', 'SWITCH', 'CAMERA'].forEach(c => (post[c] *= 1.8)); evidence.push({ k: 'Link', v: '1 Gb/s → infrastructure/vision class' }); }
    if (!p.cdp) { post.SWITCH *= .2; evidence.push({ k: 'CDP/LLDP', v: 'no Cisco neighbor → end device' }); }
    const sum = Object.values(post).reduce((a, b) => a + b, 0);
    const ranked = CLASSES.map(c => ({ cls: c, p: post[c] / sum })).sort((a, b) => b.p - a.p);
    const fams = Array.from(new Set((p.protos || []).map(x => PROTO[x] && PROTO[x].fam).filter(Boolean)));
    return { vendor: v, ranked, best: ranked[0], protocols: fams.length ? fams : ['Unknown (no traffic observed)'], evidence };
  }

  function suggestName(p, cls, vendorCode) {
    const cab = NS.CABINETS.find(c => c.id === p.cab);
    const area = cab ? cab.id.replace('CAB-', '').replace(/-\d+$/, '') : 'XX';
    const prefix = area + '-' + (NS.TYPE_CODE[cls] || cls) + '-' + (vendorCode || 'UNK') + '-';
    const used = NS.DEVICES.filter(d => d.name && d.name.startsWith(prefix)).map(d => parseInt(d.name.slice(prefix.length), 10) || 0);
    const taken = NS.State && NS.State.adopted ? Object.values(NS.State.adopted).filter(n => n.startsWith(prefix)).map(n => parseInt(n.slice(prefix.length), 10) || 0) : [];
    const n = Math.max(0, ...used, ...taken) + 1;
    return prefix + String(n).padStart(2, '0');
  }

  /* ------------------------- Cable-tray graph ------------------------ */
  const G = { nodes: {}, adj: {} };
  function node(id, x, y) { G.nodes[id] = { id, x, y }; G.adj[id] = G.adj[id] || []; return id; }
  function edge(a, b) {
    const A = G.nodes[a], B = G.nodes[b], d = Math.hypot(A.x - B.x, A.y - B.y);
    G.adj[a].push({ to: b, d }); G.adj[b].push({ to: a, d });
  }
  function buildGraph() {
    const T = NS.TRAY;
    const trunkYs = [T.lines.L1, 100, T.lines.L2, 310, T.lines.L3];
    trunkYs.forEach(y => node('K' + y, T.trunkX, y));
    for (let i = 1; i < trunkYs.length; i++) edge('K' + trunkYs[i - 1], 'K' + trunkYs[i]);
    // line trays
    Object.entries(T.lines).forEach(([line, y]) => {
      const xs = new Set([T.trunkX, 330, T.endX]);
      NS.MACHINES.filter(m => m.line === line).forEach(m => xs.add(m.x));
      const sorted = Array.from(xs).sort((a, b) => a - b);
      sorted.forEach(x => { if (x !== T.trunkX) node(line + '_' + x, x, y); });
      const id = x => (x === T.trunkX ? 'K' + y : line + '_' + x);
      for (let i = 1; i < sorted.length; i++) edge(id(sorted[i - 1]), id(sorted[i]));
    });
    NS.MACHINES.forEach(m => { node(m.id, m.x, m.y); edge(m.id, m.line + '_' + m.x); });
    NS.CABINETS.forEach(c => {
      node(c.id, c.x, c.y);
      if (['L1', 'L2', 'L3'].includes(c.zone)) edge(c.id, c.zone + '_330');
      else { node(c.id + '_TAP', c.tap[0], c.tap[1]); edge(c.id, c.id + '_TAP'); edge(c.id + '_TAP', 'K' + c.tap[1]); }
    });
  }

  function dijkstra(src) {
    const dist = {}, prev = {}, Q = new Set(Object.keys(G.nodes));
    Q.forEach(n => (dist[n] = Infinity)); dist[src] = 0;
    while (Q.size) {
      let u = null; Q.forEach(n => { if (u === null || dist[n] < dist[u]) u = n; });
      Q.delete(u); if (dist[u] === Infinity) break;
      G.adj[u].forEach(e => { const alt = dist[u] + e.d; if (alt < dist[e.to]) { dist[e.to] = alt; prev[e.to] = u; } });
    }
    return { dist, prev };
  }
  function pathTo(prev, src, dst) {
    const p = []; let u = dst; while (u && u !== src) { p.unshift(u); u = prev[u]; } if (u === src) p.unshift(src);
    return p.map(id => [G.nodes[id].x, G.nodes[id].y]);
  }
  const SCALE = 0.1, SLACK = 3; // m per unit; riser + service loop (m)
  NS.routeMeters = units => units * SCALE + SLACK;

  function pointAlong(pts, distUnits) {
    let rem = distUnits;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], seg = Math.hypot(x1 - x0, y1 - y0);
      if (rem <= seg) { const t = seg ? rem / seg : 0; return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, cut: pts.slice(0, i).concat([[x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]]) }; }
      rem -= seg;
    }
    const l = pts[pts.length - 1]; return { x: l[0], y: l[1], cut: pts.slice() };
  }

  function localize(cabId, tdr, cls) {
    if (!G.nodes[cabId] || !tdr || tdr.len == null) return null;
    const cab = NS.CABINETS.find(c => c.id === cabId);
    const { dist, prev } = dijkstra(cabId);
    const sigma = Math.max(2.5, (tdr.tol || 5) * 0.8);
    if (tdr.status !== 'Normal') {
      // fault: walk the line tray toward the production side
      const far = NS.MACHINES.filter(m => m.line === cab.zone).sort((a, b) => dist[b.id] - dist[a.id])[0] || NS.MACHINES[0];
      const pts = pathTo(prev, cabId, far.id);
      const along = Math.max(0, (tdr.len - 1.5) / SCALE);
      const pt = pointAlong(pts, along);
      return { fault: true, status: tdr.status, point: pt, path: pt.cut, confidence: 0.9, candidates: [], measured: tdr.len, tol: tdr.tol };
    }
    const cands = NS.MACHINES.map(m => {
      const meters = NS.routeMeters(dist[m.id]);
      const lik = Math.exp(-0.5 * Math.pow((tdr.len - meters) / sigma, 2));
      const linePrior = m.line === cab.zone ? 1 : 0.12;
      const typePrior = cls && m.expects.includes(cls) ? 1 : 0.4;
      return { m, meters: +meters.toFixed(1), resid: +(tdr.len - meters).toFixed(1), lik, score: lik * linePrior * typePrior };
    });
    const total = cands.reduce((a, c) => a + c.score, 0) || 1;
    cands.forEach(c => (c.p = c.score / total));
    cands.sort((a, b) => b.p - a.p);
    const best = cands[0];
    const pts = pathTo(prev, cabId, best.m.id);
    // physical end point along the best route at the measured length
    const along = Math.max(0, (tdr.len - SLACK) / SCALE);
    const pt = pointAlong(pts, along);
    const fit = Math.exp(-0.5 * Math.pow(best.resid / sigma, 2));
    return { fault: false, best, candidates: cands.slice(0, 5), path: pts, point: pt, confidence: Math.min(0.99, best.p * (0.6 + 0.4 * fit)), measured: tdr.len, tol: tdr.tol };
  }

  /* route for documented field device (cabinet → machine) */
  function route(cabId, machineId) {
    if (!G.nodes[cabId] || !G.nodes[machineId]) return null;
    const { dist, prev } = dijkstra(cabId);
    return { path: pathTo(prev, cabId, machineId), meters: +NS.routeMeters(dist[machineId]).toFixed(1) };
  }

  NS.AI = { fingerprint, suggestName, localize, route, buildGraph, vendorOf, graph: G, CLASSES };
})(window.NS = window.NS || {});

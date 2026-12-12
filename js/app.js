/* =====================================================================
 * NetSigma — App controller: state, tabs, KPIs, CLI discovery, Sigma Lab
 * ===================================================================== */
(function (NS) {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  NS.State = {
    cables: [], stats: [], statsTobe: [], ranked: [], mttr: null, parsed: null, located: [], adopted: {}, disconnected: {},
    lineState: { MDF: 'RUNNING', L1: 'RUNNING', L2: 'RUNNING', L3: 'STOPPED', UTIL: 'RUNNING', QC: 'RUNNING' }
  };

  NS.toast = msg => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 2600); };

  function computeAll() {
    const S = NS.State;
    S.stats = NS.Sigma.cabinetStats(S.cables, 'asis');
    S.statsTobe = NS.Sigma.cabinetStats(S.cables, 'tobe');
    S.ranked = NS.Sigma.prioritize(S.stats);
  }
  function plant(stats) {
    const d = stats.reduce((a, s) => a + s.defects, 0), u = stats.reduce((a, s) => a + s.units, 0);
    const dpmo = NS.Sigma.dpmo(d, u, NS.CTQ.length); return { dpmo, sigma: NS.Sigma.level(dpmo), defects: d, units: u };
  }

  /* ---------------- tabs & navigation ---------------- */
  const drawn = {};
  function showTab(name) {
    document.querySelectorAll('.tab').forEach(t => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); });
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    requestAnimationFrame(() => redraw(name));
  }
  function redraw(name) {
    if (name === 'overview') NS.Charts.pareto($('paretoChart'), NS.State.ranked);
    if (name === 'sigma') renderSigma();
    drawn[name] = true;
  }
  NS.showTab = showTab;

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-goto]'); if (!b) return;
    const tab = b.dataset.goto; NS.closeModal && NS.closeModal(); showTab(tab);
    if (tab === 'playbook') { if (b.dataset.cable) NS.Playbook.openCable(b.dataset.cable); else if (b.dataset.cab) NS.Playbook.load(b.dataset.cab); }
    if (tab === 'sim' && b.dataset.cab) NS.Sim.load(b.dataset.cab);
    if (tab === 'floor') {
      if (b.dataset.cable) { $('floorCableSel').value = b.dataset.cable; NS.Floor.showCable(b.dataset.cable); }
      if (b.dataset.cab) NS.Floor.showCabinet(NS.CABINETS.find(c => c.id === b.dataset.cab));
      if (b.dataset.loc) { const it = NS.State.located.find(l => l.port.port === b.dataset.loc); if (it) { NS.Floor.showLocalization(it); NS.Floor.smartScanDetail([it]); } }
    }
    if (tab === 'cli' && b.dataset.sample) { $('cliInput').value = NS.SAMPLE_CLI; runParse(); }
    if (tab === 'vision' && b.dataset.demo) $('btnDemoScan').click();
  });

  /* ---------------- header ---------------- */
  NS.renderPlantStatus = function () {
    $('plantStatus').innerHTML = Object.entries(NS.State.lineState).map(([z, s]) =>
      `<span class="pill"><span class="led ${s === 'RUNNING' ? '' : s === 'LOTO' ? 'red' : 'amber'}"></span>${z} ${s}</span>`).join('');
  };
  function clock() { const d = new Date(); $('clock').textContent = d.toLocaleTimeString('en-US', { hour12: false }); }

  /* ---------------- overview ---------------- */
  function renderOverview() {
    const S = NS.State, a = plant(S.stats), b = plant(S.statsTobe);
    const undoc = S.cables.filter(c => c.device.type === 'UNKNOWN').length;
    const crit = S.cables.filter(c => c.device.critical).length;
    const mb = S.mttr.before.reduce((x, y) => x + y, 0) / S.mttr.before.length, ma = S.mttr.after.reduce((x, y) => x + y, 0) / S.mttr.after.length;
    const docd = S.cables.filter(c => c.device.type !== 'UNKNOWN' || S.adopted[c.id]).length;
    const lab = S.cables.filter(c => !c.defects['Labeled']).length;
    const gauge = sg => { const t = Math.min(1, sg / 6), an = Math.PI * (1 - t), x = 30 + 24 * Math.cos(an), y = 30 - 24 * Math.sin(an);
      return `<svg class="kg" viewBox="0 0 60 36"><path d="M6 30A24 24 0 0 1 54 30" fill="none" stroke="#1f2a3a" stroke-width="6"/><path d="M6 30A24 24 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="url(#kgg)" stroke-width="6"/><line x1="30" y1="30" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1.6"/><circle cx="30" cy="30" r="2.4" fill="#e2e8f0"/><defs><linearGradient id="kgg"><stop offset="0" stop-color="#ef4444"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#22c55e"/></linearGradient></defs></svg>`; };
    const meter = (segs) => `<div class="km">${segs.map(([w, c]) => `<i style="width:${w}%;background:${c}"></i>`).join('')}</div>`;
    const k = (label, v, d, c, extra, m) => `<div class="kpi" style="--c:${c}"><div class="k">${label}</div><div class="kv-row"><div class="v">${v}</div>${extra || ''}</div>${m || ''}<div class="d">${d}</div></div>`;
    $('kpis').innerHTML =
      k('Plant Sigma Level', `${a.sigma.toFixed(2)}<small>σ</small> <span class="warn-ico">▲</span>`, `To-Be (5S): <b>${b.sigma.toFixed(2)} σ</b> · <b>+${(b.sigma - a.sigma).toFixed(2)}σ</b> target gain`, '#f59e0b', gauge(a.sigma), meter([[a.sigma / 6 * 100, 'linear-gradient(90deg,#ef4444,#f59e0b)'], [(b.sigma - a.sigma) / 6 * 100, 'rgba(34,197,94,.45)']])) +
      k('Plant DPMO', Math.round(a.dpmo).toLocaleString('en-US'), `Target after 5S: <b>${Math.round(b.dpmo).toLocaleString('en-US')}</b> · ${((1 - b.dpmo / a.dpmo) * 100).toFixed(1)}% reduction`, '#ef4444', '', meter([[Math.min(100, a.dpmo / 1e4), '#ef4444']])) +
      k('Audited Cables', S.cables.length, `${(docd / S.cables.length * 100).toFixed(0)}% documented (${docd}) · ${lab} labeled · ${S.cables.length * 5} CTQ opp.`, '#22d3ee', '', meter([[docd / S.cables.length * 100, '#22d3ee'], [100 - docd / S.cables.length * 100, '#f59e0b']])) +
      k('Avg Fault Tracing (MTTR)', `${mb.toFixed(0)}<small> min</small> <span class="down">↓</span>`, `Post-5S: <b>${ma.toFixed(1)} min</b> · −${((1 - ma / mb) * 100).toFixed(1)}% (I-MR verified)`, '#22c55e', '', meter([[ma / mb * 100, '#22c55e'], [100 - ma / mb * 100, 'rgba(148,163,184,.15)']])) +
      k('Poka-Yoke Protected', crit, `critical PLC / SCADA / safety links · ${undoc} undocumented port${undoc === 1 ? '' : 's'}`, '#a855f7', '', meter([[crit / S.cables.length * 100, '#a855f7']]));
    renderPrio();
    const t = $('priorityTable');
    t.innerHTML = `<tr><th>#</th><th>Cabinet</th><th class="num">Delay</th><th class="num">Cum.</th><th class="num">DPMO</th><th class="num">σ</th><th>Action</th></tr>` +
      S.ranked.map((s, i) => `<tr><td class="mono">${i + 1}</td><td><b>${s.cab.id}</b><br><small class="muted">${s.cab.name}</small></td>
      <td class="num">${s.delay}</td><td class="num">${(s.cum * 100).toFixed(0)}%</td><td class="num">${Math.round(s.dpmo).toLocaleString('en-US')}</td>
      <td class="num ${s.sigma < 2.5 ? 't-bad' : s.sigma < 3.2 ? 't-warn' : 't-ok'}">${s.sigma.toFixed(2)}</td>
      <td>${s.vital ? '<span class="tag t-warn">VITAL FEW</span>' : '<span class="tag t-dim">trivial many</span>'} <button class="btn sm ghost" data-goto="playbook" data-cab="${s.cab.id}">Start 5S →</button></td></tr>`).join('');
    const top = S.ranked[0];
    const steps = [
      ['STEP 1 · WHERE', `Start at ${top.cab.id}`, `Pareto shows ${top.cab.id} alone causes ${(top.share * 100).toFixed(0)}% of fault-tracing delay (σ ${top.sigma.toFixed(2)}).`, `<button class="btn sm" data-goto="floor" data-cab="${top.cab.id}">Locate on floor plan</button>`],
      ['STEP 2 · WHAT', 'Identify unknown hardware', `${S.cables.filter(c => c.device.type === 'UNKNOWN').length} ports have no owner. Paste switch output and let the AI fingerprint and locate them.`, `<button class="btn sm" data-goto="cli" data-sample="1">Run AI discovery</button>`],
      ['STEP 3 · SEE', 'Scan the cabinet', 'Take a photo of the panel. The vision scanner measures the Tangle Index and estimates DPMO before you touch anything.', `<button class="btn sm" data-goto="vision" data-demo="1">Open vision scanner</button>`],
      ['STEP 4 · HOW', 'Follow the 5S SOP', 'Each cable gets a step-by-step SOP, color standard, QR tag, and a Poka-Yoke lock for critical PLC / SCADA links.', `<button class="btn sm" data-goto="playbook" data-cab="${top.cab.id}">Open playbook</button>`]
    ];
    $('handoverSteps').innerHTML = steps.map(s => `<li><span class="n">${s[0]}</span><h4>${s[1]}</h4><p>${s[2]}</p><div>${s[3]}</div></li>`).join('');
  }

  let thumbs = null;
  function renderPrio() {
    const S = NS.State, top = S.ranked[0], cab = top.cab, tb = S.statsTobe.find(x => x.cab.id === cab.id);
    const cs = S.cables.filter(c => c.cab === cab.id), crit = cs.filter(c => c.device.critical).length;
    $('prioCard').innerHTML = `<header class="card-h"><h2>Priority 1 · ${cab.id} <small>${cab.name} · ${cab.switch}</small></h2>
      <div class="tags"><span class="tag t-bad">Status: severe defect zone</span><span class="tag t-warn">Sigma ${top.sigma.toFixed(2)}σ</span><span class="tag t-info">${(top.share * 100).toFixed(0)}% of plant delay</span></div></header>
      <div class="ba">
        <figure><figcaption>As-Is (spaghetti cabling)</figcaption><canvas id="thAsis" width="320" height="205"></canvas><span class="ba-k t-bad" id="thAsisK">…</span><small>Tangle Index</small></figure>
        <figure><figcaption>To-Be (5S standardized)</figcaption><canvas id="thTobe" width="320" height="205"></canvas><span class="ba-k t-ok" id="thTobeK">…</span><small>Defect target · σ ${tb.sigma.toFixed(2)}</small></figure>
      </div>
      <ul class="plan">
        <li><span class="pi">🔒</span><div><b>Poka-Yoke interlock</b><p>Active — ${crit} critical PLC / drive / uplink ports locked against disconnection while Line ${cab.zone.slice(1)} runs.</p></div></li>
        <li><span class="pi">⚙</span><div><b>5S action plan</b><p>1 Sort dead cords · 2 Label both ends (QR) · 3 Route via duct A/B → TRAY-${cab.zone} · 4 Audit with CDP + TDR baseline.</p></div></li>
        <li><span class="pi">⏱</span><div><b>Estimated MTTR recovery</b><p>From ${cab.mttr} min down to ≈3 min · saves ≈${Math.round(cab.events * (cab.mttr - 3))} min / month.</p></div></li>
      </ul>
      <div class="prio-actions"><button class="btn sm primary" data-goto="playbook" data-cab="${cab.id}">Start 5S on ${cab.id} →</button><button class="btn sm" data-goto="sim" data-cab="${cab.id}">Open simulation</button><button class="btn sm" data-goto="vision" data-demo="1">Vision scan</button></div>`;
    setTimeout(() => {
      if (!thumbs) {
        const a = NS.Vision.demoImage(false), b = NS.Vision.demoImage(true);
        thumbs = { a, b, ka: NS.Vision.analyze(a).tangle, kb: NS.Vision.analyze(b).tangle };
      }
      [['thAsis', thumbs.a, 'thAsisK', thumbs.ka], ['thTobe', thumbs.b, 'thTobeK', thumbs.kb]].forEach(([id, img, kid, kv]) => {
        const c = $(id); if (!c) return; const g = c.getContext('2d');
        g.drawImage(img, 140, 30, 1000, 640, 0, 0, c.width, c.height);
        $(kid).textContent = kv.toFixed(0) + '%';
      });
    }, 60);
  }

  /* ---------------- CLI / AI discovery ---------------- */
  function runParse() {
    const raw = $('cliInput').value.trim();
    if (!raw) { NS.toast('Paste Cisco output or load a sample first'); return; }
    const isCSV = /^switch\s*,\s*port/i.test(raw);
    let res;
    try { res = isCSV ? NS.Cisco.parseCSV(raw) : NS.Cisco.parseCLI(raw); }
    catch (e) { console.error(e); NS.toast('Parse error: ' + e.message); return; }
    NS.State.parsed = res;
    const by = st => res.ports.filter(p => p.state === st).length;
    $('parseSummary').innerHTML = [
      ['Ports', res.ports.length], ['Documented', by('DOCUMENTED')], ['Undocumented', by('UNDOCUMENTED')], ['Faults', by('FAULT')],
      ['Uplinks', by('UPLINK')], ['CDP neighbors', res.cdp.length], ['ARP entries', res.arpCount],
      ['Sections', Object.keys(res.sections).join(', ') || '—']
    ].map(([k, v]) => `<span class="chip"><b>${v}</b>${k}</span>`).join('') + (res.warnings.length ? `<span class="chip t-warn">${res.warnings.length} warnings</span>` : '');
    const tagFor = { DOCUMENTED: 't-ok', UNDOCUMENTED: 't-warn', FAULT: 't-bad', UPLINK: 't-info', IDLE: 't-dim', MISMATCH: 't-bad', UNLABELED: 't-warn' };
    $('portTable').innerHTML = `<tr><th>Switch</th><th>Port</th><th>Name</th><th>Status</th><th>VLAN</th><th>MAC / Vendor</th><th>IP</th><th>TDR</th><th>State</th></tr>` +
      res.ports.map(p => {
        const v = p.mac ? NS.AI.vendorOf(p.mac) : null;
        return `<tr><td class="mono">${esc(p.switch)}</td><td class="mono">${esc(p.port)}</td><td>${esc(p.name) || '<span class="muted">—</span>'}</td><td>${esc(p.status)}</td><td class="mono">${esc(p.vlan)}</td>
        <td class="mono">${p.mac ? p.mac + '<br><small class="muted">' + esc(v.vendor) + '</small>' : (p.cdp ? esc(p.cdp.deviceId) : '—')}</td><td class="mono">${p.ip || '—'}</td>
        <td class="mono">${p.tdr ? (p.tdr.len != null ? p.tdr.len.toFixed(0) + ' m' : '') + ' ' + p.tdr.status : '—'}</td><td><span class="tag ${tagFor[p.state] || ''}">${p.state}</span></td></tr>`;
      }).join('');
    discover(res);
  }

  function discover(res) {
    const items = [];
    res.ports.filter(p => p.state === 'UNDOCUMENTED' || p.state === 'FAULT' || p.state === 'MISMATCH').forEach(p => {
      if (p.state === 'FAULT') { items.push({ port: p, fault: true, loc: p.cab ? NS.AI.localize(p.cab, p.tdr) : null }); return; }
      const fp = NS.AI.fingerprint(p);
      const cls = fp.best.cls;
      const name = NS.AI.suggestName(p, cls, fp.vendor ? fp.vendor.code : 'UNK');
      const loc = p.cab && p.tdr ? NS.AI.localize(p.cab, p.tdr, cls) : null;
      items.push({ port: p, fp, name, loc });
    });
    NS.State.located = items.filter(i => i.loc);
    const box = $('aiCards');
    if (!items.length) { box.innerHTML = '<p class="muted">No undocumented or faulty ports found — the register matches the switch. 🎉</p>'; return; }
    box.innerHTML = items.map((it, idx) => {
      const p = it.port;
      if (it.fault) {
        return `<div class="ai-card"><h4>${esc(p.switch)} ${p.port}<span class="tag t-bad">TDR ${esc(p.tdr.status).toUpperCase()}</span></h4>
          <p class="muted" style="font-size:12px;margin:4px 0">All four pairs report <b>${esc(p.tdr.status)}</b> at ≈ ${p.tdr.len.toFixed(0)} ± ${p.tdr.tol} m — the cable is damaged or unterminated in the field, not at the patch panel.</p>
          <ul class="ev">${p.tdr.pairs.map(x => `<li><b>Pair ${x.pair}</b> ${x.len != null ? x.len + ' m' : 'N/A'} · ${esc(x.status)}</li>`).join('')}</ul>
          <div class="actions">${it.loc ? `<button class="btn sm primary" data-goto="floor" data-loc="${p.port}">Show fault on floor plan</button>` : ''}</div></div>`;
      }
      const fp = it.fp, L = it.loc;
      return `<div class="ai-card"><h4>${esc(p.switch)} ${p.port}<span class="tag t-warn">${NS.CLASS_LABEL[fp.best.cls]}</span></h4>
        <div class="muted" style="font-size:11.5px">Suggested standard name</div><div class="name">${it.name}</div>
        <ul class="ev">
          <li><b>MAC</b> ${p.mac} · <b>IP</b> ${p.ip || '?'} · <b>VLAN</b> ${esc(p.vlan)}</li>
          ${fp.evidence.map(e => `<li><b>${esc(e.k)}</b> → ${esc(e.v)}</li>`).join('')}
          <li><b>Protocol</b> → ${fp.protocols.join(' + ')}</li>
        </ul>
        ${fp.ranked.slice(0, 3).map(r => `<div class="cand"><span>${NS.CLASS_LABEL[r.cls]}</span><div class="bar"><i style="width:${(r.p * 100).toFixed(0)}%"></i></div><span class="mono">${(r.p * 100).toFixed(0)}%</span></div>`).join('')}
        ${L ? `<div style="margin-top:8px;font-size:12px"><b>📍 Spatial localization (TDR ${L.measured} ± ${L.tol} m)</b></div>
          ${L.candidates.slice(0, 3).map(c => `<div class="cand"><span>${c.m.name} <small class="muted">(${c.meters} m, Δ${c.resid})</small></span><div class="bar"><i style="width:${(c.p * 100).toFixed(0)}%"></i></div><span class="mono">${(c.p * 100).toFixed(0)}%</span></div>`).join('')}
          <div class="conf"><i style="width:${(L.confidence * 100).toFixed(0)}%"></i></div><div class="mono" style="font-size:11px">Location confidence ${(L.confidence * 100).toFixed(1)}% → <b style="color:#f59e0b">${L.best.m.name}</b></div>` : '<p class="muted" style="font-size:12px">No TDR result for this port — run <code>test cable-diagnostics tdr</code> to localize.</p>'}
        <div class="actions">${L ? `<button class="btn sm primary" data-goto="floor" data-loc="${p.port}">Show on floor plan</button>` : ''}
          <button class="btn sm" data-adopt="${idx}">Adopt name → register</button></div></div>`;
    }).join('');
    box.querySelectorAll('[data-adopt]').forEach(b => b.addEventListener('click', () => adopt(items[+b.dataset.adopt], b)));
  }

  function adopt(it, btn) {
    const p = it.port;
    const cable = NS.State.cables.find(c => c.cab === p.cab && c.port === p.port);
    if (!cable) { NS.toast('Port not in the plant register — add the cabinet first'); return; }
    NS.State.adopted[cable.id] = it.name;
    Object.assign(cable.device, { mac: p.mac, ip: p.ip, proto: it.fp.protocols.join(' / '), model: `${it.fp.vendor.vendor} — ${NS.CLASS_LABEL[it.fp.best.cls]} (AI-identified)`, aiType: it.fp.best.cls, loc: it.loc ? it.loc.best.m.id : null });
    btn.disabled = true; btn.textContent = '✓ Adopted';
    NS.toast(`${cable.id} registered as ${it.name}`);
    NS.Playbook.refresh(); renderOverview();
  }

  /* ---------------- Six Sigma lab ---------------- */
  function renderSigma() {
    const S = NS.State;
    const res = NS.Charts.control($('controlChart'), S.mttr.before, S.mttr.after);
    $('controlStats').innerHTML = `<span class="chip"><b>${res.sb.mean.toFixed(1)}</b>min X̄ before</span><span class="chip"><b>${res.sa.mean.toFixed(1)}</b>min X̄ after</span>
      <span class="chip"><b>${res.sb.ucl.toFixed(1)}</b>UCL before</span><span class="chip"><b>${res.sa.ucl.toFixed(1)}</b>UCL after</span>
      <span class="chip"><b>${((1 - res.sa.mean / res.sb.mean) * 100).toFixed(1)}%</b>MTTR reduction</span>`;
    const ctqTot = {}; NS.CTQ.forEach(k => (ctqTot[k] = 0));
    S.stats.forEach(s => NS.CTQ.forEach(k => (ctqTot[k] += s.byCtq[k])));
    const pal = ['#ef4444', '#f59e0b', '#a855f7', '#3b82f6', '#22d3ee'];
    NS.Charts.hbars($('ctqChart'), NS.CTQ.map((k, i) => ({ label: k, value: ctqTot[k], color: pal[i] })).sort((a, b) => b.value - a.value));
    const a = plant(S.stats), b = plant(S.statsTobe);
    $('sigmaTable').innerHTML = `<tr><th>Cabinet</th><th class="num">Cables</th><th class="num">Opp./unit</th><th class="num">Defects</th><th class="num">DPMO (As-Is)</th><th class="num">σ As-Is</th><th class="num">DPMO (To-Be)</th><th class="num">σ To-Be</th><th>Gain</th></tr>` +
      S.stats.map((s, i) => { const t = S.statsTobe[i];
        return `<tr><td><b>${s.cab.id}</b></td><td class="num">${s.cables}</td><td class="num">${s.opp}</td><td class="num">${s.defects}</td><td class="num">${Math.round(s.dpmo).toLocaleString('en-US')}</td>
        <td class="num t-${s.sigma < 2.5 ? 'bad' : s.sigma < 3.2 ? 'warn' : 'ok'}">${s.sigma.toFixed(2)}</td><td class="num">${Math.round(t.dpmo).toLocaleString('en-US')}</td><td class="num t-ok">${t.sigma.toFixed(2)}${t.defects ? '' : '*'}</td>
        <td><div class="bar"><i style="width:${Math.min(100, ((t.sigma - s.sigma) / 6) * 100).toFixed(0)}%"></i></div></td></tr>`; }).join('') +
      `<tr><td><b>PLANT</b></td><td class="num">${S.cables.length}</td><td class="num">5</td><td class="num">${a.defects}</td><td class="num"><b>${Math.round(a.dpmo).toLocaleString('en-US')}</b></td><td class="num"><b>${a.sigma.toFixed(2)}</b></td><td class="num"><b>${Math.round(b.dpmo).toLocaleString('en-US')}</b></td><td class="num t-ok"><b>${b.sigma.toFixed(2)}</b></td><td></td></tr>`;
    const D = [
      ['D', 'Define', `Tribal knowledge risk: one engineer knows the cable routes. CTQ = time to trace a fault; baseline MTTR ${res.sb.mean.toFixed(0)} min.`],
      ['M', 'Measure', `Audit ${S.cables.length} cables × 5 CTQs → plant DPMO ${Math.round(a.dpmo).toLocaleString('en-US')} (${a.sigma.toFixed(2)} σ). TDR baseline per port.`],
      ['A', 'Analyze', `Pareto: ${S.ranked.filter(s => s.vital).map(s => s.cab.id.replace('CAB-', '')).join(' + ')} cause ≈80% of delay. Top CTQ defect: ${Object.entries(ctqTot).sort((x, y) => y[1] - x[1])[0][0]}.`],
      ['I', 'Improve', '5S re-routing in ducts, color standard, QR tags on both ends, AI discovery of unknown devices, Poka-Yoke LOTO interlock.'],
      ['C', 'Control', `I-MR chart on MTTR (UCL ${res.sa.ucl.toFixed(1)} min), monthly QR audit, TDR drift alerts. Sustained σ ${b.sigma.toFixed(2)}.`]
    ];
    $('dmaic').innerHTML = D.map(d => `<div class="dm"><div class="l">${d[0]}</div><h4>${d[1]}</h4><p>${d[2]}</p></div>`).join('');
  }

  /* Pareto hover tooltip */
  function paretoTip() {
    const cv = $('paretoChart'), tip = document.createElement('div'); tip.className = 'ctip'; tip.hidden = true;
    cv.parentElement.style.position = 'relative'; cv.parentElement.appendChild(tip);
    cv.addEventListener('mousemove', e => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const b = (cv._bars || []).find(b => x >= b.x - 6 && x <= b.x + b.w + 6 && y >= Math.min(b.y, r.height - 60) - 20);
      if (!b) { tip.hidden = true; return; }
      const s = b.s;
      tip.innerHTML = `<b>${s.cab.id}</b> · ${s.cab.name}<br>Delay <b>${s.delay.toLocaleString('en-US')} min/month</b> = ${s.cab.events} faults × ${s.cab.mttr} min MTTR<br>Share ${(s.share * 100).toFixed(1)}% · cumulative <b>${(s.cum * 100).toFixed(0)}%</b><br>σ ${s.sigma.toFixed(2)} · DPMO ${Math.round(s.dpmo).toLocaleString('en-US')} · ${s.vital ? '<span class="t-warn">VITAL FEW</span>' : 'trivial many'}`;
      tip.hidden = false;
      tip.style.left = Math.min(r.width - 270, b.x + b.w + 8) + 'px'; tip.style.top = Math.max(4, b.y - 10) + 'px';
    });
    cv.addEventListener('mouseleave', () => (tip.hidden = true));
  }

  /* ---------------- init ---------------- */
  function init() {
    NS.State.cables = NS.buildCables();
    NS.State.mttr = NS.buildMTTR();
    NS.AI.buildGraph();
    computeAll();
    NS.renderPlantStatus(); clock(); setInterval(clock, 1000);
    renderOverview(); paretoTip();
    NS.Floor.render();
    NS.Sim.init();
    NS.Vision.init();
    NS.Playbook.init();

    document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));
    $('btnSampleCli').addEventListener('click', () => { $('cliInput').value = NS.SAMPLE_CLI; NS.toast('Sample IE3300 output loaded'); });
    $('btnSampleCsv').addEventListener('click', () => { $('cliInput').value = NS.SAMPLE_CSV; NS.toast('Sample CSV loaded'); });
    $('btnParse').addEventListener('click', runParse);
    $('cliFile').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader(); r.onload = () => { $('cliInput').value = r.result; runParse(); }; r.readAsText(f); e.target.value = '';
    });
    $('floorCableSel').addEventListener('change', e => { if (e.target.value) NS.Floor.showCable(e.target.value); else NS.Floor.clear(); });
    $('btnFloorClear').addEventListener('click', () => { NS.Floor.clear(); $('floorCableSel').value = ''; $('floorInfo').innerHTML = '<p class="muted">Cleared.</p>'; });
    $('btnSmartScan').addEventListener('click', () => {
      if (!NS.State.parsed) { $('cliInput').value = NS.SAMPLE_CLI; runParse(); }
      const items = NS.State.located;
      if (!items.length) { NS.toast('No TDR-located items. Parse CLI with TDR results first.'); return; }
      NS.Floor.clear();
      items.forEach((it, i) => setTimeout(() => NS.Floor.showLocalization(it, true), i * 450));
      NS.Floor.smartScanDetail(items);
    });

    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const a = document.querySelector('.panel.active'); if (a) redraw(a.id.replace('tab-', '')); }, 150); });
    const start = (location.hash || '#overview').slice(1);
    showTab(document.getElementById('tab-' + start) ? start : 'overview');
    NS.ready = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window.NS = window.NS || {});

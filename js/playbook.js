/* =====================================================================
 * NetSigma — 5S Playbook: per-cable SOP, QR tags, Poka-Yoke interlock
 * ===================================================================== */
(function (NS) {
  'use strict';
  let cabId = 'CAB-L2-01', current = null;
  const STATES = ['RUNNING', 'STOPPED', 'LOTO'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function zoneOf(cab) { return NS.CABINETS.find(c => c.id === cab).zone; }
  function patchPort(c) {
    const field = NS.State.cables.filter(x => x.cab === c.cab && x.device.loc && x.device.loc.startsWith('M-') || (x.cab === c.cab && x.device.type === 'UNKNOWN'));
    const i = field.indexOf(c); return i >= 0 ? String(i + 1).padStart(2, '0') : null;
  }
  function deviceName(c) { return NS.State.adopted[c.id] || c.device.name || 'UNKNOWN-DEVICE'; }

  function renderLineState() {
    const box = document.getElementById('lineState');
    box.innerHTML = Object.keys(NS.State.lineState).map(z => `<div class="ls"><span class="led ${NS.State.lineState[z] === 'RUNNING' ? '' : NS.State.lineState[z] === 'LOTO' ? 'red' : 'amber'}"></span>${z}
      <select data-zone="${z}" aria-label="${z} state">${STATES.map(s => `<option ${s === NS.State.lineState[z] ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`).join('');
    box.querySelectorAll('select').forEach(s => s.addEventListener('change', () => {
      NS.State.lineState[s.dataset.zone] = s.value; log(`${s.dataset.zone} state set to ${s.value}`, 'info');
      renderLineState(); NS.renderPlantStatus(); if (current) sop(current);
    }));
  }

  function renderTable() {
    const t = document.getElementById('pbTable');
    const cs = NS.State.cables.filter(c => c.cab === cabId);
    t.innerHTML = `<tr><th>Cable ID</th><th>Port</th><th>Device</th><th>Std color</th><th>Defects</th><th></th></tr>` + cs.map(c => {
      const nd = NS.CTQ.filter(k => c.defects[k]).length;
      const name = NS.State.adopted[c.id] ? `<span class="t-warn">${esc(NS.State.adopted[c.id])}</span> <span class="tag t-info">AI</span>` : c.device.name ? esc(c.device.name) : '<span class="tag t-warn">UNDOCUMENTED</span>';
      return `<tr data-id="${c.id}" class="${current && current.id === c.id ? 'row-sel' : ''}"><td class="mono">${c.id}</td><td class="mono">${c.port}</td><td>${name}</td>
        <td><span class="swatch" style="background:${NS.COLORS[c.std].hex}"></span>${NS.COLORS[c.std].name}</td>
        <td><span class="tag ${nd >= 3 ? 't-bad' : nd ? 't-warn' : 't-ok'}">${nd}/5</span></td><td>${c.device.critical ? '🔒' : ''}${NS.State.disconnected[c.id] ? ' <span class="tag t-dim">OFF</span>' : ''}</td></tr>`;
    }).join('');
    t.querySelectorAll('tr[data-id]').forEach(r => r.addEventListener('click', () => sop(NS.State.cables.find(c => c.id === r.dataset.id))));
  }

  function sop(c) {
    current = c; renderTable();
    const cab = NS.CABINETS.find(x => x.id === c.cab), d = c.device, color = NS.COLORS[c.std];
    const name = deviceName(c), pp = patchPort(c);
    const machine = d.loc && d.loc.startsWith('M-') ? NS.MACHINES.find(m => m.id === d.loc) : null;
    const r = machine ? NS.AI.route(c.cab, machine.id) : null;
    const zone = zoneOf(c.cab), state = NS.State.lineState[zone];
    const crit = d.critical;
    const payload = `NETSIGMA|${c.id}|${cab.switch}:${c.port}|${name}|${d.ip || 'n/a'}|${color.name.toUpperCase()}|${crit ? 'CRITICAL' : 'STD'}`;
    const card = document.getElementById('sopCard');
    card.innerHTML = `<div class="sop">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap">
        <div><h3>SOP · ${c.id}</h3><div class="muted" style="font-size:12px">${cab.id} · ${cab.name} · rev. ${new Date().toISOString().slice(0, 10)}</div></div>
        ${crit ? '<span class="tag t-bad">CRITICAL ASSET · POKA-YOKE</span>' : '<span class="tag t-ok">STANDARD ASSET</span>'}
      </div>
      <div class="route">${cab.switch} <b>${c.port}</b> ${pp ? `→ PP-${cab.id.replace('CAB-', '')}-A:${pp} ` : ''}→ ${esc(c.tray)}${machine ? ` → drop @ ${machine.name}` : ''} → <b>${esc(name)}</b>
        <br>Media: ${c.media} · Route length: ${r ? r.meters + ' m (tray graph)' : 'in-cabinet'} · Color: <span class="swatch" style="background:${color.hex}"></span>${color.name} (${color.use})</div>
      <ol>
        <li><b>Sort (Seiri)</b> — Confirm the link is live before touching it. Remove abandoned cables (notconnect &gt; 30 days).<pre>${cab.switch}# show interfaces ${c.port} status\n${cab.switch}# show mac address-table interface ${c.port}</pre></li>
        <li><b>Set in order (Seiton)</b> — Route through ${pp ? 'wiring duct A → patch panel port ' + pp + ' → duct B → gland plate → ' : 'wiring duct A → left vertical duct → '}${esc(c.tray)}. Keep bend radius ≥ 4 × cable OD, separate from power cables (≥ 200 mm or barrier).</li>
        <li><b>Shine (Seiso)</b> — Inspect RJ45/M12/LC connector, clean, then record a TDR baseline for future fault tracing.<pre>${cab.switch}# test cable-diagnostics tdr interface ${c.port}\n${cab.switch}# show cable-diagnostics tdr interface ${c.port}</pre></li>
        <li><b>Standardize (Seiketsu)</b> — Use a <b>${color.name}</b> jacket, apply the QR label on both ends (≤ 150 mm from connector) and sync the switch description.<pre>${cab.switch}(config)# interface ${c.port}\n${cab.switch}(config-if)# description ${esc(name)} | ${c.id}</pre></li>
        <li><b>Sustain (Shitsuke)</b> — Scan the QR tag during the monthly 5S audit; any mismatch is logged as a CTQ defect in the Six Sigma Lab.</li>
      </ol>
      <div class="tag-row">
        <div class="label-card" id="labelCard" style="--lc:${color.hex}"><div class="qr" id="qrBox"></div>
          <div class="lt"><b>${c.id}</b>${cab.switch}:${c.port}<br>${pp ? 'PP:' + pp + ' · ' : ''}${esc(c.tray)}<br>→ ${esc(name)}<br>${d.ip || ''} ${crit ? '· ⚠ CRITICAL' : ''}</div></div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start">
          <button class="btn sm" id="btnPrint">🖨 Print label</button>
          <button class="btn sm" id="btnCopyPayload">Copy QR payload</button>
          ${machine ? `<button class="btn sm" data-goto="floor" data-cable="${c.id}">Trace on floor plan →</button>` : ''}
        </div>
      </div>
      <div class="pk ${crit && state === 'RUNNING' ? '' : 'safe'}">
        <b>Poka-Yoke interlock</b> — ${zone} is <b>${state}</b>.
        ${crit ? (state === 'RUNNING' ? 'Disconnect is <b class="t-bad">BLOCKED</b> while production runs.' : state === 'LOTO' ? 'LOTO applied — disconnect allowed with a valid permit.' : 'Line stopped but not locked out — LOTO permit required.') : 'Non-critical asset — disconnect allowed with acknowledgement.'}
        <div style="margin-top:8px"><button class="btn ${NS.State.disconnected[c.id] ? 'ok' : 'danger'} sm" id="btnDisconnect">${NS.State.disconnected[c.id] ? '↺ Reconnect & verify' : '⏏ Request disconnect'}</button></div>
      </div></div>`;
    const box = document.getElementById('qrBox');
    if (window.QRCode) {
      try { new window.QRCode(box, { text: payload, width: 208, height: 208, colorDark: '#0B0F17', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel.M }); }
      catch (e) { box.innerHTML = '<small>QR error</small>'; }
    } else box.innerHTML = '<small style="font:10px var(--mono);text-align:center;padding:4px">QR library offline<br>(CDN unreachable)</small>';
    box.setAttribute('title', payload); box.dataset.payload = payload;
    document.getElementById('btnPrint').addEventListener('click', () => {
      const pa = document.getElementById('printArea'); pa.innerHTML = ''; pa.appendChild(document.getElementById('labelCard').cloneNode(true));
      window.print();
    });
    document.getElementById('btnCopyPayload').addEventListener('click', () => {
      (navigator.clipboard ? navigator.clipboard.writeText(payload) : Promise.reject()).then(() => NS.toast('QR payload copied')).catch(() => NS.toast(payload));
    });
    document.getElementById('btnDisconnect').addEventListener('click', () => (NS.State.disconnected[c.id] ? reconnect(c) : requestDisconnect(c)));
  }

  function modal(title, body, actions, cls) {
    const m = document.getElementById('modal'), box = m.querySelector('.modal-box');
    box.className = 'modal-box ' + (cls || '');
    document.getElementById('modalTitle').innerHTML = title;
    document.getElementById('modalBody').innerHTML = body;
    const act = document.getElementById('modalActions'); act.innerHTML = '';
    actions.forEach(a => { const b = document.createElement('button'); b.className = 'btn ' + (a.cls || ''); b.textContent = a.label; b.id = a.id || ''; b.addEventListener('click', a.fn); act.appendChild(b); });
    m.hidden = false; const f = act.querySelector('button'); if (f) f.focus();
  }
  function close() { document.getElementById('modal').hidden = true; }
  NS.closeModal = close;

  /* The interlock decision is a pure function so it can be unit-tested */
  function interlock(cable, state, permit, verified) {
    if (!cable.device.critical) return { allow: true, reason: 'NON_CRITICAL' };
    if (state === 'RUNNING') return { allow: false, reason: 'LINE_RUNNING' };
    if (state !== 'LOTO') return { allow: false, reason: 'NO_LOTO' };
    if (!/^LOTO-\d{4}-\d{3,}$/.test(permit || '')) return { allow: false, reason: 'BAD_PERMIT' };
    if (!verified) return { allow: false, reason: 'ZERO_ENERGY_NOT_VERIFIED' };
    return { allow: true, reason: 'LOTO_OK' };
  }

  function requestDisconnect(c) {
    const zone = zoneOf(c.cab), state = NS.State.lineState[zone], name = deviceName(c);
    const first = interlock(c, state, null, false);
    if (first.reason === 'LINE_RUNNING') {
      log(`BLOCKED disconnect ${c.id} (${name}) — ${zone} RUNNING`, 'bad');
      modal('⛔ POKA-YOKE INTERLOCK ACTIVE', `<p><b>${c.id}</b> feeds <b>${esc(name)}</b> (${c.device.type}). Disconnecting it while <b>${zone}</b> is RUNNING would trip the line / lose control of the process.</p>
        <p class="muted" style="font-size:12px">Required sequence: stop line → apply Lock-Out/Tag-Out → enter permit → verify zero energy.</p>`,
        [{ label: 'Understood', cls: 'primary', fn: close }], 'block');
      return;
    }
    if (first.reason === 'NON_CRITICAL') {
      modal('⚠ Confirm disconnect', `<p><b>${c.id}</b> → ${esc(name)} is a non-critical asset. ${state === 'RUNNING' ? 'The line is running; operators will lose this device until it is reconnected.' : ''}</p>`,
        [{ label: 'Cancel', cls: 'ghost', fn: close }, { label: 'Disconnect', cls: 'danger', fn: () => { done(c, 'non-critical, acknowledged'); } }], '');
      return;
    }
    modal('🔐 LOTO permit required', `<p><b>${c.id}</b> → ${esc(name)} is critical. ${zone} is <b>${state}</b>.${state !== 'LOTO' ? ' Set the line state to <b>LOTO</b> first.' : ''}</p>
      <label for="permit">LOTO permit number (format LOTO-YYYY-NNN)</label><input type="text" id="permit" placeholder="LOTO-2026-014" autocomplete="off">
      <label><input type="checkbox" id="zeroE"> I verified zero energy and the line cannot restart</label><p class="t-bad" id="pkErr" style="font-size:12px;min-height:16px"></p>`,
      [{ label: 'Cancel', cls: 'ghost', fn: close }, { label: 'Authorize disconnect', cls: 'danger', id: 'btnAuth', fn: () => {
        const res = interlock(c, NS.State.lineState[zone], document.getElementById('permit').value.trim(), document.getElementById('zeroE').checked);
        if (!res.allow) {
          const msg = { NO_LOTO: `${zone} is not in LOTO state.`, BAD_PERMIT: 'Invalid permit number format.', ZERO_ENERGY_NOT_VERIFIED: 'Zero-energy verification is mandatory.', LINE_RUNNING: 'Line is running.' }[res.reason];
          document.getElementById('pkErr').textContent = msg; log(`BLOCKED disconnect ${c.id} — ${msg}`, 'bad'); return;
        }
        done(c, 'permit ' + document.getElementById('permit').value.trim());
      } }], 'block');
  }
  function done(c, why) {
    NS.State.disconnected[c.id] = true; close();
    log(`ALLOWED disconnect ${c.id} (${deviceName(c)}) — ${why}`, 'ok'); NS.toast(`${c.id} released for maintenance`); sop(c);
  }
  function reconnect(c) {
    delete NS.State.disconnected[c.id];
    log(`RECONNECTED ${c.id} — TDR re-baseline required`, 'info'); NS.toast(`${c.id} reconnected`); sop(c);
  }
  function log(msg, cls) {
    const ul = document.getElementById('auditLog');
    if (ul.querySelector('.muted')) ul.innerHTML = '';
    const li = document.createElement('li');
    li.innerHTML = `<span class="t-dim">${new Date().toLocaleTimeString('en-US', { hour12: false })}</span> <span class="t-${cls === 'bad' ? 'bad' : cls === 'ok' ? 'ok' : 'info'}">${esc(msg)}</span>`;
    ul.prepend(li);
  }

  function load(id) { cabId = id || cabId; current = null; document.getElementById('pbCabSel').value = cabId; renderTable();
    document.getElementById('sopCard').innerHTML = '<p class="muted">Select a cable to generate its 5S Standard Operating Procedure, QR tag and Poka-Yoke interlock.</p>'; }

  function init() {
    const sel = document.getElementById('pbCabSel');
    sel.innerHTML = NS.CABINETS.map(c => `<option value="${c.id}">${c.id} — ${c.name}</option>`).join('');
    sel.addEventListener('change', () => load(sel.value));
    document.getElementById('modal').addEventListener('click', e => { if (e.target.id === 'modal') close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    renderLineState(); load(cabId);
  }

  NS.Playbook = { init, load, openCable: id => { const c = NS.State.cables.find(x => x.id === id); if (c) { load(c.cab); sop(c); } }, interlock, refresh: () => { renderTable(); if (current) sop(current); }, renderLineState };
})(window.NS = window.NS || {});

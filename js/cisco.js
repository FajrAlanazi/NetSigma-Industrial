/* =====================================================================
 * NetSigma — Cisco IOS / IOS XE CLI parser
 * Supports: show interfaces status | show cdp neighbors detail |
 *           show mac address-table | show ip arp |
 *           show cable-diagnostics tdr | passive SPAN conversation summary
 *           + CSV import
 * ===================================================================== */
(function (NS) {
  'use strict';

  const MAC_RE = /([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})/i;
  const IFACE_RE = /^(Gi|Te|Fa|Tw|Fo|Eth|Hu)[A-Za-z]*\d+(\/\d+)+/;

  function normMac(m) {
    if (!m) return null;
    const hex = m.replace(/[^0-9a-f]/gi, '').toUpperCase();
    if (hex.length !== 12) return null;
    return hex.match(/.{2}/g).join(':');
  }
  function shortIf(name) {
    return name.replace(/^GigabitEthernet/i, 'Gi').replace(/^TenGigabitEthernet/i, 'Te').replace(/^FastEthernet/i, 'Fa').replace(/^Gi(?:g)?\s*/i, 'Gi');
  }
  function normIf(s) {
    const m = s.trim().match(/^([A-Za-z]+)\s*(\d+(?:\/\d+)+)$/);
    if (!m) return s.trim();
    const p = m[1].toLowerCase();
    const pre = p.startsWith('gi') ? 'Gi' : p.startsWith('te') ? 'Te' : p.startsWith('fa') ? 'Fa' : m[1];
    return pre + m[2];
  }
  NS.normMac = normMac;

  function parseCLI(text) {
    const lines = text.replace(/\r/g, '').split('\n');
    const res = { hosts: new Set(), ports: {}, cdp: [], arp: {}, listen: {}, warnings: [], sections: {} };
    let host = 'UNKNOWN-SWITCH', mode = null, cols = null, tdrIf = null;

    const port = (h, p) => {
      const k = h + '|' + p;
      if (!res.ports[k]) res.ports[k] = { switch: h, port: p, name: '', status: '', vlan: '', duplex: '', speed: '', type: '', macs: [], tdr: null };
      return res.ports[k];
    };
    const addListen = (ip, proto) => { (res.listen[ip] = res.listen[ip] || new Set()).add(proto); };

    let cdpCur = null;
    const flushCdp = () => { if (cdpCur && cdpCur.deviceId) res.cdp.push(Object.assign({ host }, cdpCur)); cdpCur = null; };

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i], line = raw.trimEnd();
      const prompt = line.match(/^([A-Za-z0-9_.\-]+)[#>]\s*(.*)$/);
      if (prompt) {
        flushCdp();
        host = prompt[1]; res.hosts.add(host);
        const cmd = prompt[2].toLowerCase();
        cols = null; tdrIf = null;
        if (/^sh(ow)?\s+int(erfaces)?\s+stat/.test(cmd)) mode = 'status';
        else if (/^sh(ow)?\s+cdp\s+nei(ghbors)?\s+det/.test(cmd)) mode = 'cdp';
        else if (/^sh(ow)?\s+mac\s+add/.test(cmd)) mode = 'mac';
        else if (/^sh(ow)?\s+(ip\s+)?arp/.test(cmd)) mode = 'arp';
        else if (/cable-diag/.test(cmd)) mode = 'tdr';
        else mode = null;
        if (mode) res.sections[mode] = (res.sections[mode] || 0) + 1;
        continue;
      }
      if (/^!\s*passive span/i.test(line)) { mode = 'span'; res.sections.span = 1; continue; }
      if (!line.trim()) { if (mode === 'cdp') { /* blank lines inside cdp ok */ } continue; }

      // auto-detect sections when pasted without prompts
      if (/^Port\s+Name\s+Status\s+Vlan/i.test(line)) { mode = 'status'; res.sections.status = (res.sections.status || 0) + 1; }
      if (/^Device ID:/i.test(line) && mode !== 'cdp') { mode = 'cdp'; res.sections.cdp = (res.sections.cdp || 0) + 1; }
      if (/^Interface\s+Speed\s+Local pair/i.test(line) && mode !== 'tdr') { mode = 'tdr'; res.sections.tdr = (res.sections.tdr || 0) + 1; }
      if (/^Protocol\s+Address\s+Age/i.test(line)) { mode = 'arp'; res.sections.arp = (res.sections.arp || 0) + 1; }
      if (/^Vlan\s+Mac Address\s+Type/i.test(line)) { mode = 'mac'; res.sections.mac = (res.sections.mac || 0) + 1; }

      if (mode === 'status') {
        if (/^Port\s+Name\s+Status/i.test(line)) {
          cols = ['Port', 'Name', 'Status', 'Vlan', 'Duplex', 'Speed', 'Type'].map(c => line.indexOf(c));
          continue;
        }
        if (!IFACE_RE.test(line)) continue;
        let rec;
        if (cols && cols.every(c => c >= 0)) {
          const slice = (a, b) => line.substring(cols[a], b < cols.length ? cols[b] : undefined).trim();
          // Status column may be shifted by long names: fall back to regex for safety
          rec = { port: slice(0, 1), name: slice(1, 2), status: slice(2, 3), vlan: slice(3, 4), duplex: slice(4, 5), speed: slice(5, 6), type: slice(6, 7) };
          if (!/^(connected|notconnect|disabled|err-disabled|inactive|monitoring|sfpAbsent)$/i.test(rec.status)) rec = null;
        }
        if (!rec) {
          const m = line.match(/^(\S+)\s+(.*?)\s*(connected|notconnect|disabled|err-disabled|inactive|monitoring)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/i);
          if (!m) { res.warnings.push('Unparsed status line: ' + line.trim()); continue; }
          rec = { port: m[1], name: m[2].trim(), status: m[3], vlan: m[4], duplex: m[5], speed: m[6], type: m[7] };
        }
        Object.assign(port(host, normIf(rec.port)), rec, { port: normIf(rec.port) });
      }

      else if (mode === 'cdp') {
        if (/^-{5,}/.test(line)) { flushCdp(); cdpCur = {}; continue; }
        cdpCur = cdpCur || {};
        let m;
        if ((m = line.match(/^Device ID:\s*(\S+)/i))) { if (cdpCur.deviceId) { flushCdp(); cdpCur = {}; } cdpCur.deviceId = m[1]; }
        else if ((m = line.match(/IP(?:v4)? address:\s*(\d+\.\d+\.\d+\.\d+)/i)) && !cdpCur.ip) cdpCur.ip = m[1];
        else if ((m = line.match(/^Platform:\s*([^,]+),\s*Capabilities:\s*(.*)$/i))) { cdpCur.platform = m[1].trim(); cdpCur.caps = m[2].trim(); }
        else if ((m = line.match(/^Interface:\s*([^,]+),\s*Port ID \(outgoing port\):\s*(.+)$/i))) {
          cdpCur.local = normIf(shortIf(m[1].trim())); cdpCur.remote = normIf(shortIf(m[2].trim()));
        }
        else if ((m = line.match(/(Version\s+[\w.()]+)/)) && !cdpCur.version && /Software/.test(line)) cdpCur.version = m[1];
      }

      else if (mode === 'mac') {
        const m = line.match(/^\s*(\d+|All)\s+([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})\s+(\S+)\s+(\S+)/i);
        if (m && m[1] !== 'All') {
          const p = port(host, normIf(shortIf(m[4])));
          const mac = normMac(m[2]);
          if (!p.macs.includes(mac)) p.macs.push(mac);
          if (!p.vlan) p.vlan = m[1];
        }
      }

      else if (mode === 'arp') {
        const m = line.match(/Internet\s+(\d+\.\d+\.\d+\.\d+)\s+\S+\s+([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})/i);
        if (m) res.arp[normMac(m[2])] = m[1];
      }

      else if (mode === 'span') {
        const m = line.match(/(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s+(\d+)\s+(tcp|udp)/i);
        if (m) {
          const [, src, dst, sp, dp, pr] = m, proto = pr.toLowerCase();
          if (+dp < 49152) addListen(dst, proto + '/' + dp);
          if (+sp < 49152 && (+sp === +dp || +sp === 2222 || +sp === 34964)) addListen(src, proto + '/' + sp);
        }
      }

      else if (mode === 'tdr') {
        let m = line.match(/^(\S+)\s+(\S+)\s+Pair\s+A\s+(\d+|N\/A)\s*(?:\+\/-\s*(\d+)\s*m(?:eters)?)?\s+(?:Pair\s+[A-D]|N\/A)\s+(.+)$/i);
        if (m && IFACE_RE.test(m[1])) {
          tdrIf = normIf(m[1]);
          const p = port(host, tdrIf);
          p.tdr = { pairs: [], speed: m[2] };
          p.tdr.pairs.push({ pair: 'A', len: m[3] === 'N/A' ? null : +m[3], tol: m[4] ? +m[4] : 5, status: m[5].trim() });
          continue;
        }
        m = line.match(/^\s+Pair\s+([B-D])\s+(\d+|N\/A)\s*(?:\+\/-\s*(\d+)\s*m(?:eters)?)?\s+(?:Pair\s+[A-D]|N\/A)\s+(.+)$/i);
        if (m && tdrIf) {
          port(host, tdrIf).tdr.pairs.push({ pair: m[1], len: m[2] === 'N/A' ? null : +m[2], tol: m[3] ? +m[3] : 5, status: m[4].trim() });
        }
      }
    }
    flushCdp();
    return finalize(res);
  }

  function parseCSV(text) {
    const rows = text.trim().replace(/\r/g, '').split('\n').filter(Boolean);
    const head = rows.shift().split(',').map(h => h.trim().toLowerCase());
    const idx = n => head.indexOf(n);
    const res = { hosts: new Set(), ports: {}, cdp: [], arp: {}, listen: {}, warnings: [], sections: { csv: rows.length } };
    rows.forEach(r => {
      const c = r.split(',').map(v => v.trim());
      const sw = c[idx('switch')] || 'CSV-SWITCH', p = normIf(c[idx('port')] || '');
      if (!p) return;
      res.hosts.add(sw);
      const mac = normMac(c[idx('mac')] || '');
      const rec = { switch: sw, port: p, name: c[idx('description')] || '', status: c[idx('status')] || 'connected', vlan: c[idx('vlan')] || '', duplex: '', speed: '', type: '', macs: mac ? [mac] : [], tdr: null };
      const ip = c[idx('ip')];
      if (mac && ip) res.arp[mac] = ip;
      const hints = (c[idx('protocol_hint')] || '').split(/[;| ]/).filter(Boolean);
      if (ip) hints.forEach(h => (res.listen[ip] = res.listen[ip] || new Set()).add(h.toLowerCase()));
      const t = (c[idx('tdr_m')] || '').toLowerCase();
      if (t) {
        const len = parseFloat(t), status = /open/.test(t) ? 'Open' : /short/.test(t) ? 'Short' : 'Normal';
        if (!isNaN(len)) rec.tdr = { pairs: ['A', 'B', 'C', 'D'].map(pp => ({ pair: pp, len, tol: 5, status })) };
      }
      res.ports[sw + '|' + p] = rec;
    });
    return finalize(res);
  }

  /* Cross-reference parsed ports with the documented asset register */
  function finalize(res) {
    const cdpByLocal = {};
    res.cdp.forEach(c => { cdpByLocal[c.host + '|' + c.local] = c; });
    const list = Object.values(res.ports).map(p => {
      const cab = NS.CABINETS.find(c => c.switch === p.switch);
      const reg = cab ? NS.DEVICES.find(d => d.cab === cab.id && d.port === p.port) : null;
      const cdp = cdpByLocal[p.switch + '|' + p.port];
      const mac = p.macs[0] || null;
      const ip = mac ? res.arp[mac] || null : null;
      const protos = ip && res.listen[ip] ? Array.from(res.listen[ip]) : [];
      let tdr = null;
      if (p.tdr && p.tdr.pairs.length) {
        const lens = p.tdr.pairs.map(x => x.len).filter(x => x != null);
        const bad = p.tdr.pairs.find(x => !/normal/i.test(x.status));
        tdr = { len: lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : null, tol: p.tdr.pairs[0].tol || 5, status: bad ? bad.status : 'Normal', pairs: p.tdr.pairs };
      }
      let state;
      if (cdp || /uplink/i.test(p.name) || /SFP/i.test(p.type) && p.status === 'connected') state = 'UPLINK';
      else if (tdr && tdr.status !== 'Normal') state = 'FAULT';
      else if (p.status !== 'connected') state = 'IDLE';
      else if (!reg || !reg.name) state = 'UNDOCUMENTED';
      else if (reg.mac && mac && reg.mac !== mac) state = 'MISMATCH';
      else if (!p.name) state = 'UNLABELED';
      else state = 'DOCUMENTED';
      return Object.assign({}, p, { cab: cab ? cab.id : null, reg, cdp, mac, ip, protos, tdr, state });
    }).sort((a, b) => (a.switch + a.port).localeCompare(b.switch + b.port, undefined, { numeric: true }));
    return { ports: list, cdp: res.cdp, hosts: Array.from(res.hosts), sections: res.sections, warnings: res.warnings, arpCount: Object.keys(res.arp).length };
  }

  NS.Cisco = { parseCLI, parseCSV, normIf };
})(window.NS = window.NS || {});

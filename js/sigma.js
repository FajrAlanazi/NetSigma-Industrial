/* =====================================================================
 * NetSigma — Six Sigma engine + lightweight canvas charts (no deps)
 * ===================================================================== */
(function (NS) {
  'use strict';

  /* Inverse standard normal CDF — Peter Acklam's rational approximation
   * (relative error < 1.15e-9). Used for Sigma Level = Z(1-DPMO/1e6) + 1.5 */
  function normInv(p) {
    if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
    const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
    const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    const pl = 0.02425, ph = 1 - pl; let q, r;
    if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p <= ph) { q = p - 0.5; r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
    q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }

  const Sigma = {
    normInv,
    dpmo(defects, units, opp) { return units * opp === 0 ? 0 : (defects / (units * opp)) * 1e6; },
    level(dpmo) {
      if (dpmo <= 0) return 6.0; // cap: zero observed defects
      const z = normInv(1 - dpmo / 1e6) + 1.5;
      return Math.max(0, Math.min(6, z));
    },
    /* per-cabinet stats; mode 'asis' uses recorded defects, 'tobe' after 5S */
    cabinetStats(cables, mode) {
      const opp = NS.CTQ.length;
      return NS.CABINETS.map(cab => {
        const cs = cables.filter(c => c.cab === cab.id);
        let defects = 0, units = cs.length;
        const byCtq = {}; NS.CTQ.forEach(k => (byCtq[k] = 0));
        if (mode !== 'tobe') cs.forEach(c => NS.CTQ.forEach(k => { if (c.defects[k]) { defects++; byCtq[k]++; } }));
        else { units = cs.length * 12; defects = cab.residual || 0; byCtq['Labeled'] = defects; } // 12 monthly 5S sustain audits
        const dpmo = Sigma.dpmo(defects, units, opp);
        const delay = cab.events * cab.mttr;              // maintenance delay min / month
        const critical = cs.filter(c => c.device.critical).length;
        return { cab, units, cables: cs.length, opp, defects, byCtq, dpmo, sigma: Sigma.level(dpmo), delay, critical };
      });
    },
    /* priority score: Pareto delay share × (6 − σ) × criticality weight */
    prioritize(stats) {
      const total = stats.reduce((a, s) => a + s.delay, 0) || 1;
      const ranked = stats.map(s => {
        const share = s.delay / total;
        const gap = 6 - s.sigma;
        const crit = 1 + s.critical / Math.max(1, s.units);
        return Object.assign({}, s, { share, score: +(share * gap * crit * 100).toFixed(1) });
      }).sort((a, b) => b.delay - a.delay);
      let cum = 0;
      ranked.forEach(s => { cum += s.share; s.cum = cum; s.vital = (cum - s.share) < 0.8; });
      return ranked;
    },
    imr(data) {
      const n = data.length, mean = data.reduce((a, b) => a + b, 0) / n;
      let mr = 0; for (let i = 1; i < n; i++) mr += Math.abs(data[i] - data[i - 1]);
      const mrBar = mr / (n - 1), sigma = mrBar / 1.128;   // d2 for n=2
      return { mean, ucl: mean + 3 * sigma, lcl: Math.max(0, mean - 3 * sigma), sigma };
    }
  };
  NS.Sigma = Sigma;

  /* ------------------------- Canvas chart helpers -------------------- */
  function setup(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || canvas.parentElement.clientWidth || 600;
    const h = canvas.clientHeight || 280;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  const C = { grid: 'rgba(148,163,184,.12)', axis: '#64748b', text: '#94a3b8', cyan: '#22d3ee', amber: '#f59e0b', red: '#ef4444', green: '#22c55e' };
  const FONT = '11px "IBM Plex Mono", ui-monospace, monospace';

  NS.Charts = {
    pareto(canvas, ranked) {
      const { ctx, w, h } = setup(canvas);
      const narrow = w < 520;
      const m = { l: 50, r: 48, t: 34, b: narrow ? 64 : 48 }, pw = w - m.l - m.r, ph = h - m.t - m.b;
      const raw = Math.max(...ranked.map(s => s.delay)) * 1.12;
      const step = Math.pow(10, Math.floor(Math.log10(raw / 4))) * ([1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find(k => Math.pow(10, Math.floor(Math.log10(raw / 4))) * k * 4 >= raw) || 10);
      const max = step * 4;
      ctx.font = FONT;
      // axis titles (kept in the top margin so they never collide with tick labels)
      ctx.fillStyle = '#64748b'; ctx.textAlign = 'left'; ctx.fillText('min / month', m.l - 42, 13);
      ctx.textAlign = 'right'; ctx.fillText('cumulative', w - 4, 13);
      for (let i = 0; i <= 4; i++) {
        const y = m.t + ph - (ph * i) / 4;
        ctx.strokeStyle = i ? C.grid : 'rgba(148,163,184,.35)'; ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke();
        ctx.fillStyle = C.text; ctx.textAlign = 'right'; ctx.fillText(Math.round(step * i).toLocaleString('en-US'), m.l - 8, y + 4);
        ctx.textAlign = 'left'; ctx.fillText(25 * i + '%', m.l + pw + 8, y + 4);
      }
      const bw = pw / ranked.length;
      // vital-few focus zone
      const nv = ranked.filter(s => s.vital).length;
      if (nv) {
        ctx.fillStyle = 'rgba(245,158,11,.06)'; ctx.fillRect(m.l, m.t, nv * bw, ph);
        ctx.strokeStyle = 'rgba(245,158,11,.45)'; ctx.setLineDash([3, 3]); ctx.strokeRect(m.l + .5, m.t + .5, nv * bw - 1, ph - 1); ctx.setLineDash([]);
        ctx.fillStyle = '#fbbf24'; ctx.textAlign = 'left'; ctx.fillText('FOCUS ZONE · vital few', m.l + 6, m.t + 13);
      }
      const y80 = m.t + ph - ph * 0.8; ctx.setLineDash([6, 4]); ctx.strokeStyle = C.red; ctx.beginPath(); ctx.moveTo(m.l, y80); ctx.lineTo(m.l + pw, y80); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#f87171'; ctx.textAlign = 'right'; ctx.fillText('80% threshold', m.l + pw - 4, y80 - 6);
      canvas._bars = [];
      ranked.forEach((s, i) => {
        const bh = (s.delay / max) * ph, x = m.l + i * bw + bw * 0.16, bwid = bw * 0.68;
        canvas._bars.push({ x, w: bwid, y: m.t + ph - bh, h: bh, s, i });
        const g = ctx.createLinearGradient(0, m.t + ph - bh, 0, m.t + ph);
        g.addColorStop(0, s.vital ? '#fbbf24' : '#22d3ee'); g.addColorStop(1, s.vital ? 'rgba(217,119,6,.35)' : 'rgba(8,145,178,.3)');
        ctx.fillStyle = g; ctx.fillRect(x, m.t + ph - bh, bwid, bh);
        ctx.fillStyle = s.vital ? '#fde68a' : '#a5f3fc'; ctx.fillRect(x, m.t + ph - bh, bwid, 2);
        ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center'; ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillText(Math.round(s.delay) + (narrow ? '' : ' min'), x + bwid / 2, m.t + ph - bh - 6); ctx.font = FONT;
        const lbl = s.cab.id.replace('CAB-', '');
        ctx.fillStyle = C.text;
        if (narrow) { ctx.save(); ctx.translate(x + bwid / 2, m.t + ph + 12); ctx.rotate(-0.6); ctx.textAlign = 'right'; ctx.fillText(lbl, 0, 4); ctx.restore(); }
        else { ctx.fillText(lbl, x + bwid / 2, m.t + ph + 16); ctx.fillStyle = '#5b6b82'; ctx.fillText(s.cab.zone, x + bwid / 2, m.t + ph + 30); }
      });
      ctx.strokeStyle = C.cyan; ctx.lineWidth = 2.2; ctx.beginPath();
      ranked.forEach((s, i) => { const x = m.l + i * bw + bw / 2, y = m.t + ph - ph * s.cum; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke(); ctx.lineWidth = 1;
      ranked.forEach((s, i) => {
        const x = m.l + i * bw + bw / 2, y = m.t + ph - ph * s.cum;
        ctx.fillStyle = '#0B0F17'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
        ctx.strokeStyle = C.cyan; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1;
        const t = Math.round(s.cum * 100) + '%', tw = ctx.measureText(t).width + 8;
        ctx.fillStyle = 'rgba(11,15,23,.85)'; ctx.fillRect(x + 7, y - 20, tw, 15);
        ctx.fillStyle = '#67e8f9'; ctx.textAlign = 'left'; ctx.fillText(t, x + 11, y - 9);
      });
    },

    control(canvas, before, after) {
      const { ctx, w, h } = setup(canvas);
      const m = { l: 44, r: 92, t: 24, b: 30 }, pw = w - m.l - m.r, ph = h - m.t - m.b;
      const all = before.concat(after), n = all.length;
      const sb = NS.Sigma.imr(before), sa = NS.Sigma.imr(after);
      const max = Math.max(sb.ucl, ...all) * 1.08;
      const X = i => m.l + (i / (n - 1)) * pw, Y = v => m.t + ph - (v / max) * ph;
      ctx.font = FONT; ctx.strokeStyle = C.grid; ctx.fillStyle = C.text;
      for (let i = 0; i <= 5; i++) { const v = (max * i) / 5, y = Y(v); ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText(v.toFixed(0), m.l - 6, y + 4); }
      // phase split
      const xs = (X(before.length - 1) + X(before.length)) / 2;
      ctx.fillStyle = 'rgba(34,197,94,.06)'; ctx.fillRect(xs, m.t, m.l + pw - xs, ph);
      ctx.strokeStyle = '#475569'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(xs, m.t); ctx.lineTo(xs, m.t + ph); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.text; ctx.textAlign = 'center';
      ctx.fillText('BEFORE (As-Is)', (m.l + xs) / 2, m.t + ph + 20); ctx.fillText('AFTER NetSigma 5S', (xs + m.l + pw) / 2, m.t + ph + 20);
      const lim = (s, x0, x1, label) => {
        let lastY = -1e9;
        [[s.ucl, C.red, 'UCL'], [s.mean, C.green, 'X̄'], [s.lcl, C.red, 'LCL']].forEach(([v, col, t]) => {
          ctx.strokeStyle = col; ctx.setLineDash(t === 'X̄' ? [] : [6, 4]); ctx.beginPath(); ctx.moveTo(x0, Y(v)); ctx.lineTo(x1, Y(v)); ctx.stroke(); ctx.setLineDash([]);
          if (label) { const ly = Math.max(Y(v) + 4, lastY + 13); lastY = ly; ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(t + ' ' + v.toFixed(1), m.l + pw + 6, ly); }
        });
      };
      lim(sb, m.l, xs, false); lim(sa, xs, m.l + pw, true);
      ctx.fillStyle = '#fca5a5'; ctx.textAlign = 'left';
      ctx.fillText('UCL ' + sb.ucl.toFixed(1), m.l + 4, Y(sb.ucl) - 5);
      ctx.fillStyle = '#86efac'; ctx.fillText('X̄ ' + sb.mean.toFixed(1) + ' min', m.l + 4, Y(sb.mean) - 5);
      ctx.strokeStyle = C.cyan; ctx.lineWidth = 1.6; ctx.beginPath();
      all.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)))); ctx.stroke(); ctx.lineWidth = 1;
      all.forEach((v, i) => {
        const s = i < before.length ? sb : sa, out = v > s.ucl || v < s.lcl;
        ctx.fillStyle = out ? C.red : C.cyan; ctx.beginPath(); ctx.arc(X(i), Y(v), out ? 4.5 : 2.8, 0, 7); ctx.fill();
      });
      ctx.fillStyle = C.text; ctx.textAlign = 'left'; ctx.fillText('MTTR (min)', 4, 12);
      return { sb, sa };
    },

    hbars(canvas, items) { // items [{label,value,color}]
      const { ctx, w, h } = setup(canvas);
      const m = { l: 120, r: 40, t: 8, b: 8 }, bh = (h - m.t - m.b) / items.length;
      const max = Math.max(1, ...items.map(i => i.value));
      ctx.font = FONT;
      items.forEach((it, i) => {
        const y = m.t + i * bh, len = ((w - m.l - m.r) * it.value) / max;
        ctx.fillStyle = C.text; ctx.textAlign = 'right'; ctx.fillText(it.label, m.l - 8, y + bh / 2 + 4);
        ctx.fillStyle = 'rgba(148,163,184,.08)'; ctx.fillRect(m.l, y + bh * 0.2, w - m.l - m.r, bh * 0.6);
        ctx.fillStyle = it.color; ctx.fillRect(m.l, y + bh * 0.2, len, bh * 0.6);
        ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left'; ctx.fillText(it.value, m.l + len + 6, y + bh / 2 + 4);
      });
    }
  };
})(window.NS = window.NS || {});

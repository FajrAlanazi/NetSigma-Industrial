/* =====================================================================
 * NetSigma Industrial — Plant data model
 * Realistic OT reference plant: beverage bottling facility, 3 lines.
 * Scale on floor plan: 1 SVG unit = 0.1 m  (1200 units = 120 m hall)
 * ===================================================================== */
(function (NS) {
  'use strict';

  /* ---------- Deterministic PRNG (so every visitor sees the same plant) */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  NS.rng = mulberry32;

  /* ---------- OUI registry (IEEE MA-L prefixes of real manufacturers) */
  NS.OUI = {
    '00:1B:1B': { vendor: 'Siemens AG', code: 'SIE' },
    '00:0E:8C': { vendor: 'Siemens AG', code: 'SIE' },
    '00:00:BC': { vendor: 'Rockwell Automation', code: 'RA' },
    '00:1D:9C': { vendor: 'Rockwell Automation', code: 'RA' },
    '00:06:77': { vendor: 'SICK AG', code: 'SICK' },
    '00:D0:24': { vendor: 'Cognex Corporation', code: 'COG' },
    '00:02:01': { vendor: 'ifm electronic', code: 'IFM' },
    '00:30:DE': { vendor: 'WAGO Kontakttechnik', code: 'WAGO' },
    '00:01:05': { vendor: 'Beckhoff Automation', code: 'BKH' },
    '00:80:F4': { vendor: 'Schneider Electric (Telemecanique)', code: 'SE' },
    '00:A0:45': { vendor: 'Phoenix Contact', code: 'PXC' },
    '00:90:E8': { vendor: 'Moxa Inc.', code: 'MOXA' },
    '00:80:63': { vendor: 'Hirschmann (Belden)', code: 'HIR' },
    '00:1B:54': { vendor: 'Cisco Systems', code: 'CSCO' },
    '00:00:0C': { vendor: 'Cisco Systems', code: 'CSCO' },
    'F8:BC:12': { vendor: 'Dell Inc.', code: 'DELL' },
    'B8:2A:72': { vendor: 'Dell Inc.', code: 'DELL' },
    '00:07:46': { vendor: 'Turck', code: 'TURCK' },
    '00:01:FC': { vendor: 'Keyence Corporation', code: 'KEY' }
  };

  /* ---------- Site cable color standard (NetSigma 5S visual standard) */
  NS.COLORS = {
    CONTROL:  { name: 'Blue',   hex: '#3b82f6', use: 'PLC / Remote I/O / Drives (real-time control)' },
    HMI:      { name: 'Green',  hex: '#22c55e', use: 'Operator HMI panels' },
    SCADA:    { name: 'Yellow', hex: '#eab308', use: 'SCADA / Historian / server uplinks' },
    SAFETY:   { name: 'Red',    hex: '#ef4444', use: 'Functional safety (PROFIsafe / CIP Safety)' },
    UPLINK:   { name: 'Orange', hex: '#f97316', use: 'Inter-switch fiber uplinks (OM3)' },
    VISION:   { name: 'Violet', hex: '#a855f7', use: 'Vision cameras / code readers' },
    MGMT:     { name: 'Gray',   hex: '#9ca3af', use: 'Management / engineering workstation' }
  };

  NS.TYPE_CODE = {
    PLC: 'PLC', HMI: 'HMI', RIO: 'RIO', VFD: 'VFD', SENSOR: 'SNS', CAMERA: 'CAM',
    GATEWAY: 'GW', SERVER: 'SRV', SWITCH: 'SW', SAFETY: 'SAF', METER: 'PM'
  };
  NS.TYPE_COLOR = {
    PLC: 'CONTROL', RIO: 'CONTROL', VFD: 'CONTROL', HMI: 'HMI', SENSOR: 'CONTROL',
    CAMERA: 'VISION', GATEWAY: 'CONTROL', SERVER: 'SCADA', SWITCH: 'UPLINK',
    SAFETY: 'SAFETY', METER: 'CONTROL', WORKSTATION: 'MGMT'
  };

  /* ---------- Floor plan geometry ------------------------------------ */
  NS.ZONES = [
    { id: 'MDF',  label: 'MDF / OT Server Room', x: 20, y: 20,  w: 235, h: 170 },
    { id: 'UTIL', label: 'Utilities (Air / Boiler)', x: 20, y: 210, w: 235, h: 200 },
    { id: 'QC',   label: 'QC Laboratory', x: 20, y: 430, w: 235, h: 160 },
    { id: 'L1',   label: 'LINE 1 — FILLING', x: 295, y: 25,  w: 885, h: 205 },
    { id: 'L2',   label: 'LINE 2 — PACKAGING', x: 295, y: 245, w: 885, h: 205 },
    { id: 'L3',   label: 'LINE 3 — PALLETIZING', x: 295, y: 465, w: 885, h: 225 }
  ];

  NS.TRAY = { trunkX: 275, lines: { L1: 70, L2: 290, L3: 510 }, endX: 1150 };

  NS.MACHINES = [
    // Line 1 — Filling
    { id: 'M-L1-RIN', line: 'L1', name: 'Rinser',            x: 470,  y: 165, expects: ['VFD', 'RIO'] },
    { id: 'M-L1-FIL', line: 'L1', name: 'Rotary Filler',     x: 620,  y: 165, expects: ['HMI', 'RIO', 'VFD'] },
    { id: 'M-L1-CAP', line: 'L1', name: 'Capper',            x: 770,  y: 165, expects: ['RIO', 'VFD'] },
    { id: 'M-L1-LAB', line: 'L1', name: 'Labeler',           x: 920,  y: 165, expects: ['CAMERA', 'RIO'] },
    { id: 'M-L1-CHK', line: 'L1', name: 'Checkweigher',      x: 1070, y: 165, expects: ['SENSOR', 'GATEWAY'] },
    // Line 2 — Packaging
    { id: 'M-L2-CER', line: 'L2', name: 'Case Erector',      x: 470,  y: 385, expects: ['PLC', 'VFD'] },
    { id: 'M-L2-CPK', line: 'L2', name: 'Case Packer',       x: 620,  y: 385, expects: ['RIO', 'VFD', 'SAFETY'] },
    { id: 'M-L2-SHR', line: 'L2', name: 'Shrink Wrapper',    x: 770,  y: 385, expects: ['VFD', 'RIO'] },
    { id: 'M-L2-INK', line: 'L2', name: 'Inkjet Coder',      x: 920,  y: 385, expects: ['GATEWAY', 'SENSOR'] },
    { id: 'M-L2-BCV', line: 'L2', name: 'Barcode Verifier',  x: 1070, y: 385, expects: ['SENSOR', 'CAMERA'] },
    // Line 3 — Palletizing
    { id: 'M-L3-ACC', line: 'L3', name: 'Accumulation Conveyor', x: 470, y: 610, expects: ['VFD', 'RIO'] },
    { id: 'M-L3-ROB', line: 'L3', name: 'Robot Palletizer',  x: 650,  y: 610, expects: ['PLC', 'SAFETY', 'RIO'] },
    { id: 'M-L3-STW', line: 'L3', name: 'Stretch Wrapper',   x: 830,  y: 610, expects: ['VFD', 'HMI'] },
    { id: 'M-L3-PLA', line: 'L3', name: 'Pallet Label Applicator', x: 1010, y: 610, expects: ['SENSOR', 'CAMERA'] }
  ];

  /* ---------- Cabinets (network panels) ------------------------------ */
  NS.CABINETS = [
    { id: 'CAB-MDF-01', name: 'OT Core / SCADA Rack', zone: 'MDF', x: 175, y: 100, tap: [255, 100],
      switch: 'IE4000-CORE-01', model: 'Cisco IE-4000-8GT4G4E', mgmt: '10.10.10.1',
      events: 4, mttr: 40, rate: 0.10, residual: 0 },
    { id: 'CAB-L1-01', name: 'Line 1 Filling Panel', zone: 'L1', x: 330, y: 120, tap: [330, 70],
      switch: 'IE3300-L1-FIL-01', model: 'Cisco IE-3300-8T2S', mgmt: '10.10.10.11',
      events: 11, mttr: 55, rate: 0.30, residual: 1 },
    { id: 'CAB-L2-01', name: 'Line 2 Packaging Panel', zone: 'L2', x: 330, y: 340, tap: [330, 290],
      switch: 'IE3300-L2-PKG-01', model: 'Cisco IE-3300-8T2S', mgmt: '10.10.10.12',
      events: 14, mttr: 68, rate: 0.46, residual: 1 },
    { id: 'CAB-L3-01', name: 'Line 3 Palletizing Panel', zone: 'L3', x: 330, y: 560, tap: [330, 510],
      switch: 'IE3300-L3-PAL-01', model: 'Cisco IE-3300-8T2S', mgmt: '10.10.10.13',
      events: 6, mttr: 47, rate: 0.22, residual: 0 },
    { id: 'CAB-UTIL-01', name: 'Utilities Panel', zone: 'UTIL', x: 175, y: 310, tap: [255, 310],
      switch: 'IE3300-UTL-01', model: 'Cisco IE-3300-8T2S', mgmt: '10.10.10.14',
      events: 3, mttr: 35, rate: 0.14, residual: 0 },
    { id: 'CAB-QC-01', name: 'QC Lab Panel', zone: 'QC', x: 175, y: 510, tap: [255, 510],
      switch: 'IE3300-QC-01', model: 'Cisco IE-3300-8T2S', mgmt: '10.10.10.15',
      events: 2, mttr: 25, rate: 0.08, residual: 0 }
  ];

  /* ---------- Devices (documented asset register) --------------------
   * loc: machine id (field device) or 'LOCAL' (inside cabinet)          */
  NS.DEVICES = [
    // MDF
    { cab: 'CAB-MDF-01', port: 'Gi1/1', name: 'IE3300-L1-FIL-01', type: 'SWITCH', model: 'Cisco IE-3300-8T2S', ip: '10.10.10.11', mac: '00:1B:54:3C:0A:11', proto: 'CDP/LLDP', loc: 'CAB-L1-01', vlan: 'trunk', critical: true },
    { cab: 'CAB-MDF-01', port: 'Gi1/2', name: 'IE3300-L2-PKG-01', type: 'SWITCH', model: 'Cisco IE-3300-8T2S', ip: '10.10.10.12', mac: '00:1B:54:3C:0A:12', proto: 'CDP/LLDP', loc: 'CAB-L2-01', vlan: 'trunk', critical: true },
    { cab: 'CAB-MDF-01', port: 'Gi1/3', name: 'IE3300-L3-PAL-01', type: 'SWITCH', model: 'Cisco IE-3300-8T2S', ip: '10.10.10.13', mac: '00:1B:54:3C:0A:13', proto: 'CDP/LLDP', loc: 'CAB-L3-01', vlan: 'trunk', critical: true },
    { cab: 'CAB-MDF-01', port: 'Gi1/4', name: 'IE3300-UTL-01', type: 'SWITCH', model: 'Cisco IE-3300-8T2S', ip: '10.10.10.14', mac: '00:1B:54:3C:0A:14', proto: 'CDP/LLDP', loc: 'CAB-UTIL-01', vlan: 'trunk', critical: true },
    { cab: 'CAB-MDF-01', port: 'Gi1/5', name: 'SCADA-Historian-01', type: 'SERVER', model: 'Dell PowerEdge R650', ip: '10.10.100.10', mac: 'F8:BC:12:6A:40:01', proto: 'OPC UA (4840)', loc: 'LOCAL', vlan: 100, critical: true },
    { cab: 'CAB-MDF-01', port: 'Gi1/6', name: 'SCADA-SRV-01', type: 'SERVER', model: 'Dell PowerEdge R650', ip: '10.10.100.11', mac: 'F8:BC:12:6A:40:02', proto: 'OPC UA / S7comm / CIP', loc: 'LOCAL', vlan: 100, critical: true },
    { cab: 'CAB-MDF-01', port: 'Gi1/7', name: 'EWS-01', type: 'WORKSTATION', model: 'Dell Precision 3660 (TIA Portal / Studio 5000)', ip: '10.10.10.50', mac: 'B8:2A:72:D1:09:5C', proto: 'S7comm / CIP', loc: 'LOCAL', vlan: 10, critical: false },
    { cab: 'CAB-MDF-01', port: 'Gi1/8', name: 'IE3300-QC-01', type: 'SWITCH', model: 'Cisco IE-3300-8T2S', ip: '10.10.10.15', mac: '00:1B:54:3C:0A:15', proto: 'CDP/LLDP', loc: 'CAB-QC-01', vlan: 'trunk', critical: false },

    // Line 1 — Siemens line (PROFINET), VLAN 20
    { cab: 'CAB-L1-01', port: 'Gi1/3', name: 'L1-PLC-SIE-01', type: 'PLC', model: 'Siemens S7-1500 CPU 1516-3 PN/DP', ip: '10.10.20.10', mac: '00:1B:1B:4A:7C:21', proto: 'PROFINET / S7comm', loc: 'LOCAL', vlan: 20, critical: true },
    { cab: 'CAB-L1-01', port: 'Gi1/4', name: 'L1-HMI-SIE-01', type: 'HMI', model: 'Siemens SIMATIC TP1200 Comfort', ip: '10.10.20.20', mac: '00:1B:1B:6E:02:9F', proto: 'S7comm', loc: 'M-L1-FIL', vlan: 20, critical: false },
    { cab: 'CAB-L1-01', port: 'Gi1/5', name: 'L1-VFD-SIE-01', type: 'VFD', model: 'Siemens SINAMICS G120 CU250S-2 PN', ip: '10.10.20.31', mac: '00:1B:1B:8C:11:40', proto: 'PROFINET', loc: 'M-L1-RIN', vlan: 20, critical: true },
    { cab: 'CAB-L1-01', port: 'Gi1/6', name: 'L1-RIO-SIE-01', type: 'RIO', model: 'Siemens ET 200SP IM 155-6 PN HF', ip: '10.10.20.40', mac: '00:1B:1B:91:3D:07', proto: 'PROFINET', loc: 'M-L1-CAP', vlan: 20, critical: true },
    { cab: 'CAB-L1-01', port: 'Gi1/7', name: 'L1-CAM-COG-01', type: 'CAMERA', model: 'Cognex In-Sight 7802', ip: '10.10.20.60', mac: '00:D0:24:5B:88:1A', proto: 'PROFINET', loc: 'M-L1-LAB', vlan: 20, critical: false },
    { cab: 'CAB-L1-01', port: 'Gi1/8', name: 'L1-GW-IFM-01', type: 'GATEWAY', model: 'ifm AL1102 IO-Link Master PROFINET', ip: '10.10.20.45', mac: '00:02:01:2F:66:C3', proto: 'PROFINET', loc: 'M-L1-CHK', vlan: 20, critical: false },
    { cab: 'CAB-L1-01', port: 'Gi1/9', name: 'L1-RIO-SIE-02', type: 'RIO', model: 'Siemens ET 200SP IM 155-6 PN ST', ip: '10.10.20.41', mac: '00:1B:1B:91:3D:2B', proto: 'PROFINET', loc: 'M-L1-FIL', vlan: 20, critical: true },

    // Line 2 — Rockwell line (EtherNet/IP), VLAN 30
    { cab: 'CAB-L2-01', port: 'Gi1/3', name: 'L2-PLC-RA-01', type: 'PLC', model: 'Allen-Bradley ControlLogix 1756-L83E + 1756-EN2T', ip: '10.10.30.10', mac: '00:00:BC:5E:21:04', proto: 'EtherNet/IP (CIP)', loc: 'LOCAL', vlan: 30, critical: true },
    { cab: 'CAB-L2-01', port: 'Gi1/4', name: 'L2-HMI-RA-01', type: 'HMI', model: 'Allen-Bradley PanelView Plus 7 2711P-T12W22D9P', ip: '10.10.30.20', mac: '00:1D:9C:C4:7E:10', proto: 'EtherNet/IP (CIP)', loc: 'M-L2-CPK', vlan: 30, critical: false },
    { cab: 'CAB-L2-01', port: 'Gi1/5', name: 'L2-VFD-RA-01', type: 'VFD', model: 'Allen-Bradley PowerFlex 525', ip: '10.10.30.31', mac: '00:1D:9C:A1:52:6E', proto: 'EtherNet/IP (CIP)', loc: 'M-L2-CER', vlan: 30, critical: true },
    { cab: 'CAB-L2-01', port: 'Gi1/6', name: 'L2-VFD-RA-02', type: 'VFD', model: 'Allen-Bradley PowerFlex 525', ip: '10.10.30.32', mac: '00:1D:9C:A1:52:9B', proto: 'EtherNet/IP (CIP)', loc: 'M-L2-SHR', vlan: 30, critical: true },
    { cab: 'CAB-L2-01', port: 'Gi1/7', name: null, type: 'UNKNOWN', model: null, ip: null, mac: null, proto: null, loc: null, vlan: 30, critical: false },
    { cab: 'CAB-L2-01', port: 'Gi1/8', name: null, type: 'UNKNOWN', model: null, ip: null, mac: null, proto: null, loc: null, vlan: 30, critical: false },
    { cab: 'CAB-L2-01', port: 'Gi1/9', name: null, type: 'UNKNOWN', model: null, ip: null, mac: null, proto: null, loc: null, vlan: 30, critical: false },

    // Line 3 — Siemens + safety, VLAN 40
    { cab: 'CAB-L3-01', port: 'Gi1/3', name: 'L3-PLC-SIE-01', type: 'PLC', model: 'Siemens S7-1500F CPU 1515F-2 PN', ip: '10.10.40.10', mac: '00:1B:1B:4A:9E:02', proto: 'PROFINET / PROFIsafe', loc: 'LOCAL', vlan: 40, critical: true },
    { cab: 'CAB-L3-01', port: 'Gi1/4', name: 'L3-SAF-SICK-01', type: 'SAFETY', model: 'SICK microScan3 Pro PROFINET', ip: '10.10.40.70', mac: '00:06:77:1A:20:5D', proto: 'PROFIsafe', loc: 'M-L3-ROB', vlan: 40, critical: true },
    { cab: 'CAB-L3-01', port: 'Gi1/5', name: 'L3-RIO-SIE-01', type: 'RIO', model: 'Siemens ET 200SP IM 155-6 PN HF', ip: '10.10.40.40', mac: '00:1B:1B:91:4F:60', proto: 'PROFINET', loc: 'M-L3-ROB', vlan: 40, critical: true },
    { cab: 'CAB-L3-01', port: 'Gi1/6', name: 'L3-VFD-SIE-01', type: 'VFD', model: 'Siemens SINAMICS G120C PN', ip: '10.10.40.31', mac: '00:1B:1B:8C:3A:14', proto: 'PROFINET', loc: 'M-L3-ACC', vlan: 40, critical: true },
    { cab: 'CAB-L3-01', port: 'Gi1/7', name: 'L3-HMI-SIE-01', type: 'HMI', model: 'Siemens SIMATIC TP900 Comfort', ip: '10.10.40.20', mac: '00:1B:1B:6E:07:B2', proto: 'S7comm', loc: 'M-L3-STW', vlan: 40, critical: false },
    { cab: 'CAB-L3-01', port: 'Gi1/8', name: 'L3-SNS-SICK-01', type: 'SENSOR', model: 'SICK Lector 63x Image Code Reader', ip: '10.10.40.61', mac: '00:06:77:0C:41:A8', proto: 'PROFINET', loc: 'M-L3-PLA', vlan: 40, critical: false },

    // Utilities — Modbus TCP, VLAN 50
    { cab: 'CAB-UTIL-01', port: 'Gi1/3', name: 'UTL-PLC-SE-01', type: 'PLC', model: 'Schneider Modicon M580 BMEP582040', ip: '10.10.50.10', mac: '00:80:F4:1C:6D:30', proto: 'Modbus TCP (502)', loc: 'LOCAL', vlan: 50, critical: true },
    { cab: 'CAB-UTIL-01', port: 'Gi1/4', name: 'UTL-PM-SE-01', type: 'METER', model: 'Schneider PowerLogic PM5560', ip: '10.10.50.21', mac: '00:80:F4:3E:01:9A', proto: 'Modbus TCP (502)', loc: 'LOCAL', vlan: 50, critical: false },
    { cab: 'CAB-UTIL-01', port: 'Gi1/5', name: 'UTL-GW-MOXA-01', type: 'GATEWAY', model: 'Moxa MGate MB3180 (Modbus RTU/TCP)', ip: '10.10.50.30', mac: '00:90:E8:7B:12:C4', proto: 'Modbus TCP (502)', loc: 'LOCAL', vlan: 50, critical: false },
    { cab: 'CAB-UTIL-01', port: 'Gi1/6', name: 'UTL-PLC-WAGO-01', type: 'PLC', model: 'WAGO PFC200 750-8212', ip: '10.10.50.11', mac: '00:30:DE:4B:A7:22', proto: 'Modbus TCP (502)', loc: 'LOCAL', vlan: 50, critical: true },

    // QC Lab — VLAN 60
    { cab: 'CAB-QC-01', port: 'Gi1/3', name: 'QC-PLC-BKH-01', type: 'PLC', model: 'Beckhoff CX9020 Embedded PC', ip: '10.10.60.10', mac: '00:01:05:2D:88:71', proto: 'EtherCAT bridge / OPC UA', loc: 'LOCAL', vlan: 60, critical: false },
    { cab: 'CAB-QC-01', port: 'Gi1/4', name: 'QC-RIO-PXC-01', type: 'RIO', model: 'Phoenix Contact AXC F 2152', ip: '10.10.60.40', mac: '00:A0:45:9C:13:5E', proto: 'PROFINET / OPC UA', loc: 'LOCAL', vlan: 60, critical: false }
  ];

  /* ---------- Generate cable records with As-Is defects -------------- */
  const CTQ = ['Labeled', 'Color-compliant', 'Routed in tray', 'Bend radius OK', 'Documented'];
  NS.CTQ = CTQ;

  NS.buildCables = function () {
    const out = [];
    NS.CABINETS.forEach((cab, ci) => {
      const r = mulberry32(1000 + ci * 97);
      const devs = NS.DEVICES.filter(d => d.cab === cab.id);
      devs.forEach((d, i) => {
        const unknown = d.type === 'UNKNOWN';
        const std = unknown ? 'CONTROL' : (d.type === 'SWITCH' ? 'UPLINK' : (NS.TYPE_COLOR[d.type] || 'CONTROL'));
        const defects = {};
        CTQ.forEach(k => { defects[k] = r() < cab.rate; });
        if (unknown) { defects['Documented'] = true; defects['Labeled'] = true; }
        const tray = d.loc && d.loc.startsWith('M-') ? 'TRAY-' + d.loc.split('-')[1] : (d.type === 'SWITCH' ? 'TRUNK-V1' : 'IN-CABINET DUCT');
        out.push({
          id: cab.id.replace('CAB-', '') + '-C' + String(i + 1).padStart(2, '0'),
          cab: cab.id, sw: cab.switch, port: d.port, device: d, std,
          media: d.type === 'SWITCH' ? 'OM3 fiber LC-LC' : 'Cat6A S/FTP PUR (industrial)',
          tray, defects,
          asIsColor: defects['Color-compliant'] ? pickWrong(std, r) : std
        });
      });
    });
    return out;
  };
  function pickWrong(std, r) {
    const keys = Object.keys(NS.COLORS).filter(k => k !== std);
    return keys[Math.floor(r() * keys.length)];
  }

  /* ---------- MTTR observations (minutes) for control chart ----------- */
  NS.buildMTTR = function () {
    const r = mulberry32(42);
    const g = () => { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const before = [], after = [];
    for (let i = 0; i < 24; i++) before.push(Math.max(30, +(52 + 8.5 * g()).toFixed(1)));
    for (let i = 0; i < 24; i++) after.push(Math.max(1.2, +(3 + 0.7 * g()).toFixed(1)));
    // normalize means exactly to 52 / 3 so the KPI story is exact
    const adj = (arr, m) => { const k = m - arr.reduce((a, b) => a + b, 0) / arr.length; return arr.map(v => +(v + k).toFixed(1)); };
    return { before: adj(before, 52), after: adj(after, 3) };
  };

  /* ---------- Sample Cisco CLI (IE3300-L2-PKG-01 + core ARP) ---------- */
  NS.SAMPLE_CLI = `IE3300-L2-PKG-01#show interfaces status

Port         Name               Status       Vlan       Duplex  Speed Type
Gi1/1        UPLINK-IE4000-CORE connected    trunk        full   1000 1000BaseSX SFP
Gi1/2                           notconnect   1            auto   auto Not Present
Gi1/3        L2-PLC-RA-01       connected    30         a-full  a-100 10/100/1000BaseTX
Gi1/4        L2-HMI-RA-01       connected    30         a-full  a-100 10/100/1000BaseTX
Gi1/5        L2-VFD-RA-01       connected    30         a-full  a-100 10/100/1000BaseTX
Gi1/6        L2-VFD-RA-02       connected    30         a-full  a-100 10/100/1000BaseTX
Gi1/7                           connected    30         a-full  a-100 10/100/1000BaseTX
Gi1/8                           connected    30         a-full  a-100 10/100/1000BaseTX
Gi1/9                           connected    30         a-full  a-100 10/100/1000BaseTX
Gi1/10                          notconnect   30           auto   auto 10/100/1000BaseTX

IE3300-L2-PKG-01#show cdp neighbors detail
-------------------------
Device ID: IE4000-CORE-01
Entry address(es):
  IP address: 10.10.10.1
Platform: cisco IE-4000-8GT4G4E,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/1,  Port ID (outgoing port): GigabitEthernet1/2
Holdtime : 148 sec

Version :
Cisco IOS Software, IE4000 Software (IE4000-UNIVERSALK9-M), Version 15.2(7)E8, RELEASE SOFTWARE (fc3)

advertisement version: 2
Native VLAN: 1
Duplex: full
Management address(es):
  IP address: 10.10.10.1

IE3300-L2-PKG-01#show mac address-table dynamic
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
  30    0000.bc5e.2104    DYNAMIC     Gi1/3
  30    001d.9cc4.7e10    DYNAMIC     Gi1/4
  30    001d.9ca1.526e    DYNAMIC     Gi1/5
  30    001d.9ca1.529b    DYNAMIC     Gi1/6
  30    0000.bc7a.11e3    DYNAMIC     Gi1/7
  30    0006.770c.3b52    DYNAMIC     Gi1/8
  30    001b.1b22.90ae    DYNAMIC     Gi1/9
Total Mac Addresses for this criterion: 7

IE4000-CORE-01#show ip arp vlan 30
Protocol  Address          Age (min)  Hardware Addr   Type   Interface
Internet  10.10.30.1              -   001b.543c.0a01  ARPA   Vlan30
Internet  10.10.30.10             2   0000.bc5e.2104  ARPA   Vlan30
Internet  10.10.30.20             4   001d.9cc4.7e10  ARPA   Vlan30
Internet  10.10.30.31             1   001d.9ca1.526e  ARPA   Vlan30
Internet  10.10.30.32             1   001d.9ca1.529b  ARPA   Vlan30
Internet  10.10.30.47             3   0000.bc7a.11e3  ARPA   Vlan30
Internet  10.10.30.71             6   0006.770c.3b52  ARPA   Vlan30
Internet  10.10.30.55             2   001b.1b22.90ae  ARPA   Vlan30

! Passive SPAN capture (monitor session 1 source vlan 30) — conversation summary
! SRC_IP          DST_IP          SRC_PORT  DST_PORT  PROTO
  10.10.30.10     10.10.30.47     2222      2222      udp
  10.10.30.10     10.10.30.47     51522     44818     tcp
  10.10.30.10     10.10.30.71     51530     44818     tcp
  10.10.100.11    10.10.30.55     49233     102       tcp
  10.10.30.55     10.10.30.255    34964     34964     udp

IE3300-L2-PKG-01#test cable-diagnostics tdr interface gi1/7
IE3300-L2-PKG-01#show cable-diagnostics tdr interface gi1/7
TDR test last run on: December 12 22:14:31

Interface Speed Local pair Pair length        Remote pair Pair status
--------- ----- ---------- ------------------ ----------- --------------------
Gi1/7     100M  Pair A     46   +/- 5  meters Pair A      Normal
                Pair B     46   +/- 5  meters Pair B      Normal
                Pair C     45   +/- 5  meters Pair C      Normal
                Pair D     46   +/- 5  meters Pair D      Normal

IE3300-L2-PKG-01#show cable-diagnostics tdr interface gi1/8
TDR test last run on: December 12 22:15:02

Interface Speed Local pair Pair length        Remote pair Pair status
--------- ----- ---------- ------------------ ----------- --------------------
Gi1/8     100M  Pair A     89   +/- 5  meters Pair A      Normal
                Pair B     89   +/- 5  meters Pair B      Normal
                Pair C     88   +/- 5  meters Pair C      Normal
                Pair D     89   +/- 5  meters Pair D      Normal

IE3300-L2-PKG-01#show cable-diagnostics tdr interface gi1/9
TDR test last run on: December 12 22:15:40

Interface Speed Local pair Pair length        Remote pair Pair status
--------- ----- ---------- ------------------ ----------- --------------------
Gi1/9     100M  Pair A     29   +/- 5  meters Pair A      Normal
                Pair B     29   +/- 5  meters Pair B      Normal
                Pair C     30   +/- 5  meters Pair C      Normal
                Pair D     29   +/- 5  meters Pair D      Normal

IE3300-L2-PKG-01#show cable-diagnostics tdr interface gi1/10
TDR test last run on: December 12 22:16:11

Interface Speed Local pair Pair length        Remote pair Pair status
--------- ----- ---------- ------------------ ----------- --------------------
Gi1/10    auto  Pair A     17   +/- 5  meters N/A         Open
                Pair B     17   +/- 5  meters N/A         Open
                Pair C     18   +/- 5  meters N/A         Open
                Pair D     17   +/- 5  meters N/A         Open
`;

  NS.SAMPLE_CSV = `switch,port,description,status,vlan,mac,ip,protocol_hint,tdr_m
IE3300-L2-PKG-01,Gi1/3,L2-PLC-RA-01,connected,30,00:00:BC:5E:21:04,10.10.30.10,tcp/44818,4
IE3300-L2-PKG-01,Gi1/7,,connected,30,00:00:BC:7A:11:E3,10.10.30.47,udp/2222;tcp/44818,46
IE3300-L2-PKG-01,Gi1/8,,connected,30,00:06:77:0C:3B:52,10.10.30.71,tcp/44818,89
IE3300-L2-PKG-01,Gi1/9,,connected,30,00:1B:1B:22:90:AE,10.10.30.55,tcp/102;udp/34964,29
IE3300-L2-PKG-01,Gi1/10,,notconnect,30,,,,17-open`;

})(window.NS = window.NS || {});

# 02 · Database & Data Architecture

This document describes the data layer **exactly as implemented**: where the data lives, how it is keyed and joined, how the six tabs stay in sync, and why NetSigma uses an in-memory store instead of a database server.

---

## 1. Storage architecture

**What is implemented:** an **in-memory, relational-style JSON store** made of plain JavaScript arrays and objects on the global namespace `window.NS`. There is no database server, no network API and no build step.

It has two layers:

| Layer | Objects | Lifetime | Mutable? |
|---|---|---|---|
| **Reference data (master data)** | `NS.CABINETS`, `NS.DEVICES`, `NS.MACHINES`, `NS.ZONES`, `NS.TRAY`, `NS.OUI`, `NS.COLORS`, `NS.TYPE_CODE`, `NS.TYPE_COLOR`, `NS.CTQ`, `NS.SAMPLE_CLI`, `NS.SAMPLE_CSV` (`js/data.js`) | Loaded with the page | Read-only, except AI adoption (see §4.3) |
| **Derived + session state** | `NS.State` (`js/app.js`), `NS.AI.graph` (`js/ai.js`) | Built in `init()` and kept for the browser session | Yes |

```js
// js/app.js — the complete session state object
NS.State = {
  cables: [], stats: [], statsTobe: [], ranked: [], mttr: null, parsed: null,
  located: [], adopted: {}, disconnected: {},
  lineState: { MDF: 'RUNNING', L1: 'RUNNING', L2: 'RUNNING', L3: 'STOPPED', UTIL: 'RUNNING', QC: 'RUNNING' }
};
```

> **Implementation note (persistence):** the current version does **not** use `localStorage`, IndexedDB or a file export. A page reload rebuilds the exact same reference plant from the seeded PRNG and resets the session state (line states, adopted AI names, disconnects, audit trail). This is deliberate for a demo and training tool, because every reviewer, trainee and screenshot starts from the same audited baseline. §6 specifies how persistence and JSON/CSV snapshots would be added without changing the schema.

### 1.1 Why not a SQL/NoSQL server?

| Requirement on an OT site | Server database (SQL/NoSQL) | NetSigma in-memory store |
|---|---|---|
| **Air-gapped OT networks** (no internet, strict firewall zones) | Needs a host, a service account, open ports and patching inside the plant network | Runs from a folder or USB stick, or any static web server; zero network calls apart from optional fonts and the QR CDN |
| **Latency** | Network round-trip per query | Zero-latency queries: `Array.find` / `filter` over tens of records, or object-key lookups, take microseconds |
| **Deployment** | Schema migrations, credentials, backups | Zero-build: `index.html` + static JS, deployable on GitHub Pages or an engineering laptop |
| **Data volume** | Built for millions of rows | One plant has tens to a few thousand ports, which fits comfortably in browser memory |
| **Security / IEC 62443 posture** | Adds a new asset and attack surface to the OT zone | Adds no service; nothing listens on the network |
| **Data import** | ETL pipeline | Paste CLI text or upload CSV (`NS.Cisco.parseCLI`, `parseCSV`) |

The trade-off is that multi-user editing and long-term history need an export or sync layer (§6), which is acceptable for a field tool used by one technician at a time.

---

## 2. Entity-relationship model

### 2.1 Logical model (ERD)

The logical entities requested for a cabling CMDB, and how each one maps onto the actual structures:

```mermaid
erDiagram
    ZONE ||--o{ CABINET : "contains"
    ZONE ||--o{ MACHINE : "contains (lines L1-L3)"
    CABINET ||--|| NETWORK_SWITCH : "houses (embedded 1:1)"
    NETWORK_SWITCH ||--o{ SWITCH_PORT : "has"
    SWITCH_PORT ||--o| CABLE : "terminates"
    CABLE ||--|| FIELD_DEVICE : "connects"
    FIELD_DEVICE }o--o| MACHINE : "installed at (loc)"
    CABLE ||--|{ AUDIT_DEFECT : "evaluated on 5 CTQs"
    MACHINE ||--|| TRAY_NODE : "drop point"
    CABINET ||--|| TRAY_NODE : "tap point"
    TRAY_NODE ||--o{ TRAY_EDGE : "adjacent via"

    ZONE {
        string id PK "MDF | UTIL | QC | L1 | L2 | L3"
        string label
        number x
        number y
        number w
        number h
    }
    CABINET {
        string id PK "CAB-L2-01"
        string zone FK "-> ZONE.id"
        string name
        number x
        number y
        array tap "[x,y] for MDF/UTIL/QC"
        number events "faults per month"
        number mttr "minutes"
        number rate "As-Is defect probability"
        number residual "To-Be audit defects"
    }
    NETWORK_SWITCH {
        string switch PK "IE3300-L2-PKG-01 (CABINET.switch)"
        string model "Cisco IE-3300-8T2S"
        string mgmt "10.10.10.12"
    }
    SWITCH_PORT {
        string cab FK "composite PK part 1"
        string port "composite PK part 2 (Gi1/5)"
    }
    FIELD_DEVICE {
        string cab FK
        string port FK
        string name "null if undocumented"
        string type "PLC|HMI|RIO|VFD|SENSOR|CAMERA|GATEWAY|SAFETY|SERVER|SWITCH|METER|WORKSTATION|UNKNOWN"
        string model
        string ip
        string mac "AA:BB:CC:DD:EE:FF"
        string proto
        string loc FK "MACHINE.id | CABINET.id | LOCAL | null"
        number vlan
        boolean critical
    }
    CABLE {
        string id PK "L2-01-C05"
        string cab FK
        string port FK
        string sw "switch hostname"
        string std FK "-> NS.COLORS key"
        string asIsColor FK "-> NS.COLORS key"
        string media
        string tray
        object defects "{CTQ: boolean}"
    }
    AUDIT_DEFECT {
        string cable FK "-> CABLE.id"
        string ctq "one of NS.CTQ"
        boolean defective
    }
    MACHINE {
        string id PK "M-L2-CER"
        string line FK "-> ZONE.id"
        string name
        number x
        number y
        array expects "device classes"
    }
    TRAY_NODE {
        string id PK "K290 | L2_470 | M-L2-CER | CAB-L2-01"
        number x
        number y
    }
    TRAY_EDGE {
        string a FK
        string b FK
        number d "length in plan units (x0.1 m)"
    }
```

### 2.2 Logical → physical mapping

| Logical entity | Physical structure in code | Key | Notes |
|---|---|---|---|
| `Cabinets` | `NS.CABINETS[]` (6 records) | `id` | Also carries the Pareto inputs `events`, `mttr` and the audit inputs `rate`, `residual` |
| `Network_Switches` | **Embedded** in each cabinet: `switch`, `model`, `mgmt` | `switch` (hostname) | 1:1 with cabinet. The parser joins CLI output to a cabinet by matching the prompt hostname to `CABINET.switch` |
| `Switch_Ports` | **Composite key** `(cab, port)` on `NS.DEVICES` and on each cable; `"<switch>\|<port>"` inside the parser | `cab + port` | Ports with no device record are discovered from CLI output (`res.ports`) |
| `Field_Devices` | `NS.DEVICES[]` (34 records, 3 of them `UNKNOWN`) | `(cab, port)` | `loc` is the foreign key to the physical location |
| `Cables` | `NS.State.cables[]`, built by `NS.buildCables()` (34 records) | `id` | References the device **by object pointer** (`cable.device`), not by copying it |
| `Audit_Defects` | `cable.defects`, a map `{ 'Labeled': bool, 'Color-compliant': bool, 'Routed in tray': bool, 'Bend radius OK': bool, 'Documented': bool }` | `(cable.id, ctq)` | Five opportunities per cable, aggregated by `NS.Sigma.cabinetStats()` |
| Machines / map | `NS.MACHINES[]` (14), `NS.ZONES[]` (6), `NS.TRAY` | `id` | Geometry for the digital twin |
| Tray graph | `NS.AI.graph = { nodes: {id: {id,x,y}}, adj: {id: [{to, d}]} }` | node `id` | Adjacency list built by `buildGraph()` |

**Why some entities are embedded rather than normalised:** every cabinet has exactly one switch, so a separate switch table would add a join without adding information. Ports exist only as a pair `(switch, port)`, so a composite key avoids a synthetic ID that technicians would never use. Technicians already say *"IE3300-L2-PKG-01 Gi1/5"*, and that is the key the system uses.

---

## 3. Data schemas (real records)

### 3.1 Cabinet: `NS.CABINETS[i]`

```json
{
  "id": "CAB-L2-01", "name": "Line 2 Packaging Panel", "zone": "L2",
  "x": 330, "y": 340, "tap": [330, 290],
  "switch": "IE3300-L2-PKG-01", "model": "Cisco IE-3300-8T2S", "mgmt": "10.10.10.12",
  "events": 14, "mttr": 68, "rate": 0.46, "residual": 1
}
```

| Field | Type | Constraint |
|---|---|---|
| `id` | string | **PK**, pattern `CAB-<ZONE>-NN`, unique |
| `zone` | string | **FK** → `NS.ZONES[].id` |
| `x`, `y`, `tap` | number, number, `[number, number]` | Floor-plan units (1 unit = 0.1 m); `tap` must lie on a trunk or tray node |
| `switch` | string | Unique hostname; must equal the CLI prompt for the parser to join |
| `events`, `mttr` | number | ≥ 0; `delay = events × mttr` (min/month) |
| `rate` | number | 0–1; probability used to generate As-Is CTQ defects |
| `residual` | integer | ≥ 0; defects found in the 12 To-Be audits |

### 3.2 Field device: `NS.DEVICES[i]`

```json
{ "cab": "CAB-L2-01", "port": "Gi1/5", "name": "L2-VFD-RA-01", "type": "VFD",
  "model": "Allen-Bradley PowerFlex 525", "ip": "10.10.30.31", "mac": "00:1D:9C:A1:52:6E",
  "proto": "EtherNet/IP (CIP)", "loc": "M-L2-CER", "vlan": 30, "critical": true }
```

An undocumented port in the register:

```json
{ "cab": "CAB-L2-01", "port": "Gi1/7", "name": null, "type": "UNKNOWN", "model": null,
  "ip": null, "mac": null, "proto": null, "loc": null, "vlan": 30, "critical": false }
```

| Field | Type | Constraint |
|---|---|---|
| `cab` + `port` | string + string | **Composite PK**; `cab` is an FK → cabinet; `port` matches `/^(Gi\|Te\|Fa)\d+(\/\d+)+$/` after `normIf()` |
| `name` | string \| null | Naming standard `<AREA>-<TYPE>-<VENDOR>-<NN>`; `null` means undocumented |
| `type` | enum | One of the device classes, or `UNKNOWN` |
| `mac` | string \| null | Upper-case colon format; its first 8 chars are the key into `NS.OUI` |
| `ip` | string \| null | Inside the line VLAN subnet (`10.10.<vlan>.x`) |
| `loc` | string \| null | **FK**: `M-*` → `NS.MACHINES`, `CAB-*` → cabinet (uplinks), `LOCAL` = inside the cabinet |
| `vlan` | number \| `"trunk"` | 10 mgmt, 20/30/40 lines, 50 utilities, 60 QC, 100 SCADA |
| `critical` | boolean | `true` → Poka-Yoke protected |

### 3.3 Cable: `NS.State.cables[i]` (derived by `NS.buildCables()`)

```json
{
  "id": "L2-01-C03", "cab": "CAB-L2-01", "sw": "IE3300-L2-PKG-01", "port": "Gi1/5",
  "device": "→ reference to NS.DEVICES record",
  "std": "CONTROL", "asIsColor": "VISION",
  "media": "Cat6A S/FTP PUR (industrial)", "tray": "TRAY-L2",
  "defects": { "Labeled": false, "Color-compliant": true, "Routed in tray": false, "Bend radius OK": false, "Documented": true }
}
```

This cable fails 2 of 5 CTQs (`Color-compliant`, `Documented`), matching the `2/5` badge in the 5S Playbook.

| Field | Rule in `buildCables()` |
|---|---|
| `id` | `cab.id` without `CAB-` + `-C` + two-digit sequence → `L2-01-C03` (**PK**) |
| `std` | `'UPLINK'` for switches, `'CONTROL'` for unknowns, otherwise `NS.TYPE_COLOR[type]`; FK → `NS.COLORS` |
| `defects[ctq]` | `true` = **defective** on that CTQ. Generated as `rng() < cab.rate` using `mulberry32(1000 + cabinetIndex·97)`; unknown devices are forced to `Documented = Labeled = true` (defective) |
| `asIsColor` | Equals `std` unless the colour CTQ is defective, in which case `pickWrong()` chooses a different key |
| `tray` | `TRAY-L1/2/3` for machine drops, `TRUNK-V1` for uplinks, `IN-CABINET DUCT` otherwise |
| `media` | `OM3 fiber LC-LC` for switch uplinks, otherwise `Cat6A S/FTP PUR (industrial)` |

### 3.4 Other lookup tables

| Table | Shape | Example |
|---|---|---|
| `NS.OUI` | `{ "AA:BB:CC": { vendor, code } }` | `"00:06:77": { vendor: "SICK AG", code: "SICK" }` |
| `NS.COLORS` | `{ KEY: { name, hex, use } }` | `SAFETY: { name: "Red", hex: "#ef4444", use: "Functional safety (PROFIsafe / CIP Safety)" }` |
| `NS.MACHINES` | `{ id, line, name, x, y, expects[] }` | `{ id: "M-L2-CPK", name: "Case Packer", expects: ["RIO","VFD","SAFETY"] }` |
| `NS.TRAY` | `{ trunkX, lines: {L1,L2,L3}, endX }` | `{ trunkX: 275, lines: { L1: 70, L2: 290, L3: 510 }, endX: 1150 }` |

### 3.5 Parser output: `NS.State.parsed` (from `finalize()`)

```json
{
  "ports": [{
    "switch": "IE3300-L2-PKG-01", "port": "Gi1/9", "name": "", "status": "connected", "vlan": "30",
    "speed": "a-100", "macs": ["00:1B:1B:22:90:AE"], "mac": "00:1B:1B:22:90:AE", "ip": "10.10.30.55",
    "protos": ["tcp/102", "udp/34964"], "cab": "CAB-L2-01", "reg": "→ NS.DEVICES record", "cdp": null,
    "tdr": { "len": 29.25, "tol": 5, "status": "Normal", "pairs": [{ "pair": "A", "len": 29, "tol": 5, "status": "Normal" }] },
    "state": "UNDOCUMENTED"
  }],
  "cdp": [{ "host": "IE3300-L2-PKG-01", "deviceId": "IE4000-CORE-01", "ip": "10.10.10.1", "platform": "cisco IE-4000-8GT4G4E", "local": "Gi1/1", "remote": "Gi1/2" }],
  "hosts": ["IE3300-L2-PKG-01", "IE4000-CORE-01"],
  "sections": { "status": 1, "cdp": 1, "mac": 1, "arp": 1, "span": 1, "tdr": 4 },
  "warnings": [], "arpCount": 8
}
```

`state` ∈ `UPLINK | FAULT | IDLE | UNDOCUMENTED | MISMATCH | UNLABELED | DOCUMENTED`.

### 3.6 Session-state keys

| Key | Type | Written by | Read by |
|---|---|---|---|
| `cables` | `Cable[]` | `init()` | every tab |
| `stats` / `statsTobe` | `CabinetStat[]` | `computeAll()` | Command Center, Sigma Lab, map LEDs, simulation badge |
| `ranked` | `CabinetStat[]` sorted by delay, with `share`, `cum`, `vital`, `score` | `NS.Sigma.prioritize` | Pareto chart, priority table, Priority 1 card |
| `mttr` | `{ before: number[24], after: number[24] }` | `NS.buildMTTR` | I-MR chart, KPIs |
| `parsed` | parser output (§3.5) | `runParse()` | AI cards, Smart Scan |
| `located` | `[{ port, fp, name, loc }]` | `discover()` | Digital Twin markers |
| `adopted` | `{ [cableId]: suggestedName }` | `adopt()` | playbook names, `suggestName()` numbering, KPIs |
| `disconnected` | `{ [cableId]: true }` | Poka-Yoke `done()` / `reconnect()` | playbook table, SOP button |
| `lineState` | `{ [zone]: 'RUNNING' \| 'STOPPED' \| 'LOTO' }` | line-state selectors | interlock, header pills |
| `vision` | analysis result | `NS.Vision.run` | cross-check / debugging |

---

## 4. Indexing, joins & state synchronisation

### 4.1 Index structures

| Index | Type | Complexity | Used for |
|---|---|---|---|
| `NS.OUI[prefix]` | object hash | **O(1)** | vendor lookup per MAC |
| `PROTO[port]`, `VENDOR_PRIOR[code]` | object hash | O(1) | fingerprint likelihoods |
| `res.ports["switch\|port"]` | object hash (parse time) | O(1) | merging status, MAC, TDR and CDP rows for the same port |
| `res.arp[MAC]` | object hash | O(1) | MAC → IP join |
| `res.listen[IP]` | object → `Set` | O(1) insert, de-duplicated | IP → observed industrial ports |
| `cdpByLocal["host\|port"]` | object hash | O(1) | marking uplinks |
| `NS.AI.graph.adj[node]` | adjacency list | Dijkstra O(V²), V = 48, E = 47 | routes and TDR localization |
| `State.adopted`, `State.disconnected` | object hash keyed by cable `id` | O(1) | per-cable session overrides |
| Register joins (`NS.DEVICES.find(d => d.cab === … && d.port === …)`) | linear scan | O(n), n = 34 | parse-time cross-check |

At plant scale (hundreds to low thousands of ports), linear scans complete in well under a millisecond. Hash indices are used where the key comes from **external input** (MAC, IP, `switch|port`), because that is where joins multiply.

### 4.2 Join path: from a CLI line to a map location

```mermaid
flowchart LR
    P["CLI prompt<br/>IE3300-L2-PKG-01#"] -->|hostname = CABINET.switch| C["CABINET<br/>CAB-L2-01"]
    M["MAC table row<br/>0000.bc7a.11e3 Gi1/7"] -->|"key switch|port"| PT["res.ports"]
    PT -->|"(cab, port)"| R["NS.DEVICES<br/>register entry"]
    PT -->|"arp[MAC]"| IP["IP 10.10.30.47"]
    IP -->|"listen[IP]"| PR["udp/2222, tcp/44818"]
    PT -->|"MAC[0..8]"| O["NS.OUI → Rockwell"]
    O --> F["fingerprint() → RIO"]
    PR --> F
    PT -->|"tdr.len 45.75 m"| L["localize(cab, tdr, RIO)"]
    C --> L
    L -->|"Dijkstra on NS.AI.graph"| MC["MACHINE M-L2-CPK<br/>Case Packer 99.0%"]
```

### 4.3 State synchronisation across tabs

NetSigma uses **explicit, event-driven re-rendering** rather than a reactive framework:

1. **Single source of truth.** Every tab reads from `NS.State` and the shared reference arrays. Cables hold **object references** to device records, so a change to a device is visible everywhere at once without copying.
2. **Write → re-render.** Each mutation calls the renderers that depend on it:

| Action | State mutation | Re-render calls |
|---|---|---|
| Parse CLI/CSV | `State.parsed`, `State.located` | parse summary, port table, AI cards |
| **Adopt AI name** | `State.adopted[id] = name`; `Object.assign(cable.device, { mac, ip, proto, model, aiType, loc })` | `NS.Playbook.refresh()`, `renderOverview()` (KPIs, Priority card) |
| Change line state | `State.lineState[zone]` | `renderLineState()`, `NS.renderPlantStatus()` (header pills), current SOP |
| Poka-Yoke allow | `State.disconnected[id] = true` + audit log | `sop(c)` → table and SOP refresh |
| Tab switch | — | `showTab()` → `redraw()` repaints canvas charts at the current size |
| Window resize | — | debounced 150 ms `redraw()` |

3. **Cross-tab navigation** uses event delegation on `document`. Any element with `data-goto="<tab>"` plus `data-cable`, `data-cab`, `data-loc`, `data-sample` or `data-demo` switches tabs and opens the right record, e.g. *Open 5S SOP →* from the map. The URL hash (`#floor`, `#sigma`…) is kept with `history.replaceState`, so a tab can be bookmarked.
4. **Determinism.** Because every generator is seeded (`mulberry32`), recomputing derived data always gives identical results. That makes "re-render from state" safe and testable.

---

## 5. Data quality & integrity rules

| Rule | Enforcement |
|---|---|
| MAC normalisation | `NS.normMac()` accepts `0000.bc7a.11e3`, `00-00-BC-…` and `0000bc…`, and outputs `00:00:BC:7A:11:E3` (12 hex digits, otherwise `null`) |
| Interface normalisation | `normIf()` / `shortIf()` map `GigabitEthernet1/7`, `gi1/7` and `Gi 1/7` to `Gi1/7` |
| Register vs. reality | `finalize()` flags `UNDOCUMENTED`, `MISMATCH` (register MAC ≠ observed) and `UNLABELED` (no switch description) |
| Unique standard names | `suggestName()` increments `NN` past every name used in `NS.DEVICES` **and** `State.adopted` |
| Safety-critical writes | Disconnects only pass through the pure `interlock()` decision (see 01 §5) |
| HTML injection | User and CLI strings are escaped with `esc()` before they go into `innerHTML` |

---

## 6. Planned extension: persistence & snapshots (not yet implemented)

The schema above is already JSON-serialisable, so persistence can be added without a migration:

```js
// Proposed — NOT in the current code
const SNAPSHOT_KEYS = ['adopted', 'disconnected', 'lineState'];          // user decisions only
save = () => localStorage.setItem('netsigma:v1', JSON.stringify(pick(NS.State, SNAPSHOT_KEYS)));
exportPlant = () => JSON.stringify({ cabinets: NS.CABINETS, devices: NS.DEVICES, cables: NS.State.cables.map(stripRefs), ...pick(NS.State, SNAPSHOT_KEYS) });
```

Design choices for that extension:

- Persist **only user decisions** (adoptions, disconnects, line states, audit log), because derived data can always be recomputed.
- Version the key (`netsigma:v1`) so a schema change can migrate it.
- Wrap all storage access in `try/catch`, because storage can be disabled on locked-down HMI browsers.
- Export and import a plant snapshot as JSON, and the cable register as CSV in the same column order that `parseCSV()` accepts.

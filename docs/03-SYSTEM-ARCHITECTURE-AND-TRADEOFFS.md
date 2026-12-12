# 03 · System Architecture & Engineering Trade-offs

---

## 1. Runtime architecture

NetSigma is a **zero-build static web application**: one `index.html`, one stylesheet and nine vanilla-JavaScript modules loaded with `defer`, in dependency order. Every module is an IIFE (immediately invoked function expression) that attaches its public API to the shared namespace `window.NS`.

```mermaid
flowchart TB
    subgraph Browser["Browser (desktop, tablet, HMI panel or phone) · no server-side code"]
        direction TB
        HTML["index.html<br/>7 tab panels + modal + print area"]
        subgraph L1["Data layer"]
            D["data.js<br/>NS.CABINETS · NS.DEVICES · NS.MACHINES<br/>NS.OUI · NS.COLORS · NS.TRAY · NS.rng"]
            ST["app.js → NS.State<br/>(session state)"]
        end
        subgraph L2["Engines"]
            SG["sigma.js<br/>NS.Sigma + NS.Charts"]
            CI["cisco.js<br/>NS.Cisco"]
            AI["ai.js<br/>NS.AI (fingerprint · graph · localize)"]
            VI["vision.js<br/>NS.Vision"]
        end
        subgraph L3["Views"]
            FP["floorplan.js<br/>NS.Floor (SVG)"]
            SM["simulation.js<br/>NS.Sim (SVG morph)"]
            PB["playbook.js<br/>NS.Playbook (SOP · QR · interlock)"]
            AP["app.js<br/>tabs · KPIs · CLI UI · Sigma Lab"]
        end
        HTML --> AP
        D --> SG & CI & AI & FP & SM & PB
        CI --> AI
        AI --> FP
        SG --> AP
        VI --> AP
        ST <--> AP & PB & FP & SM
    end
    CDN1["cdnjs · qrcodejs 1.0.0<br/>(optional, graceful fallback)"] -.-> PB
    CDN2["Google Fonts · IBM Plex<br/>(optional, system-font fallback)"] -.-> HTML
```

**Load order** (`index.html`): `qrcode.min.js → data.js → sigma.js → cisco.js → ai.js → floorplan.js → simulation.js → vision.js → playbook.js → app.js`. Deferred scripts run in document order, so `app.js → init()` can call every module. `init()` then:

1. `NS.buildCables()`
2. `NS.buildMTTR()`
3. `NS.AI.buildGraph()`
4. `computeAll()`, which runs `cabinetStats(asis)`, `cabinetStats(tobe)` and `prioritize()`
5. renders the header, KPIs, floor plan, simulation, vision canvas and playbook
6. calls `showTab(location.hash)`

---

## 2. End-to-end data flow

From raw field input to updated Six Sigma indicators:

```mermaid
flowchart LR
    subgraph IN["Inputs"]
        I1["Cisco CLI paste / .txt<br/>show int status · cdp · mac · arp · tdr · SPAN"]
        I2["CSV upload<br/>switch,port,…,tdr_m"]
        I3["Cabinet photo<br/>(any JPG/PNG)"]
        I4["Technician actions<br/>line state · adopt name · disconnect"]
    end

    subgraph PARSE["Parse & normalise"]
        P1["parseCLI()<br/>FSM + regex"]
        P2["parseCSV()"]
        P3["finalize()<br/>join switch|port · MAC→IP · IP→ports<br/>state: UNDOCUMENTED / FAULT / …"]
    end

    subgraph AIE["AI engine"]
        A1["fingerprint()<br/>OUI O(1) × protocol likelihoods"]
        A2["suggestName()<br/>AREA-TYPE-VENDOR-NN"]
        A3["localize()<br/>Dijkstra + Gaussian TDR likelihood × priors"]
        V1["Vision analyze()<br/>Sobel · structure tensor · entropy · zones"]
    end

    subgraph DATA["State"]
        S1["NS.State.parsed / located"]
        S2["NS.State.adopted / disconnected / lineState"]
        S3["NS.State.cables (CTQ defects)"]
    end

    subgraph SIX["Six Sigma engine"]
        Q1["cabinetStats()<br/>DPMO · σ (Acklam Φ⁻¹ + 1.5)"]
        Q2["prioritize()<br/>Pareto share · cum · vital few"]
        Q3["imr()<br/>X̄ ± 2.66·MR̄"]
    end

    subgraph OUT["Outputs"]
        O1["Command Center KPIs<br/>+ Pareto + Priority 1"]
        O2["Digital Twin routes<br/>+ AI markers"]
        O3["AI cards<br/>class · name · location"]
        O4["5S SOP · QR · interlock<br/>+ audit trail"]
        O5["Six Sigma Lab<br/>I-MR · DPMO table · DMAIC"]
        O6["Vision report<br/>Tangle Index · est. DPMO/σ"]
    end

    I1 --> P1 --> P3
    I2 --> P2 --> P3
    P3 --> S1
    P3 --> A1 --> A2
    A1 --> A3
    P3 -->|tdr| A3
    A2 --> O3
    A3 --> S1 --> O2
    O3 -->|"Adopt name"| S2
    I3 --> V1 --> O6
    I4 --> S2
    S2 --> O4
    S2 --> O1
    S3 --> Q1 --> Q2 --> O1
    Q1 --> O5
    Q3 --> O5
```

**Example trace (sample data):**

| Step | Data |
|---|---|
| CLI line | `30 0000.bc7a.11e3 DYNAMIC Gi1/7` |
| Parser join | `res.ports['IE3300-L2-PKG-01\|Gi1/7']`; `arp['00:00:BC:7A:11:E3'] = 10.10.30.47`; `listen['10.10.30.47'] = {udp/2222, tcp/44818}` |
| Register cross-check | `NS.DEVICES[(CAB-L2-01, Gi1/7)].name === null` → **UNDOCUMENTED** |
| Fingerprint | OUI `00:00:BC` → Rockwell × `udp/2222` ×3.2 × `tcp/44818` ×1.3 → **Remote I/O 52%** |
| Name | `suggestName()` → **L2-RIO-RA-01** |
| Localize | TDR 45.75 m vs route 46.5 m to `M-L2-CPK` → **Case Packer, 99.0%** |
| Adopt | `State.adopted['L2-01-C05'] = 'L2-RIO-RA-01'` → playbook row and KPIs update |

---

## 3. Interaction sequence: Poka-Yoke disconnect

```mermaid
sequenceDiagram
    actor T as Technician
    participant UI as 5S Playbook (sop)
    participant IL as interlock()
    participant S as NS.State
    participant A as Audit trail
    T->>UI: Request disconnect L2-01-C01
    UI->>S: read lineState['L2'] → RUNNING
    UI->>IL: interlock(cable, 'RUNNING', null, false)
    IL-->>UI: { allow: false, reason: 'LINE_RUNNING' }
    UI->>A: BLOCKED disconnect L2-01-C01 — L2 RUNNING
    UI-->>T: ⛔ POKA-YOKE INTERLOCK ACTIVE
    T->>S: set lineState['L2'] = LOTO
    T->>UI: Request disconnect + permit LOTO-2026-014 + zero-energy ✓
    UI->>IL: interlock(cable, 'LOTO', 'LOTO-2026-014', true)
    IL-->>UI: { allow: true, reason: 'LOTO_OK' }
    UI->>S: disconnected['L2-01-C01'] = true
    UI->>A: ALLOWED disconnect — permit LOTO-2026-014
```

---

## 4. Architectural trade-offs

### 4.1 Vanilla JS modular architecture vs. heavy frameworks

| Criterion | Vanilla JS + IIFE modules (chosen) | React / Angular / Vue SPA |
|---|---|---|
| Build & deploy | **None**: open `index.html` or push to GitHub Pages | Node toolchain, bundler, CI build; output must be rebuilt for every change |
| Air-gapped plant laptops | Copy one folder; runs offline (fonts and QR degrade gracefully) | Possible, but needs a build machine and dependency audit |
| Payload | ≈ 2,750 lines of first-party code; one optional 20 KB library (qrcodejs) | Framework runtime + dependency tree |
| Long-term maintainability (5–15-year OT lifecycles) | Web-standard APIs only (DOM, SVG, Canvas 2D); no version churn | Framework major versions and EOL dates |
| Auditability by OT/security reviewers | Every line is readable source; no minified bundle | Transpiled bundle |
| Reactivity / large UIs | Manual re-render calls (see 02 §4.3) — **cost**: discipline needed as features grow | Automatic, declarative |
| Component reuse / testing ecosystem | Limited — **cost** | Rich |

**Decision:** for a single-page engineering tool with about 6 views and tens to thousands of records, deployability and auditability outweigh framework ergonomics. The module boundaries (`NS.Sigma`, `NS.Cisco`, `NS.AI`, …) keep the engines framework-agnostic, so a later port to a framework would reuse them unchanged.

### 4.2 Client-side pixel heuristics vs. cloud AI APIs

| Criterion | In-browser heuristics (chosen) | Cloud vision API / hosted LLM |
|---|---|---|
| Data confidentiality | **Image never leaves the device.** Cabinet photos expose topology, which is sensitive under IEC 62443 risk assessments | Photos uploaded to a third party |
| Connectivity | Works fully offline / air-gapped | Requires internet egress from the plant |
| Latency & cost | ≈ 100 ms on a laptop; free | Network round-trip; per-call cost |
| Explainability | Every metric is inspectable: edge density, orientation entropy, off-axis %, zone score; thresholds are named constants (`EDGE_T`, `TZ`, `CELL`) | Opaque score |
| Accuracy on unusual scenes | Heuristic and screening-grade — **cost**: may misread unusual lighting or cable trays photographed edge-on | Potentially higher semantic understanding |
| Semantic object recognition (which device model?) | Not attempted — **cost** | Possible |

**Decision:** the vision module's job is to **rank panels and quantify disorder** before a physical CTQ audit, not to certify compliance. Confidentiality and offline operation decide it on OT sites. The same trade-off applies to fingerprinting: transparent naive-Bayes evidence over a black-box classifier (see 01 §3).

### 4.3 SVG / Canvas hybrid rendering vs. static images

| View | Technology | Why |
|---|---|---|
| Floor plan (Digital Twin) | **SVG** | Vector geometry at 1:100 scale; every cabinet, machine and route is a DOM node with click handlers; crisp at any zoom; animated route drawing via `stroke-dashoffset` |
| Cabinet simulation | **SVG** | Ports and cables must be individually clickable and highlightable; 56-point polylines morph As-Is ⇄ To-Be with `requestAnimationFrame` |
| Pareto, I-MR, CTQ charts | **Canvas 2D** | Many primitives redrawn on resize; device-pixel-ratio aware; no chart library needed; hit-testing for tooltips via stored geometry (`canvas._bars`) |
| Vision scanner | **Canvas 2D** | Pixel access (`getImageData`) is required for analysis; overlays (heatmap, boxes, edge map) composite directly on the image |
| README drawings | **Static SVG** (`assets/*.svg`) | Documentation only; render on GitHub without running JS |

| Criterion | SVG/Canvas hybrid (chosen) | Static images / screenshots |
|---|---|---|
| Interactivity | Click, hover, trace, morph | None |
| Data-driven | Redrawn from `NS.State` and the engines, so values are always consistent | Go stale when data changes |
| Resolution | Vector (SVG) or DPR-scaled (Canvas) | Fixed raster |
| Cost | More code (≈ 300 lines each for floor plan and simulation) | Trivial |

### 4.4 Other deliberate choices

| Choice | Alternative rejected | Reason |
|---|---|---|
| Seeded PRNG (`mulberry32`) for the reference plant | `Math.random()` | Reproducible numbers across visitors, screenshots, tests and documentation |
| Paste/CSV ingestion | Live SNMP / NETCONF polling | No credentials or network path to OT switches required; works from a console capture |
| Passive SPAN / ARP evidence | Active port scans (nmap) | Active scans can crash legacy PLCs; passive evidence is safe in production |
| Pure-function interlock | Inline UI conditionals | Deterministic, unit-testable safety rule (see 01 §5) |
| `en-US` number formatting everywhere | Browser locale | Avoids mixing Arabic-Indic (٥٠٬٠٠٠) and Western digits in one engineering report |
| IBM Plex Mono + `tabular-nums` | Proportional figures | Numbers align by column in tables and KPIs |

---

## 5. Quality, testing & limits

**Automated checks** (Playwright, headless Chromium):

- desktop 1440×900 and mobile 390×844;
- all tabs, sample CLI/CSV parsing, Smart Scan, simulation morph on all six cabinets, vision As-Is (Tangle 88) and 5S (Tangle 0);
- QR generation and all three Poka-Yoke paths;
- an `ar-SA` locale run confirming that **0 Arabic-Indic digits** are rendered;
- result: **0 console errors, 0 px horizontal overflow**.

**Known limits:**

1. No persistence across reloads (see 02 §6).
2. Vision scoring is heuristic and needs field calibration on real photos.
3. Fingerprint likelihoods are engineering estimates, not learned from data.
4. The CLI parser is tuned to Cisco IOS / IOS XE output formats.
5. The tray graph is hand-modelled for the reference plant; importing DXF/SVG plans is on the roadmap.

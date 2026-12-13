<div align="center">

<img src="assets/logo.svg" width="72" alt="NetSigma logo">

# NetSigma

**OT cabling intelligence for factories — AI hardware discovery, Cisco TDR spatial localization, 5S cabling playbook and Six Sigma analytics in one zero-build web app.**

![Static](https://img.shields.io/badge/build-zero--build%20static-22d3ee?style=flat-square)
![Stack](https://img.shields.io/badge/stack-HTML%20%7C%20CSS%20%7C%20Vanilla%20JS-0e7490?style=flat-square)
![Lean](https://img.shields.io/badge/Lean%20Six%20Sigma-DMAIC%20%7C%205S%20%7C%20Poka--Yoke-f59e0b?style=flat-square)
![OT](https://img.shields.io/badge/OT-Cisco%20IE%20%7C%20PROFINET%20%7C%20EtherNet%2FIP%20%7C%20Modbus-22c55e?style=flat-square)

</div>

---

## Origin Story

It started with a short TikTok video that went viral. A network engineer filmed a server room, rack after rack hidden behind a waterfall of tangled patch cords, and captioned it:

> *"First day on the job as a network engineer… the good news: the network works. The bad news: nobody knows how."*

Millions of people laughed because they recognised it. As an **Industrial Engineering** and **Computer Science** student, I saw something else: an operational risk that can be measured. In a factory, that cabinet is not a meme. It is a production line that stops for **50+ minutes** while someone traces one cable. It is a PLC unplugged by mistake. And it is an entire network that lives in the head of one engineer, who may resign tomorrow. That last one is **tribal knowledge**.

The joke contains two engineering problems, and both have known solutions in different disciplines:

| The joke | The engineering problem | The discipline that solves it |
|---|---|---|
| "The network works…" | A process that runs, but cannot be measured or repeated | **Lean Six Sigma**: CTQs, DPMO, Pareto, I-MR control charts, DMAIC |
| "…nobody knows how" | Undocumented assets and cable paths that depend on one person | **OT network engineering + AI**: Cisco CLI parsing, TDR localization, device fingerprinting, computer vision |
| The tangled cabinet itself | No standard, no visual management, no error-proofing | **5S + Poka-Yoke**: colour standard, QR labels, a LOTO-gated interlock |

**NetSigma** is the result. It turns "nobody knows how" into a ranked, documented, error-proofed system that a new technician can follow on day one.

---

## 1. The operational problem

In most plants the OT network grew one machine at a time. The result is the same everywhere:

* **Spaghetti cabling** inside control panels: unlabeled patch cords, random jacket colors, service loops hanging over PLC racks, sharp bends.
* **Tribal knowledge**: one controls engineer knows which switch port feeds which PLC, drive or scanner. When that person resigns, a new technician needs **~52 minutes** just to *trace* a fault before repairing it.
* **Undocumented hardware**: OEM-supplied PLCs, I/O adapters and code readers appear on switch ports with no name, no owner and no location.
* **Unsafe interventions**: a technician unplugs the "wrong" cable and stops a running line (or worse, a safety device).

**NetSigma** turns this into a measurable, repeatable Lean Six Sigma project: it tells a new technician **where to start**, **what each unknown device is**, **where it physically sits**, and **how to fix each cable step by step**, while preventing unsafe disconnects.

![Before vs after](assets/before-after.svg)

---

## System Walkthrough & Live UI Showcase

> Captured automatically with Playwright (Chromium, 1440×900, `en-US`) after triggering each module's interactive demo. Every screen runs from the static files in this repository, with no backend.

### 1 · Command Center: *where to organize first*

![Command Center](./assets/screenshots/01-command-center.png)

The landing screen turns a messy plant into a ranked work list. KPI tiles show the plant **Sigma Level (2.11σ → 4.60σ target)**, **DPMO (270,588)**, documentation coverage, **MTTR (52 → 3 min)** and the number of Poka-Yoke-protected links. The **Pareto 80/20** chart sorts cabinets by monthly fault-tracing delay (events × MTTR) and shades the *vital few*: `CAB-L2-01`, `CAB-L1-01` and `CAB-L3-01` cause ≈85% of the delay. The **Priority 1** card sets the before/after vision scan, the active interlock and the 5S action plan for the worst cabinet side by side.
**Problem solved:** a new technician without tribal knowledge knows on day one which panel to fix first, and why.

### 2 · Digital Twin: *physical route of every cable*

![Digital Twin](./assets/screenshots/02-digital-twin.png)

An interactive SVG floor plan (scale 1:100) of the MDF, utilities, QC lab and three production lines, with the cable-tray network modelled as a weighted graph. Selecting a cable (here `L2-01-C03`: `IE3300-L2-PKG-01 Gi1/5` → PowerFlex 525 at the *Case Erector*) runs **Dijkstra** from the cabinet to the machine drop, draws the route in its standard colour and reports the length (31.5 m). The **AI Smart Scan** button uses the same graph to place undocumented devices from Cisco TDR lengths.
**Problem solved:** nobody has to open trays or follow a cable by hand to find where it ends.

### 3 · Cabinet Simulation: *As-Is spaghetti vs To-Be 5S*

![Cabinet Simulation](./assets/screenshots/03-cabinet-simulation.png)

A to-scale render of the Line 2 panel: Cisco IE-3300 switch with live port LEDs, DIN-rail patch panel, ControlLogix 1756 rack, wiring ducts and gland plate. **As-Is** shows unlabeled, wrong-colour cables with sharp-bend markers (σ 1.32). **To-Be** re-routes every cable through ducts A/B with the site colour standard and ID tags on both ends (σ 4.32). The two states morph into each other with equal-arc-length resampling. Clicking a port highlights its full path and opens the cable's technical card and CTQ checklist.
**Problem solved:** management and technicians see the target state before any work starts, which makes the 5S investment easy to justify.

### 4 · AI Discovery & Cisco CLI: *identify unknown hardware*

![AI Discovery and CLI](./assets/screenshots/04-ai-discovery-cli.png)

After **Load Sample Cisco CLI → Parse & Discover**, the parser reads `show interfaces status`, `show cdp neighbors detail`, `show mac address-table`, `show ip arp`, a passive SPAN summary and `show cable-diagnostics tdr`, then cross-checks every port against the asset register. The three undocumented ports are fingerprinted by **naive-Bayes fusion** of IEEE OUI, industrial ports (`tcp/102` S7comm, `udp/34964` PROFINET, `tcp/44818` + `udp/2222` EtherNet/IP) and link speed, then localized by TDR length: Rockwell Remote I/O at the *Case Packer* (99%), SICK code reader at the *Barcode Verifier* (86%), Siemens OEM PLC at the *Case Erector* (94%). `Gi1/10` is flagged as an **Open** cable at ≈17 m.
**Problem solved:** "mystery" devices get an owner, a standard name and a physical location without any active scanning of live PLCs.

### 5 · AI Vision Scanner: *measure cabling chaos from a photo*

![Vision Scanner](./assets/screenshots/05-vision-scanner.png)

**Load Demo Scan (As-Is)** renders a high-density server room: three 19-inch racks and more than 1,000 sagging gray/yellow/orange cables with LED glow. The in-browser pipeline (Sobel edge density → structure-tensor coherence → orientation entropy and off-axis share per cell → connected-component **tangle zones**) scores it **Tangle Index 88/100** with 8 boxed zones, runs a colour census inside the zones, and converts the result into an estimated **DPMO 514,274 / 1.46σ**. The same pipeline runs on any uploaded photo, and the image never leaves the device.
**Problem solved:** panels can be screened and ranked from phone photos before a full manual CTQ audit.

### 6 · 5S Playbook + Poka-Yoke + Six Sigma Lab: *fix it safely and prove it*

![5S Playbook and Six Sigma Lab](./assets/screenshots/06-5s-playbook-and-six-sigma.png)

**Top:** selecting `L2-01-C01` (ControlLogix uplink) generates a per-cable SOP: Sort → Set in order → Shine → Standardize → Sustain, with the exact IOS commands, colour standard, bend-radius rule and a printable **QR tag**. Pressing *Request disconnect* while Line 2 is RUNNING triggers the **Poka-Yoke interlock**, which blocks the action and writes it to the audit trail. A critical link can only be released in **LOTO** with a valid permit and a zero-energy check.
**Bottom:** the **Six Sigma Lab** shows the I-MR control chart of MTTR (X̄ 52.0 → 3.0 min, −94.3%), defects by CTQ, and DPMO / σ for every cabinet As-Is vs To-Be, following ISO 13053 DMAIC.
**Problem solved:** improvements are executed in a standard, safe way and verified statistically instead of anecdotally.

---

## Technical Architecture, Algorithms & Data Modeling

Detailed engineering documentation lives in [`docs/`](./docs). Every function name, equation, constant and data key in it matches the code in this repository. Diagrams use Mermaid, which GitHub renders natively.

| Document | What it covers |
|---|---|
| [**01 · Algorithms & Engineering Logic**](./docs/01-ALGORITHMS-AND-LOGIC.md) | DPMO, Yield → σ with Acklam's inverse-normal approximation; Pareto 80/20 ranking and the vital-few rule; I-MR limits (X̄ ± 2.66·MR̄); the regex + state-machine Cisco parser; TDR → Dijkstra tray-graph localization with Bayesian scoring; naive-Bayes device fingerprinting with O(1) OUI lookup; Sobel edge density, structure-tensor coherence, Shannon orientation entropy, Tangle Index and tangle-zone boxes; the pure-function Poka-Yoke interlock and QR payload format. Each one is explained as *what, how and why*. |
| [**02 · Database & Data Architecture**](./docs/02-DATABASE-AND-DATA-ARCHITECTURE.md) | Why an in-memory relational-style JSON store instead of a SQL/NoSQL server (air-gapped OT, zero latency, zero build); a Mermaid ERD of Cabinets, Switches, Ports, Cables, Field Devices, Audit Defects, Machines and the tray graph; the logical → physical mapping; real JSON records with types and constraints; hash indices and join paths; cross-tab state synchronisation; a planned persistence and snapshot design. |
| [**03 · System Architecture & Trade-offs**](./docs/03-SYSTEM-ARCHITECTURE-AND-TRADEOFFS.md) | Module and runtime diagram; end-to-end data flow from CLI, CSV or photo to Six Sigma KPIs, with a worked trace; the Poka-Yoke sequence diagram; trade-off tables for Vanilla JS vs frameworks, client-side heuristics vs cloud AI, and SVG/Canvas vs static images; testing and known limits. |

---

## 2. Knowledge-handover scenario

> *Sara joins the maintenance team on Sunday. The engineer who wired Line 2 left last month. Nobody knows what is plugged into Gi1/7–Gi1/9 of the packaging switch.*

| Step | NetSigma module | What Sara gets |
|---|---|---|
| **1 · Where** | Command Center → Pareto 80/20 | `CAB-L2-01` causes 44% of fault-tracing delay at 1.32σ, so the 5S program starts there. |
| **2 · What** | AI Discovery & CLI | She pastes `show` output; 3 undocumented ports are fingerprinted (Rockwell Remote I/O, SICK code reader, Siemens OEM PLC) and get standard names. |
| **3 · Where exactly** | Digital Twin | TDR lengths (46 m / 89 m / 29 m) are matched against the cable-tray graph and the devices light up at *Case Packer*, *Barcode Verifier* and *Case Erector*. Gi1/10 reports **Open at 17 m**, which puts a broken cable on the Line 2 tray. |
| **4 · See** | Vision Scanner | A phone photo of the panel scores **Tangle Index 80/100**, giving an estimated DPMO before anything is touched. |
| **5 · How** | 5S Playbook | Per-cable SOP (Sort → Set in order → Shine → Standardize → Sustain), color standard, IOS commands, printable **QR tag**. |
| **6 · Safely** | Poka-Yoke interlock | Disconnecting the ControlLogix uplink is **blocked** while Line 2 is RUNNING. It is allowed only in LOTO with a valid permit and a zero-energy check. |
| **7 · Prove it** | Six Sigma Lab | I-MR chart: MTTR **52 min → 3 min**, plant σ **2.11 → 4.60**. |

---

## 3. Live demo and quick start

```bash
git clone https://github.com/FajrAlanazi/NetSigma-Industrial.git
cd NetSigma-Industrial
python3 -m http.server 8080      # or just open index.html
```

**GitHub Pages:** *Settings → Pages → Source: Deploy from a branch → `main` / root*. The app is static (`index.html` at the repository root, plus a `.nojekyll` file), so no build step is needed.
The URL will be `https://fajralanazi.github.io/NetSigma-Industrial/`.

Every module has a one-click demo: **Load Sample Cisco CLI**, **Load Sample CSV**, **Run AI Smart Scan**, **Load Demo Scan**.

---

## 4. System architecture

![Architecture](assets/architecture.svg)

```
NetSigma-Industrial/
├── index.html            # single entry point (GitHub Pages ready)
├── css/style.css         # SCADA HMI dark theme (#0B0F17 / #111827), responsive
├── js/
│   ├── data.js           # reference plant: cabinets, devices, OUIs, tray geometry, sample CLI/CSV
│   ├── sigma.js          # DPMO, Sigma level (Acklam inverse-normal), Pareto, I-MR + canvas charts
│   ├── cisco.js          # Cisco IOS/IOS XE parser (status, CDP, MAC, ARP, TDR, SPAN) + CSV
│   ├── ai.js             # device fingerprinting (naive Bayes) + TDR spatial localization (Dijkstra + Bayes)
│   ├── floorplan.js      # interactive 2D factory floor plan (digital twin, SVG)
│   ├── simulation.js     # cabinet As-Is ⇄ To-Be cable morph simulation (SVG)
│   ├── vision.js         # in-browser computer vision cabinet scanner (canvas)
│   ├── playbook.js       # 5S SOP generator, QR tags, Poka-Yoke interlock, audit trail
│   └── app.js            # state, tabs, KPIs, CLI discovery, Six Sigma Lab
└── assets/               # engineering SVG drawings, logo, screenshots
```

Typography: **IBM Plex Sans** for UI text and **IBM Plex Mono** with `tabular-nums` for numbers, CLI output and IP/MAC addresses. All number formatting is pinned to `en-US`, so numerals stay 0–9 in any browser locale.

The only runtime dependency is [`qrcodejs`](https://github.com/davidshimjs/qrcodejs) loaded from cdnjs. If the CDN is unreachable the app keeps working and shows a fallback instead of the QR image.

---

## 5. The AI engine

### 5.1 Device fingerprinting (naive-Bayes evidence fusion)

For every **undocumented** port the parser joins `show mac address-table` → `show ip arp` → passive SPAN conversations, then scores each device class *c*:

$$P(c \mid e) \propto P(c \mid \text{OUI vendor}) \cdot \prod_{p \in \text{ports}} L_p(c) \cdot L_{\text{speed}}(c) \cdot L_{\text{CDP}}(c)$$

| Evidence | Example | Effect |
|---|---|---|
| IEEE OUI | `00:1B:1B` Siemens, `00:00:BC` / `00:1D:9C` Rockwell, `00:06:77` SICK, `00:D0:24` Cognex | vendor portfolio prior |
| `tcp/102` | ISO-TSAP / S7comm | strongly PLC |
| `udp/34964` | PROFINET CM / RPC | PROFINET device |
| `tcp/44818` + `udp/2222` | EtherNet/IP explicit + implicit I/O | strongly Remote I/O / drive |
| `tcp/502` | Modbus TCP | PLC / gateway |
| 100 Mb/s, no CDP | field device | penalizes switch / server |

The output is a ranked class list with probabilities, the detected protocol family, and a **standard name** following `<AREA>-<TYPE>-<VENDOR>-<NN>` (for example `L2-RIO-RA-01`), which can be adopted straight into the asset register.

### 5.2 Spatial localization from Cisco TDR

`test cable-diagnostics tdr interface Gi1/x` returns pair lengths (±5 m on Cisco IE switches). NetSigma models the plant's cable trays as a weighted graph (1 SVG unit = 0.1 m), runs **Dijkstra** from the cabinet to each machine drop, and computes:

$$\ell_m = 0.1\,d_{\text{graph}}(\text{cab}, m) + s_{\text{riser+loop}}, \qquad L(m) = \exp\!\left[-\tfrac{1}{2}\left(\tfrac{\ell_{\text{TDR}} - \ell_m}{\sigma}\right)^2\right]$$

$$P(m \mid \text{TDR}, c) \propto L(m)\cdot \pi_{\text{line}}(m) \cdot \pi_{\text{type}}(m, c)$$

The best machine, its confidence and the physical cable path are drawn on the digital twin. When pairs report **Open/Short**, the fault distance is walked along the line tray and shown as a red break marker.

### 5.3 Vision cabinet scanner (pixel-level, runs entirely in the browser)

Works on **any real photo** of a cabinet or server room, with no colour assumptions:

1. **Edge density.** The luminance channel is denoised with a 3×3 Gaussian, then a Sobel edge map is built at 640 px width and edge density is computed per 20 px cell.
2. **Structure tensor coherence.** Only line-like edges (coherence ≥ 0.55) vote on orientation, so port holes, corners and sensor noise are ignored.
3. **Orientation entropy and off-axis share.** Each cell gets an 8-bin orientation histogram centred on 0°/90°. Racks and ducts are axis-aligned, while spaghetti cabling is not.
4. **Tangle zones.** Cells whose score lands in the worst 20% are grouped by connected-component labelling and drawn as red/amber **bounding boxes**. Dense axis-aligned areas are boxed in cyan as *equipment zones*.
5. **Colour census** inside tangle zones (gray, yellow, orange, blue, green, red, violet, white).
6. **Tangle Index** (0–100) → estimated CTQ defect probabilities → **estimated DPMO / σ**.

The **Load Demo Scan (As-Is)** button renders a high-density synthetic server room: three 19-inch racks with patch panels, switches, servers and UPS units, live LED glow, and a waterfall of more than 1,000 shaded gray, yellow and orange cables with sag, loops and floor piles. It scores **Tangle 88 / 8 zones**. The 5S render of the same racks scores **0**.

This is a heuristic screening tool, not a trained neural network. It is good enough to rank panels before a physical audit.

---

## 6. Lean Six Sigma engineering

### 6.1 DPMO and Sigma level

Each cable is a unit with **5 CTQ opportunities**: *Labeled · Color-compliant · Routed in tray · Bend radius OK · Documented*.

$$\text{DPMO} = \frac{D}{N \times O}\times 10^6 \qquad\qquad \sigma_{\text{level}} = \Phi^{-1}\!\left(1-\frac{\text{DPMO}}{10^6}\right) + 1.5$$

Φ⁻¹ is implemented with Acklam's rational approximation (relative error below 1.15·10⁻⁹). The To-Be value is based on 12 monthly sustain audits (N = cables × 12). σ is capped at 6.0 when zero defects are observed.

### 6.2 Pareto prioritization ("where to organize")

Maintenance delay per cabinet = fault events/month × MTTR. Cabinets are sorted, the cumulative share is computed, and the **vital few** (up to the 80% cut-off) are flagged. The priority score is:

$$\text{Priority} = \text{share}_{\text{delay}} \times (6-\sigma) \times \left(1 + \tfrac{\text{critical cables}}{\text{cables}}\right)$$

### 6.3 I-MR control chart (MTTR)

$$\bar X \pm 3\frac{\overline{MR}}{d_2} = \bar X \pm 2.66\,\overline{MR},\qquad d_2 = 1.128$$

Limits are computed separately for the *before* phase (X̄ = 52 min) and the *after* phase (X̄ = 3 min). Points outside the limits are highlighted.

### 6.4 5S applied to a control panel

| 5S | Applied to each cable (generated SOP) |
|---|---|
| **Seiri (Sort)** | verify link state with `show interfaces status` / MAC table; remove dead cords |
| **Seiton (Set in order)** | route via duct A → patch panel → duct B → gland plate → line tray; bend radius ≥ 4 × OD |
| **Seiso (Shine)** | inspect and clean connectors; record a **TDR baseline** |
| **Seiketsu (Standardize)** | jacket color standard, QR label on both ends, `description` synced on the switch |
| **Shitsuke (Sustain)** | monthly QR audit; every mismatch becomes a CTQ defect in the Six Sigma Lab |

### 6.5 Poka-Yoke interlock

```
interlock(cable, lineState, permit, zeroEnergy):
  non-critical                          → ALLOW (with acknowledgement)
  critical ∧ RUNNING                    → BLOCK
  critical ∧ STOPPED (no LOTO)          → BLOCK
  critical ∧ LOTO ∧ permit ~ LOTO-YYYY-NNN ∧ zeroEnergy ✓ → ALLOW
```

Every decision is written to the audit trail.

### 6.6 DMAIC roadmap

**Define** the tribal-knowledge risk and the CTQ (time to trace a fault) → **Measure** with a CTQ audit and TDR baseline → **Analyze** with Pareto and CTQ breakdown → **Improve** through 5S, color standard, QR tags, AI discovery and Poka-Yoke → **Control** with the I-MR chart and monthly sustain audits.

---

## 7. Industrial Standards & References

NetSigma is a portfolio and teaching tool. It **aligns its data model and workflows with** the standards below. It is not a certified implementation of any of them; the standards themselves are copyrighted and must be purchased from the publishers for compliance work.

### 7.1 ANSI/TIA-606-C — Administration Standard for Telecommunications Infrastructure

* Published by the Telecommunications Industry Association in **July 2017**. It is a voluntary standard for administering telecommunications cabling infrastructure, and it gives a uniform administration approach that does not depend on the applications running over the cabling.
* It requires identifiers and records for the elements that exist in the system: telecommunications spaces, racks and cabinets, patch panels, ports and the links between them.
* **Revision note:** TIA-606-C was superseded by **ANSI/TIA-606-D (published October 2021)**. NetSigma follows the same identifier philosophy, and new projects should reference the current revision.

**How NetSigma applies it**

| TIA-606 concept | NetSigma implementation |
|---|---|
| Unique identifier for every space, cabinet, panel and port | `CAB-L2-01`, `PP-L2-01-A:05`, `IE3300-L2-PKG-01:Gi1/5` |
| Link / cable identifier | `L2-01-C05`, printed on **both ends** in the QR label |
| Records and linkages | cable register: switch port ↔ patch port ↔ tray ↔ machine ↔ device |
| Reports | SOP, parse summary, DPMO table, audit trail |
| Color identification | TIA-606 uses color to identify *termination fields*. NetSigma's jacket colors (blue control, green HMI, yellow SCADA, red safety, orange fiber uplink, violet vision, gray management) are a **site convention** in the same spirit and can be configured in `js/data.js`. |

### 7.2 ISA/IEC 62443 — Security for Industrial Automation and Control Systems

* A series of standards and technical reports covering IACS security across the whole lifecycle. It is developed jointly by the **ISA99 committee** and **IEC TC65/WG10**.
* Its core architectural concept is **zones and conduits**. A conduit is a logical grouping of communication channels between two or more zones. Defense-in-depth segmentation follows the Purdue / ISA-95 reference model.
* **IEC 62443-3-2** defines the security risk assessment for zones and conduits. **IEC 62443-3-3** defines system security requirements grouped under seven Foundational Requirements (FR).

**How NetSigma applies it**

| 62443 concept | NetSigma implementation |
|---|---|
| Asset inventory (a prerequisite for zoning) | AI discovery closes the gap between the switch and the register; every unknown MAC is flagged |
| Zones | one VLAN / subnet per line: `10.10.20.0/24` L1, `10.10.30.0/24` L2, `10.10.40.0/24` L3, `10.10.50.0/24` utilities, `10.10.100.0/24` SCADA |
| Conduits | 802.1Q fiber trunks to `IE4000-CORE-01`; SCADA ↔ line traffic visible in the SPAN summary |
| Passive monitoring | discovery uses **passive** SPAN / ARP / MAC data. No active scanning of PLCs, which is a common OT safety rule |
| Change control | the Poka-Yoke interlock and audit trail log every disconnect request on critical assets |

### 7.3 ISO 13053 — Quantitative methods in process improvement: Six Sigma

* **ISO 13053-1:2011 — Part 1: DMAIC methodology.** Describes Six Sigma as a business improvement methodology in five phases (Define, Measure, Analyse, Improve, Control) and recommends best practice for each phase, plus project roles and training. It was reviewed and confirmed in 2022 and remains the current edition.
* **ISO 13053-2:2011 — Part 2: Tools and techniques.** Factsheets for the tools used in each DMAIC phase, including control charts and monitoring/control plans.

**How NetSigma applies it**

| ISO 13053 element | NetSigma implementation |
|---|---|
| DMAIC phases | DMAIC roadmap auto-filled from live plant data (Six Sigma Lab) |
| Six Sigma measures: DPMO, sigma score | `NS.Sigma.dpmo()`, `NS.Sigma.level()` with the conventional 1.5σ shift |
| Pareto analysis (Analyse) | Pareto 80/20 on maintenance delay (Command Center) |
| Control charts / control plan (Control) | I-MR chart on MTTR plus monthly 5S QR audits |

### 7.4 Related references used in the design

* **ANSI/TIA-568** series — installed bend radius of balanced twisted-pair cable (≥ 4 × cable OD) used in the SOP.
* **OSHA 29 CFR 1910.147** (control of hazardous energy, Lockout/Tagout) and **ISO 14119** (interlocking devices) — the reasoning behind the LOTO-gated Poka-Yoke.
* **Cisco IE3300 / IE4000** configuration guides — `show interfaces status`, `show cdp neighbors detail`, `test cable-diagnostics tdr`.
* **IEEE Registration Authority (MA-L / OUI)** — vendor prefixes used in fingerprinting.

### 7.5 Source links

* TIA — *TIA issues new Administration Standard for Telecommunications Cabling Infrastructure* (ANSI/TIA-606-C): https://tiaonline.org/standardannouncement/tia-issues-new-administration-standard-for-telecommunications-cabling-infrastructure/
* Cabling Installation & Maintenance — *TIA-606-C standard requirements for cable-plant administration*: https://www.cablinginstall.com/cable/article/14035166/tia-606-c-standard-requirements-for-cable-plant-administration
* GlobalSpec — *TIA-606-D (October 5, 2021)*: https://standards.globalspec.com/std/14472250/tia-606-d
* ISA Global Cybersecurity Alliance — *Quick Start Guide: An Overview of ISA/IEC 62443 Standards*: https://www.isa.org/documents/d/isa-public/isagca-quick-start-guide
* ISA — *ANSI/ISA-62443-3-2-2020 preview*: https://www.isa.org/getmedia/661c718f-8e64-446d-acf9-2c6286db1b33/isa-62443-3-2-preview.pdf
* Cisco — *ISA/IEC-62443-3-3: What is it and how to comply?*: https://www.cisco.com/c/en/us/products/collateral/security/isaiec-62443-3-3-wp.html
* ISO — *ISO 13053-1:2011 DMAIC methodology*: https://www.iso.org/standard/52901.html
* ISO — *ISO 13053-2:2011 Tools and techniques*: https://www.iso.org/standard/52902.html

---

## 8. Authentic reference data

The demo plant is a three-line bottling facility with real product families and addressing conventions:

* **Network:** Cisco Catalyst **IE-4000-8GT4G4E** core and **IE-3300-8T2S** line switches, OM3 fiber uplinks.
* **Controllers:** Siemens **S7-1500** (CPU 1516-3 PN/DP, 1515F-2 PN), Allen-Bradley **ControlLogix 1756-L83E + 1756-EN2T**, Schneider **Modicon M580**, WAGO **PFC200**, Beckhoff **CX9020**.
* **Field devices:** SINAMICS G120, PowerFlex 525, ET 200SP, PanelView Plus 7, SIMATIC Comfort panels, Cognex In-Sight 7802, SICK microScan3 / Lector 63x, ifm AL1102, Moxa MGate MB3180.
* **Servers:** `SCADA-Historian-01`, `SCADA-SRV-01`, `EWS-01`.
* **Protocols:** PROFINET, PROFIsafe, S7comm, EtherNet/IP (CIP), Modbus TCP, OPC UA.

MAC addresses use the vendors' real IEEE OUI prefixes. The host portions, serials and IPs are illustrative, and the data does not describe any real company's network.

---

## 9. Testing

The app was exercised end-to-end in headless Chromium at **1440×900 (desktop)** and **390×844 (mobile)**: all tabs, sample CLI/CSV parsing, AI smart scan, simulation morph across all 6 cabinets, vision demo (As-Is Tangle 88 with 8 zones vs To-Be 0), an Arabic-locale (`ar-SA`) browser check that confirms every number renders as Western digits 0–9, QR generation, the full Poka-Yoke path (RUNNING → blocked, invalid permit → blocked, LOTO + permit + zero-energy → allowed), Six Sigma charts and cross-tab navigation. Result: **0 console errors, 0 px horizontal overflow**.

## 10. Roadmap

* LLDP-MED / PROFINET DCP passive parsing for non-Cisco switches
* Import of real floor plans (DXF/SVG) and automatic tray-graph extraction
* On-device ONNX model for cable segmentation
* Export of the register to TIA-606 style CSV reports

---

<sub>Built as an Industrial Engineering × OT Networking portfolio project. See the development journal in <a href="DEV_JOURNAL.md">DEV_JOURNAL.md</a>.</sub>

---

## License & Copyright
Copyright © 2026 Fajr Atif Al-Anazi. All Rights Reserved.

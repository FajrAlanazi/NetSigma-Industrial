# 01 · Algorithms & Engineering Logic

This document explains **every algorithm that exists in the NetSigma code base**, using the real function names, constants and data keys from the repository (`js/*.js`). Each section answers three questions:

- **(a) What** — the algorithm or equation.
- **(b) How** — what the code does, step by step, with file and function references.
- **(c) Why** — the engineering rationale for choosing it on a factory OT network.

> **Accuracy policy.** Where a common textbook technique was *not* implemented, this document says so in a clearly marked **Implementation note** rather than describing code that does not exist.

| Module | File | Public API |
|---|---|---|
| Six Sigma engine + charts | `js/sigma.js` | `NS.Sigma.{normInv, dpmo, level, cabinetStats, prioritize, imr}`, `NS.Charts.{pareto, control, hbars}` |
| Cisco CLI parser | `js/cisco.js` | `NS.Cisco.{parseCLI, parseCSV, normIf}`, `NS.normMac` |
| AI engine (fingerprint + localization) | `js/ai.js` | `NS.AI.{fingerprint, suggestName, localize, route, buildGraph, vendorOf}` |
| Vision scanner | `js/vision.js` | `NS.Vision.{analyze, demoImage, run}` |
| 5S playbook + Poka-Yoke | `js/playbook.js` | `NS.Playbook.{interlock, openCable, load, refresh}` |
| Reference plant + PRNG | `js/data.js` | `NS.rng`, `NS.buildCables`, `NS.buildMTTR`, `NS.OUI`, `NS.CABINETS`, `NS.DEVICES`, `NS.MACHINES`, `NS.TRAY` |

---

## 1. Lean Six Sigma & statistical algorithms (`js/sigma.js`)

### 1.1 DPMO

**(a) Equation**

$$\text{DPMO} = \frac{D}{N \times O} \times 10^{6}$$

- *D* — defects found
- *N* — units inspected
- *O* — opportunities per unit

**(b) Implementation** — `NS.Sigma.dpmo(defects, units, opp)` returns `(defects / (units * opp)) * 1e6`. It returns `0` when `units * opp === 0`, which avoids division by zero for an empty cabinet.

- **Unit** = one cable record from `NS.buildCables()`.
- **Opportunities** = `NS.CTQ.length = 5`. The five CTQs are `['Labeled', 'Color-compliant', 'Routed in tray', 'Bend radius OK', 'Documented']`.
- **A defect** is any `cable.defects[ctq] === true`.

`NS.Sigma.cabinetStats(cables, mode)` aggregates per cabinet:

| `mode` | `units` | `defects` | Meaning |
|---|---|---|---|
| `'asis'` | `cables.length` | Σ of `true` flags over the 5 CTQs | one full audit of every cable |
| `'tobe'` | `cables.length × 12` | `cab.residual` (0 or 1) | 12 monthly 5S sustain audits |

The output per cabinet is `{ cab, units, cables, opp, defects, byCtq, dpmo, sigma, delay, critical }`.

**Worked example (CAB-L2-01, As-Is):** 7 cables × 5 CTQ = 35 opportunities and 20 defects → DPMO = 20/35 × 10⁶ = **571,429**. Plant level: 46 / (34 × 5) → **270,588**.

**(c) Why DPMO?** Cables differ in how many things can go wrong, and DPMO normalises defects *per opportunity*. That makes a 2-cable QC panel and an 8-cable SCADA rack directly comparable, which a raw defect count cannot do. It is also the measure defined in ISO 13053-1, the Six Sigma methodology standard.

### 1.2 Yield → Sigma level and the inverse normal CDF

**(a) Equation** (short-term sigma with the conventional 1.5σ shift):

$$\text{Yield} = 1 - \frac{\text{DPMO}}{10^6}, \qquad \sigma_{\text{level}} = \Phi^{-1}(\text{Yield}) + 1.5$$

**(b) Implementation** — `NS.Sigma.level(dpmo)`:

1. If `dpmo <= 0`, return `6.0`. Zero observed defects cannot be inverted (Φ⁻¹(1) = ∞), so the value is capped and shown with `*` in the UI.
2. `z = normInv(1 - dpmo / 1e6) + 1.5`.
3. Clamp to `[0, 6]`.

`normInv(p)` is **Peter Acklam's rational approximation** of the inverse standard normal CDF, a piecewise rational function with three regions:

```
p < 0.02425            → lower tail:  q = sqrt(-2 ln p),  (c-polynomial(q)) / (d-polynomial(q))
0.02425 ≤ p ≤ 0.97575  → central:     q = p - 0.5, r = q²,  q·(a-poly(r)) / (b-poly(r))
p > 0.97575            → upper tail:  symmetric to the lower tail using (1 - p)
```

The coefficient arrays `a[6]`, `b[5]`, `c[6]` and `d[4]` are hard-coded in `sigma.js`. Relative error is below 1.15 × 10⁻⁹.

**(c) Why Acklam?** JavaScript has no built-in `NORMSINV`. The alternatives are:

- **a lookup table** — too coarse between rows;
- **Newton iteration on `erf`** — needs an `erf` implementation and a loop;
- **a statistics library** — adds a dependency and breaks the zero-build goal.

Acklam's method is closed-form, branch-free inside each region, about 15 lines, and accurate far beyond what a σ value shown to two decimals needs.

### 1.3 Pareto 80/20 — sorting, cumulative share, vital few

**(a) Algorithm.** Rank cabinets by monthly maintenance delay, compute each cabinet's share and the running cumulative share, and flag the cabinets needed to reach 80% as the *vital few*.

$$\text{delay}_i = \text{events}_i \times \text{MTTR}_i, \quad \text{share}_i = \frac{\text{delay}_i}{\sum \text{delay}}, \quad \text{cum}_k = \sum_{i \le k} \text{share}_i, \quad \text{vital}_k \iff \text{cum}_{k-1} < 0.8$$

**(b) Implementation** — `NS.Sigma.prioritize(stats)`:

1. `total = Σ s.delay`, where `delay = cab.events * cab.mttr` is computed in `cabinetStats`.
2. For each cabinet, compute `share` and a **priority score** = `share × (6 − σ) × (1 + critical/units) × 100`.
3. Sort **descending by `delay`**. This is an O(n log n) `Array.sort`; n = 6.
4. Single pass: `cum += share; s.cum = cum; s.vital = (cum − share) < 0.8`.

The rule is `cum − share < 0.8`, not `cum ≤ 0.8`. That means the cabinet which *crosses* the 80% line is also counted as vital. With the reference data, L2 (44%) → L1 (72%) → **L3 (85%)** are vital, and MDF, UTIL and QC are the "trivial many".

`NS.Charts.pareto(canvas, ranked)` draws the result:

- bars scaled to a "nice" axis max: `step = 10^⌊log10(raw/4)⌋ × k` with `k ∈ {1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10}`;
- a cumulative line, an 80% threshold and a shaded focus zone;
- the bar geometry stored in `canvas._bars`, which the hover tooltip (`paretoTip()` in `app.js`) uses to explain `delay = faults × MTTR`.

**(c) Why delay rather than defects?** A technician's time is the scarce resource. Ranking by `events × MTTR` targets the cabinets that *cost the most minutes*, which is the CTQ the project set out to improve. DPMO is reported next to it, and the priority score multiplies in the sigma gap and the critical-cable ratio, so a cabinet that is both slow to troubleshoot and badly organised rises to the top.

### 1.4 I-MR control chart for MTTR

**(a) Equations** (individuals chart, moving range of span 2):

$$\overline{MR} = \frac{1}{n-1}\sum_{i=2}^{n} |x_i - x_{i-1}|, \qquad \hat\sigma = \frac{\overline{MR}}{d_2},\; d_2 = 1.128$$

$$\text{UCL} = \bar X + 3\hat\sigma = \bar X + 2.66\,\overline{MR}, \qquad \text{LCL} = \max(0,\; \bar X - 3\hat\sigma)$$

**(b) Implementation** — `NS.Sigma.imr(data)` returns `{ mean, ucl, lcl, sigma }`.

`NS.Charts.control(canvas, before, after)` calls `imr()` **separately for each phase**, so the limits are recalculated after the improvement. Points outside their own phase limits are drawn red. The LCL is floored at 0 because negative repair times are physically impossible.

The data comes from `NS.buildMTTR()`: 24 observations per phase, generated with Box-Muller Gaussian noise from the seeded PRNG.

- **Before:** `52 + 8.5·g`, floored at 30.
- **After:** `3 + 0.7·g`, floored at 1.2.
- Both series are then shifted so their means are **exactly 52.0 and 3.0 minutes**.

Resulting limits: before UCL 80.4; after UCL 5.2, X̄ 3.0, LCL 0.7.

**(c) Why I-MR?** Each fault-tracing event is a single measurement with no natural subgroup, which is the textbook case for an individuals chart rather than X̄-R. Recalculating the limits per phase is the standard way to show a sustained process shift in the DMAIC *Control* phase.

---

## 2. Cisco CLI parsing & TDR spatial localization

### 2.1 Lexical parsing: regex + state machine (`js/cisco.js → parseCLI`)

**(a) Technique.** A line-oriented finite-state machine whose state is the *current command section*. Inside each state, anchored regular expressions extract fields.

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> status: "prompt + show interfaces status / header 'Port Name Status Vlan'"
    idle --> cdp: "prompt + show cdp neighbors detail / 'Device ID:'"
    idle --> mac: "prompt + show mac address-table / header 'Vlan Mac Address Type'"
    idle --> arp: "prompt + show ip arp / header 'Protocol Address Age'"
    idle --> tdr: "prompt + *cable-diag* / header 'Interface Speed Local pair'"
    idle --> span: "'! Passive SPAN'"
    status --> idle: "next prompt"
    cdp --> idle: "next prompt (flushCdp)"
    mac --> idle: "next prompt"
    arp --> idle: "next prompt"
    tdr --> idle: "next prompt"
    span --> idle: "next prompt"
```

**(b) Step by step**

1. **Host detection.** A prompt line `/^([A-Za-z0-9_.\-]+)[#>]\s*(.*)$/` sets `host`, for example `IE3300-L2-PKG-01`. The command text selects the mode with regexes that accept abbreviations, such as `/^sh(ow)?\s+int(erfaces)?\s+stat/`.
2. **Header auto-detection.** If the user pastes output without prompts, the column headers switch the mode on their own.
3. **`status`.** Column start offsets are read from the header line with `indexOf('Port','Name','Status',…)`, and each row is sliced by those offsets. If the Status value is not a known keyword (because a long description shifted the columns), a fallback regex anchors on `connected|notconnect|disabled|err-disabled|inactive|monitoring` instead. This handles the empty *Name* column of undocumented ports.
4. **`cdp`.** Blocks are separated by `-{5,}`. It captures `Device ID`, the first `IP address`, `Platform … Capabilities` and `Interface …, Port ID (outgoing port)`. Interface names go through `shortIf()` then `normIf()`, which maps `GigabitEthernet1/1` to `Gi1/1`.
5. **`mac`.** `/^\s*(\d+|All)\s+([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})\s+(\S+)\s+(\S+)/i`. MACs are normalised by `normMac()` to `AA:BB:CC:DD:EE:FF`.
6. **`arp`.** It builds `res.arp[MAC] = IP`.
7. **`span`.** For each conversation `src dst sport dport proto`:
   - the destination listens on `proto/dport` when `dport < 49152`, i.e. not an ephemeral port;
   - the source is also credited when `sport === dport`, `2222` (EtherNet/IP I/O) or `34964` (PROFINET).

   Results go into `res.listen[IP]` as a `Set`.
8. **`tdr`.** The first row (`Pair A`) carries the interface and speed. Continuation rows match `^\s+Pair ([B-D])`. Each pair stores `{ pair, len, tol, status }`, and `N/A` lengths become `null`.
9. **`finalize(res)`** joins everything by key `switch|port`:
   - `mac = macs[0]`, `ip = arp[mac]`, `protos = listen[ip]`;
   - TDR length = mean of the non-null pair lengths; status = the first non-`Normal` pair status;
   - the port is classified by the precedence chain below.

```
UPLINK  (CDP neighbour | name ~ /uplink/ | SFP & connected)
FAULT   (TDR status ≠ Normal)
IDLE    (status ≠ connected)
UNDOCUMENTED (no register entry or register name null)
MISMATCH     (register MAC ≠ observed MAC)
UNLABELED    (no description on the switch)
DOCUMENTED
```

`parseCSV()` produces the same `res` shape from `switch,port,description,status,vlan,mac,ip,protocol_hint,tdr_m`. A `tdr_m` of `17-open` becomes `{len: 17, status: 'Open'}`.

**(c) Why regex + FSM instead of a grammar or a vendor API?**

- Cisco `show` output is *semi-structured text*. Its sections are recognisable by headers, but the columns are space-aligned and fields can be empty, so a formal grammar would be brittle and excessive.
- Real users paste partial or mixed captures, sometimes without prompts. Header auto-detection plus prompt-driven state handles both.
- NETCONF/RESTCONF or SNMP would need network access to the switch. Many OT sites only allow an engineer to copy text out of a console session, so **paste-and-parse works on air-gapped networks**.

### 2.2 TDR distance → 2D spatial mapping (`js/ai.js → buildGraph, dijkstra, localize`)

**(a) Physics and model.** Time-domain reflectometry injects a pulse and times its reflection:

$$d = \frac{v_p \cdot t}{2}, \qquad v_p = \text{NVP} \times c$$

> **Implementation note:** the time-of-flight × NVP conversion happens **inside the switch PHY**. `show cable-diagnostics tdr` already reports the result in metres with a tolerance (`46 +/- 5 meters`). NetSigma consumes that length. It does not re-compute propagation velocity.

NetSigma then answers the question *which machine is at the end of a cable of this length?* with a graph model of the plant:

$$\ell_m = 0.1 \cdot d_{\text{graph}}(\text{cab}, m) + 3\,\text{m}, \qquad L(m) = \exp\!\left[-\frac{1}{2}\left(\frac{\ell_{\text{TDR}}-\ell_m}{\sigma}\right)^2\right], \quad \sigma = \max(2.5,\; 0.8\cdot\text{tol})$$

$$P(m \mid \text{TDR}, c) = \frac{L(m)\,\pi_{\text{line}}(m)\,\pi_{\text{type}}(m,c)}{\sum_k L(k)\,\pi_{\text{line}}(k)\,\pi_{\text{type}}(k,c)}, \quad \pi_{\text{line}} \in \{1, 0.12\},\; \pi_{\text{type}} \in \{1, 0.4\}$$

**(b) Step by step**

1. **`buildGraph()`** creates an undirected weighted graph `G = { nodes, adj }`. Edge weight is the Euclidean length in floor-plan units, where `SCALE = 0.1` m per unit.
   - **Trunk:** nodes `K70, K100, K290, K310, K510` on `x = NS.TRAY.trunkX = 275`.
   - **Line trays:** `L1 / L2 / L3` at `y = 70 / 290 / 510`, split at every machine x and at the cabinet tap `x = 330`.
   - **Machine drops:** `M-L2-CER → L2_470`, and so on.
   - **Cabinets:** connected to their line tray, or via a `_TAP` node to the trunk.
2. **`dijkstra(src)`** is a classic O(V²) Dijkstra over the 48-node, 47-edge tray graph (a tree). It returns `dist` and `prev`, and `pathTo()` rebuilds the polyline.
3. **`NS.routeMeters(units) = units × 0.1 + 3`**, where `SLACK = 3` m covers the cabinet riser and the service loop.
4. **`localize(cabId, tdr, cls)`** scores every machine with the Gaussian likelihood × line prior × device-type prior, where `machine.expects` must include the fingerprinted class. It normalises the scores into a posterior and picks `best`. It then reports:
   `confidence = min(0.99, P_best × (0.6 + 0.4·fit))`, where `fit` is the likelihood of the best residual.
5. **`pointAlong(path, (len − 3)/0.1)`** walks the route to the physical end point, which is drawn on the SVG.
6. **Fault mode** (`status ≠ 'Normal'`, e.g. `Open`): there is no device to match, so the code walks the route toward the farthest machine on the same line by `len − 1.5` m and marks the **break point** on the tray. Confidence is fixed at `0.9`.

**Worked example (Gi1/7):** TDR 45.75 m. The route to the Case Packer is 50 + 290 + 95 units = 435 units → 46.5 m, a residual of −0.8 m. Combined with `RIO ∈ expects(Case Packer)`, the posterior is ≈ 100% and the reported confidence **99.0%**.

**(c) Why a tray graph + Bayesian scoring?**

- Cables do not run in straight lines. They follow trays, risers and drops, so Euclidean distance would be wrong. Dijkstra on the real tray topology gives the *installed* length.
- A single TDR length is ambiguous when two machines sit at a similar distance. The **priors** add independent engineering knowledge: the line served by this cabinet, and the device type the fingerprint predicts. The result is a ranked, explainable probability instead of a hard guess.
- The ±5 m tolerance of IE-series TDR maps directly onto σ, so the confidence reflects the instrument's real accuracy.

---

## 3. AI device fingerprinting (`js/ai.js → vendorOf, fingerprint, suggestName`)

**(a) Algorithm.** A naive-Bayes evidence fusion over 10 classes, `CLASSES = ['PLC','HMI','RIO','VFD','SENSOR','CAMERA','GATEWAY','SAFETY','SERVER','SWITCH']`:

$$P(c \mid e) \propto P(c \mid \text{vendor}) \cdot \prod_{p \in \text{protos}} w_p(c) \cdot w_{\text{speed}}(c) \cdot w_{\text{CDP}}(c)$$

**(b) Step by step**

1. **O(1) OUI lookup.** `vendorOf(mac)` takes `mac.substring(0, 8).toUpperCase()` (e.g. `00:1B:1B`) and reads `NS.OUI[prefix]`, a plain object used as a hash map. The registry holds 19 real IEEE MA-L prefixes, among them:
   - Siemens `00:1B:1B` and `00:0E:8C`;
   - Rockwell `00:00:BC` and `00:1D:9C`;
   - SICK `00:06:77`, Cognex `00:D0:24`, Moxa `00:90:E8`;
   - Cisco `00:1B:54` and `00:00:0C`.

   A miss returns `{ code: 'UNK' }`.
2. **Prior.** `VENDOR_PRIOR[code]` gives `P(class | vendor)`, a portfolio prior. For example, SICK → `SENSOR .62`, `SAFETY .17`. Unknown vendors use the flat prior `FLAT` (0.1 each).
3. **Protocol signatures.** For each observed port in `p.protos`, every class is multiplied by `PROTO[port].w[class]`:

| Port | Signature (`PROTO[...].name`) | Strongest effect |
|---|---|---|
| `tcp/102` | S7comm (ISO-TSAP 102) | PLC ×4 |
| `udp/34964` | PROFINET CM / RPC | PLC/RIO ×1.6, VFD ×1.5 |
| `tcp/44818` | EtherNet/IP explicit | field classes ×1.1–1.3 |
| `udp/2222` | EtherNet/IP implicit I/O | **RIO ×3.2**, VFD ×2.0 |
| `tcp/502` | Modbus TCP | GATEWAY ×2.2, PLC ×1.6 |
| `tcp/4840` | OPC UA | SERVER ×2.5, PLC ×2.0 |
| `udp/47808` | BACnet/IP | GATEWAY ×2 |

4. **Link evidence.**
   - Speed matching `/100$/` (100 Mb/s) → SERVER and SWITCH ×0.3.
   - 1 Gb/s → SERVER, SWITCH and CAMERA ×1.8.
   - No CDP neighbour → SWITCH ×0.2.
5. **Normalise** to probabilities and rank. The result is `{ vendor, ranked, best, protocols, evidence[] }`, and the UI prints the evidence trail.
6. **`suggestName(p, cls, vendorCode)`** builds `<AREA>-<TYPE_CODE>-<VENDOR>-<NN>`:
   - `AREA` comes from the cabinet id (`CAB-L2-01 → L2`);
   - `TYPE_CODE` comes from `NS.TYPE_CODE` (`RIO`, `SNS`, `PLC`…);
   - `NN` is one more than the highest number already used by the register (`NS.DEVICES`) or by adopted names (`NS.State.adopted`).

   Example results: `L2-RIO-RA-01`, `L2-SNS-SICK-01`, `L2-PLC-SIE-01`.

**Reference results:**

| Port | Vendor | Evidence | Top class (posterior) |
|---|---|---|---|
| Gi1/7 | Rockwell | `udp/2222`, `tcp/44818`, 100 Mb/s | Remote I/O (52%) |
| Gi1/8 | SICK | `tcp/44818`, 100 Mb/s | Sensor / Code Reader (67%) |
| Gi1/9 | Siemens | `tcp/102`, `udp/34964`, 100 Mb/s | PLC (84%) |

**(c) Why naive Bayes with hand-set likelihoods?**

- **There is no training set.** Every plant's undocumented devices are different. Priors from vendor portfolios and protocol semantics encode *domain knowledge* that is valid across plants.
- **Explainability is mandatory in OT.** Each multiplication is a human-readable piece of evidence (`tcp/102 → S7comm`). An engineer can challenge it, which a black-box classifier does not allow.
- **Passive only.** Fingerprinting uses MAC, ARP and SPAN data that already exist. It never port-scans a live PLC, because active scans can crash older controllers. This is a common safety rule on OT networks and is consistent with the risk-based approach of ISA/IEC 62443.
- **O(1) OUI lookup** keeps it instant even for thousands of MACs.

---

## 4. Client-side computer vision (`js/vision.js → analyze`)

Constants: `AW = 640` (analysis width), `CELL = 20` px, `BINS = 8`, `EDGE_T = 70`, `TZ = 0.42`.

```mermaid
flowchart LR
    A["Image / Canvas<br/>drawImage → 640 px wide"] --> B["Luminance<br/>0.299R + 0.587G + 0.114B"]
    B --> C["3×3 Gaussian blur"]
    C --> D["Sobel Gx, Gy<br/>|∇| > 70 → edge"]
    D --> E["Structure tensor 5×5<br/>coherence ≥ 0.55 → orientation vote"]
    E --> F["Per 20 px cell:<br/>density, entropy Hn,<br/>off-axis oa, horizontal hz"]
    F --> G["Cell score = disorder × texture"]
    G --> H["Adaptive threshold<br/>(worst 20%) → connected components"]
    H --> I["Tangle-zone boxes<br/>+ equipment boxes"]
    G --> J["Tangle Index 0–100"]
    I --> K["HSV colour census<br/>inside tangle cells"]
    J --> L["CTQ probabilities →<br/>est. DPMO → σ"]
    K --> L
```

### 4.1 Edge density (Sobel gradient)

**(a)** Sobel kernels on the blurred luminance `B`:

$$G_x = \begin{bmatrix}-1&0&1\\-2&0&2\\-1&0&1\end{bmatrix} * B,\quad G_y = \begin{bmatrix}-1&-2&-1\\0&0&0\\1&2&1\end{bmatrix} * B,\quad |\nabla| = \sqrt{G_x^2+G_y^2}$$

**(b)** The image is drawn to a 640-px-wide canvas and read with `getImageData` (`willReadFrequently: true`). The code then builds the luminance array `L`, applies the 3×3 Gaussian `B = (1 2 1; 2 4 2; 1 2 1)/16`, and computes `GX`, `GY` and `mag`. A pixel is an edge when `mag > EDGE_T (70)`. Per-cell **edge density** is `dens = edgePixels / CELL²`, and the global density is `edges / n`.

**(c)** A Gaussian pre-blur suppresses JPEG blocks and sensor noise, which would otherwise create false "chaos". Sobel is the cheapest gradient operator with built-in smoothing. 640 px is the smallest width at which 2–4 mm patch cords in a phone photo remain more than one pixel wide, and analysis stays under about 100 ms in the browser.

### 4.2 Shannon orientation entropy & Tangle Index

**(a)** For the line-like edge pixels in a cell, build an 8-bin histogram of orientation θ ∈ [0, π), weighted by gradient magnitude, with bins **centred on 0° and 90°**:

$$H_n = \frac{-\sum_{b=1}^{8} p_b \ln p_b}{\ln 8}, \qquad oa = 1 - \frac{h_0 + h_4}{\sum h}, \qquad hz = \frac{h_4}{\sum h}$$

$$\text{disorder} = 0.55\,\text{clamp}\!\left(\frac{H_n-0.5}{0.4}\right) + 0.45\,\text{clamp}\!\left(\frac{oa-0.25}{0.45}\right), \quad \text{score} = \text{disorder} \times \min\!\left(1, \frac{dens}{0.16}\right)$$

$$\text{TangleIndex} = 100\left[0.55\,\min\!\left(1,\frac{\overline{score}}{0.55}\right) + 0.45\,\min\!\left(1,\frac{\text{tangleShare}}{0.4}\right)\right]$$

**(b) Key steps**

- **Structure-tensor gate.** For each edge pixel, the code sums `Jxx = ΣGx²`, `Jyy = ΣGy²` and `Jxy = ΣGxGy` over a 5×5 window.

  $$\text{coherence} = \frac{\sqrt{(J_{xx}-J_{yy})^2 + 4J_{xy}^2}}{J_{xx}+J_{yy}}$$

  Only pixels with `coherence ≥ 0.55` vote, with dominant orientation `θ = ½·atan2(2Jxy, Jxx − Jyy)`.
- **Bin centring.** `a = ((θ + π/16) mod π)`, so that 0° and 180° fall in the same bin.
- `tangleShare` = fraction of all cells with `score > TZ (0.42)`.
- `meanScore` = mean score over textured cells (`dens > 0.05`).

**(c) Why entropy, plus these two fixes?**

- Organised cabling follows ducts, so its edge orientations concentrate in 1–2 bins and entropy is low. Spaghetti cabling spreads across all bins. Shannon entropy is the standard measure of "how spread" a distribution is, and it is scale-free.
- **Off-axis share** adds a second, physically meaningful cue: ducts and racks are horizontal or vertical, while tangles are diagonal.
- Two defects were found and fixed during development (see `DEV_JOURNAL.md`):
  1. Without bin centring, a vertical cable split across bins 0 and 7 and inflated entropy.
  2. Without the coherence gate, isotropic port holes looked like tangles.

  After both fixes the demo renders score **88** (As-Is) and **0** (5S).

### 4.3 Colour census & bounding boxes

**(a)** Colours are clustered by HSV rule-based classification (`rgb2hsv` → `colorClass(h, s, v)`) into 8 classes: `Gray, Yellow, Orange, Blue, Green, Red, Violet, White`.

- Dark pixels (`v < 0.16`) are ignored.
- Low saturation (`s < 0.22`) maps to Gray, or to White when `v > 0.82`.
- Otherwise the hue range decides, e.g. Orange `15–38°` and Yellow `38–70°`.

**(b) Bounding boxes**

- **Tangle zones.** An adaptive threshold `zThr = max(0.42, 80th percentile of textured-cell scores)` selects the *worst 20%* of cells. A 4-connected flood fill (`blobs(pred, minCells=3)`) groups them, and the 8 largest components become red/amber boxes labelled `TZn tangle xx%`.
- **Equipment zones.** These are cells that are dense (`dens > 0.12`), axis-aligned (`oa < 0.32`), ordered (`Hn < 0.72`), have a strong horizontal component (`hz > 0.25`, i.e. rack units or device fronts) and sit in a calm 3×3 neighbourhood (`nb < 0.18`). Components with at least 4 cells become cyan `EQn` boxes.
- The colour census is computed **only inside tangle cells**, sampling every second pixel. Its gray share feeds the `Color-compliant` CTQ probability.

**CTQ mapping:** `tq = (Tangle/100)^1.6`.

| CTQ | Probability |
|---|---|
| Routed in tray | 0.9·tq |
| Bend radius OK | 0.6·tq |
| Color-compliant | 0.05 + 0.9·gray·Tangle/100 |
| Labeled | 0.65 / 0.30 / 0.05 by band |
| Documented | 0.5·Labeled |

DPMO = mean(p) × 10⁶, and σ comes from `NS.Sigma.level()`.

> **Implementation note (TIA-606):** TIA-606 identifies *termination fields* by colour. It does not mandate cable-jacket colours. The census therefore reports the share of gray/unknown jackets against the **site convention in `NS.COLORS`**, not a TIA-606 compliance verdict.

**(c) Why heuristics instead of a deep model or cloud API?**

- No image leaves the device. Cabinet photos can reveal network layouts, which is sensitive on OT sites.
- It works on air-gapped networks with zero downloads (no 20–100 MB model weights).
- Every number on screen (entropy, off-axis %, zone score) is inspectable and tunable by an engineer.
- It is a *screening* tool to rank panels before a physical CTQ audit, and the UI says so explicitly.

---

## 5. Poka-Yoke interlock & 5S SOP generator (`js/playbook.js`)

### 5.1 Interlock decision logic

**(a)** A **pure decision function** `interlock(cable, state, permit, verified)` returns `{ allow, reason }`.

> **Implementation note:** this is *not* a dependency-graph traversal. Criticality is a pre-computed flag, `device.critical`, set in the asset register `NS.DEVICES` for PLCs, drives, remote I/O, safety devices, servers and switch uplinks. The line state comes from `NS.State.lineState[zone]`. Downstream dependencies, such as a line switch whose uplink feeds every device on that line, are captured by marking that uplink `critical: true`.

```mermaid
flowchart TD
    A["Request disconnect<br/>(cable)"] --> B{"device.critical ?"}
    B -- no --> OK1["ALLOW · NON_CRITICAL<br/>(confirmation dialog)"]
    B -- yes --> C{"lineState[zone]"}
    C -- RUNNING --> X1["BLOCK · LINE_RUNNING<br/>⛔ modal + audit log"]
    C -- STOPPED --> X2["BLOCK · NO_LOTO"]
    C -- LOTO --> D{"permit matches<br/>/^LOTO-\d{4}-\d{3,}$/ ?"}
    D -- no --> X3["BLOCK · BAD_PERMIT"]
    D -- yes --> E{"zero energy verified ?"}
    E -- no --> X4["BLOCK · ZERO_ENERGY_NOT_VERIFIED"]
    E -- yes --> OK2["ALLOW · LOTO_OK<br/>State.disconnected[id] = true"]
```

**(b) Runtime flow**

1. `requestDisconnect(c)` first calls `interlock(c, state, null, false)` to pick the dialog: block, confirm, or permit form.
2. On *Authorize* it calls `interlock` again with the typed permit and the checkbox value.
3. Every decision goes to `log()`, which writes the `#auditLog` audit trail with an `en-US` 24-hour timestamp.
4. `done(c)` sets `NS.State.disconnected[c.id] = true`. `reconnect(c)` deletes it and asks for a TDR re-baseline.

**(c) Why a pure function?** A safety rule must be **deterministic and testable**. The same inputs always give the same decision, with no hidden UI state, which makes it unit-testable in isolation. It is exposed as `NS.Playbook.interlock`, and the automated browser tests exercise all three paths: RUNNING → block, bad permit → block, LOTO + permit + zero-energy → allow. The design mirrors the hardware principle of ISO 14119 interlocks and OSHA 1910.147 LOTO: *prevent* the error rather than warn about it.

### 5.2 5S SOP generator & QR encoding

**(b)** `sop(c)` assembles, for the selected cable:

- **Route string:** `switch port → PP-<cab>-A:<nn> → tray → drop @ machine → device`. The patch-port number comes from `patchPort(c)`, which is the index among the cabinet's field cables. The route length comes from `NS.AI.route()`, i.e. Dijkstra.
- **Five steps** (Seiri → Shitsuke), with **exact IOS commands** for that port: `show interfaces <port> status`, `test cable-diagnostics tdr interface <port>`, and `description <device> | <cable-id>`.
- **Colour standard** `NS.COLORS[c.std]` and the bend-radius rule (≥ 4 × OD).
- **QR payload**, a pipe-delimited ASCII record:
  ```
  NETSIGMA|<cableId>|<switch>:<port>|<deviceName>|<ip|n/a>|<COLOR>|<CRITICAL|STD>
  e.g. NETSIGMA|L2-01-C01|IE3300-L2-PKG-01:Gi1/3|L2-PLC-RA-01|10.10.30.10|BLUE|CRITICAL
  ```
  It is rendered by `qrcodejs` with error-correction level **M** (`QRCode.CorrectLevel.M`). If the CDN is unreachable, a fallback message is shown.

**(c) Why pipe-delimited text instead of JSON or a URL?**

- It is short, which means a lower QR version and denser, more reliable scanning on small cable labels.
- It is human-readable when scanned with any phone, with no app and no network required.
- It contains no URL, so scanning a label never sends data off-site.
- Level M (about 15% recovery) balances data density against dirt and abrasion on factory labels.

---

## 6. Supporting algorithms

| Algorithm | Where | Purpose |
|---|---|---|
| **mulberry32 PRNG** | `NS.rng` (`data.js`) | Deterministic seeds (`1000 + ci·97` per cabinet, `42` for MTTR, `3141`/`515` for vision renders), so every visitor sees identical numbers |
| **Box-Muller transform** | `NS.buildMTTR` | Gaussian MTTR samples from uniform PRNG output |
| **Equal-arc-length resampling + linear interpolation** | `resample(pts, 56)` (`simulation.js`) | Morph spaghetti Bézier paths into orthogonal duct routes smoothly (As-Is ⇄ To-Be) |
| **Greedy label placement with collision test** | `marker()` (`floorplan.js`) | Try 7 candidate positions per label and keep the first that doesn't overlap `layer._rects` |
| **Nice-number axis** | `NS.Charts.pareto` | Readable tick steps (0, 300, 600, 900, 1,200) |

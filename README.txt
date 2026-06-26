Sequential Circuit Design Automation System

Supported scope
- Two state bits: Q1 and Q0 (at most four states)
- One input: X
- One output: Z
- State labels: A/B/C/D or 00/01/10/11
- Flip-Flops: JK, D, T
- Models: Mealy and Moore

Open index.html directly in a browser, or deploy this folder as a Render Static Site.
No build command, package, CDN, or server is required. The publish directory is the
folder containing index.html.

Blank state/input combinations are treated as don't care. In a K-map cell, X means
don't care; in an equation, X is the input variable and X' is its complement.

Moore limitation
The table must assign the same Z to both X values of a present state. If it does not,
the UI displays: "Moore output must depend only on present state. This table has
inconsistent Z for the same state."

Files
- index.html: static UI
- style.css: layout and visual design
- app.js: truth tables, excitation tables, K-map minimization, equations, and SVG circuits

Presentation features
- Logic Audit verifies every constrained K-map cell against the simplified equations.
- Output 2 uses ANSI-style AND/OR/NOT symbols, aligned orthogonal wire tracks,
  explicit constant sources, and solid Q/Q' feedback paths.
- Output 3 generates a Mealy/Moore state transition diagram from the input table.
- Output 4 provides a timing trace simulator. It uses the current state table,
  an initial state, and an X input sequence to show CLK, X, Q1, Q0, Z waveforms.
- Coverage analysis reports specified combinations, missing don't-care cells,
  reachable states, and unreachable used states.
- Design Doctor gives a score and checklist for equation audit, model consistency,
  table coverage, reachability, and timing-trace completeness.

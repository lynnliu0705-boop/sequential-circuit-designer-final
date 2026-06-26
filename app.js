"use strict";

const DEFAULT_ROWS = [
  { ps: "A", x: "0", ns: "A", z: "0" },
  { ps: "A", x: "1", ns: "B", z: "0" },
  { ps: "B", x: "0", ns: "C", z: "1" },
  { ps: "B", x: "1", ns: "A", z: "0" },
  { ps: "C", x: "0", ns: "A", z: "1" },
  { ps: "C", x: "1", ns: "C", z: "1" },
];

const FULL_CYCLE_ROWS = [
  { ps: "00", x: "0", ns: "00", z: "0" },
  { ps: "00", x: "1", ns: "01", z: "0" },
  { ps: "01", x: "0", ns: "10", z: "0" },
  { ps: "01", x: "1", ns: "11", z: "1" },
  { ps: "10", x: "0", ns: "11", z: "1" },
  { ps: "10", x: "1", ns: "00", z: "0" },
  { ps: "11", x: "0", ns: "01", z: "1" },
  { ps: "11", x: "1", ns: "10", z: "1" },
];

const GRAY_COLS = [
  { label: "00", q0: 0, x: 0 },
  { label: "01", q0: 0, x: 1 },
  { label: "11", q0: 1, x: 1 },
  { label: "10", q0: 1, x: 0 },
];

const STATE_BITS = Object.freeze({ A: [0, 0], B: [0, 1], C: [1, 0], D: [1, 1] });
const MOORE_WARNING = "Moore output must depend only on present state. This table has inconsistent Z for the same state.";

function stateBits(value) {
  const label = String(value ?? "").trim().toUpperCase();
  if (STATE_BITS[label]) return [...STATE_BITS[label]];
  if (/^[01]{2}$/.test(label)) return [Number(label[0]), Number(label[1])];
  return null;
}

function normalizeBit(value, allowDontCare = true) {
  const bit = String(value ?? "").trim().toUpperCase();
  if (bit === "0" || bit === "1") return Number(bit);
  if (allowDontCare && ["", "X", "-", "DC"].includes(bit)) return "X";
  return null;
}

function stateIndex(q1, q0, x) {
  return (q1 << 2) | (q0 << 1) | x;
}

function indexBits(index) {
  return { q1: (index >> 2) & 1, q0: (index >> 1) & 1, x: index & 1 };
}

function rcToIndex(row, column) {
  const gray = GRAY_COLS[column];
  return stateIndex(row, gray.q0, gray.x);
}

function indexToRC(index) {
  const { q1, q0, x } = indexBits(index);
  return [q1, GRAY_COLS.findIndex((column) => column.q0 === q0 && column.x === x)];
}

function excitationJK(q, nextQ) {
  if (q === 0 && nextQ === 0) return { J: 0, K: "X" };
  if (q === 0 && nextQ === 1) return { J: 1, K: "X" };
  if (q === 1 && nextQ === 0) return { J: "X", K: 1 };
  return { J: "X", K: 0 };
}

function valuesToCells(values) {
  return [0, 1].map((row) => GRAY_COLS.map((_, column) => {
    const value = values[rcToIndex(row, column)];
    return value === 0 || value === 1 ? String(value) : "X";
  }));
}

function implicantTerm(indices) {
  const names = ["Q1", "Q0", "X"];
  const literals = [];
  for (let bit = 2; bit >= 0; bit -= 1) {
    const values = [...indices].map((index) => (index >> bit) & 1);
    if (values.every((value) => value === values[0])) {
      const name = names[2 - bit];
      literals.push(values[0] ? name : `${name}'`);
    }
  }
  return literals.length ? literals.join("·") : "1";
}

function groupRects(rows, columns) {
  const sortedRows = [...rows].sort((a, b) => a - b);
  const sortedColumns = [...columns].sort((a, b) => a - b);
  const columnParts = sortedColumns.length === 2 && sortedColumns[0] === 0 && sortedColumns[1] === 3
    ? [[0], [3]]
    : [sortedColumns];
  return columnParts.map((part) => ({
    r1: sortedRows[0],
    c1: part[0],
    r2: sortedRows[sortedRows.length - 1],
    c2: part[part.length - 1],
  }));
}

function enumerateImplicants(ones, dontCares) {
  const valid = new Set([...ones, ...dontCares]);
  const oneList = [...ones].sort((a, b) => a - b);
  const rowGroups = [[0], [1], [0, 1]];
  const columnGroups = [];
  for (const size of [1, 2, 4]) {
    if (size === 4) columnGroups.push([0, 1, 2, 3]);
    else for (let start = 0; start < 4; start += 1) {
      columnGroups.push(Array.from({ length: size }, (_, offset) => (start + offset) % 4));
    }
  }

  const seen = new Set();
  const implicants = [];
  for (const rows of rowGroups) {
    for (const columns of columnGroups) {
      const indices = new Set();
      for (const row of rows) for (const column of columns) indices.add(rcToIndex(row, column));
      const key = [...indices].sort((a, b) => a - b).join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      if (![...indices].every((index) => valid.has(index))) continue;
      if (![...indices].some((index) => ones.has(index))) continue;

      let coverMask = 0;
      oneList.forEach((index, position) => {
        if (indices.has(index)) coverMask |= 1 << position;
      });
      const term = implicantTerm(indices);
      implicants.push({
        indices,
        term,
        literals: term === "1" ? [] : term.split("·"),
        literalCount: term === "1" ? 0 : term.split("·").length,
        area: indices.size,
        coverMask,
        rects: groupRects(rows, columns),
      });
    }
  }
  return implicants;
}

function compareCost(left, right) {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function termOrder(left, right) {
  if (left.literalCount !== right.literalCount) return left.literalCount - right.literalCount;
  return right.term.localeCompare(left.term, "en");
}

function minimizeKMap(values) {
  const ones = new Set();
  const dontCares = new Set();
  values.forEach((value, index) => {
    if (value === 1) ones.add(index);
    else if (value === "X") dontCares.add(index);
  });
  if (ones.size === 0) return { expression: "0", terms: [], groups: [], selected: [] };

  const oneList = [...ones].sort((a, b) => a - b);
  const fullMask = (1 << oneList.length) - 1;
  const implicants = enumerateImplicants(ones, dontCares);
  const bestByMask = new Map([[0, { terms: [], cost: [0, 0, 0] }]]);
  for (let mask = 0; mask <= fullMask; mask += 1) {
    const current = bestByMask.get(mask);
    if (!current) continue;
    for (const implicant of implicants) {
      const nextMask = mask | implicant.coverMask;
      if (nextMask === mask) continue;
      const terms = [...current.terms, implicant];
      const cost = [
        terms.length,
        terms.reduce((sum, term) => sum + term.literalCount, 0),
        -terms.reduce((sum, term) => sum + term.area, 0),
      ];
      const old = bestByMask.get(nextMask);
      if (!old || compareCost(cost, old.cost) < 0) bestByMask.set(nextMask, { terms, cost });
    }
  }

  const terms = [...(bestByMask.get(fullMask)?.terms ?? [])].sort(termOrder);
  const selectedKeys = new Set();
  terms.forEach((term) => term.indices.forEach((index) => selectedKeys.add(indexToRC(index).join("-"))));
  return {
    expression: terms.map((term) => term.term).join(" + ") || "0",
    terms,
    groups: terms.map((term) => ({ term: term.term, rects: term.rects })),
    selected: [...selectedKeys].map((key) => key.split("-").map(Number)),
  };
}

function makeFunction(name, values, note) {
  const minimized = minimizeKMap(values);
  return {
    name,
    values: [...values],
    expression: minimized.expression,
    title: `${name} = ${minimized.expression}`,
    cells: valuesToCells(values),
    terms: minimized.terms,
    groups: minimized.groups,
    selected: minimized.selected,
    note,
  };
}

function generateDesign(rows, type = "JK", model = "Mealy") {
  const ffType = ["JK", "D", "T"].includes(type) ? type : "JK";
  const outputModel = model === "Moore" ? "Moore" : "Mealy";
  const warnings = [];
  const transitions = Array(8).fill(null);

  rows.forEach((row, rowNumber) => {
    const raw = { ps: row.ps ?? "", x: row.x ?? "", ns: row.ns ?? "", z: row.z ?? "" };
    if (!Object.values(raw).some((value) => String(value).trim())) return;
    const present = stateBits(raw.ps);
    const next = stateBits(raw.ns);
    const x = normalizeBit(raw.x, false);
    const z = normalizeBit(raw.z, true);
    if (!present || !next || x === null || z === null || z === undefined) {
      warnings.push(`Row ${rowNumber + 1} is invalid and was ignored.`);
      return;
    }
    const index = stateIndex(present[0], present[1], x);
    if (transitions[index]) warnings.push(`Duplicate state/input at row ${rowNumber + 1}; the last row was used.`);
    transitions[index] = { q1: present[0], q0: present[1], x, n1: next[0], n0: next[1], z };
  });

  const functionValues = Object.fromEntries(
    ["J1", "K1", "J0", "K0", "D1", "D0", "T1", "T0", "Z"].map((name) => [name, Array(8).fill("X")]),
  );
  const nextStateTable = [];
  const jkExcitationTable = [];
  const dExcitationTable = [];
  const tExcitationTable = [];
  const zTruthTable = [];

  transitions.forEach((transition, index) => {
    const bits = indexBits(index);
    if (!transition) {
      nextStateTable.push({ ...bits, n1: "X", n0: "X", specified: false });
      jkExcitationTable.push({ ...bits, J1: "X", K1: "X", J0: "X", K0: "X" });
      dExcitationTable.push({ ...bits, D1: "X", D0: "X" });
      tExcitationTable.push({ ...bits, T1: "X", T0: "X" });
      zTruthTable.push({ ...bits, Z: "X" });
      return;
    }
    const q1Excitation = excitationJK(transition.q1, transition.n1);
    const q0Excitation = excitationJK(transition.q0, transition.n0);
    functionValues.J1[index] = q1Excitation.J;
    functionValues.K1[index] = q1Excitation.K;
    functionValues.J0[index] = q0Excitation.J;
    functionValues.K0[index] = q0Excitation.K;
    functionValues.D1[index] = transition.n1;
    functionValues.D0[index] = transition.n0;
    functionValues.T1[index] = transition.q1 ^ transition.n1;
    functionValues.T0[index] = transition.q0 ^ transition.n0;
    if (outputModel === "Mealy") functionValues.Z[index] = transition.z;
    nextStateTable.push({ ...bits, n1: transition.n1, n0: transition.n0, specified: true });
    jkExcitationTable.push({ ...bits, J1: q1Excitation.J, K1: q1Excitation.K, J0: q0Excitation.J, K0: q0Excitation.K });
    dExcitationTable.push({ ...bits, D1: transition.n1, D0: transition.n0 });
    tExcitationTable.push({ ...bits, T1: transition.q1 ^ transition.n1, T0: transition.q0 ^ transition.n0 });
    zTruthTable.push({ ...bits, Z: transition.z });
  });

  if (outputModel === "Moore") {
    const outputByState = new Map();
    const conflictingStates = new Set();
    transitions.forEach((transition) => {
      if (!transition || transition.z === "X") return;
      const key = `${transition.q1}${transition.q0}`;
      if (outputByState.has(key) && outputByState.get(key) !== transition.z) conflictingStates.add(key);
      else if (!outputByState.has(key)) outputByState.set(key, transition.z);
    });
    if (conflictingStates.size) warnings.push(MOORE_WARNING);
    for (let index = 0; index < 8; index += 1) {
      const { q1, q0 } = indexBits(index);
      const state = `${q1}${q0}`;
      functionValues.Z[index] = conflictingStates.has(state) ? "X" : (outputByState.get(state) ?? "X");
      zTruthTable[index].Z = functionValues.Z[index];
    }
  }

  const allFunctions = {
    J1: makeFunction("J1", functionValues.J1, "JK excitation for Q1 (J input)."),
    K1: makeFunction("K1", functionValues.K1, "JK excitation for Q1 (K input)."),
    J0: makeFunction("J0", functionValues.J0, "JK excitation for Q0 (J input)."),
    K0: makeFunction("K0", functionValues.K0, "JK excitation for Q0 (K input)."),
    D1: makeFunction("D1", functionValues.D1, "D1 = Q1+"),
    D0: makeFunction("D0", functionValues.D0, "D0 = Q0+"),
    T1: makeFunction("T1", functionValues.T1, "T1 = Q1 XOR Q1+"),
    T0: makeFunction("T0", functionValues.T0, "T0 = Q0 XOR Q0+"),
    Z: makeFunction("Z", functionValues.Z, outputModel === "Moore" ? "Moore: Z depends only on present state." : "Mealy: Z may depend on present state and X."),
  };
  const names = ffType === "JK" ? ["J1", "K1", "J0", "K0", "Z"] : ffType === "D" ? ["D1", "D0", "Z"] : ["T1", "T0", "Z"];
  const functions = Object.fromEntries(names.map((name) => [name, allFunctions[name]]));
  const equationRows = names.map((name) => ({
    group: name === "Z" ? "Output" : `FF for Q${name.endsWith("1") ? "1" : "0"}`,
    input: name,
    equation: `${name} = ${functions[name].expression}`,
  }));

  return {
    type: ffType,
    model: outputModel,
    vars: "State Variables: Q1   Q0",
    rows: equationRows,
    functions,
    kmaps: functions,
    warnings,
    transitions: transitions.map((transition, index) => transition ? { ...transition, index } : null),
    tables: { nextState: nextStateTable, JK: jkExcitationTable, D: dExcitationTable, T: tExcitationTable, Z: zTruthTable },
  };
}

function auditDesign(data) {
  let constrainedCells = 0;
  const failures = [];
  Object.values(data.functions).forEach((fn) => {
    fn.values.forEach((expected, index) => {
      if (expected === "X") return;
      constrainedCells += 1;
      const actual = fn.expression === "1" || fn.terms.some((term) => term.indices.has(index)) ? 1 : 0;
      if (actual !== expected) failures.push(`${fn.name}@${index}`);
    });
  });
  return { passed: failures.length === 0, constrainedCells, failures };
}

function bitsToStateName(q1, q0, withBits = true) {
  const bits = `${q1}${q0}`;
  const name = ({ "00": "A", "01": "B", "10": "C", "11": "D" })[bits] ?? bits;
  return withBits ? `${name} / ${bits}` : name;
}

function analyzeDesign(data, start = "A") {
  const specified = data.transitions.filter(Boolean);
  const missing = data.transitions
    .map((transition, index) => transition ? null : indexBits(index))
    .filter(Boolean)
    .map((bits) => `${bitsToStateName(bits.q1, bits.q0, false)}, X=${bits.x}`);
  const startBits = stateBits(start) ?? [0, 0];
  const reachable = new Set([`${startBits[0]}${startBits[1]}`]);
  const queue = [`${startBits[0]}${startBits[1]}`];
  while (queue.length) {
    const state = queue.shift();
    for (const x of [0, 1]) {
      const transition = data.transitions[stateIndex(Number(state[0]), Number(state[1]), x)];
      if (!transition) continue;
      const next = `${transition.n1}${transition.n0}`;
      if (!reachable.has(next)) {
        reachable.add(next);
        queue.push(next);
      }
    }
  }
  const usedStates = new Set();
  specified.forEach((transition) => {
    usedStates.add(`${transition.q1}${transition.q0}`);
    usedStates.add(`${transition.n1}${transition.n0}`);
  });
  const unreachable = [...usedStates].filter((state) => !reachable.has(state));
  return {
    specifiedCount: specified.length,
    missingCount: 8 - specified.length,
    missing,
    reachable: [...reachable].sort(),
    unreachable: unreachable.sort(),
    coveragePercent: Math.round((specified.length / 8) * 100),
  };
}

function simulateTrace(data, start = "A", sequence = "01011010") {
  const startBits = stateBits(start) ?? [0, 0];
  const cleanSequence = String(sequence).replace(/[^01]/g, "");
  const rows = [];
  let q1 = startBits[0];
  let q0 = startBits[1];
  for (let clock = 0; clock < cleanSequence.length; clock += 1) {
    const x = Number(cleanSequence[clock]);
    const index = stateIndex(q1, q0, x);
    const transition = data.transitions[index];
    const present = bitsToStateName(q1, q0);
    const z = data.model === "Moore"
      ? data.functions.Z.values[stateIndex(q1, q0, 0)]
      : (transition?.z ?? "X");
    if (!transition) {
      rows.push({ clock, present, q1, q0, x, z: z ?? "X", next: "X / don't care", n1: "X", n0: "X", status: "Missing transition: treated as don't care; trace stops here." });
      break;
    }
    rows.push({
      clock,
      present,
      q1,
      q0,
      x,
      z: z ?? "X",
      next: bitsToStateName(transition.n1, transition.n0),
      n1: transition.n1,
      n0: transition.n0,
      status: "OK",
    });
    q1 = transition.n1;
    q0 = transition.n0;
  }
  return rows;
}

function isOrthogonalPolyline(points) {
  const coordinates = String(points).trim().split(/\s+/).map((pair) => pair.split(",").map(Number));
  return coordinates.every((point, index) => index === 0
    || point[0] === coordinates[index - 1][0]
    || point[1] === coordinates[index - 1][1]);
}

const stateRowsEl = document.getElementById("stateRows");
const equationRowsEl = document.getElementById("equationRows");
const kmapTabsEl = document.getElementById("kmapTabs");
const kmapBodyEl = document.getElementById("kmapBody");
const kmapEquationEl = document.getElementById("kmapEquation");
const equationModeLabel = document.getElementById("equationModeLabel");
const stateVarsLabel = document.getElementById("stateVarsLabel");
const modeNote = document.getElementById("modeNote");
const logicAuditEl = document.getElementById("logicAudit");
const circuitLayer = document.getElementById("circuitLayer");
const circuitSvg = document.getElementById("circuitSvg");
const stateGraphLayer = document.getElementById("stateGraphLayer");
const stateGraphCaption = document.getElementById("stateGraphCaption");
const traceStartEl = document.getElementById("traceStart");
const traceInputEl = document.getElementById("traceInput");
const traceSummaryEl = document.getElementById("traceSummary");
const traceRowsEl = document.getElementById("traceRows");
const traceWaveSvg = document.getElementById("traceWaveSvg");
const doctorScoreEl = document.getElementById("doctorScore");
const doctorChecksEl = document.getElementById("doctorChecks");
let activeKmap = "J1";
let currentData = null;
let zoom = 1;

function escapeHtml(value) {
  return String(value).replace(/[&<>\"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;" }[character]));
}

function loadStateRows(rows = DEFAULT_ROWS) {
  stateRowsEl.innerHTML = rows.map((row, index) => `
    <tr>
      <td><input class="state-input" data-field="ps" data-row="${index}" value="${escapeHtml(row.ps)}" aria-label="Present state row ${index + 1}" /></td>
      <td><input class="state-input" data-field="x" data-row="${index}" value="${escapeHtml(row.x)}" aria-label="X row ${index + 1}" /></td>
      <td><input class="state-input" data-field="ns" data-row="${index}" value="${escapeHtml(row.ns)}" aria-label="Next state row ${index + 1}" /></td>
      <td><input class="state-input" data-field="z" data-row="${index}" value="${escapeHtml(row.z)}" aria-label="Z row ${index + 1}" /></td>
    </tr>`).join("");
}

function readStateRows() {
  return [...stateRowsEl.querySelectorAll("tr")].map((row) => {
    const read = (field) => row.querySelector(`[data-field="${field}"]`)?.value.trim() ?? "";
    return { ps: read("ps"), x: read("x"), ns: read("ns"), z: read("z") };
  });
}

function renderEquations(data) {
  currentData = data;
  equationModeLabel.textContent = "(Auto Simplified)";
  stateVarsLabel.textContent = data.vars;
  document.getElementById("teacherBadge").textContent = data.model;
  const scope = "支援：2-bit state、1 input X、1 output Z、JK/D/T；未填組合視為 don't care。";
  modeNote.textContent = data.warnings.length ? `${scope} ${data.warnings.join(" ")}` : scope;
  modeNote.classList.toggle("has-error", data.warnings.length > 0);
  const audit = auditDesign(data);
  logicAuditEl.className = `logic-audit ${audit.passed ? "audit-pass" : "audit-fail"}`;
  logicAuditEl.innerHTML = audit.passed
    ? `<span class="audit-icon">✓</span><span><b>Logic Audit passed</b><small>${audit.constrainedCells} constrained truth-table cells match the simplified equations.</small></span>`
    : `<span class="audit-icon">!</span><span><b>Logic Audit failed</b><small>${escapeHtml(audit.failures.join(", "))}</small></span>`;
  equationRowsEl.innerHTML = data.rows.map((row, index, rows) => {
    const firstInGroup = rows.findIndex((candidate) => candidate.group === row.group) === index;
    const count = rows.filter((candidate) => candidate.group === row.group).length;
    const groupCell = firstInGroup ? `<td class="group-cell" rowspan="${count}">${escapeHtml(row.group)}</td>` : "";
    return `<tr>${groupCell}<td>${escapeHtml(row.input)}</td><td class="eq">${escapeHtml(row.equation)}</td></tr>`;
  }).join("");
}

function renderKmapTabs(data) {
  const names = Object.keys(data.kmaps);
  if (!names.includes(activeKmap)) activeKmap = names[0];
  kmapTabsEl.innerHTML = names.map((name) => `<button type="button" class="${name === activeKmap ? "active" : ""}" data-kmap="${name}">${name}</button>`).join("");
}

function renderKmap(data) {
  const map = data.kmaps[activeKmap];
  if (!map) return;
  const selected = new Set(map.selected.map(([row, column]) => `${row}-${column}`));
  kmapBodyEl.innerHTML = [0, 1].map((q1) => {
    const cells = GRAY_COLS.map((column, columnIndex) => {
      const value = map.cells[q1][columnIndex];
      const valueClass = value === "1" ? "one" : value === "X" ? "dc" : "zero";
      return `<td class="${valueClass} ${selected.has(`${q1}-${columnIndex}`) ? "covered" : ""}" data-krow="${q1}" data-kcol="${columnIndex}" title="Q1=${q1}, Q0X=${column.label}">${value}</td>`;
    }).join("");
    return `<tr><th>${q1}</th>${cells}</tr>`;
  }).join("");
  const groupSummary = map.groups.length ? `<div class="group-summary">圈選項：${map.groups.map((group) => escapeHtml(group.term)).join("、")}</div>` : "";
  kmapEquationEl.innerHTML = `${escapeHtml(map.title)}<br><span class="kmap-note">${escapeHtml(map.note)}</span>${groupSummary}`;
  requestAnimationFrame(() => drawKmapGroups(map));
}

function svgEl(name, attributes = {}, children = []) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
  children.forEach((child) => element.appendChild(child));
  return element;
}

function svgText(x, y, content, className = "label", anchor = "middle") {
  const element = svgEl("text", { x, y, class: className, "text-anchor": anchor });
  element.textContent = content;
  return element;
}

function drawKmapGroups(map) {
  const overlay = document.getElementById("kmapOverlay");
  const wrap = document.getElementById("kmapWrap");
  if (!overlay || !wrap) return;
  const wrapRect = wrap.getBoundingClientRect();
  overlay.setAttribute("viewBox", `0 0 ${Math.max(1, wrapRect.width)} ${Math.max(1, wrapRect.height)}`);
  overlay.innerHTML = "";
  const colors = ["#20a064", "#1d6fd6", "#d97706", "#8b5cf6", "#dc2626", "#0f766e"];
  map.groups.forEach((group, groupIndex) => {
    const color = colors[groupIndex % colors.length];
    group.rects.forEach((rect, rectIndex) => {
      const start = kmapBodyEl.querySelector(`td[data-krow="${rect.r1}"][data-kcol="${rect.c1}"]`);
      const end = kmapBodyEl.querySelector(`td[data-krow="${rect.r2}"][data-kcol="${rect.c2}"]`);
      if (!start || !end) return;
      const first = start.getBoundingClientRect();
      const last = end.getBoundingClientRect();
      const left = Math.min(first.left, last.left) - wrapRect.left + 6;
      const top = Math.min(first.top, last.top) - wrapRect.top + 6;
      const right = Math.max(first.right, last.right) - wrapRect.left - 6;
      const bottom = Math.max(first.bottom, last.bottom) - wrapRect.top - 6;
      overlay.appendChild(svgEl("rect", {
        x: left, y: top, width: Math.max(18, right - left), height: Math.max(18, bottom - top),
        rx: 20, ry: 20, class: "kmap-group-box", style: `--group-color:${color}`,
      }));
      if (rectIndex === 0) {
        const label = svgText(left + 12, Math.max(16, top - 8), group.term, "kmap-group-label", "start");
        label.setAttribute("style", `fill:${color}`);
        overlay.appendChild(label);
      }
    });
  });
}

function wire(points, arrow = false, className = "wire") {
  if (!isOrthogonalPolyline(points)) throw new Error(`Circuit wire is not orthogonal: ${points}`);
  const attributes = { points, class: className, fill: "none" };
  if (arrow) attributes["marker-end"] = "url(#arrow)";
  circuitLayer.appendChild(svgEl("polyline", attributes));
}

function nodeDot(x, y) {
  circuitLayer.appendChild(svgEl("circle", { cx: x, cy: y, r: 3.5, class: "dot" }));
}

function drawAndGate(x, centerY, term) {
  const top = centerY - 17;
  circuitLayer.appendChild(svgEl("path", {
    d: `M${x},${top} L${x + 28},${top} A17,17 0 0 1 ${x + 28},${top + 34} L${x},${top + 34} Z`,
    class: "gate-fill",
  }));
  return { inputX: x, outputX: x + 45, outputY: centerY };
}

function drawNotGate(x, centerY, label) {
  circuitLayer.appendChild(svgEl("path", {
    d: `M${x},${centerY - 14} L${x},${centerY + 14} L${x + 24},${centerY} Z`,
    class: "gate-fill",
  }));
  circuitLayer.appendChild(svgEl("circle", { cx: x + 29, cy: centerY, r: 5, class: "gate-fill" }));
  if (label) circuitLayer.appendChild(svgText(x + 15, centerY + 31, label, "term-label"));
  return { inputX: x, outputX: x + 34, y: centerY };
}

function drawOrGate(x, centerY, inputCount, label) {
  const height = Math.max(56, Math.min(78, inputCount * 17 + 22));
  const top = centerY - height / 2;
  const bottom = centerY + height / 2;
  const inputs = Array.from({ length: inputCount }, (_, index) => top + ((index + 1) * height) / (inputCount + 1));
  inputs.forEach((inputY) => circuitLayer.appendChild(svgEl("line", { x1: x, y1: inputY, x2: x + 22, y2: inputY, class: "gate-pin" })));
  circuitLayer.appendChild(svgEl("path", {
    d: `M${x + 5},${top} C${x + 32},${top + 2} ${x + 61},${top + 13} ${x + 86},${centerY} C${x + 61},${bottom - 13} ${x + 32},${bottom - 2} ${x + 5},${bottom} C${x + 21},${bottom - 19} ${x + 21},${top + 19} ${x + 5},${top} Z`,
    class: "gate-fill or-gate-shape",
  }));
  circuitLayer.appendChild(svgText(x + 45, bottom + 19, label, "eq-label"));
  return { inputX: x, inputs, outputX: x + 86, outputY: centerY };
}

function drawConstantSource(x, centerY, value) {
  circuitLayer.appendChild(svgEl("rect", { x, y: centerY - 14, width: 32, height: 28, rx: 4, class: "constant-source" }));
  circuitLayer.appendChild(svgText(x + 16, centerY + 6, value, "constant-label"));
  return { outputX: x + 32, outputY: centerY };
}

function drawFlipFlop(type, qName, x, y) {
  const isJK = type === "JK";
  const height = 205;
  circuitLayer.appendChild(svgEl("rect", { x, y, width: 155, height, rx: 5, class: "ff-box" }));
  circuitLayer.appendChild(svgText(x + 77, y - 12, qName, "ff-title"));
  circuitLayer.appendChild(svgText(x + 78, y + 101, type, "ff-type-label"));
  circuitLayer.appendChild(svgText(x + 78, y + 122, "Flip-Flop", "small-label"));
  const pins = {};
  if (isJK) {
    pins[`${type === "JK" ? "J" : type}${qName.slice(1)}`] = y + 58;
    pins[`K${qName.slice(1)}`] = y + 138;
    circuitLayer.appendChild(svgText(x + 15, y + 63, `J${qName.slice(1)}`, "label", "start"));
    circuitLayer.appendChild(svgText(x + 15, y + 143, `K${qName.slice(1)}`, "label", "start"));
  } else {
    pins[`${type}${qName.slice(1)}`] = y + 92;
    circuitLayer.appendChild(svgText(x + 15, y + 97, `${type}${qName.slice(1)}`, "label", "start"));
  }
  circuitLayer.appendChild(svgText(x + 128, y + 70, "Q", "label", "start"));
  circuitLayer.appendChild(svgText(x + 18, y + 190, "CLK", "small-label", "start"));
  circuitLayer.appendChild(svgEl("path", { d: `M${x},${y + 176} L${x + 12},${y + 183} L${x},${y + 190} Z`, class: "clock-symbol" }));
  return { pins, qX: x + 155, qY: y + 65, clockX: x, clockY: y + 183 };
}

function drawCircuitFrame(type, equations, configurations) {
  circuitLayer.innerHTML = "";
  circuitSvg.setAttribute("viewBox", "0 0 1300 850");
  const buses = { X: 55, "X'": 90, Q1: 125, "Q1'": 160, Q0: 195, "Q0'": 230 };
  circuitLayer.appendChild(svgText(143, 22, "INPUT / FEEDBACK RAILS", "section-label"));
  circuitLayer.appendChild(svgText(535, 22, "COMBINATIONAL LOGIC", "section-label"));
  circuitLayer.appendChild(svgText(1008, 22, "MEMORY", "section-label"));
  Object.entries(buses).forEach(([label, x]) => {
    circuitLayer.appendChild(svgEl("line", { x1: x, y1: 75, x2: x, y2: 790, class: "wire rail" }));
    circuitLayer.appendChild(svgText(x, 58, label, "bus-label"));
  });
  circuitLayer.appendChild(svgText(12, 95, "X", "label", "start"));
  wire(`32,90 ${buses.X},90`); nodeDot(buses.X, 90);
  const xNot = drawNotGate(56, 90, "");
  wire(`${buses.X},90 ${xNot.inputX},90`);
  wire(`${xNot.outputX},90 ${buses["X'"]},90`); nodeDot(buses["X'"], 90);

  const q1Ff = drawFlipFlop(type, "Q1", 930, 70);
  const q0Ff = drawFlipFlop(type, "Q0", 930, 365);
  const pinTargets = { ...q1Ff.pins, ...q0Ff.pins };

  function connectLiteral(literal, y, endX) {
    const sourceX = buses[literal];
    if (sourceX === undefined) return;
    wire(`${sourceX},${y} ${endX},${y}`);
    nodeDot(sourceX, y);
  }

  function drawFunction(name, centerY, targetY, corridorX, isOutput = false) {
    const fn = equations[name];
    const terms = fn?.terms ?? [];
    let outputX;
    let outputY = centerY;

    if (fn.expression === "0" || fn.expression === "1") {
      const source = drawConstantSource(325, centerY, fn.expression);
      circuitLayer.appendChild(svgText(341, centerY - 23, `${name} constant`, "term-label"));
      wire(`${source.outputX},${centerY} ${corridorX},${centerY}`);
      outputX = corridorX;
    } else if (terms.length === 1 && terms[0].literals.length === 1) {
      connectLiteral(terms[0].literals[0], centerY, corridorX);
      circuitLayer.appendChild(svgText(315, centerY - 9, `${name} = ${fn.expression}`, "eq-label"));
      outputX = corridorX;
    } else if (terms.length === 1) {
      const gate = drawAndGate(410, centerY, terms[0].term);
      const inputYs = terms[0].literals.map((_, index) => centerY + (index - (terms[0].literals.length - 1) / 2) * 9);
      terms[0].literals.forEach((literal, index) => connectLiteral(literal, inputYs[index], gate.inputX));
      wire(`${gate.outputX},${centerY} ${corridorX},${centerY}`);
      outputX = corridorX;
    } else {
      const spacing = terms.length === 2 ? 52 : terms.length === 3 ? 42 : 36;
      const termCenters = terms.map((_, index) => centerY + (index - (terms.length - 1) / 2) * spacing);
      const orGate = drawOrGate(625, centerY, terms.length, name);
      terms.forEach((term, index) => {
        const termY = termCenters[index];
        let termOutputX = 520 + index * 14;
        if (term.literals.length === 1) {
          connectLiteral(term.literals[0], termY, termOutputX);
          circuitLayer.appendChild(svgText(390, termY - 6, term.term, "term-label"));
        } else {
          const gate = drawAndGate(410, termY, term.term);
          const inputYs = term.literals.map((_, literalIndex) => termY + (literalIndex - (term.literals.length - 1) / 2) * 8);
          term.literals.forEach((literal, literalIndex) => connectLiteral(literal, inputYs[literalIndex], gate.inputX));
          wire(`${gate.outputX},${termY} ${termOutputX},${termY}`);
        }
        wire(`${termOutputX},${termY} ${termOutputX},${orGate.inputs[index]} ${orGate.inputX},${orGate.inputs[index]}`);
      });
      wire(`${orGate.outputX},${centerY} ${corridorX},${centerY}`);
      outputX = corridorX;
    }

    if (isOutput) {
      wire(`${outputX},${outputY} 1260,${outputY}`, true, "wire bus");
      circuitLayer.appendChild(svgText(1272, outputY + 5, "Z", "label", "start"));
    } else {
      wire(`${outputX},${outputY} ${corridorX},${targetY} 930,${targetY}`);
    }
    if (!isOutput) circuitLayer.appendChild(svgText(corridorX - 8, outputY - 9, name, "function-label", "end"));
  }

  configurations.forEach((configuration, index) => {
    drawFunction(configuration.name, configuration.centerY, pinTargets[configuration.name], 770 + index * 24, false);
  });
  drawFunction("Z", 735, null, 855, true);

  // Q1 and Q1' feedback. Q1' is generated by a visible NOT gate.
  wire(`${q1Ff.qX},${q1Ff.qY} 1160,${q1Ff.qY} 1160,10 ${buses.Q1},10 ${buses.Q1},75`, false, "wire bus");
  nodeDot(q1Ff.qX, q1Ff.qY); nodeDot(buses.Q1, 75);
  circuitLayer.appendChild(svgText(1122, q1Ff.qY - 8, "Q1", "label"));
  const q1Not = drawNotGate(1110, q1Ff.qY + 48, "Q1'");
  wire(`${q1Ff.qX},${q1Ff.qY} 1098,${q1Ff.qY} 1098,${q1Not.y} ${q1Not.inputX},${q1Not.y}`);
  wire(`${q1Not.outputX},${q1Not.y} 1190,${q1Not.y} 1190,25 ${buses["Q1'"]},25 ${buses["Q1'"]},75`, false, "wire bus");
  nodeDot(buses["Q1'"], 75);

  // Q0 and Q0' feedback follow separate outer tracks.
  wire(`${q0Ff.qX},${q0Ff.qY} 1215,${q0Ff.qY} 1215,40 ${buses.Q0},40 ${buses.Q0},75`, false, "wire bus");
  nodeDot(q0Ff.qX, q0Ff.qY); nodeDot(buses.Q0, 75);
  circuitLayer.appendChild(svgText(1138, q0Ff.qY - 8, "Q0", "label"));
  const q0Not = drawNotGate(1110, q0Ff.qY + 48, "Q0'");
  wire(`${q0Ff.qX},${q0Ff.qY} 1098,${q0Ff.qY} 1098,${q0Not.y} ${q0Not.inputX},${q0Not.y}`);
  wire(`${q0Not.outputX},${q0Not.y} 1240,${q0Not.y} 1240,55 ${buses["Q0'"]},55 ${buses["Q0'"]},75`, false, "wire bus");
  nodeDot(buses["Q0'"], 75);

  circuitLayer.appendChild(svgText(16, 826, "CLK", "label", "start"));
  wire(`58,821 1110,821`, false, "wire bus");
  const q1ClockTrack = 885;
  const q0ClockTrack = 905;
  wire(`${q1ClockTrack},821 ${q1ClockTrack},${q1Ff.clockY} ${q1Ff.clockX},${q1Ff.clockY}`);
  wire(`${q0ClockTrack},821 ${q0ClockTrack},${q0Ff.clockY} ${q0Ff.clockX},${q0Ff.clockY}`);
  nodeDot(q1ClockTrack, 821); nodeDot(q0ClockTrack, 821);
}

function drawJKCircuit(equations) {
  drawCircuitFrame("JK", equations, [
    { name: "J1", centerY: 115 }, { name: "K1", centerY: 260 },
    { name: "J0", centerY: 405 }, { name: "K0", centerY: 550 },
  ]);
}

function drawDCircuit(equations) {
  drawCircuitFrame("D", equations, [
    { name: "D1", centerY: 180 }, { name: "D0", centerY: 470 },
  ]);
}

function drawTCircuit(equations) {
  drawCircuitFrame("T", equations, [
    { name: "T1", centerY: 180 }, { name: "T0", centerY: 470 },
  ]);
}

function renderCircuit(data) {
  if (data.type === "JK") drawJKCircuit(data.functions);
  else if (data.type === "D") drawDCircuit(data.functions);
  else drawTCircuit(data.functions);
}

function renderStateGraph(data) {
  stateGraphLayer.innerHTML = "";
  const positions = {
    "00": { x: 230, y: 190, name: "A" },
    "01": { x: 770, y: 190, name: "B" },
    "10": { x: 230, y: 500, name: "C" },
    "11": { x: 770, y: 500, name: "D" },
  };
  const transitions = data.transitions.filter(Boolean);
  const usedStates = new Set();
  const grouped = new Map();
  transitions.forEach((transition) => {
    const from = `${transition.q1}${transition.q0}`;
    const to = `${transition.n1}${transition.n0}`;
    usedStates.add(from); usedStates.add(to);
    const key = `${from}>${to}`;
    const label = data.model === "Mealy" ? `${transition.x}/${transition.z}` : String(transition.x);
    if (!grouped.has(key)) grouped.set(key, { from, to, labels: [] });
    grouped.get(key).labels.push(label);
  });

  const reverseKeys = new Set([...grouped.values()].map((edge) => `${edge.to}>${edge.from}`));
  grouped.forEach((edge) => {
    const start = positions[edge.from];
    const end = positions[edge.to];
    if (!start || !end) return;
    let pathData;
    let labelX;
    let labelY;
    if (edge.from === edge.to) {
      pathData = `M${start.x - 40},${start.y - 55} C${start.x - 125},${start.y - 155} ${start.x + 125},${start.y - 155} ${start.x + 40},${start.y - 55}`;
      labelX = start.x;
      labelY = start.y - 142;
    } else {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const distance = Math.hypot(dx, dy);
      const ux = dx / distance;
      const uy = dy / distance;
      const sx = start.x + ux * 72;
      const sy = start.y + uy * 72;
      const ex = end.x - ux * 78;
      const ey = end.y - uy * 78;
      const hasReverse = reverseKeys.has(`${edge.from}>${edge.to}`);
      const sign = edge.from < edge.to ? 1 : -1;
      const curve = hasReverse ? 48 * sign : 0;
      const cx = (sx + ex) / 2 - uy * curve;
      const cy = (sy + ey) / 2 + ux * curve;
      pathData = `M${sx},${sy} Q${cx},${cy} ${ex},${ey}`;
      labelX = (sx + 2 * cx + ex) / 4 - uy * 14;
      labelY = (sy + 2 * cy + ey) / 4 + ux * 14;
    }
    stateGraphLayer.appendChild(svgEl("path", { d: pathData, class: "state-edge", "marker-end": "url(#stateArrow)" }));
    const label = svgText(labelX, labelY, edge.labels.sort().join(", "), "state-edge-label");
    stateGraphLayer.appendChild(label);
  });

  [...usedStates].sort().forEach((state) => {
    const position = positions[state];
    if (!position) return;
    stateGraphLayer.appendChild(svgEl("circle", { cx: position.x, cy: position.y, r: 68, class: "state-node" }));
    const titleY = data.model === "Moore" ? position.y - 12 : position.y + 6;
    const nodeTitle = data.model === "Mealy" ? position.name : `${position.name} (${state})`;
    stateGraphLayer.appendChild(svgText(position.x, titleY, nodeTitle, "state-node-title"));
    if (data.model === "Moore") {
      const index0 = stateIndex(Number(state[0]), Number(state[1]), 0);
      const index1 = index0 + 1;
      const z0 = data.functions.Z.values[index0];
      const z1 = data.functions.Z.values[index1];
      const output = z0 === z1 ? z0 : "X";
      stateGraphLayer.appendChild(svgText(position.x, position.y + 22, `Z = ${output}`, "state-node-output"));
    }
  });

  if (!usedStates.size) {
    stateGraphLayer.appendChild(svgText(500, 330, "Enter a valid state table to generate the diagram.", "graph-empty"));
  }
  stateGraphCaption.textContent = `${data.model} model · ${transitions.length} specified transitions · missing combinations are don't care.`;
}

function tracePath(values, x0, yHigh, yLow, step) {
  if (!values.length) return "";
  const yOf = (value) => value === 1 || value === "1" ? yHigh : yLow;
  let d = `M${x0},${yOf(values[0])}`;
  values.forEach((value, index) => {
    const left = x0 + index * step;
    const right = left + step;
    const y = yOf(value);
    d += ` H${right}`;
    if (index < values.length - 1) d += ` V${yOf(values[index + 1])}`;
  });
  return d;
}

function renderTimingTrace(data) {
  if (!traceStartEl || !traceInputEl || !traceSummaryEl || !traceRowsEl || !traceWaveSvg) return;
  const rows = simulateTrace(data, traceStartEl.value, traceInputEl.value);
  const analysis = analyzeDesign(data, traceStartEl.value);
  const missingPreview = analysis.missing.slice(0, 4).join("；") || "none";
  const unreachableText = analysis.unreachable.length
    ? analysis.unreachable.map((state) => bitsToStateName(Number(state[0]), Number(state[1]))).join("、")
    : "none";
  traceSummaryEl.innerHTML = [
    ["Table coverage", `${analysis.specifiedCount}/8 (${analysis.coveragePercent}%)`],
    ["Missing cells", `${analysis.missingCount} · ${escapeHtml(missingPreview)}${analysis.missing.length > 4 ? "…" : ""}`],
    ["Reachable states", analysis.reachable.map((state) => bitsToStateName(Number(state[0]), Number(state[1]))).join("、") || "none"],
    ["Unreachable used states", unreachableText],
  ].map(([label, value]) => `<div class="trace-card"><span>${label}</span><b>${value}</b></div>`).join("");

  traceRowsEl.innerHTML = rows.length ? rows.map((row) => `
    <tr class="${row.status === "OK" ? "" : "trace-stop"}">
      <td>${row.clock + 1}</td>
      <td>${escapeHtml(row.present)}</td>
      <td>${row.x}</td>
      <td>${escapeHtml(row.z)}</td>
      <td>${escapeHtml(row.next)}</td>
      <td>${escapeHtml(row.status)}</td>
    </tr>`).join("") : `<tr><td colspan="6">Enter at least one 0/1 in the X sequence.</td></tr>`;

  traceWaveSvg.innerHTML = "";
  const cycles = Math.max(1, rows.length);
  const step = 72;
  const left = 92;
  const width = left + cycles * step + 42;
  traceWaveSvg.setAttribute("viewBox", `0 0 ${width} 310`);
  traceWaveSvg.appendChild(svgEl("rect", { x: 0, y: 0, width, height: 310, class: "wave-bg" }));
  for (let index = 0; index <= cycles; index += 1) {
    const x = left + index * step;
    traceWaveSvg.appendChild(svgEl("line", { x1: x, y1: 24, x2: x, y2: 286, class: "wave-grid" }));
    if (index < cycles) traceWaveSvg.appendChild(svgText(x + step / 2, 22, `t${index + 1}`, "wave-time"));
  }
  const signals = [
    { name: "CLK", values: rows.map((_, index) => index % 2), y: 52 },
    { name: "X", values: rows.map((row) => row.x), y: 100 },
    { name: "Q1", values: rows.map((row) => row.q1), y: 148 },
    { name: "Q0", values: rows.map((row) => row.q0), y: 196 },
    { name: "Z", values: rows.map((row) => row.z === "X" ? 0 : row.z), y: 244 },
  ];
  signals.forEach((signal) => {
    traceWaveSvg.appendChild(svgText(54, signal.y + 5, signal.name, "wave-label", "end"));
    traceWaveSvg.appendChild(svgEl("line", { x1: left, y1: signal.y + 18, x2: width - 25, y2: signal.y + 18, class: "wave-zero" }));
    const path = tracePath(signal.values, left, signal.y - 12, signal.y + 18, step);
    traceWaveSvg.appendChild(svgEl("path", { d: path, class: signal.name === "CLK" ? "wave-clock" : "wave-signal" }));
    signal.values.forEach((value, index) => {
      const display = signal.name === "Z" && rows[index]?.z === "X" ? "X" : value;
      traceWaveSvg.appendChild(svgText(left + index * step + step / 2, signal.y - 20, display, "wave-value"));
    });
  });
}

function renderDesignDoctor(data, rows, analysis) {
  if (!doctorScoreEl || !doctorChecksEl) return;
  const audit = auditDesign(data);
  const mooreOk = data.model !== "Moore" || !data.warnings.includes(MOORE_WARNING);
  const requestedCycles = String(traceInputEl?.value ?? "").replace(/[^01]/g, "").length;
  const traceComplete = rows.length === requestedCycles && rows.every((row) => row.status === "OK");
  const checks = [
    {
      ok: audit.passed,
      title: "Equation audit",
      detail: audit.passed
        ? `${audit.constrainedCells} constrained cells match the simplified equations.`
        : `Mismatch: ${audit.failures.join(", ")}`,
    },
    {
      ok: mooreOk,
      title: "Model consistency",
      detail: mooreOk ? `${data.model} output rule is satisfied.` : "Moore output must depend only on present state.",
    },
    {
      ok: analysis.specifiedCount > 0,
      title: "State-table coverage",
      detail: `${analysis.specifiedCount}/8 combinations specified; ${analysis.missingCount} are don't care.`,
    },
    {
      ok: analysis.unreachable.length === 0,
      title: "Reachability",
      detail: analysis.unreachable.length
        ? `Unreachable used states: ${analysis.unreachable.join(", ")}`
        : "Every used state is reachable from the selected initial state.",
      soft: true,
    },
    {
      ok: traceComplete,
      title: "Timing trace",
      detail: traceComplete
        ? "The selected X sequence runs without hitting a missing transition."
        : "Trace stops when it reaches a missing don't-care transition.",
      soft: true,
    },
  ];
  const hardChecks = checks.filter((check) => !check.soft);
  const softChecks = checks.filter((check) => check.soft);
  const hardScore = hardChecks.filter((check) => check.ok).length / hardChecks.length;
  const softScore = softChecks.filter((check) => check.ok).length / Math.max(1, softChecks.length);
  const score = Math.round((hardScore * 80) + (softScore * 20));
  doctorScoreEl.textContent = `${score}/100`;
  doctorScoreEl.className = `doctor-score ${score >= 90 ? "score-good" : score >= 70 ? "score-warn" : "score-bad"}`;
  doctorChecksEl.innerHTML = checks.map((check) => `
    <div class="doctor-check ${check.ok ? "doctor-ok" : check.soft ? "doctor-note" : "doctor-bad"}">
      <span class="doctor-icon">${check.ok ? "✓" : check.soft ? "!" : "×"}</span>
      <div><b>${escapeHtml(check.title)}</b><small>${escapeHtml(check.detail)}</small></div>
    </div>`).join("");
}

function renderTimingTrace(data) {
  if (!traceStartEl || !traceInputEl || !traceSummaryEl || !traceRowsEl || !traceWaveSvg) return;
  const rows = simulateTrace(data, traceStartEl.value, traceInputEl.value);
  const analysis = analyzeDesign(data, traceStartEl.value);
  const missingPreview = analysis.missing.slice(0, 4).join("；") || "none";
  const unreachableText = analysis.unreachable.length
    ? analysis.unreachable.map((state) => bitsToStateName(Number(state[0]), Number(state[1]))).join("、")
    : "none";
  traceSummaryEl.innerHTML = [
    ["Table coverage", `${analysis.specifiedCount}/8 (${analysis.coveragePercent}%)`],
    ["Missing cells", `${analysis.missingCount} · ${escapeHtml(missingPreview)}${analysis.missing.length > 4 ? "…" : ""}`],
    ["Reachable states", analysis.reachable.map((state) => bitsToStateName(Number(state[0]), Number(state[1]))).join("、") || "none"],
    ["Unreachable used states", unreachableText],
  ].map(([label, value]) => `<div class="trace-card"><span>${label}</span><b>${value}</b></div>`).join("");

  renderDesignDoctor(data, rows, analysis);

  traceRowsEl.innerHTML = rows.length ? rows.map((row) => `
    <tr class="${row.status === "OK" ? "" : "trace-stop"}">
      <td>${row.clock + 1}</td>
      <td>${escapeHtml(row.present)}</td>
      <td>${row.x}</td>
      <td>${escapeHtml(row.z)}</td>
      <td>${escapeHtml(row.next)}</td>
      <td>${escapeHtml(row.status)}</td>
    </tr>`).join("") : `<tr><td colspan="6">Enter at least one 0/1 in the X sequence.</td></tr>`;

  traceWaveSvg.innerHTML = "";
  const cycles = Math.max(1, rows.length);
  const step = 72;
  const left = 92;
  const width = left + cycles * step + 42;
  traceWaveSvg.setAttribute("viewBox", `0 0 ${width} 310`);
  traceWaveSvg.appendChild(svgEl("rect", { x: 0, y: 0, width, height: 310, class: "wave-bg" }));
  for (let index = 0; index <= cycles; index += 1) {
    const x = left + index * step;
    traceWaveSvg.appendChild(svgEl("line", { x1: x, y1: 24, x2: x, y2: 286, class: "wave-grid" }));
    if (index < cycles) traceWaveSvg.appendChild(svgText(x + step / 2, 22, `t${index + 1}`, "wave-time"));
  }
  const signals = [
    { name: "CLK", values: rows.map((_, index) => index % 2), y: 52 },
    { name: "X", values: rows.map((row) => row.x), y: 100 },
    { name: "Q1", values: rows.map((row) => row.q1), y: 148 },
    { name: "Q0", values: rows.map((row) => row.q0), y: 196 },
    { name: "Z", values: rows.map((row) => row.z === "X" ? 0 : row.z), y: 244 },
  ];
  signals.forEach((signal) => {
    traceWaveSvg.appendChild(svgText(54, signal.y + 5, signal.name, "wave-label", "end"));
    traceWaveSvg.appendChild(svgEl("line", { x1: left, y1: signal.y + 18, x2: width - 25, y2: signal.y + 18, class: "wave-zero" }));
    const path = tracePath(signal.values, left, signal.y - 12, signal.y + 18, step);
    traceWaveSvg.appendChild(svgEl("path", { d: path, class: signal.name === "CLK" ? "wave-clock" : "wave-signal" }));
    signal.values.forEach((value, index) => {
      const display = signal.name === "Z" && rows[index]?.z === "X" ? "X" : value;
      traceWaveSvg.appendChild(svgText(left + index * step + step / 2, signal.y - 20, display, "wave-value"));
    });
  });
}

function generate() {
  const type = document.querySelector("input[name='ffType']:checked")?.value ?? "JK";
  const model = document.querySelector("input[name='model']:checked")?.value ?? "Mealy";
  const data = generateDesign(readStateRows(), type, model);
  activeKmap = Object.prototype.hasOwnProperty.call(data.kmaps, activeKmap) ? activeKmap : Object.keys(data.kmaps)[0];
  renderEquations(data);
  renderKmapTabs(data);
  renderKmap(data);
  renderCircuit(data);
  renderStateGraph(data);
  renderTimingTrace(data);
}

function applyZoom() {
  zoom = Math.min(1.8, Math.max(0.7, zoom));
  if (zoom === 1) {
    circuitSvg.style.width = "100%";
    circuitSvg.style.height = "650px";
  } else {
    circuitSvg.style.width = `${Math.round(1300 * zoom)}px`;
    circuitSvg.style.height = `${Math.round(850 * zoom)}px`;
  }
}

function downloadText(filename, contents, mime = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function tableText(rows, columns) {
  return [columns.join("\t"), ...rows.map((row) => columns.map((column) => row[column]).join("\t"))].join("\n");
}

function exportReport() {
  const name = document.getElementById("studentName").value.trim();
  const studentId = document.getElementById("studentId").value.trim();
  const selectedTable = currentData.tables[currentData.type];
  const selectedColumns = currentData.type === "JK" ? ["q1", "q0", "x", "J1", "K1", "J0", "K0"] : ["q1", "q0", "x", `${currentData.type}1`, `${currentData.type}0`];
  const traceRows = simulateTrace(currentData, traceStartEl?.value ?? "A", traceInputEl?.value ?? "");
  const analysis = analyzeDesign(currentData, traceStartEl?.value ?? "A");
  const report = [
    "Sequential Circuit Design Automation System", `Name: ${name}`, `Student ID: ${studentId}`,
    `Model: ${currentData.model}`, `Flip-Flop: ${currentData.type}`, "",
    "State table input", "Present\tX\tNext\tZ", ...readStateRows().map((row) => `${row.ps}\t${row.x}\t${row.ns}\t${row.z}`), "",
    "Next-state truth table", tableText(currentData.tables.nextState, ["q1", "q0", "x", "n1", "n0"]), "",
    `${currentData.type} excitation table`, tableText(selectedTable, selectedColumns), "",
    "Z truth table", tableText(currentData.tables.Z, ["q1", "q0", "x", "Z"]), "",
    "Equations", ...currentData.rows.map((row) => row.equation), "",
    "Timing trace", "Clock\tPresent\tX\tZ\tNext\tStatus",
    ...traceRows.map((row) => `${row.clock + 1}\t${row.present}\t${row.x}\t${row.z}\t${row.next}\t${row.status}`), "",
    "Coverage analysis",
    `Specified combinations: ${analysis.specifiedCount}/8`,
    `Missing combinations: ${analysis.missing.join(", ") || "none"}`,
    `Reachable states: ${analysis.reachable.join(", ") || "none"}`,
    `Unreachable used states: ${analysis.unreachable.join(", ") || "none"}`, "",
    currentData.warnings.length ? `Warnings: ${currentData.warnings.join(" ")}` : "Warnings: none",
  ].join("\n");
  downloadText("sequential_circuit_report.txt", report);
}

function downloadSvg() {
  downloadText("sequential_circuit_diagram.svg", new XMLSerializer().serializeToString(circuitSvg), "image/svg+xml;charset=utf-8");
}

function initEvents() {
  document.getElementById("loadExample").addEventListener("click", () => { loadStateRows(DEFAULT_ROWS); generate(); });
  document.getElementById("loadFullExample").addEventListener("click", () => { loadStateRows(FULL_CYCLE_ROWS); generate(); });
  document.getElementById("clearTable").addEventListener("click", () => { loadStateRows(Array.from({ length: 6 }, () => ({ ps: "", x: "", ns: "", z: "" }))); generate(); });
  document.getElementById("addRow").addEventListener("click", () => {
    const rows = readStateRows();
    if (rows.length < 8) rows.push({ ps: "", x: "", ns: "", z: "" });
    loadStateRows(rows);
  });
  document.getElementById("generateBtn").addEventListener("click", generate);
  document.getElementById("exportBtn").addEventListener("click", exportReport);
  document.getElementById("downloadReport").addEventListener("click", exportReport);
  document.getElementById("downloadSvg").addEventListener("click", downloadSvg);
  document.querySelectorAll("input[name='ffType'], input[name='model']").forEach((input) => input.addEventListener("change", generate));
  kmapTabsEl.addEventListener("click", (event) => {
    const name = event.target?.dataset?.kmap;
    if (!name) return;
    activeKmap = name;
    renderKmapTabs(currentData);
    renderKmap(currentData);
  });
  document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((candidate) => candidate.classList.toggle("active", candidate === tab));
    document.querySelectorAll(".tab-page").forEach((page) => page.classList.toggle("active", page.id === tab.dataset.target));
    if (tab.dataset.target === "output1") requestAnimationFrame(() => drawKmapGroups(currentData.kmaps[activeKmap]));
  }));
  document.getElementById("zoomIn").addEventListener("click", () => { zoom += 0.15; applyZoom(); });
  document.getElementById("zoomOut").addEventListener("click", () => { zoom -= 0.15; applyZoom(); });
  document.getElementById("fitView").addEventListener("click", () => { zoom = 1; applyZoom(); });
  traceStartEl?.addEventListener("change", () => currentData && renderTimingTrace(currentData));
  traceInputEl?.addEventListener("input", () => {
    traceInputEl.value = traceInputEl.value.replace(/[^01]/g, "");
    if (currentData) renderTimingTrace(currentData);
  });
  document.getElementById("tracePreset")?.addEventListener("click", () => {
    traceInputEl.value = "010110100111";
    if (currentData) renderTimingTrace(currentData);
  });
  window.addEventListener("resize", () => requestAnimationFrame(() => currentData && drawKmapGroups(currentData.kmaps[activeKmap])));
  const dialog = document.getElementById("aboutDialog");
  document.getElementById("aboutBtn").addEventListener("click", () => dialog.showModal());
  document.getElementById("settingsBtn").addEventListener("click", () => dialog.showModal());
  document.getElementById("closeAbout").addEventListener("click", () => dialog.close());
}

window.SequentialCircuit = Object.freeze({
  generateDesign, minimizeKMap, excitationJK, stateBits, auditDesign, analyzeDesign, simulateTrace, isOrthogonalPolyline,
  examples: Object.freeze({ teacher: DEFAULT_ROWS, fullCycle: FULL_CYCLE_ROWS }),
  MOORE_WARNING,
});

loadStateRows(DEFAULT_ROWS);
initEvents();
generate();

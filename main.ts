// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
//
// Own implementation (written for this competition): exact line solving by
// forward/backward DP, propagation to a fixed point, probing, and depth-first
// search branching on whole line placements. Deterministic: the only budget
// is a count of line solves, never the wall clock, so two runs agree byte
// for byte. Node 22, standard library only, single file.
//
// Usage (as the harness runs it): node main.ts, reading /input/<id>/puzzle.txt
// and writing /output/<id>/solution.txt. Locally the two directories can be
// overridden with MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Work budget, counted in line solves (deterministic across runs).
const TOTAL_WORK_BUDGET = 400000;
const PER_PUZZLE_WORK_BUDGET = 90000;
// Branch only on a line with at most this many placements.
const PLACEMENT_CAP = 24;
// Probing (try both values of a cell, keep what both trials agree on) runs
// at every node of the search tree, and at most this many trials a node.
const PROBE_MAX_DEPTH = 99;
const PROBE_TRIALS_PER_NODE = 100000;

/** Read puzzle.txt: {width, height, rows, cols} (clue [] for an empty line). */
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

/**
 * One line solved exactly: `line` against `clue`; writes the cells every
 * consistent placement agrees on into `out` and returns true, or false when
 * no placement fits. Forward/backward DP over the blocks.
 */
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  const canEmpty = new Uint8Array(L);
  const fillMark = new Int32Array(L + 1);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

/** Whether a grid with no unknown cell satisfies every clue. */
function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const lineClue = (cells) => {
    const out = [];
    let n = 0;
    for (const c of cells) {
      if (c === FILLED) n++;
      else if (n > 0) {
        out.push(n);
        n = 0;
      }
    }
    if (n > 0) out.push(n);
    return out;
  };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    if (!same(lineClue(Array.from({ length: H }, (_, y) => grid[y * W + x])), cols[x])) return false;
  }
  return true;
}

/**
 * Solver state: the work counter and the scratch buffers. `work` counts line
 * solves; once it passes `budget` propagation reports 'budget' and the
 * search unwinds deterministically.
 */
function makeState(puzzle, budget) {
  return {
    puzzle,
    budget,
    work: 0,
    rowBuf: new Int8Array(puzzle.width),
    rowOut: new Int8Array(puzzle.width),
    colBuf: new Int8Array(puzzle.height),
    colOut: new Int8Array(puzzle.height),
  };
}

/**
 * Line solving to a fixed point on `grid` (changed in place). Only the dirty
 * lines are (re)solved. Returns 'solved' | 'stuck' | 'contradiction' | 'budget'.
 */
function propagate(st, grid, dirtyRows, dirtyCols) {
  const { puzzle, rowBuf, rowOut, colBuf, colOut } = st;
  const { width: W, height: H, rows, cols } = puzzle;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!dirtyRows[y]) continue;
      dirtyRows[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++st.work > st.budget) return 'budget';
      if (!solveLine(rowBuf, rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          dirtyCols[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!dirtyCols[x]) continue;
      dirtyCols[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++st.work > st.budget) return 'budget';
      if (!solveLine(colBuf, cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          dirtyRows[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

function allDirty(puzzle) {
  return [new Uint8Array(puzzle.height).fill(1), new Uint8Array(puzzle.width).fill(1)];
}

/** Count the placements of a line consistent with its known cells, capped. */
function countPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const memo = new Map();
  const key = (pos, b) => pos * (k + 1) + b;
  // canBlock(b, s): block b fits at [s, s+len) with a separator after it (unless last).
  function rec(pos, b) {
    if (b === k) {
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return 0;
      return 1;
    }
    const mk = key(pos, b);
    if (memo.has(mk)) return memo.get(mk);
    let total = 0;
    const len = clue[b];
    // Cell pos empty, if it may be.
    if (pos < L && line[pos] !== FILLED) total += rec(pos + 1, b);
    // Block b starts at pos.
    if (pos + len <= L) {
      let ok = true;
      for (let i = pos; i < pos + len; i++) if (line[i] === EMPTY) { ok = false; break; }
      if (ok) {
        const e = pos + len;
        if (b === k - 1) total += rec(e, b + 1);
        else if (e < L && line[e] !== FILLED) total += rec(e + 1, b + 1);
      }
    }
    if (total > cap) total = cap + 1;
    memo.set(mk, total);
    return total;
  }
  return rec(0, 0);
}

/** Enumerate the placements of a line (at most `cap`), as Int8Arrays. */
function enumPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const out = [];
  const cur = new Int8Array(L).fill(EMPTY);
  function rec(pos, b) {
    if (out.length >= cap) return;
    if (b === k) {
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[b];
    if (pos < L && line[pos] !== FILLED) rec(pos + 1, b);
    if (out.length >= cap) return;
    if (pos + len <= L) {
      let ok = true;
      for (let i = pos; i < pos + len; i++) if (line[i] === EMPTY) { ok = false; break; }
      if (ok) {
        const e = pos + len;
        const canPlace = b === k - 1 || (e < L && line[e] !== FILLED);
        if (canPlace) {
          for (let i = pos; i < e; i++) cur[i] = FILLED;
          rec(b === k - 1 ? e : e + 1, b + 1);
          for (let i = pos; i < e; i++) cur[i] = EMPTY;
        }
      }
    }
  }
  rec(0, 0);
  return out;
}

/** The row or column with the fewest placements (>1), or null. */
function bestBranchLine(st, grid) {
  const { puzzle } = st;
  const { width: W, height: H, rows, cols } = puzzle;
  let best = null;
  let bestCount = PLACEMENT_CAP + 1;
  const line = new Int8Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    let unknown = 0;
    for (let x = 0; x < W; x++) {
      line[x] = grid[y * W + x];
      if (line[x] === UNKNOWN) unknown++;
    }
    if (unknown === 0) continue;
    const n = countPlacements(line.subarray(0, W), rows[y], PLACEMENT_CAP);
    if (n > 1 && n < bestCount) {
      bestCount = n;
      best = { isRow: true, index: y, count: n };
      if (n === 2) return best;
    }
  }
  for (let x = 0; x < W; x++) {
    let unknown = 0;
    for (let y = 0; y < H; y++) {
      line[y] = grid[y * W + x];
      if (line[y] === UNKNOWN) unknown++;
    }
    if (unknown === 0) continue;
    const n = countPlacements(line.subarray(0, H), cols[x], PLACEMENT_CAP);
    if (n > 1 && n < bestCount) {
      bestCount = n;
      best = { isRow: false, index: x, count: n };
      if (n === 2) return best;
    }
  }
  return best;
}

/** First unknown cell of the line with the fewest unknown cells. */
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/**
 * Probing at one node: try both values of unknown cells in fixed order; a
 * value that contradicts is ruled out, cells both trials agree on are set.
 * A trial's grid is already propagated to a fixed point, so adopting one
 * needs no re-propagation. Returns 'solved', 'contradiction', 'stuck' or
 * 'budget'.
 */
function probe(st, grid) {
  const { puzzle } = st;
  const { width: W, height: H } = puzzle;
  let trials = 0;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (++trials > PROBE_TRIALS_PER_NODE) return 'stuck';
      const y = (cell / W) | 0;
      const x = cell % W;
      const results = [];
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        const dr = new Uint8Array(H);
        const dc = new Uint8Array(W);
        dr[y] = 1;
        dc[x] = 1;
        const s = propagate(st, g, dr, dc);
        if (s === 'budget') return 'budget';
        results.push({ status: s, grid: g });
        if (s === 'solved') {
          grid.set(g);
          return 'solved';
        }
      }
      const [a, b] = results;
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'contradiction' || b.status === 'contradiction') {
        grid.set(a.status === 'contradiction' ? b.grid : a.grid);
        moved = true;
        continue;
      }
      const dr = new Uint8Array(H);
      const dc = new Uint8Array(W);
      let changed = false;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
          grid[i] = a.grid[i];
          dr[(i / W) | 0] = 1;
          dc[i % W] = 1;
          changed = true;
        }
      }
      if (changed) {
        const s = propagate(st, grid, dr, dc);
        if (s !== 'stuck') return s;
        moved = true;
      }
    }
  }
  return 'stuck';
}

/** Depth-first search for one solution. Returns a solved grid or null. */
function dfs(st, grid, depth) {
  const { puzzle } = st;
  const { width: W, height: H } = puzzle;
  const [dr, dc] = allDirty(puzzle);
  let status = propagate(st, grid, dr, dc);
  if (status === 'solved') return grid;
  if (status === 'contradiction' || status === 'budget') return null;
  if (depth <= PROBE_MAX_DEPTH) {
    status = probe(st, grid);
    if (status === 'solved') return grid;
    if (status === 'contradiction' || status === 'budget') return null;
  }
  const branch = bestBranchLine(st, grid);
  if (branch) {
    const { isRow, index } = branch;
    const L = isRow ? W : H;
    const clue = isRow ? puzzle.rows[index] : puzzle.cols[index];
    const line = new Int8Array(L);
    if (isRow) for (let x = 0; x < W; x++) line[x] = grid[index * W + x];
    else for (let y = 0; y < H; y++) line[y] = grid[y * W + index];
    const placements = enumPlacements(line, clue, PLACEMENT_CAP);
    for (const p of placements) {
      const g = grid.slice();
      if (isRow) for (let x = 0; x < W; x++) g[index * W + x] = p[x];
      else for (let y = 0; y < H; y++) g[y * W + index] = p[y];
      const r = dfs(st, g, depth + 1);
      if (r) return r;
      if (st.work > st.budget) return null;
    }
    return null;
  }
  const cell = branchCell(puzzle, grid);
  if (cell < 0) return null;
  for (const v of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[cell] = v;
    const r = dfs(st, g, depth + 1);
    if (r) return r;
    if (st.work > st.budget) return null;
  }
  return null;
}

/** Solve one puzzle; returns {grid, solved, work}. */
function solvePuzzle(puzzle, budget) {
  const st = makeState(puzzle, budget);
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const solved = dfs(st, grid, 0);
  return { grid: solved ?? grid, solved: solved !== null, work: st.work };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const DEBUG = process.env.NONO_DEBUG === '1';
let remaining = TOTAL_WORK_BUDGET;
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const budget = Math.min(PER_PUZZLE_WORK_BUDGET, remaining);
  const t0 = Date.now();
  const { grid, solved, work } = solvePuzzle(puzzle, budget);
  remaining -= work;
  if (DEBUG) console.error(`${id} ${puzzle.width}x${puzzle.height} solved=${solved} work=${work} ms=${Date.now() - t0} remaining=${remaining}`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}

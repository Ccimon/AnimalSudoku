/**
 * 难度评估：用"人类式"逻辑求解器模拟玩家解题，统计"解开这关至少需要哪些技巧"。
 *
 * 技巧由易到难（level）：
 *   1 唯一格        某区域 / 行 / 列只剩一个可放位置 → 直接放置
 *   2 区域-行列联动  某区域的候选格全在同一行/列 → 该行/列其它格排除；
 *                    某行/列的候选格全在同一区域 → 该区域其它格排除
 *   3 高阶排除      · 冲突排除：某区域 / 行 / 列的所有候选格都与格子 X 冲突 → X 排除
 *                    · 子集约束：若干个区域（行/列）的候选格恰好只占同样数量的行/列（区域）
 *                      → 这些行/列（区域）被它们独占，其它单元的候选格排除
 *   4 假设试错      以上都推不动，只能先假设再验证（统计假设次数、嵌套深度和其中的推理步数）
 *
 * 每一步都从最简单的技巧重新尝试，所以 maxLevel 就是"解开本关至少需要的最高技巧"，
 * 据此划分为 4 个难度档；再结合各技巧的使用次数、第一步所需技巧、试错代价，得到 1–100 的难度分。
 */
import { rowOf, colOf, conflicts, neighbors, regionCells } from './puzzle.js';
import { findAllSolutions } from './solver.js';

export const TIER_NAMES = Object.freeze([null, '简单', '普通', '困难', '大师']);
export const TECHNIQUE_NAMES = Object.freeze([null, '唯一格', '区域-行列联动', '高阶排除', '假设试错']);

/** 难度分中各指标的权重（用于同一档位内部的细分） */
export const SCORE_WEIGHTS = Object.freeze({
  base: 1,
  rowColSingle: 1.5, // 行/列里的唯一格比区域里的唯一格更难发现
  interaction: 1.5,
  conflict: 2,
  subset: 3,
  guess: 2,
  guessDepth: 3,
  guessStep: 0.3,
  hardStart: 2, // 第一步就需要高阶技巧
});

/**
 * 各档位的压缩尺度：把原始加权和映射到 1..25（within = 1 + 24·(1 − e^(−raw/scale))）。
 * 数值按实测分布校准，让每个档位的分数大致铺满自己的区间。
 */
export const SCORE_SCALES = Object.freeze([Infinity, 3, 8, 16, 36]);

/** 把评估指标换算成 1–100 的难度分：档位决定区间（每档 25 分），区间内按技巧用量细分 */
export function computeScore(stats) {
  const w = SCORE_WEIGHTS;
  const raw =
    w.base
    + (stats.singleRow + stats.singleCol) * w.rowColSingle
    + stats.interactions * w.interaction
    + stats.conflicts * w.conflict
    + stats.subsets * w.subset
    + stats.guesses * w.guess
    + stats.guessDepth * w.guessDepth
    + stats.guessSteps * w.guessStep
    + (stats.firstLevel - 1) * w.hardStart;
  const within = 1 + 24 * (1 - Math.exp(-raw / SCORE_SCALES[stats.maxLevel]));
  return (stats.maxLevel - 1) * 25 + Math.max(1, Math.min(25, Math.round(within)));
}

/**
 * 评估一个区域布局的难度。
 * 返回 { tier, score, unique, solved, solution, maxLevel, firstLevel, singles, singleRegion, singleRow,
 *        singleCol, interactions, conflicts, subsets, guesses, guessDepth, guessSteps }
 * 其中 solution 是逻辑求解器最终解出的放置方案（每行的列号）。
 */
export function rateLevel(regions, N) {
  const lists = {
    region: regionCells(regions, N),
    row: Array.from({ length: N }, (_, r) => Array.from({ length: N }, (_, c) => r * N + c)),
    col: Array.from({ length: N }, (_, c) => Array.from({ length: N }, (_, r) => r * N + c)),
  };
  const unitOf = (type, x) => (type === 'region' ? regions[x] : type === 'row' ? rowOf(x, N) : colOf(x, N));

  const stats = {
    maxLevel: 1,
    firstLevel: 0,
    singles: 0, singleRegion: 0, singleRow: 0, singleCol: 0,
    interactions: 0,
    conflicts: 0,
    subsets: 0,
    guesses: 0,
    guessDepth: 0,
    guessSteps: 0,
    solved: false,
    solution: null,
  };

  // 求解状态：cand[i] = 格子 i 是否还能放动物；placed[r] = 第 r 行已放的列号（-1 = 未放）
  const initialState = () => ({ cand: new Uint8Array(N * N).fill(1), placed: new Int8Array(N).fill(-1), count: 0 });
  const clone = (s) => ({ cand: s.cand.slice(), placed: s.placed.slice(), count: s.count });

  /** 放置一只动物，并排除同行、同列、相邻、同区域 */
  function place(s, i) {
    const r = rowOf(i, N), c = colOf(i, N);
    s.placed[r] = c;
    s.count++;
    for (let cc = 0; cc < N; cc++) s.cand[r * N + cc] = 0;
    for (let rr = 0; rr < N; rr++) s.cand[rr * N + c] = 0;
    for (const nb of neighbors(i, N)) s.cand[nb] = 0;
    for (const x of lists.region[regions[i]]) s.cand[x] = 0;
  }

  /** 尚未放动物的单元编号列表 */
  function activeUnits(type, s) {
    const out = [];
    for (let u = 0; u < N; u++) if (lists[type][u].some((x) => s.cand[x])) out.push(u);
    return out;
  }

  /** list 中恰好一个候选则返回它；没有返回 -1；多个返回 -2 */
  function onlyCandidate(list, cand) {
    let n = 0, last = -1;
    for (const x of list) if (cand[x]) { n++; last = x; }
    return n === 1 ? last : n === 0 ? -1 : -2;
  }

  /** list 中每个候选格是否都与 x 冲突（list 至少要有一个候选） */
  function allConflictWith(x, list, cand) {
    let n = 0;
    for (const y of list) {
      if (!cand[y]) continue;
      if (!conflicts(x, y, N)) return false;
      n++;
    }
    return n > 0;
  }

  /** 技巧 2：单个区域与单个行/列的联动。成功排除返回 true */
  function interactionStep(s) {
    const { cand } = s;
    for (let k = 0; k < N; k++) {
      let row = -1, col = -1, rowMulti = false, colMulti = false;
      for (const x of lists.region[k]) {
        if (!cand[x]) continue;
        const r = rowOf(x, N), c = colOf(x, N);
        if (row === -1) row = r; else if (row !== r) rowMulti = true;
        if (col === -1) col = c; else if (col !== c) colMulti = true;
      }
      if (row === -1) continue;
      if (!rowMulti) {
        let n = 0;
        for (let c = 0; c < N; c++) { const x = row * N + c; if (cand[x] && regions[x] !== k) { cand[x] = 0; n++; } }
        if (n) return true;
      }
      if (!colMulti) {
        let n = 0;
        for (let r = 0; r < N; r++) { const x = r * N + col; if (cand[x] && regions[x] !== k) { cand[x] = 0; n++; } }
        if (n) return true;
      }
    }
    for (let r = 0; r < N; r++) {
      let k = -1, multi = false;
      for (let c = 0; c < N; c++) { const x = r * N + c; if (!cand[x]) continue; if (k === -1) k = regions[x]; else if (k !== regions[x]) multi = true; }
      if (k === -1 || multi) continue;
      let n = 0;
      for (const x of lists.region[k]) if (cand[x] && rowOf(x, N) !== r) { cand[x] = 0; n++; }
      if (n) return true;
    }
    for (let c = 0; c < N; c++) {
      let k = -1, multi = false;
      for (let r = 0; r < N; r++) { const x = r * N + c; if (!cand[x]) continue; if (k === -1) k = regions[x]; else if (k !== regions[x]) multi = true; }
      if (k === -1 || multi) continue;
      let n = 0;
      for (const x of lists.region[k]) if (cand[x] && colOf(x, N) !== c) { cand[x] = 0; n++; }
      if (n) return true;
    }
    return false;
  }

  /** 技巧 3a：冲突排除。成功排除返回 true */
  function conflictStep(s) {
    const { cand } = s;
    for (let x = 0; x < N * N; x++) {
      if (!cand[x]) continue;
      let kill = false;
      for (let k = 0; k < N && !kill; k++) if (k !== regions[x] && allConflictWith(x, lists.region[k], cand)) kill = true;
      for (let r = 0; r < N && !kill; r++) if (r !== rowOf(x, N) && allConflictWith(x, lists.row[r], cand)) kill = true;
      for (let c = 0; c < N && !kill; c++) if (c !== colOf(x, N) && allConflictWith(x, lists.col[c], cand)) kill = true;
      if (kill) { cand[x] = 0; return true; }
    }
    return false;
  }

  /**
   * 技巧 3b：子集约束。typeA 的若干（≥2 个）单元的候选格恰好只落在同样数量的 typeB 单元里，
   * 那么这些 typeB 单元被它们独占，排除其中属于其它 typeA 单元的候选格。
   * 六个方向（区域↔行、区域↔列、行↔列）都要检查。成功排除返回 true。
   */
  function subsetStep(s) {
    const { cand } = s;
    for (const typeA of ['region', 'row', 'col']) {
      for (const typeB of ['region', 'row', 'col']) {
        if (typeB === typeA) continue;
        const active = activeUnits(typeA, s);
        if (active.length < 3) continue;
        // 枚举 active 的子集（位掩码），大小 ≥ 2 且 < active.length
        for (let mask = 0; mask < (1 << active.length); mask++) {
          const size = popcount(mask);
          if (size < 2 || size >= active.length) continue;
          const members = new Uint8Array(N);
          const occupied = new Uint8Array(N);
          let count = 0;
          for (let b = 0; b < active.length; b++) {
            if (!(mask & (1 << b))) continue;
            const u = active[b];
            members[u] = 1;
            for (const x of lists[typeA][u]) {
              if (!cand[x]) continue;
              const v = unitOf(typeB, x);
              if (!occupied[v]) { occupied[v] = 1; count++; }
            }
          }
          if (count !== size) continue;
          let n = 0;
          for (let v = 0; v < N; v++) {
            if (!occupied[v]) continue;
            for (const x of lists[typeB][v]) {
              if (cand[x] && !members[unitOf(typeA, x)]) { cand[x] = 0; n++; }
            }
          }
          if (n) return true;
        }
      }
    }
    return false;
  }

  /** 执行一步当前最简单的可用技巧；返回技巧等级，或 'stall' / 'contradiction' */
  function step(s) {
    const { cand, placed } = s;
    const doneRegion = new Uint8Array(N), doneRow = new Uint8Array(N), doneCol = new Uint8Array(N);
    for (let r = 0; r < N; r++) {
      const c = placed[r];
      if (c >= 0) { doneRow[r] = 1; doneCol[c] = 1; doneRegion[regions[r * N + c]] = 1; }
    }

    // 技巧 1：唯一格
    for (let k = 0; k < N; k++) {
      if (doneRegion[k]) continue;
      const x = onlyCandidate(lists.region[k], cand);
      if (x === -1) return 'contradiction';
      if (x >= 0) { place(s, x); stats.singles++; stats.singleRegion++; return 1; }
    }
    for (let r = 0; r < N; r++) {
      if (doneRow[r]) continue;
      const x = onlyCandidate(lists.row[r], cand);
      if (x === -1) return 'contradiction';
      if (x >= 0) { place(s, x); stats.singles++; stats.singleRow++; return 1; }
    }
    for (let c = 0; c < N; c++) {
      if (doneCol[c]) continue;
      const x = onlyCandidate(lists.col[c], cand);
      if (x === -1) return 'contradiction';
      if (x >= 0) { place(s, x); stats.singles++; stats.singleCol++; return 1; }
    }

    // 技巧 2
    if (interactionStep(s)) { stats.interactions++; return 2; }
    // 技巧 3
    if (conflictStep(s)) { stats.conflicts++; return 3; }
    if (subsetStep(s)) { stats.subsets++; return 3; }
    return 'stall';
  }

  /** 需要假设时，选候选最少的单元，返回它的候选格 */
  function guessOptions(s) {
    let best = null;
    const consider = (list) => {
      const cs = list.filter((x) => s.cand[x]);
      if (cs.length >= 2 && (!best || cs.length < best.length)) best = cs;
    };
    for (let k = 0; k < N; k++) consider(lists.region[k]);
    for (let r = 0; r < N; r++) consider(lists.row[r]);
    for (let c = 0; c < N; c++) consider(lists.col[c]);
    return best;
  }

  /** 逻辑推演到底；推不动就假设。depth = 当前假设的嵌套深度。返回是否解出 */
  function run(s, depth) {
    for (;;) {
      if (s.count === N) { stats.solved = true; stats.solution = Array.from(s.placed); return true; }
      const res = step(s);
      if (res === 'contradiction') return false;
      if (res === 'stall') {
        if (stats.firstLevel === 0) stats.firstLevel = 4;
        if (stats.maxLevel < 4) stats.maxLevel = 4;
        const options = guessOptions(s);
        if (!options) return false;
        for (const g of options) {
          const trial = clone(s);
          place(trial, g);
          stats.guesses++;
          if (stats.guessDepth < depth + 1) stats.guessDepth = depth + 1;
          if (run(trial, depth + 1)) return true;
        }
        return false;
      }
      if (depth > 0) stats.guessSteps++;
      if (stats.firstLevel === 0) stats.firstLevel = res;
      if (stats.maxLevel < res) stats.maxLevel = res;
    }
  }

  run(initialState(), 0);
  return {
    tier: stats.maxLevel,
    score: computeScore(stats),
    unique: findAllSolutions(regions, N, 2).length === 1,
    ...stats,
  };
}

function popcount(n) {
  let c = 0;
  while (n) { n &= n - 1; c++; }
  return c;
}

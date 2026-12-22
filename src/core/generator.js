/**
 * 关卡生成：随机解 → 区域随机生长 → 唯一解修复。
 *
 * 思路：先随机得到一个合法解，再以解的 N 个格子为种子把棋盘"生长"成 N 个连通区域
 * （每个区域恰好包含一只解动物，所以真解永远合法）。随机分区几乎不可能恰好唯一解，
 * 因此再做"修复"：让每一个多余的错误解失效，直到只剩真解。
 */
import {
  orthoNeighbors, isConnected, isSafePermutation, shuffle, pick, MIN_SIZE, MAX_SIZE,
} from './puzzle.js';
import { findAllSolutions } from './solver.js';

/**
 * 生成参数：
 * - elong    区域形状偏细长的程度（0 = 团块，1 = 蛇形）
 * - balance  扩张时偏向小区域的概率（越大区域面积越均衡）
 * - minSize  区域面积下限
 * - maxSize  区域面积上限
 */
export const DEFAULT_PARAMS = Object.freeze({ elong: 0.5, balance: 0.7, minSize: 2, maxSize: Infinity });

/** 随机生成一个合法解（对列号全排列做拒绝采样） */
export function randomSolution(N, rng) {
  const cols = Array.from({ length: N }, (_, i) => i);
  do shuffle(cols, rng);
  while (!isSafePermutation(cols));
  return cols.slice();
}

/**
 * 以解的 N 个格子为种子随机生长出 N 个四连通区域；区域 k 的种子是第 k 行的解格子。
 * 只向上下左右扩张，保证每个区域都是一个整体（不会出现只靠对角相连的同色碎片）。
 */
export function growRegions(N, solution, rng, params = {}) {
  const { elong = 0.5, balance = 0.7 } = params;
  const owner = new Int8Array(N * N).fill(-1);
  const size = new Array(N).fill(1);
  const frontier = Array.from({ length: N }, () => []);
  for (let k = 0; k < N; k++) {
    const seed = k * N + solution[k];
    owner[seed] = k;
    frontier[k].push(...orthoNeighbors(seed, N));
  }
  let remaining = N * N - N;
  while (remaining > 0) {
    const active = [];
    for (let k = 0; k < N; k++) if (frontier[k].length) active.push(k);
    let k;
    if (rng() < balance) {
      const min = Math.min(...active.map((a) => size[a]));
      k = pick(active.filter((a) => size[a] === min), rng);
    } else {
      k = pick(active, rng);
    }
    const f = frontier[k];
    // 偏向最新的前沿格子会得到细长的区域，完全随机则偏向团块
    const idx = rng() < elong ? f.length - 1 : Math.floor(rng() * f.length);
    const cell = f[idx];
    f[idx] = f[f.length - 1];
    f.pop();
    if (owner[cell] !== -1) continue; // 已被别的区域占领
    owner[cell] = k;
    size[k]++;
    remaining--;
    for (const nb of orthoNeighbors(cell, N)) if (owner[nb] === -1) f.push(nb);
  }
  return owner;
}

/**
 * 唯一解修复：反复让多余的错误解失效，直到只剩真解。
 * 对一个错误解 w，把 w 中某个"非真解"格子 x 从区域 A 划归到 w 中另一格所在区域 B，
 * 这样 w 就出现"同区域两只动物"而失效。要求 x 与 B 相邻、A 去掉 x 后仍连通且面积不小于下限。
 * 只在解数减少时接受修改。返回是否成功修复。
 */
export function repairUniqueness(regions, solution, N, rng, params = {}) {
  const { minSize = 2, maxSize = Infinity } = params;
  const trueCells = new Set(solution.map((c, r) => r * N + c));
  let sols = findAllSolutions(regions, N);
  for (let iter = 0; sols.length > 1; iter++) {
    if (iter > 500) return false;
    const size = new Array(N).fill(0);
    for (let i = 0; i < N * N; i++) size[regions[i]]++;
    const wrongs = shuffle(sols.filter((p) => p.join() !== solution.join()), rng);
    let fixed = false;
    for (const w of wrongs) {
      const moves = candidateMoves(regions, N, w, trueCells, size, minSize, maxSize);
      shuffle(moves, rng);
      for (const [x, from, to] of moves) {
        regions[x] = to;
        const next = findAllSolutions(regions, N);
        if (next.length < sols.length) {
          sols = next;
          fixed = true;
          break;
        }
        regions[x] = from; // 没有改善则回退
      }
      if (fixed) break;
    }
    if (!fixed) return false;
  }
  return sols.length === 1;
}

function candidateMoves(regions, N, wrong, trueCells, size, minSize, maxSize) {
  const moves = [];
  for (let r = 0; r < N; r++) {
    const x = r * N + wrong[r];
    if (trueCells.has(x)) continue; // 真解格子不能动
    const from = regions[x];
    if (size[from] - 1 < minSize) continue;
    const targets = new Set();
    for (let r2 = 0; r2 < N; r2++) {
      if (r2 === r) continue;
      const to = regions[r2 * N + wrong[r2]];
      if (to !== from) targets.add(to);
    }
    for (const to of targets) {
      if (size[to] + 1 > maxSize) continue;
      if (!orthoNeighbors(x, N).some((nb) => regions[nb] === to)) continue; // x 必须与新区域四相邻，保证划入后仍连通
      if (!removable(regions, N, x, from)) continue;
      moves.push([x, from, to]);
    }
  }
  return moves;
}

/** 把格子 x 从区域 k 拿走后，区域 k 是否仍然连通 */
function removable(regions, N, x, k) {
  const rest = [];
  for (let i = 0; i < N * N; i++) if (regions[i] === k && i !== x) rest.push(i);
  return isConnected(rest, N);
}

/**
 * 生成一个唯一解关卡。返回 { size, regions: Uint8Array, solution: number[], attempts }。
 * rng 决定可复现性：同一个种子一定得到同一批关卡。
 */
export function generateLevel(N, rng, params = {}) {
  if (!Number.isInteger(N) || N < MIN_SIZE || N > MAX_SIZE) {
    throw new Error(`不支持的棋盘尺寸 ${N}×${N}（仅支持 ${MIN_SIZE}–${MAX_SIZE}）`);
  }
  const p = { ...DEFAULT_PARAMS, ...params };
  for (let attempt = 1; attempt <= 500; attempt++) {
    const solution = randomSolution(N, rng);
    const regions = growRegions(N, solution, rng, p);
    if (!sizesWithin(regions, N, p.minSize, p.maxSize)) continue;
    if (repairUniqueness(regions, solution, N, rng, p)) {
      return { size: N, regions, solution, attempts: attempt };
    }
  }
  throw new Error(`无法为 ${N}×${N} 生成唯一解关卡，请放宽生成参数`);
}

function sizesWithin(regions, N, minSize, maxSize) {
  const size = new Array(N).fill(0);
  for (let i = 0; i < N * N; i++) size[regions[i]]++;
  return size.every((s) => s >= minSize && s <= maxSize);
}

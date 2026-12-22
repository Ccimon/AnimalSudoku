/**
 * 精确求解器：枚举 / 统计一个区域布局的全部解。
 *
 * 每个区域一只 + 每行每列至多一只 ⇒ 解必然是"每行一只、每列一只"的列排列；
 * 不对角相邻只需检查相邻两行（|p[r+1] - p[r]| ≥ 2）。
 * 满足这些条件的排列总数很少（N=5/6/7 时分别只有 14/90/646 个），
 * 所以枚举全部解只需先算出这些"安全排列"，再逐一过滤区域约束。
 */
import { isSafePermutation, respectsRegions } from './puzzle.js';

const cache = new Map();

/** 所有无对角相邻的列排列，按字典序排列 */
export function safePermutations(N) {
  if (cache.has(N)) return cache.get(N);
  const out = [];
  const cur = [];
  const used = new Uint8Array(N);
  const backtrack = (r) => {
    if (r === N) {
      out.push(cur.slice());
      return;
    }
    for (let c = 0; c < N; c++) {
      if (used[c]) continue;
      if (r > 0 && Math.abs(cur[r - 1] - c) < 2) continue;
      used[c] = 1;
      cur.push(c);
      backtrack(r + 1);
      cur.pop();
      used[c] = 0;
    }
  };
  backtrack(0);
  cache.set(N, out);
  return out;
}

/** 枚举全部解（最多 limit 个），每个解是"每行的列号"数组 */
export function findAllSolutions(regions, N, limit = Infinity) {
  const out = [];
  for (const p of safePermutations(N)) {
    if (respectsRegions(p, regions, N)) {
      out.push(p);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** 解的数量（数到 limit 就停） */
export function countSolutions(regions, N, limit = 2) {
  return findAllSolutions(regions, N, limit).length;
}

export function hasUniqueSolution(regions, N) {
  return countSolutions(regions, N, 2) === 1;
}

/** 任意一个解；无解返回 null */
export function solve(regions, N) {
  const [first] = findAllSolutions(regions, N, 1);
  return first ?? null;
}

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { safePermutations, findAllSolutions, countSolutions, hasUniqueSolution, solve } from '../src/core/solver.js';
import { isSafePermutation, createRng, shuffle } from '../src/core/puzzle.js';

/** 独立的暴力枚举：直接按规则检查所有 N! 个排列（不用"安全排列"预筛选），作为求解器的对照 */
function bruteForce(regions, N) {
  const out = [];
  const p = Array.from({ length: N }, (_, i) => i);
  const permute = (k) => {
    if (k === N) {
      let ok = true;
      for (let r = 0; r < N && ok; r++) {
        for (let r2 = r + 1; r2 < N && ok; r2++) {
          const adjacent = r2 - r <= 1 && Math.abs(p[r2] - p[r]) <= 1;
          const sameRegion = regions[r * N + p[r]] === regions[r2 * N + p[r2]];
          if (adjacent || sameRegion) ok = false;
        }
      }
      if (ok) out.push(p.slice());
      return;
    }
    for (let i = k; i < N; i++) {
      [p[k], p[i]] = [p[i], p[k]];
      permute(k + 1);
      [p[k], p[i]] = [p[i], p[k]];
    }
  };
  permute(0);
  return out;
}

/** 随机生成一个合法的区域布局（N 个四连通区域） */
function randomRegions(N, rng) {
  const owner = new Int8Array(N * N).fill(-1);
  const seeds = shuffle([...Array(N * N).keys()], rng).slice(0, N);
  seeds.forEach((s, k) => { owner[s] = k; });
  const frontier = seeds.map((s) => {
    const r = (s / N) | 0, c = s % N, out = [];
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < N && nc >= 0 && nc < N) out.push(nr * N + nc);
    }
    return out;
  });
  for (let remaining = N * N - N; remaining > 0;) {
    const k = Math.floor(rng() * N);
    const f = frontier[k];
    if (!f.length) continue;
    const cell = f.splice(Math.floor(rng() * f.length), 1)[0];
    if (owner[cell] !== -1) continue;
    owner[cell] = k;
    remaining--;
    const r = (cell / N) | 0, c = cell % N;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < N && nc >= 0 && nc < N && owner[nr * N + nc] === -1) f.push(nr * N + nc);
    }
  }
  return owner;
}

test('无对角相邻的排列数量：N=5/6/7 分别为 14/90/646', () => {
  assert.equal(safePermutations(5).length, 14);
  assert.equal(safePermutations(6).length, 90);
  assert.equal(safePermutations(7).length, 646);
  for (const N of [5, 6, 7]) {
    for (const p of safePermutations(N)) assert.ok(isSafePermutation(p), p.join(''));
  }
});

test('每行自成一个区域时，全部 14 个安全排列都是解', () => {
  const N = 5;
  const regions = new Uint8Array(N * N);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) regions[r * N + c] = r;
  assert.equal(findAllSolutions(regions, N).length, 14);
  assert.equal(countSolutions(regions, N), 2, 'limit=2 时数到 2 就停');
  assert.equal(hasUniqueSolution(regions, N), false);
  assert.ok(solve(regions, N), '仍然能返回其中一个解');
});

test('整个棋盘只有一个区域时无解', () => {
  const regions = new Uint8Array(25);
  assert.deepEqual(findAllSolutions(regions, 5), []);
  assert.equal(solve(regions, 5), null);
});

test('求解器与独立的暴力枚举在随机布局上结果一致', () => {
  const rng = createRng(42);
  for (const N of [5, 6, 7]) {
    for (let i = 0; i < 40; i++) {
      const regions = randomRegions(N, rng);
      const expected = bruteForce(regions, N).map((p) => p.join('')).sort();
      const actual = findAllSolutions(regions, N).map((p) => p.join('')).sort();
      assert.deepEqual(actual, expected, `N=${N} regions=${Array.from(regions).join('')}`);
      assert.equal(hasUniqueSolution(regions, N), expected.length === 1);
      assert.equal(countSolutions(regions, N, 1000), expected.length);
    }
  }
});

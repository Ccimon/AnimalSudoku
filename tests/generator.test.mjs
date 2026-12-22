import { test } from 'node:test';
import assert from 'node:assert/strict';

import { generateLevel, growRegions, repairUniqueness, randomSolution, DEFAULT_PARAMS } from '../src/core/generator.js';
import { findAllSolutions, hasUniqueSolution } from '../src/core/solver.js';
import {
  createRng, isSafePermutation, respectsRegions, validateRegions, regionCells, canonicalKey,
} from '../src/core/puzzle.js';

const SIZES = [5, 6, 7];

test('randomSolution 总是返回合法解', () => {
  const rng = createRng(1);
  for (const N of SIZES) {
    for (let i = 0; i < 50; i++) {
      const p = randomSolution(N, rng);
      assert.equal(new Set(p).size, N, '每列恰好一次');
      assert.ok(isSafePermutation(p), p.join(''));
    }
  }
});

test('growRegions：区域连通、编号 0..N-1 齐全，且每个区域恰好包含一只解动物', () => {
  const rng = createRng(2);
  for (const N of SIZES) {
    for (let i = 0; i < 20; i++) {
      const solution = randomSolution(N, rng);
      const regions = growRegions(N, solution, rng, DEFAULT_PARAMS);
      assert.ok(validateRegions(regions, N).ok);
      assert.ok(respectsRegions(solution, regions, N));
    }
  }
});

test('repairUniqueness 把多解布局修复成唯一解，且真解不变', () => {
  const rng = createRng(3);
  for (const N of SIZES) {
    for (let i = 0; i < 10; i++) {
      const solution = randomSolution(N, rng);
      const regions = growRegions(N, solution, rng, DEFAULT_PARAMS);
      const ok = repairUniqueness(regions, solution, N, rng, DEFAULT_PARAMS);
      if (!ok) continue; // 修复失败是允许的（调用方会重新生成）
      assert.ok(hasUniqueSolution(regions, N));
      assert.deepEqual(findAllSolutions(regions, N), [solution]);
    }
  }
});

test('generateLevel：每种尺寸都能产出唯一解关卡，区域合法且尊重面积约束', () => {
  for (const N of SIZES) {
    const rng = createRng(N * 100);
    for (let i = 0; i < 25; i++) {
      const level = generateLevel(N, rng, { minSize: 2, maxSize: 2 * N });
      assert.equal(level.size, N);
      assert.ok(validateRegions(level.regions, N).ok);
      assert.ok(hasUniqueSolution(level.regions, N), `N=${N} regions=${Array.from(level.regions).join('')}`);
      assert.deepEqual(findAllSolutions(level.regions, N), [level.solution]);
      for (const cells of regionCells(level.regions, N)) {
        assert.ok(cells.length >= 2 && cells.length <= 2 * N, `区域面积 ${cells.length} 越界`);
      }
    }
  }
});

test('generateLevel 允许 1 格区域时也保持唯一解', () => {
  const rng = createRng(555);
  for (let i = 0; i < 20; i++) {
    const level = generateLevel(5, rng, { minSize: 1, maxSize: 10 });
    assert.ok(hasUniqueSolution(level.regions, 5));
  }
});

test('同一个种子生成完全相同的关卡（可复现）', () => {
  const run = () => {
    const rng = createRng(2026);
    return Array.from({ length: 10 }, () => {
      const lv = generateLevel(6, rng);
      return Array.from(lv.regions).join('') + '|' + lv.solution.join('');
    });
  };
  assert.deepEqual(run(), run());
});

test('generateLevel 在约束过紧时会抛错而不是死循环', () => {
  // 5×5 共 25 格、5 个区域，面积下限 6 无法满足
  assert.throws(() => generateLevel(5, createRng(9), { minSize: 6 }), /无法/);
});

test('canonicalKey 在旋转/镜像/重新编号下保持一致，不同布局则不同', () => {
  const N = 5;
  const regions = new Uint8Array(N * N);
  // 0 0 0 1 1 / 0 0 0 1 1 / 2 2 0 1 1 / 2 2 3 3 1 / 2 4 4 4 4
  const layout = '0001100001220112233124444';
  for (let i = 0; i < N * N; i++) regions[i] = layout.charCodeAt(i) - 48;
  assert.ok(validateRegions(regions, N).ok);
  const key = canonicalKey(regions, N);
  const flip = new Uint8Array(N * N);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) flip[r * N + (N - 1 - c)] = regions[r * N + c];
  assert.equal(canonicalKey(flip, N), key, '镜像后键不变');
  const relabel = Uint8Array.from(regions, (k) => (k + 2) % 5);
  assert.equal(canonicalKey(relabel, N), key, '重新编号后键不变');
  const other = Uint8Array.from(regions);
  other[12] = 3;
  assert.notEqual(canonicalKey(other, N), key, '改动一个格子的键不同');
});

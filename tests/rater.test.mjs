import { test } from 'node:test';
import assert from 'node:assert/strict';

import { rateLevel, computeScore, TIER_NAMES, SCORE_SCALES } from '../src/core/rater.js';
import { generateLevel } from '../src/core/generator.js';
import { findAllSolutions } from '../src/core/solver.js';
import { createRng } from '../src/core/puzzle.js';

const rowRegions = (N) => {
  const regions = new Uint8Array(N * N);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) regions[r * N + c] = r;
  return regions;
};

test('多解布局：评级器能推出一个解，但 unique = false', () => {
  const N = 5;
  const r = rateLevel(rowRegions(N), N);
  assert.equal(r.solved, true);
  assert.equal(r.unique, false);
  assert.equal(r.solution.length, N);
  assert.ok(findAllSolutions(rowRegions(N), N).some((p) => p.join('') === r.solution.join('')));
});

test('生成的唯一解关卡：评级器解出的就是真解，且标记为唯一', () => {
  const rng = createRng(11);
  for (const N of [5, 6, 7]) {
    for (let i = 0; i < 15; i++) {
      const level = generateLevel(N, rng);
      const r = rateLevel(level.regions, N);
      assert.equal(r.solved, true);
      assert.equal(r.unique, true);
      assert.equal(r.solution.join(''), level.solution.join(''));
    }
  }
});

test('简单档（tier 1）只用到唯一格，分数落在 1–25', () => {
  const rng = createRng(12);
  let found = 0;
  for (let i = 0; i < 3000 && found < 10; i++) {
    const level = generateLevel(5, rng, { minSize: 1, maxSize: 10 });
    const r = rateLevel(level.regions, 5);
    if (r.tier !== 1) continue;
    found++;
    assert.equal(r.maxLevel, 1);
    assert.equal(r.firstLevel, 1);
    assert.equal(r.interactions + r.conflicts + r.subsets + r.guesses, 0);
    assert.equal(r.singles, 5, '每行一只，全是直接放置');
    assert.ok(r.score >= 1 && r.score <= 25, `score=${r.score}`);
  }
  assert.equal(found, 10, '应该能找到简单档关卡');
});

test('档位与分数区间一致，档位名称正确', () => {
  const rng = createRng(13);
  const tiersSeen = new Set();
  for (const N of [5, 6, 7]) {
    for (let i = 0; i < 60; i++) {
      const level = generateLevel(N, rng, { minSize: i % 2 ? 1 : 2, maxSize: 2 * N });
      const r = rateLevel(level.regions, N);
      tiersSeen.add(r.tier);
      assert.ok(r.tier >= 1 && r.tier <= 4);
      assert.ok(r.score >= (r.tier - 1) * 25 + 1 && r.score <= r.tier * 25, `tier=${r.tier} score=${r.score}`);
      assert.ok(TIER_NAMES[r.tier]);
      if (r.tier < 4) assert.equal(r.guesses, 0, '不需要试错的关卡 guesses 必须为 0');
      if (r.tier >= 4) assert.ok(r.guesses > 0, '大师档必须有假设');
    }
  }
  assert.deepEqual([...tiersSeen].sort(), [1, 2, 3, 4], '四个档位都应出现');
});

test('computeScore 单调：技巧用量越多分越高，且封顶在档位区间内', () => {
  const base = { maxLevel: 3, firstLevel: 2, singleRow: 0, singleCol: 0, interactions: 1, conflicts: 1, subsets: 0, guesses: 0, guessDepth: 0, guessSteps: 0 };
  const s1 = computeScore(base);
  assert.ok(s1 > computeScore({ ...base, conflicts: 0 }));
  assert.ok(computeScore({ ...base, conflicts: 9 }) > s1);
  assert.ok(computeScore({ ...base, conflicts: 999 }) <= 75, '困难档最高 75');
  assert.ok(computeScore({ ...base, interactions: 0, conflicts: 0 }) >= 51, '困难档最低 51');
  assert.equal(SCORE_SCALES.length, 5);
});

test('评级器是确定性的', () => {
  const level = generateLevel(7, createRng(14));
  assert.deepEqual(rateLevel(level.regions, 7), rateLevel(level.regions, 7));
});

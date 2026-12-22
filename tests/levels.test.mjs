import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { parseRegions, validateRegions, canonicalKey, regionsToString } from '../src/core/puzzle.js';
import { findAllSolutions, hasUniqueSolution } from '../src/core/solver.js';
import { rateLevel, TIER_NAMES } from '../src/core/rater.js';

const levels = JSON.parse(await readFile(new URL('../src/data/levels.json', import.meta.url)));

test('内置关卡：ID 唯一、区域合法、唯一解、存档解正确', () => {
  assert.ok(levels.length >= 3 * 4 * 10, `关卡数量 ${levels.length} 太少`);
  const ids = new Set();
  for (const lv of levels) {
    assert.ok(!ids.has(lv.id), `ID 重复: ${lv.id}`);
    ids.add(lv.id);
    assert.ok([5, 6, 7].includes(lv.size), `${lv.id} 尺寸非法`);
    const regions = parseRegions(lv.regions);
    assert.equal(regions.length, lv.size * lv.size, `${lv.id} 区域串长度错误`);
    const check = validateRegions(regions, lv.size);
    assert.ok(check.ok, `${lv.id} 区域非法: ${check.error}`);
    assert.ok(hasUniqueSolution(regions, lv.size), `${lv.id} 不是唯一解`);
    const solutions = findAllSolutions(regions, lv.size);
    assert.equal(solutions.length, 1, `${lv.id} 解数 ${solutions.length}`);
    assert.equal(solutions[0].join(''), lv.solution, `${lv.id} 存档的解与求解器不一致`);
  }
});

test('内置关卡：没有旋转/镜像后重复的关卡', () => {
  const keys = new Set();
  for (const lv of levels) {
    const key = `${lv.size}:${canonicalKey(parseRegions(lv.regions), lv.size)}`;
    assert.ok(!keys.has(key), `${lv.id} 与其它关卡对称重复`);
    keys.add(key);
  }
});

test('内置关卡：难度档与分数和评估器重新计算的结果一致', () => {
  const perGroup = new Map();
  for (const lv of levels) {
    const r = rateLevel(parseRegions(lv.regions), lv.size);
    assert.equal(r.tier, lv.difficulty.tier, `${lv.id} 档位不一致`);
    assert.equal(r.score, lv.difficulty.score, `${lv.id} 分数不一致`);
    assert.equal(lv.difficulty.name, TIER_NAMES[r.tier]);
    assert.ok(r.score >= (r.tier - 1) * 25 + 1 && r.score <= r.tier * 25);
    const k = `${lv.size}-${r.tier}`;
    perGroup.set(k, (perGroup.get(k) ?? 0) + 1);
  }
  for (const size of [5, 6, 7]) {
    for (const tier of [1, 2, 3, 4]) {
      assert.ok((perGroup.get(`${size}-${tier}`) ?? 0) >= 10, `${size}×${size} 的 ${TIER_NAMES[tier]} 档关卡不足`);
    }
  }
});

test('内置关卡：同档内按难度分升序排列，ID 按尺寸连续编号', () => {
  const bySize = new Map();
  for (const lv of levels) {
    if (!bySize.has(lv.size)) bySize.set(lv.size, []);
    bySize.get(lv.size).push(lv);
  }
  for (const [size, list] of bySize) {
    list.forEach((lv, i) => assert.equal(lv.id, `${size}-${String(i + 1).padStart(3, '0')}`));
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1].difficulty, b = list[i].difficulty;
      assert.ok(a.tier < b.tier || (a.tier === b.tier && a.score <= b.score), `${list[i - 1].id} → ${list[i].id} 顺序错误`);
    }
  }
});

test('内置关卡：普通及以上档位没有 1 格区域，简单档 1 格区域不超过 2 个', () => {
  for (const lv of levels) {
    const regions = parseRegions(lv.regions);
    const count = new Array(lv.size).fill(0);
    for (const k of regions) count[k]++;
    const lone = count.filter((c) => c === 1).length;
    if (lv.difficulty.tier === 1) assert.ok(lone >= 1 && lone <= 2, `${lv.id} 简单档应有 1~2 个单格区域，实际 ${lone}`);
    else assert.equal(lone, 0, `${lv.id} 不应有单格区域: ${regionsToString(regions)}`);
  }
});

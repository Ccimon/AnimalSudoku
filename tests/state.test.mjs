import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createGame, toggleAnimal, conflictsWith, conflictingCells, animalsConflict, isSolved,
  beginMarkDrag, extendMarkDrag, cellIndex, takeHint,
} from '../src/game/state.js';

// 5×5，每行自成一个区域（区域 r = 第 r 行），解为 [1, 3, 0, 2, 4]
const level = { size: 5, regions: '0000011111222223333344444', solution: '13024' };
const idx = (r, c) => r * 5 + c;

test('左键放置 / 再点取消', () => {
  const g = createGame(level);
  const res = toggleAnimal(g, idx(0, 1));
  assert.equal(res.action, 'place');
  assert.equal(g.animals[idx(0, 1)], 1);
  assert.equal(g.animalCount, 1);
  assert.equal(res.solved, false);
  assert.equal(toggleAnimal(g, idx(0, 1)).action, 'remove');
  assert.equal(g.animalCount, 0);
});

test('冲突判定覆盖四种规则：同行、同列、对角相邻、同区域', () => {
  const g = createGame(level);
  toggleAnimal(g, idx(0, 1));
  assert.deepEqual(conflictsWith(g, idx(0, 4)), [idx(0, 1)], '同行');
  assert.deepEqual(conflictsWith(g, idx(3, 1)), [idx(0, 1)], '同列');
  assert.deepEqual(conflictsWith(g, idx(1, 2)), [idx(0, 1)], '对角相邻');
  assert.deepEqual(conflictsWith(g, idx(1, 1)), [idx(0, 1)], '上下相邻');
  assert.deepEqual(conflictsWith(g, idx(0, 3)), [idx(0, 1)], '同区域（第 0 行是一个区域）');
  assert.deepEqual(conflictsWith(g, idx(1, 3)), [], '不冲突');
});

test('放下的动物与已有动物冲突时计一次错误，并高亮双方', () => {
  const g = createGame(level);
  toggleAnimal(g, idx(0, 1));
  const res = toggleAnimal(g, idx(0, 4));
  assert.deepEqual(res.conflicts, [idx(0, 1)]);
  assert.equal(g.mistakes, 1);
  assert.deepEqual([...conflictingCells(g)].sort(), [idx(0, 1), idx(0, 4)].sort());
  // 移除后冲突消失，但错误数不回退
  toggleAnimal(g, idx(0, 4));
  assert.equal(conflictingCells(g).size, 0);
  assert.equal(g.mistakes, 1);
});

test('按解放满 N 只动物且无冲突 → 成功', () => {
  const g = createGame(level);
  [1, 3, 0, 2, 4].forEach((c, r) => {
    const res = toggleAnimal(g, idx(r, c));
    assert.equal(res.solved, r === 4, `第 ${r} 只`);
  });
  assert.equal(isSolved(g), true);
  assert.equal(g.solved, true);
  assert.equal(g.mistakes, 0);
  // 已通关后不再响应
  assert.equal(toggleAnimal(g, idx(0, 0)).action, 'none');
  assert.equal(beginMarkDrag(g, 0, 0), null);
});

test('N 只动物但有冲突 → 不算成功', () => {
  const g = createGame(level);
  [1, 3, 0, 2, 4].forEach((c, r) => toggleAnimal(g, idx(r, c)));
  const g2 = createGame(level);
  // 把第 4 行放到与第 3 行对角相邻的位置
  [1, 3, 0, 2].forEach((c, r) => toggleAnimal(g2, idx(r, c)));
  toggleAnimal(g2, idx(4, 1)); // (3,2) 与 (4,1) 对角相邻
  assert.equal(g2.animalCount, 5);
  assert.equal(isSolved(g2), false);
  assert.equal(g2.solved, false);
});

test('规则 5：右键按在无动物无标记的格子 → 本次拖动画叉', () => {
  const g = createGame(level);
  const drag = beginMarkDrag(g, 2.5, 2.5);
  assert.equal(drag.mode, 'draw');
  assert.equal(g.marks[idx(2, 2)], 1);
  extendMarkDrag(g, drag, 2.5, 4.5);
  assert.equal(g.marks[idx(2, 3)], 1);
  assert.equal(g.marks[idx(2, 4)], 1);
  assert.equal(g.marks[idx(2, 0)], 0);
});

test('规则 5：右键按在已有标记的格子 → 本次拖动擦除叉号', () => {
  const g = createGame(level);
  let drag = beginMarkDrag(g, 0.5, 0.5);
  extendMarkDrag(g, drag, 0.5, 4.5);
  assert.equal(g.marks.filter(Boolean).length, 5);
  drag = beginMarkDrag(g, 0.5, 2.5); // 该格有标记
  assert.equal(drag.mode, 'erase');
  assert.equal(g.marks[idx(0, 2)], 0, '按下即擦除起始格');
  extendMarkDrag(g, drag, 0.5, 4.5);
  assert.equal(g.marks[idx(0, 3)], 0);
  assert.equal(g.marks[idx(0, 4)], 0);
  assert.equal(g.marks[idx(0, 0)], 1);
  assert.equal(g.marks[idx(0, 1)], 1);
});

test('规则 5：快速滑动时沿路径插值，不漏掉中间格子', () => {
  const g = createGame(level);
  const drag = beginMarkDrag(g, 0.5, 0.5);
  extendMarkDrag(g, drag, 4.5, 4.5); // 一次跳到对角
  for (let k = 0; k < 5; k++) assert.equal(g.marks[idx(k, k)], 1, `(${k},${k})`);
  extendMarkDrag(g, drag, 4.5, 0.5); // 底边横扫
  for (let c = 0; c < 5; c++) assert.equal(g.marks[idx(4, c)], 1);
});

test('规则 5：画叉跳过有动物的格子；放动物会清掉该格的叉；擦除模式碰到动物无副作用', () => {
  const g = createGame(level);
  toggleAnimal(g, idx(1, 3));
  const drag = beginMarkDrag(g, 1.5, 0.5);
  extendMarkDrag(g, drag, 1.5, 4.5);
  assert.equal(g.marks[idx(1, 3)], 0, '动物格不打叉');
  assert.equal(g.marks[idx(1, 2)], 1);
  toggleAnimal(g, idx(1, 2));
  assert.equal(g.marks[idx(1, 2)], 0, '放动物清叉');
  toggleAnimal(g, idx(1, 2)); // 再移除
  const drag2 = beginMarkDrag(g, 1.5, 4.5); // (1,4) 有叉 → erase
  assert.equal(drag2.mode, 'erase');
  extendMarkDrag(g, drag2, 1.5, 0.5);
  assert.equal(g.animals[idx(1, 3)], 1, '擦除不影响动物');
});

test('cellIndex 对越界坐标做钳制', () => {
  const g = createGame(level);
  assert.equal(cellIndex(g, -3, 9), idx(0, 4));
  assert.equal(cellIndex(g, 2.9, 2.1), idx(2, 2));
});

test('提示：先移除放错的动物，再逐只放正确的动物，直到通关', () => {
  const g = createGame(level);
  toggleAnimal(g, idx(0, 0)); // 放错
  assert.equal(takeHint(g).type, 'remove');
  assert.equal(g.animalCount, 0);
  toggleAnimal(g, idx(2, 0)); // 正确
  let hints = 1;
  for (let i = 0; i < 10 && !g.solved; i++) {
    const h = takeHint(g);
    if (!h) break;
    hints++;
    assert.equal(h.type, 'place');
    if (h.index !== idx(2, 0)) assert.equal(g.animals[h.index], 1);
  }
  assert.equal(g.solved, true);
  assert.equal(g.hints, hints);
  assert.equal(g.mistakes, 0, '提示放置的动物不会计错');
  assert.equal(takeHint(g), null);
});

test('animalsConflict 对同一格返回 false', () => {
  const g = createGame(level);
  assert.equal(animalsConflict(g, idx(1, 1), idx(1, 1)), false);
});

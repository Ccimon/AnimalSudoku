import { test } from 'node:test';
import assert from 'node:assert/strict';

import { TUTORIAL_LEVEL, createTutorial, singleRegionCascade, syncTutorial, nextTutorial, tutorialHint, placementNote, currentStep } from '../src/game/tutorial.js';
import { createGame, toggleAnimal, beginMarkDrag, extendMarkDrag, isSolved } from '../src/game/state.js';
import { parseRegions, validateRegions, rowOf, colOf } from '../src/core/puzzle.js';
import { findAllSolutions } from '../src/core/solver.js';

const animals = ['🦊', '🐯', '🐱', '🐸', '🐼', '🐶', '🐰'];

test('教程关卡：区域合法、唯一解、左上角是 1 格区域', () => {
  const regions = parseRegions(TUTORIAL_LEVEL.regions);
  assert.ok(validateRegions(regions, 5).ok);
  const solutions = findAllSolutions(regions, 5);
  assert.equal(solutions.length, 1, '教程关卡必须唯一解');
  assert.equal(solutions[0].join(''), TUTORIAL_LEVEL.solution);
  assert.equal(TUTORIAL_LEVEL.solution[0], '0', '第一只放在左上角');
});

test('教程关卡的放置顺序：每一步恰好一个区域剩唯一位置', () => {
  const regions = parseRegions(TUTORIAL_LEVEL.regions);
  const order = singleRegionCascade(regions, 5, 0);
  assert.deepEqual(order, [
    { region: 2, cell: 11 }, // 🐱 (2,1)
    { region: 4, cell: 22 }, // 🐼 (4,2)
    { region: 3, cell: 19 }, // 🐸 (3,4)
    { region: 1, cell: 8 },  // 🐯 (1,3)
  ]);
  assert.deepEqual(order.map((o) => rowOf(o.cell, 5)), [2, 4, 3, 1], '放置顺序的行号');
  for (const o of order) assert.equal(colOf(o.cell, 5), Number(TUTORIAL_LEVEL.solution[rowOf(o.cell, 5)]), '每只都在答案位置上');
});

test('按剧本操作时教程逐步推进到最后一步', () => {
  const tut = createTutorial();
  const g = createGame(TUTORIAL_LEVEL);
  const ids = [];
  const expect = (id) => { assert.equal(currentStep(tut).id, id, `应在步骤 ${id}`); ids.push(id); };

  expect('welcome');
  assert.equal(syncTutorial(tut, g), false, 'ack 步骤不会自动推进');
  assert.equal(nextTutorial(tut), true);
  expect('place-first');
  // 点别的格子不被允许
  assert.equal(currentStep(tut).canClick(24), false);
  toggleAnimal(g, 0); syncTutorial(tut, g);
  expect('explain');
  nextTutorial(tut);
  expect('mark-row');
  // 第一行 1..4 打叉
  let drag = beginMarkDrag(g, 0.5, 1.5);
  extendMarkDrag(g, drag, 0.5, 4.5);
  syncTutorial(tut, g);
  expect('mark-col');
  drag = beginMarkDrag(g, 1.5, 0.5);
  extendMarkDrag(g, drag, 4.5, 0.5);
  syncTutorial(tut, g);
  expect('erase');
  assert.equal(g.marks[4], 1, '右上角此时应有叉');
  drag = beginMarkDrag(g, 0.5, 4.5); // 有叉 → 擦除模式
  syncTutorial(tut, g);
  expect('conflict');
  toggleAnimal(g, 4); syncTutorial(tut, g);
  assert.equal(g.mistakes, 1, '故意放错计一次错误');
  expect('conflict-remove');
  toggleAnimal(g, 4); syncTutorial(tut, g);
  assert.equal(g.animalCount, 1);
  expect('place-2');
  toggleAnimal(g, 11); syncTutorial(tut, g);
  expect('place-3');
  toggleAnimal(g, 22); syncTutorial(tut, g);
  expect('free');
  assert.equal(currentStep(tut).canClick(0), true, '自由阶段任意格子都能点');
  assert.equal(tutorialHint(tut, g), 19, '帮我找：下一只是 (3,4)');
  toggleAnimal(g, 19); syncTutorial(tut, g);
  assert.equal(currentStep(tut).id, 'free', '还差一只，仍在自由阶段');
  assert.equal(tutorialHint(tut, g), 8);
  toggleAnimal(g, 8); syncTutorial(tut, g);
  expect('done');
  assert.ok(isSolved(g));
  assert.equal(tut.hintCell, -1, '进入新步骤后高亮提示清除');
  assert.deepEqual(ids, ['welcome', 'place-first', 'explain', 'mark-row', 'mark-col', 'erase', 'conflict', 'conflict-remove', 'place-2', 'place-3', 'free', 'done']);
});

test('步骤文案都能生成且包含对应区域的动物', () => {
  const tut = createTutorial();
  for (const step of tut.steps) {
    const text = step.text(animals);
    assert.equal(typeof text, 'string');
    if (step.kind !== 'done') assert.ok(text.length > 10, step.id);
  }
  assert.ok(tut.steps.find((s) => s.id === 'place-first').text(animals).includes('🦊'), '第一只引用粉色区域动物');
  assert.ok(tut.steps.find((s) => s.id === 'place-2').text(animals).includes('🐱'));
  assert.ok(tut.steps.find((s) => s.id === 'place-3').text(animals).includes('🐼'));
});

test('自由阶段放错的提示：放对清空，放错提醒拿走', () => {
  const tut = createTutorial();
  const g = createGame(TUTORIAL_LEVEL);
  [0, 11, 22].forEach((i) => toggleAnimal(g, i));
  tut.step = tut.steps.findIndex((s) => s.id === 'free'); // 直接进入自由阶段
  assert.equal(currentStep(tut).id, 'free');
  // (1,4) 不与已放的冲突，但不是答案
  toggleAnimal(g, 9);
  assert.equal(conflictsOf(g, 9).length, 0);
  assert.notEqual(placementNote(tut, g, 9), '');
  toggleAnimal(g, 9);
  assert.equal(placementNote(tut, g, 9), '');
  toggleAnimal(g, 19);
  assert.equal(placementNote(tut, g, 19), '');
});

function conflictsOf(g, i) {
  const out = [];
  for (let j = 0; j < g.animals.length; j++) if (g.animals[j] && j !== i && (g.regions[j] === g.regions[i] || rowOf(j, 5) === rowOf(i, 5) || colOf(j, 5) === colOf(i, 5) || (Math.abs(rowOf(j, 5) - rowOf(i, 5)) <= 1 && Math.abs(colOf(j, 5) - colOf(i, 5)) <= 1))) out.push(j);
  return out;
}

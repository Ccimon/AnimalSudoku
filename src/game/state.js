/**
 * 游戏状态（纯逻辑，不依赖 DOM，浏览器与 Node 通用）。
 *
 * game = {
 *   size, regions: Uint8Array, solution: number[],   // 关卡
 *   animals: Uint8Array,                             // 1 = 该格子有小动物
 *   marks: Uint8Array,                               // 1 = 该格子有叉号标记
 *   animalCount, mistakes, hints, solved,
 * }
 */
import { parseRegions, conflicts, rowOf, colOf } from '../core/puzzle.js';

export function createGame(level) {
  const N = level.size;
  return {
    size: N,
    regions: typeof level.regions === 'string' ? parseRegions(level.regions, N) : level.regions,
    solution: typeof level.solution === 'string' ? Array.from(level.solution, Number) : level.solution,
    animals: new Uint8Array(N * N),
    marks: new Uint8Array(N * N),
    animalCount: 0,
    mistakes: 0,
    hints: 0,
    solved: false,
  };
}

/** 两只动物是否违反规则：同区域、同行、同列或相邻（含对角） */
export function animalsConflict(game, a, b) {
  if (a === b) return false;
  return game.regions[a] === game.regions[b] || conflicts(a, b, game.size);
}

/** 与格子 i 上的动物冲突的其它动物 */
export function conflictsWith(game, i) {
  const out = [];
  for (let j = 0; j < game.animals.length; j++) {
    if (game.animals[j] && animalsConflict(game, j, i)) out.push(j);
  }
  return out;
}

/** 所有参与了冲突的动物格子（用于高亮） */
export function conflictingCells(game) {
  const placed = [];
  for (let i = 0; i < game.animals.length; i++) if (game.animals[i]) placed.push(i);
  const out = new Set();
  for (let a = 0; a < placed.length; a++) {
    for (let b = a + 1; b < placed.length; b++) {
      if (animalsConflict(game, placed[a], placed[b])) {
        out.add(placed[a]);
        out.add(placed[b]);
      }
    }
  }
  return out;
}

/** 每个区域各有一只动物且互不冲突（即 N 只动物且无冲突） */
export function isSolved(game) {
  return game.animalCount === game.size && conflictingCells(game).size === 0;
}

/**
 * 左键点击：没有动物就放置（并清掉该格的叉），已有动物则移除。
 * 返回 { action: 'place' | 'remove' | 'none', index, conflicts, solved }
 */
export function toggleAnimal(game, i) {
  if (game.solved) return { action: 'none', index: i, conflicts: [], solved: true };
  if (game.animals[i]) {
    game.animals[i] = 0;
    game.animalCount--;
    return { action: 'remove', index: i, conflicts: [], solved: false };
  }
  game.animals[i] = 1;
  game.marks[i] = 0;
  game.animalCount++;
  const hit = conflictsWith(game, i);
  if (hit.length) game.mistakes++;
  const solved = isSolved(game);
  if (solved) game.solved = true;
  return { action: 'place', index: i, conflicts: hit, solved };
}

// ---------- 右键标记（规则 5） ----------

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 浮点棋盘坐标（格子 k 的范围是 [k, k+1)）→ 格子索引 */
export function cellIndex(game, r, c) {
  const N = game.size;
  return clamp(Math.floor(r), 0, N - 1) * N + clamp(Math.floor(c), 0, N - 1);
}

function applyMark(game, mode, i) {
  if (mode === 'erase') game.marks[i] = 0;
  else if (!game.animals[i]) game.marks[i] = 1; // 画叉跳过有动物的格子
}

/**
 * 右键按下的格子决定本次拖动的模式：
 *   该格没有动物也没有标记 → 'draw'（给划过的格子打叉）
 *   该格已有标记           → 'erase'（清除划过的格子的叉）
 * 返回拖动上下文（之后用 extendMarkDrag 延伸），游戏已结束返回 null。
 */
export function beginMarkDrag(game, r, c) {
  if (game.solved) return null;
  const i = cellIndex(game, r, c);
  const drag = { mode: game.marks[i] ? 'erase' : 'draw', r, c };
  extendMarkDrag(game, drag, r, c);
  return drag;
}

/** 把拖动延伸到棋盘坐标 (r, c)：沿直线采样，保证快速滑动时经过的格子都被处理到 */
export function extendMarkDrag(game, drag, r, c) {
  const dist = Math.hypot(r - drag.r, c - drag.c);
  const steps = Math.max(1, Math.ceil(dist / 0.2));
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    applyMark(game, drag.mode, cellIndex(game, drag.r + (r - drag.r) * t, drag.c + (c - drag.c) * t));
  }
  drag.r = r;
  drag.c = c;
}

// ---------- 提示 ----------

function rowHasAnimal(game, r) {
  for (let c = 0; c < game.size; c++) if (game.animals[r * game.size + c]) return true;
  return false;
}

/**
 * 使用一次提示：优先移除一只放错的动物；没有放错的就放下一只正确的动物。
 * 返回 { type: 'remove' | 'place', index, solved } 或 null（无事可做）。
 */
export function takeHint(game) {
  if (game.solved) return null;
  const N = game.size;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (game.animals[i] && c !== game.solution[r]) {
        game.animals[i] = 0;
        game.animalCount--;
        game.hints++;
        return { type: 'remove', index: i, solved: false };
      }
    }
  }
  for (let r = 0; r < N; r++) {
    if (rowHasAnimal(game, r)) continue;
    const i = r * N + game.solution[r];
    game.animals[i] = 1;
    game.marks[i] = 0;
    game.animalCount++;
    game.hints++;
    const solved = isSolved(game);
    if (solved) game.solved = true;
    return { type: 'place', index: i, solved };
  }
  return null;
}

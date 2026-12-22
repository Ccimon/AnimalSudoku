/**
 * 新手教程（纯逻辑，不依赖 DOM）。
 *
 * 在一块专门挑选的 5×5 棋盘上分步引导：每一步只允许当前要学的操作，
 * 玩家完成对应动作后自动进入下一步。步骤对象：
 *   { id, kind: 'ack' | 'click' | 'mark' | 'free' | 'done', text(animalOf), target, area, canClick(i), done(state) }
 * - ack   需要玩家点「下一步」确认
 * - click 玩家必须左键点击 target 中的格子
 * - mark  玩家必须用右键拖动打叉 / 擦除到满足 done
 * - free  自由操作，解出整盘即完成
 */
import { rowOf, colOf, parseRegions, regionCells, neighbors } from '../core/puzzle.js';
import { isSolved } from './state.js';

export const TUTORIAL_LEVEL = Object.freeze({
  id: 'tutorial',
  size: 5,
  // 左上角是只有 1 格的区域；放下它之后，每一步都恰好只有一个区域剩唯一可放位置
  regions: '0211122111224132443324433',
  solution: '03142',
});

/**
 * 只用"区域唯一格"推演：放下 first 之后，每一步恰好只有一个区域剩一个候选格。
 * 返回放置顺序 [{ region, cell }]；某一步不唯一则返回 null。
 */
export function singleRegionCascade(regions, N, first) {
  const cand = new Uint8Array(N * N).fill(1);
  const placedRegions = new Uint8Array(N);
  const place = (i) => {
    placedRegions[regions[i]] = 1;
    const r = rowOf(i, N), c = colOf(i, N);
    for (let k = 0; k < N; k++) { cand[r * N + k] = 0; cand[k * N + c] = 0; }
    for (const nb of neighbors(i, N)) cand[nb] = 0;
    for (let k = 0; k < N * N; k++) if (regions[k] === regions[i]) cand[k] = 0;
  };
  place(first);
  const order = [];
  for (let step = 1; step < N; step++) {
    const singles = [];
    for (let k = 0; k < N; k++) {
      if (placedRegions[k]) continue;
      const left = [];
      for (let i = 0; i < N * N; i++) if (regions[i] === k && cand[i]) left.push(i);
      if (left.length === 0) return null;
      if (left.length === 1) singles.push({ region: k, cell: left[0] });
    }
    if (singles.length !== 1) return null;
    order.push(singles[0]);
    place(singles[0].cell);
  }
  return order;
}

/** 创建教程状态：{ step, steps, hintCell, note } */
export function createTutorial(level = TUTORIAL_LEVEL) {
  const N = level.size;
  const regions = parseRegions(level.regions, N);
  const cells = regionCells(regions, N);
  const loneRegion = cells.findIndex((c) => c.length === 1);
  const lone = cells[loneRegion][0];
  const order = singleRegionCascade(regions, N, lone);
  if (!order) throw new Error('教程关卡不满足"每一步恰好一个区域剩唯一位置"');

  const r0 = rowOf(lone, N), c0 = colOf(lone, N);
  const rowCells = Array.from({ length: N }, (_, c) => r0 * N + c).filter((i) => i !== lone);
  const colCells = Array.from({ length: N }, (_, r) => r * N + c0).filter((i) => i !== lone);
  const around = neighbors(lone, N);
  const far = rowCells[rowCells.length - 1]; // 该行离起点最远的格子：用来演示擦除和冲突
  const [second, third] = order;
  const allMarked = (list) => (s) => list.every((i) => s.marks[i]);
  const none = () => false;

  const steps = [
    {
      id: 'welcome', kind: 'ack', target: [], area: [], canClick: none, done: none,
      text: () => '欢迎来到动物数独！目标：给<b>每种颜色</b>各放一只小动物。<br>'
        + '规则只有一条：两只小动物不能在<b>同一行</b>、<b>同一列</b>或<b>相邻的格子</b>里。',
    },
    {
      id: 'place-first', kind: 'click', target: [lone], area: [],
      canClick: (i) => i === lone,
      done: (s) => !!s.animals[lone],
      text: (a) => `左上角这块颜色只有 1 个格子，${a[regions[lone]]} 只能住在这里。<b>左键点击它</b>，放下第一只小动物。`,
    },
    {
      id: 'explain', kind: 'ack', target: [], area: [...new Set([...rowCells, ...colCells, ...around])],
      canClick: none, done: none,
      text: () => '放好了！它所在的<b>这一行</b>、<b>这一列</b>和<b>周围一圈</b>（高亮处）都不能再放小动物了。下面用叉号把它们标出来。',
    },
    {
      id: 'mark-row', kind: 'mark', target: [], area: rowCells, canClick: none,
      done: allMarked(rowCells),
      text: () => '<b>按住右键</b>，从这一行最左边<b>一路划到最右边</b>，给划过的格子打上叉。',
    },
    {
      id: 'mark-col', kind: 'mark', target: [], area: colCells, canClick: none,
      done: allMarked(colCells),
      text: () => '很好！再<b>按住右键</b>，从这一列<b>往下划到底</b>，把这一列也打上叉。',
    },
    {
      id: 'erase', kind: 'mark', target: [far], area: [], canClick: none,
      done: (s) => !s.marks[far],
      text: () => '划错了也没关系：<b>在有叉的格子上按住右键再划一次</b>，就能擦掉叉。试试擦掉<b>右上角</b>那个叉。',
    },
    {
      id: 'conflict', kind: 'click', target: [far], area: [],
      canClick: (i) => i === far,
      done: (s) => !!s.animals[far],
      text: () => '怎么知道自己放错了？来试试：<b>左键点击右上角</b>这个格子，放一只小动物看看。',
    },
    {
      id: 'conflict-remove', kind: 'click', target: [far], area: [],
      canClick: (i) => i === far,
      done: (s) => !s.animals[far],
      text: (a) => `<b>变红了！</b>它和 ${a[regions[lone]]} 在同一行，所以冲突。错误会记一次，但<b>不会失败</b>。<b>再点它一次</b>，把它拿走。`,
    },
    {
      id: 'place-2', kind: 'click', target: [second.cell], area: [],
      canClick: (i) => i === second.cell,
      done: (s) => !!s.animals[second.cell],
      text: (a) => `现在用<b>排除法</b>：${a[second.region]} 这一块里，第一行、第一列和周围的格子都被排除了，<b>只剩这一格</b>能放。点击放置。`,
    },
    {
      id: 'place-3', kind: 'click', target: [third.cell], area: [],
      canClick: (i) => i === third.cell,
      done: (s) => !!s.animals[third.cell],
      text: (a) => `同样的方法：${a[third.region]} 的其它格子都被排除了，<b>只剩这一格</b>。点击放置。`,
    },
    {
      id: 'free', kind: 'free', target: [], area: [], canClick: () => true,
      done: (s) => isSolved(s),
      text: () => '最后两只交给你！找出<b>哪种颜色只剩一个位置</b>，点击放好。<br>'
        + '放错了会变红，再点一下就能拿走；可以用右键打叉帮忙。',
    },
    { id: 'done', kind: 'done', target: [], area: [], canClick: () => true, done: (s) => isSolved(s), text: () => '' },
  ];

  return { level, regions, solution: Array.from(level.solution, Number), order: [lone, ...order.map((o) => o.cell)], step: 0, steps, hintCell: -1, note: '' };
}

/** 当前步骤 */
export const currentStep = (tut) => tut.steps[tut.step];

/**
 * 根据游戏状态推进教程：当前步骤的 done 满足就进入下一步（可连续推进多步）。
 * 返回步骤是否发生了变化。ack 步骤只能通过 nextTutorial 手动推进。
 */
export function syncTutorial(tut, state) {
  let moved = false;
  while (tut.step < tut.steps.length - 1) {
    const step = tut.steps[tut.step];
    if (step.kind === 'ack' || !step.done(state)) break;
    tut.step++;
    tut.hintCell = -1;
    tut.note = '';
    moved = true;
  }
  return moved;
}

/** 玩家点「下一步」：仅对 ack 步骤有效 */
export function nextTutorial(tut) {
  if (currentStep(tut).kind !== 'ack') return false;
  tut.step++;
  return true;
}

/**
 * 「帮我找」：高亮下一只应该放的动物，按排除法的推出顺序（这样玩家能顺着"哪个颜色只剩一格"找到）。
 * 返回格子索引，没有返回 -1
 */
export function tutorialHint(tut, state) {
  for (const i of tut.order) {
    if (!state.animals[i]) {
      tut.hintCell = i;
      return i;
    }
  }
  return -1;
}

/**
 * 自由阶段放错时的提示文案。
 * 放在不冲突但不是答案的位置 → 提醒拿走；放对 → 清空提示。返回文案（'' 表示无）
 */
export function placementNote(tut, state, index) {
  const r = rowOf(index, tut.level.size);
  const correct = tut.solution[r] === colOf(index, tut.level.size);
  if (correct) return '';
  return state.animals[index] ? '这只现在不冲突，但放这里会让别的颜色没地方放。再点它一次拿走，换个格子试试。' : '';
}

/** 各步骤类型下，玩家点了不该点的格子时的提醒 */
export const NUDGE = Object.freeze({
  ack: '先点「下一步」继续',
  mark: '这一步请用右键拖动打叉',
  click: '请点击高亮的那个格子',
});

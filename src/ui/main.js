/**
 * 界面逻辑：关卡选择页、棋盘渲染、指针交互、HUD、胜利弹窗。
 * 纯逻辑部分在 src/game/state.js，这里只负责 DOM 与事件。
 */
import { rowOf, colOf } from '../core/puzzle.js';
import {
  createGame, toggleAnimal, beginMarkDrag, extendMarkDrag, conflictingCells, takeHint, cellIndex,
} from '../game/state.js';
import { loadProgress, recordResult } from '../game/storage.js';
import {
  TUTORIAL_LEVEL, createTutorial, currentStep, syncTutorial, nextTutorial, tutorialHint, placementNote, NUDGE,
} from '../game/tutorial.js';

/** 每种区域颜色对应一种小动物（下标 = 区域编号） */
const ANIMALS = ['🦊', '🐯', '🐱', '🐸', '🐼', '🐶', '🐰'];
const TIER_DESC = [null, '只需找出唯一格', '需要区域与行列联动', '需要高阶排除推理', '需要假设与试错'];
const SIZE_LABELS = { 5: '5×5', 6: '6×6', 7: '7×7' };
const SIZE_SUB = { 5: '入门', 6: '进阶', 7: '挑战' };
const SIZES = [5, 6, 7];
const TIERS = [1, 2, 3, 4];
const LONG_PRESS_MS = 400;
const TAP_SLOP_PX = 12;
const TUTORIAL_DONE_KEY = 'animal-sudoku-tutorial-done';

const $ = (id) => document.getElementById(id);
const el = {};
[
  'home', 'game', 'size-tabs', 'progress-text', 'level-list', 'btn-back', 'level-name', 'level-tier',
  'stat-time', 'stat-mistakes', 'stat-hints', 'legend', 'board', 'btn-hint', 'btn-restart',
  'overlay', 'win-party', 'win-title', 'win-stats', 'win-badge', 'btn-next', 'btn-again', 'btn-home',
  'coach', 'coach-num', 'coach-text', 'coach-note', 'btn-coach-next', 'btn-coach-help', 'btn-skip',
  'tutorial-entry', 'btn-tutorial',
].forEach((id) => { el[id] = $(id); });

const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* 忽略 */ } },
};
const tutorialDone = () => storage.get(TUTORIAL_DONE_KEY) === '1';

let levels = [];
let progress = loadProgress();
let currentSize = 5;
let session = null; // 当前对局
const snapshots = new Map(); // levelId → 未完成对局的快照（仅内存，返回列表再进来可以接着玩）

const fmt = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const levelNo = (level) => Number(level.id.split('-')[1]);

// ---------- 启动 ----------

async function boot() {
  bindEvents();
  try {
    const res = await fetch(new URL('../data/levels.json', import.meta.url));
    if (!res.ok) throw new Error(res.statusText);
    levels = await res.json();
  } catch (err) {
    el['level-list'].innerHTML = `<p class="progress-text">关卡数据加载失败（${err.message}）。请先运行 <code>npm run dev</code>，再访问它打印的地址。</p>`;
    return;
  }
  try {
    const saved = Number(storage.get('animal-sudoku-size'));
    if (SIZES.includes(saved)) currentSize = saved;
  } catch {
    // 忽略
  }
  renderHome();
}

function bindEvents() {
  el['btn-back'].addEventListener('click', goHome);
  el['btn-restart'].addEventListener('click', () => {
    if (!session) return;
    snapshots.delete(session.level.id);
    restartCurrent();
  });
  el['btn-hint'].addEventListener('click', () => {
    if (!session || session.state.solved) return;
    const hint = takeHint(session.state);
    if (!hint) return;
    renderBoard();
    renderStats();
    if (hint.solved) finishLevel();
  });
  el['btn-next'].addEventListener('click', () => {
    const next = nextLevelOf(session.level);
    if (next) startLevel(next);
  });
  el['btn-again'].addEventListener('click', restartCurrent);
  el['btn-home'].addEventListener('click', goHome);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !session) return;
    goHome();
  });
  window.addEventListener('resize', fitBoard);

  // 新手教程：首页入口、引导面板按钮、跳过
  el['btn-tutorial'].addEventListener('click', startTutorial);
  el['btn-coach-next'].addEventListener('click', () => {
    if (!session?.tutorial) return;
    nextTutorial(session.tutorial);
    renderTutorial();
  });
  el['btn-coach-help'].addEventListener('click', () => {
    if (!session?.tutorial) return;
    tutorialHint(session.tutorial, session.state);
    renderTutorial();
  });
  el['btn-skip'].addEventListener('click', () => {
    storage.set(TUTORIAL_DONE_KEY, '1');
    goHome();
  });

  // 棋盘上始终屏蔽右键菜单；拖动进行中时全页面屏蔽（在棋盘外松开右键也不该弹出菜单）
  document.addEventListener('contextmenu', (e) => {
    if (session?.pointer || el.board.contains(e.target)) e.preventDefault();
  });
  // pointerup / pointercancel 监听在 window 上：即使没捕获到指针、在棋盘外松开，也能结束拖动
  el.board.addEventListener('pointerdown', onPointerDown);
  el.board.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  window.addEventListener('blur', discardPointer);
}

// ---------- 关卡选择页 ----------

function renderHome() {
  storage.set('animal-sudoku-size', String(currentSize));
  el['size-tabs'].innerHTML = '';
  for (const size of SIZES) {
    const btn = document.createElement('button');
    btn.className = 'tab' + (size === currentSize ? ' active' : '');
    btn.innerHTML = `${SIZE_LABELS[size]}<small>${SIZE_SUB[size]}</small>`;
    btn.addEventListener('click', () => {
      currentSize = size;
      renderHome();
    });
    el['size-tabs'].append(btn);
  }
  renderTutorialEntry();

  const list = levels.filter((l) => l.size === currentSize);
  const done = list.filter((l) => progress[l.id]).length;
  el['progress-text'].textContent = `已完成 ${done} / ${list.length} 关`;
  el['level-list'].innerHTML = '';

  for (const tier of TIERS) {
    const items = list.filter((l) => l.difficulty.tier === tier);
    if (items.length === 0) continue;
    const block = document.createElement('section');
    block.className = 'tier-block';
    const h = document.createElement('h3');
    const tierDone = items.filter((l) => progress[l.id]).length;
    h.innerHTML = `<span>${items[0].difficulty.name}</span><small>${TIER_DESC[tier]}</small><span class="count">${tierDone}/${items.length}</span>`;
    const grid = document.createElement('div');
    grid.className = 'level-grid';
    for (const lv of items) {
      const record = progress[lv.id];
      const b = document.createElement('button');
      b.className = 'level-btn' + (record ? ' done' : '');
      b.textContent = String(levelNo(lv));
      b.title = `${lv.id} · ${lv.difficulty.name} · 难度 ${lv.difficulty.score}`
        + (record ? `\n最佳成绩：用时 ${fmt(record.timeMs)}，错误 ${record.mistakes}，提示 ${record.hints}` : '');
      if (record) {
        const check = document.createElement('span');
        check.className = 'check';
        check.textContent = '✓';
        b.append(check);
      }
      b.addEventListener('click', () => startLevel(lv));
      grid.append(b);
    }
    block.append(h, grid);
    el['level-list'].append(block);
  }
}

/** 首页的新手教程入口：没学过时显示醒目的引导卡片，学过后在进度行保留一个小按钮 */
function renderTutorialEntry() {
  const done = tutorialDone();
  el['tutorial-entry'].innerHTML = '';
  el['btn-tutorial'].hidden = !done;
  if (done) return;
  const card = document.createElement('div');
  card.className = 'tutorial-card';
  card.innerHTML = `
    <span class="emoji" aria-hidden="true">📖</span>
    <div>
      <h2>第一次玩？1 分钟新手教程</h2>
      <p>跟着提示亲手放几只小动物，学会全部操作：左键放置、右键打叉、看冲突提示</p>
    </div>
    <button class="btn">开始教程</button>`;
  card.querySelector('button').addEventListener('click', startTutorial);
  el['tutorial-entry'].append(card);
}

// ---------- 对局 ----------

function startLevel(level) {
  const state = createGame(level);
  let base = 0;
  const snap = snapshots.get(level.id);
  if (snap) { // 接着上次没玩完的进度
    state.animals.set(snap.animals);
    state.marks.set(snap.marks);
    state.animalCount = snap.animalCount;
    state.mistakes = snap.mistakes;
    state.hints = snap.hints;
    base = snap.elapsed;
  }
  if (session?.timer) clearInterval(session.timer);
  session = {
    level, state, base, startAt: performance.now(), elapsed: base,
    cells: [], chips: [], rendered: new Uint8Array(state.size * state.size).fill(255),
    pointer: null, focus: -1, running: true, timer: 0, tutorial: null,
  };
  el['level-name'].textContent = `${SIZE_LABELS[level.size]} 第 ${levelNo(level)} 关`;
  el['level-tier'].textContent = level.difficulty.name;
  el['level-tier'].hidden = false;
  el.game.classList.remove('tutorial-mode');
  el.coach.hidden = true;
  el['btn-skip'].hidden = true;
  el['btn-hint'].hidden = false;
  buildBoard();
  buildLegend();
  renderBoard();
  renderStats();
  el.home.hidden = true;
  el.game.hidden = false;
  el.overlay.hidden = true;
  resetWinDialog();
  window.scrollTo(0, 0);
  fitBoard();
  session.timer = setInterval(tick, 500);
  tick();
}

/** 开始（或重新开始）新手教程 */
function startTutorial() {
  if (session?.timer) clearInterval(session.timer);
  const state = createGame(TUTORIAL_LEVEL);
  session = {
    level: TUTORIAL_LEVEL, state, base: 0, startAt: performance.now(), elapsed: 0,
    cells: [], chips: [], rendered: new Uint8Array(state.size * state.size).fill(255),
    pointer: null, focus: -1, running: false, timer: 0, tutorial: createTutorial(),
  };
  el['level-name'].textContent = '新手教程';
  el['level-tier'].hidden = true;
  el.game.classList.add('tutorial-mode');
  el['btn-skip'].hidden = false;
  el['btn-hint'].hidden = true;
  buildBoard();
  buildLegend();
  renderBoard();
  renderStats();
  renderTutorial();
  el.home.hidden = true;
  el.game.hidden = false;
  el.overlay.hidden = true;
  resetWinDialog();
  window.scrollTo(0, 0);
  fitBoard();
}

/** 重新开始当前对局（教程则从头学） */
function restartCurrent() {
  if (!session) return;
  if (session.tutorial) startTutorial();
  else startLevel(session.level);
}

/** 把教程当前步骤同步到引导面板和棋盘高亮 */
function renderTutorial() {
  const tut = session?.tutorial;
  if (!tut) return;
  const step = currentStep(tut);
  const finished = step.kind === 'done';
  el.coach.hidden = finished;
  el['coach-num'].textContent = `${Math.min(tut.step + 1, tut.steps.length - 2)} / ${tut.steps.length - 2}`;
  el['coach-text'].innerHTML = step.text(ANIMALS);
  el['coach-note'].textContent = tut.note;
  el['btn-coach-next'].hidden = step.kind !== 'ack';
  el['btn-coach-help'].hidden = step.kind !== 'free';
  const target = new Set(step.target);
  const area = new Set(step.area);
  if (step.kind === 'free' && tut.hintCell >= 0 && !session.state.animals[tut.hintCell]) target.add(tut.hintCell);
  session.cells.forEach((cell, i) => {
    cell.classList.toggle('tut-target', target.has(i));
    cell.classList.toggle('tut-area', !target.has(i) && area.has(i));
  });
}

/** 教程模式下玩家点了不该点的地方：面板抖一下并给出提醒 */
function nudge(kind) {
  el['coach-note'].textContent = NUDGE[kind] ?? '';
  el.coach.classList.remove('nudge');
  void el.coach.offsetWidth;
  el.coach.classList.add('nudge');
}

/** 教程模式下状态变化后：推进步骤并刷新面板。返回是否处于教程模式 */
function syncTutorialUI() {
  const tut = session?.tutorial;
  if (!tut) return false;
  syncTutorial(tut, session.state);
  renderTutorial();
  return true;
}

/** 把棋盘内框尺寸取整为格子数的整数倍，避免非整数格子尺寸在相邻格子间留下抗锯齿细缝 */
function fitBoard() {
  if (!session) return;
  const frame = el.board.parentElement;
  frame.style.removeProperty('--board-size');
  const avail = frame.getBoundingClientRect().width - 6; // 去掉边框
  const cell = Math.floor(avail / session.state.size);
  frame.style.setProperty('--board-size', `${cell * session.state.size + 6}px`);
}

function tick() {
  if (!session || !session.running) return;
  session.elapsed = session.base + performance.now() - session.startAt;
  el['stat-time'].textContent = '⏱ ' + fmt(session.elapsed);
}

function buildBoard() {
  const { state } = session;
  const N = state.size;
  const board = el.board;
  board.innerHTML = '';
  // 行列都用 minmax(0, 1fr)：格子大小只由棋盘尺寸决定，放入动物不会把某一行撑高
  board.style.gridTemplateColumns = `repeat(${N}, minmax(0, 1fr))`;
  board.style.gridTemplateRows = `repeat(${N}, minmax(0, 1fr))`;
  board.style.setProperty('--n', N);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < N * N; i++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.style.setProperty('--color', `var(--c${state.regions[i]})`);
    cell.style.setProperty('--i', rowOf(i, N));
    // 区域边界：与上方 / 左侧格子不同色时画粗线（外框由 .board-frame 提供）
    if (rowOf(i, N) === 0 || state.regions[i - N] !== state.regions[i]) cell.classList.add('bt');
    if (colOf(i, N) === 0 || state.regions[i - 1] !== state.regions[i]) cell.classList.add('bl');
    frag.append(cell);
    session.cells.push(cell);
  }
  board.append(frag);
}

function buildLegend() {
  el.legend.innerHTML = '';
  session.chips = [];
  session.focus = -1;
  for (let k = 0; k < session.state.size; k++) {
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.style.setProperty('--color', `var(--c${k})`);
    chip.innerHTML = `<span>${ANIMALS[k]}</span><span class="state"></span>`;
    chip.title = '高亮这个颜色';
    chip.addEventListener('mouseenter', () => setFocus(k));
    chip.addEventListener('mouseleave', () => setFocus(-1));
    chip.addEventListener('click', () => setFocus(session.focus === k ? -1 : k));
    el.legend.append(chip);
    session.chips.push(chip);
  }
  setFocus(-1);
}

/** 高亮某个区域（k = -1 取消） */
function setFocus(k) {
  if (!session) return;
  session.focus = k;
  el.legend.classList.toggle('focus', k >= 0);
  session.chips.forEach((chip, i) => chip.classList.toggle('focus', i === k));
  session.cells.forEach((cell, i) => cell.classList.toggle('dim', k >= 0 && session.state.regions[i] !== k));
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const animalNode = (k) => {
  const span = document.createElement('span');
  span.className = 'animal';
  span.textContent = ANIMALS[k];
  return span;
};
const markNode = () => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.classList.add('mark');
  for (const d of ['M24 24 L76 76', 'M76 24 L24 76']) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
};

/** 把状态同步到棋盘：格子内容变化时才重建节点（这样新放下的动物 / 新画的叉才有动画） */
function renderBoard() {
  const { state, cells, rendered } = session;
  const bad = conflictingCells(state);
  for (let i = 0; i < cells.length; i++) {
    const code = state.animals[i] ? 1 : state.marks[i] ? 2 : 0;
    if (rendered[i] !== code) {
      rendered[i] = code;
      if (code === 1) cells[i].replaceChildren(animalNode(state.regions[i]));
      else if (code === 2) cells[i].replaceChildren(markNode());
      else cells[i].replaceChildren();
    }
    cells[i].classList.toggle('conflict', bad.has(i));
  }
  renderLegend();
  syncTutorialUI();
}

function renderLegend() {
  const { state, chips } = session;
  const N = state.size;
  const bad = conflictingCells(state);
  const counts = new Array(N).fill(0);
  const conflicted = new Array(N).fill(false);
  for (let i = 0; i < N * N; i++) {
    if (!state.animals[i]) continue;
    counts[state.regions[i]]++;
    if (bad.has(i)) conflicted[state.regions[i]] = true;
  }
  chips.forEach((chip, k) => {
    const ok = counts[k] === 1 && !conflicted[k];
    chip.classList.toggle('done', ok);
    chip.classList.toggle('conflict', conflicted[k]);
    chip.querySelector('.state').textContent = ok ? '✓' : conflicted[k] ? '✗' : '';
  });
}

function renderStats() {
  const { mistakes, hints } = session.state;
  el['stat-mistakes'].textContent = `✗ ${mistakes}`;
  el['stat-mistakes'].classList.toggle('bad', mistakes > 0);
  el['stat-hints'].textContent = `💡 ${hints}`;
}

/** 处理一次左键放置 / 取消的结果 */
function applyToggle(result) {
  if (result.action === 'none') return;
  const tut = session.tutorial;
  if (tut) {
    // 自由阶段：放错（不冲突但不是答案）时提醒拿走；拿走或放对时清掉提醒
    if (currentStep(tut).kind === 'free' && result.action === 'place') {
      if (!result.conflicts.length) tut.note = placementNote(tut, session.state, result.index);
    } else if (result.action === 'remove') {
      tut.note = '';
    }
  }
  renderBoard();
  renderStats();
  if (result.action === 'place' && result.conflicts.length) {
    const cell = session.cells[result.index];
    cell.classList.remove('just-conflict');
    void cell.offsetWidth; // 重新触发动画
    cell.classList.add('just-conflict');
    cell.addEventListener('animationend', () => cell.classList.remove('just-conflict'), { once: true });
  }
  if (result.solved) finishLevel();
}

// ---------- 指针交互 ----------

/** 事件坐标 → 浮点棋盘坐标（格子 k 的范围是 [k, k+1)） */
function toBoard(e) {
  const rect = el.board.getBoundingClientRect();
  const N = session.state.size;
  return { r: ((e.clientY - rect.top) / rect.height) * N, c: ((e.clientX - rect.left) / rect.width) * N };
}

/** 尝试捕获指针，保证拖出棋盘后仍能收到移动 / 松开事件 */
function capturePointer(pointerId) {
  try {
    el.board.setPointerCapture(pointerId);
  } catch {
    // 指针已经松开等情况会抛错，忽略即可
  }
}

/** 丢弃当前的指针状态（结束拖动 / 取消长按计时） */
function discardPointer() {
  if (!session?.pointer) return;
  clearTimeout(session.pointer.timer);
  session.pointer = null;
}

/** 拖动所依赖的按键在 e.buttons 中的位：鼠标右键为 2，触屏接触为 1 */
const dragButtonBit = (pointerType) => (pointerType === 'touch' ? 1 : 2);

function insideBoard(e) {
  const rect = el.board.getBoundingClientRect();
  return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
}

/**
 * 左键点击格子（鼠标点击 / 触屏点按共用）。
 * 教程模式下只允许点击当前步骤允许的格子，其它点击会被拦下并给出提醒。
 */
function leftClickCell(i) {
  const tut = session.tutorial;
  if (tut) {
    const step = currentStep(tut);
    if (!step.canClick(i)) {
      nudge(step.kind);
      return;
    }
  }
  applyToggle(toggleAnimal(session.state, i));
}

function onPointerDown(e) {
  if (!session || session.state.solved) return;
  // 新的按下说明上一轮手势已经结束（例如在窗口外松开、页面没收到 pointerup），丢弃残留状态
  discardPointer();
  // Mac 上 Ctrl+点击 等同右键
  const isRight = e.button === 2 || (e.button === 0 && e.ctrlKey && e.pointerType === 'mouse');

  if (e.pointerType === 'touch') {
    // 触屏：长按进入标记拖动；提前松手则视为点按放置
    const ctx = { id: e.pointerId, mode: 'tap', x: e.clientX, y: e.clientY, drag: null, timer: 0, buttonBit: 1 };
    ctx.timer = setTimeout(() => {
      if (session?.pointer !== ctx) return;
      ctx.mode = 'mark';
      const p = toBoard(e);
      ctx.drag = beginMarkDrag(session.state, p.r, p.c);
      renderBoard();
    }, LONG_PRESS_MS);
    session.pointer = ctx;
    capturePointer(e.pointerId);
    return;
  }

  if (isRight) {
    e.preventDefault();
    const p = toBoard(e);
    session.pointer = {
      id: e.pointerId, mode: 'mark', drag: beginMarkDrag(session.state, p.r, p.c), buttonBit: dragButtonBit(e.pointerType),
    };
    capturePointer(e.pointerId);
    renderBoard();
  } else if (e.button === 0) {
    const p = toBoard(e);
    leftClickCell(cellIndex(session.state, p.r, p.c));
  }
}

function onPointerMove(e) {
  const ctx = session?.pointer;
  if (!ctx || ctx.id !== e.pointerId) return;
  if (ctx.mode === 'mark') {
    // 按键已经松开（典型情况：在窗口外松开右键，页面收不到 pointerup）→ 结束拖动，这一下不画叉
    if ((e.buttons & ctx.buttonBit) === 0) {
      discardPointer();
      return;
    }
    const p = toBoard(e);
    extendMarkDrag(session.state, ctx.drag, p.r, p.c);
    renderBoard();
  } else if (ctx.mode === 'tap' && Math.hypot(e.clientX - ctx.x, e.clientY - ctx.y) > TAP_SLOP_PX) {
    clearTimeout(ctx.timer);
    ctx.mode = 'ignore'; // 手指移开了：既不算点按，也不进入标记
  }
}

function endPointer(e) {
  const ctx = session?.pointer;
  if (!ctx || ctx.id !== e.pointerId) return;
  clearTimeout(ctx.timer);
  // 点按只有在棋盘内松开才算数（在棋盘外松开不该误触边缘格子）
  if (ctx.mode === 'tap' && e.type === 'pointerup' && insideBoard(e)) {
    const p = toBoard(e);
    leftClickCell(cellIndex(session.state, p.r, p.c));
  }
  session.pointer = null;
}

// ---------- 流程 ----------

function snapshotSession() {
  if (!session || session.tutorial) return; // 教程不保存进度
  if (session.state.solved) {
    snapshots.delete(session.level.id);
    return;
  }
  const s = session;
  s.elapsed = s.base + performance.now() - s.startAt;
  snapshots.set(s.level.id, {
    animals: Array.from(s.state.animals), marks: Array.from(s.state.marks), animalCount: s.state.animalCount,
    mistakes: s.state.mistakes, hints: s.state.hints, elapsed: s.elapsed,
  });
}

function goHome() {
  if (session) {
    snapshotSession();
    clearInterval(session.timer);
  }
  session = null;
  el.game.hidden = true;
  el.overlay.hidden = true;
  el.home.hidden = false;
  renderHome();
}

/** 下一关：普通关卡取同尺寸的下一关；教程之后进入第 1 关 */
function nextLevelOf(level) {
  if (level === TUTORIAL_LEVEL) return levels[0] ?? null;
  const next = levels[levels.indexOf(level) + 1];
  return next && next.size === level.size ? next : null;
}

/** 胜利弹窗的默认文案（普通关卡） */
function resetWinDialog() {
  el['win-title'].textContent = '完成！';
  el['btn-next'].textContent = '下一关 →';
  el['btn-again'].textContent = '再玩一次';
}

function finishLevel() {
  const s = session;
  if (s.tutorial) {
    finishTutorial();
    return;
  }
  s.running = false;
  s.elapsed = s.base + performance.now() - s.startAt;
  clearInterval(s.timer);
  snapshots.delete(s.level.id);
  const result = { timeMs: Math.round(s.elapsed), mistakes: s.state.mistakes, hints: s.state.hints };
  const { best } = recordResult(progress, s.level.id, result);
  el['stat-time'].textContent = '⏱ ' + fmt(s.elapsed);

  s.cells.forEach((cell, i) => { if (s.state.animals[i]) cell.classList.add('win'); });
  setTimeout(() => {
    if (session !== s) return;
    el['win-party'].textContent = '🎉' + ANIMALS.slice(0, s.state.size).join('');
    el['win-stats'].textContent = `用时 ${fmt(s.elapsed)} · 错误 ${result.mistakes} · 提示 ${result.hints}`
      + (best ? '' : '（未刷新最佳成绩）');
    el['win-badge'].hidden = !(result.mistakes === 0 && result.hints === 0);
    el['btn-next'].hidden = !nextLevelOf(s.level);
    el.overlay.hidden = false;
  }, 900);
}

/** 教程完成：不计入关卡进度，弹窗引导去第 1 关 */
function finishTutorial() {
  const s = session;
  storage.set(TUTORIAL_DONE_KEY, '1');
  s.cells.forEach((cell, i) => { if (s.state.animals[i]) cell.classList.add('win'); });
  setTimeout(() => {
    if (session !== s) return;
    el['win-party'].textContent = '🎉' + ANIMALS.slice(0, s.state.size).join('');
    el['win-title'].textContent = '教程完成！';
    el['win-stats'].textContent = '你学会了：左键放置 · 右键打叉 / 擦除 · 看冲突提示';
    el['win-badge'].hidden = true;
    el['btn-next'].textContent = '开始第 1 关 →';
    el['btn-next'].hidden = !nextLevelOf(s.level);
    el['btn-again'].textContent = '再学一遍';
    el.overlay.hidden = false;
  }, 900);
}

boot();

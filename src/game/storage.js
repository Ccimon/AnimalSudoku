/** 本地进度（localStorage）。结构：{ [levelId]: { timeMs, mistakes, hints, at } } */

const KEY = 'animal-sudoku-progress-v1';

export function loadProgress() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export function saveProgress(progress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // 隐私模式等情况下存储不可用，忽略即可
  }
}

/** 更优的成绩：错误更少 → 提示更少 → 用时更短 */
const rank = (r) => r.mistakes * 1e9 + r.hints * 1e6 + r.timeMs;

/** 记录一次通关成绩（只保留最好的一次）。返回 { best: 是否刷新纪录, record } */
export function recordResult(progress, levelId, result) {
  const prev = progress[levelId];
  const best = !prev || rank(result) < rank(prev);
  if (best) {
    progress[levelId] = { ...result, at: Date.now() };
    saveProgress(progress);
  }
  return { best, record: progress[levelId] };
}

export function clearProgress() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 忽略
  }
}

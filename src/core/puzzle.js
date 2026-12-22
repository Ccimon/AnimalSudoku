/**
 * 动物数独 —— 核心规则与通用工具（纯函数，浏览器与 Node 通用）。
 *
 * 棋盘为 N×N（5 ≤ N ≤ 7），格子用行优先的一维索引表示：i = r * N + c。
 * 区域（颜色）用 0..N-1 的整数表示，存成长度为 N² 的数组或数字串。
 * 解用"每行的列号"表示：solution[r] = c，即第 r 行的动物放在第 c 列。
 */

export const MIN_SIZE = 5;
export const MAX_SIZE = 7;

const DIRS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];
const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export const rowOf = (i, N) => (i / N) | 0;
export const colOf = (i, N) => i % N;
export const indexOf = (r, c, N) => r * N + c;

/** 格子 i 的 8 邻域（上下左右 + 四个对角）中落在棋盘内的格子 */
export function neighbors(i, N) {
  const r = rowOf(i, N), c = colOf(i, N), out = [];
  for (const [dr, dc] of DIRS) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < N && nc >= 0 && nc < N) out.push(nr * N + nc);
  }
  return out;
}

/** 格子 i 的 4 邻域（上下左右），用于保证区域四连通 */
export function orthoNeighbors(i, N) {
  const r = rowOf(i, N), c = colOf(i, N), out = [];
  for (const [dr, dc] of ORTHO) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < N && nc >= 0 && nc < N) out.push(nr * N + nc);
  }
  return out;
}

/**
 * 两个格子上的动物是否相互冲突：同行、同列，或 8 邻域相邻。
 * （"同区域"是另一条独立规则，见 respectsRegions / 游戏层的 animalsConflict。）
 */
export function conflicts(a, b, N) {
  if (a === b) return false;
  const dr = Math.abs(rowOf(a, N) - rowOf(b, N));
  const dc = Math.abs(colOf(a, N) - colOf(b, N));
  return dr === 0 || dc === 0 || (dr <= 1 && dc <= 1);
}

/** 列排列 p（每行一个列号）是否满足"同行同列唯一 + 互不对角相邻" */
export function isSafePermutation(p) {
  const seen = new Set();
  for (let r = 0; r < p.length; r++) {
    if (seen.has(p[r])) return false;
    seen.add(p[r]);
    if (r > 0 && Math.abs(p[r] - p[r - 1]) < 2) return false;
  }
  return true;
}

/** 安全排列 p 是否满足"每个区域恰好一只" */
export function respectsRegions(p, regions, N) {
  const used = new Uint8Array(N);
  for (let r = 0; r < N; r++) {
    const k = regions[r * N + p[r]];
    if (used[k]) return false;
    used[k] = 1;
  }
  return true;
}

/** 把 N² 位数字串解析成区域数组 */
export function parseRegions(str) {
  const N = Math.sqrt(str.length);
  if (!/^[0-6]+$/.test(str) || !Number.isInteger(N)) {
    throw new Error(`非法的区域串: ${JSON.stringify(str)}`);
  }
  return Uint8Array.from(str, (ch) => ch.charCodeAt(0) - 48);
}

export const regionsToString = (regions) => Array.from(regions, (k) => String(k)).join('');

/** 每个区域的格子列表：cells[k] = 区域 k 的所有格子索引 */
export function regionCells(regions, N) {
  const out = Array.from({ length: N }, () => []);
  for (let i = 0; i < N * N; i++) out[regions[i]].push(i);
  return out;
}

/** 一组格子是否四连通 */
export function isConnected(cells, N) {
  if (cells.length === 0) return false;
  const set = new Set(cells);
  const seen = new Set([cells[0]]);
  const stack = [cells[0]];
  while (stack.length) {
    const i = stack.pop(), r = rowOf(i, N), c = colOf(i, N);
    for (const [dr, dc] of ORTHO) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
      const j = nr * N + nc;
      if (set.has(j) && !seen.has(j)) {
        seen.add(j);
        stack.push(j);
      }
    }
  }
  return seen.size === cells.length;
}

/** 校验区域布局：N 个区域都要出现，且各自连通 */
export function validateRegions(regions, N) {
  if (regions.length !== N * N) return { ok: false, error: '长度不为 N²' };
  const cells = regionCells(regions, N);
  for (let k = 0; k < N; k++) {
    if (cells[k].length === 0) return { ok: false, error: `区域 ${k} 为空` };
    if (!isConnected(cells[k], N)) return { ok: false, error: `区域 ${k} 不连通` };
  }
  return { ok: true };
}

/**
 * 对棋盘做 8 种对称变换之一：
 * t = 0..3 表示旋转 0/90/180/270 度；t = 4..7 表示先左右镜像再旋转 (t-4)×90 度。
 */
export function transformRegions(regions, N, t) {
  const out = new Uint8Array(N * N);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      let rr = r, cc = t >= 4 ? N - 1 - c : c;
      for (let k = 0; k < t % 4; k++) [rr, cc] = [cc, N - 1 - rr];
      out[rr * N + cc] = regions[r * N + c];
    }
  }
  return out;
}

/** 按首次出现顺序重排区域编号，消除纯编号差异 */
export function normalizeLabels(regions, N) {
  const map = new Map();
  const out = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const k = regions[i];
    if (!map.has(k)) map.set(k, map.size);
    out[i] = map.get(k);
  }
  return out;
}

/** 关卡的规范键：在 8 种对称 + 重新编号下保持一致的字符串，用于去重 */
export function canonicalKey(regions, N) {
  let best = null;
  for (let t = 0; t < 8; t++) {
    const key = regionsToString(normalizeLabels(transformRegions(regions, N, t), N));
    if (best === null || key < best) best = key;
  }
  return best;
}

/** 可复现的伪随机数生成器（mulberry32），返回产生 [0, 1) 随机数的函数 */
export function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 原地随机打乱数组 */
export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function pick(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

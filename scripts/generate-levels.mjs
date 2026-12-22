/**
 * 批量生成关卡：node scripts/generate-levels.mjs [--sizes 5,6,7] [--per-tier 20] [--seed 20261222]
 *                                   [--out src/data/levels.json] [--stats] [--max-attempts 20000]
 *
 * 流程（对每个棋盘尺寸、每个难度档）：
 *   随机解 → 区域随机生长 → 唯一解修复 → 外观质量过滤 → 难度评估 → 对称去重 → 达到目标数量为止
 * "简单"档只靠唯一格就能解开，而开局全空时第一步必须来自 1 格区域，所以简单档允许 1 格区域；
 * 其它档区域面积 ≥ 2，形状更饱满。同一个 seed 一定得到同一批关卡。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { createRng, canonicalKey, regionsToString, regionCells } from '../src/core/puzzle.js';
import { generateLevel } from '../src/core/generator.js';
import { rateLevel, TIER_NAMES } from '../src/core/rater.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** 各难度档轮流使用的生成参数：tier 1 允许 1 格区域，其余面积 ≥ 2；区域面积上限 2N 避免出现占半个棋盘的大色块 */
const PRESETS = {
  1: [
    { elong: 0.5, balance: 0.7, minSize: 1, maxSizeRatio: 2 },
    { elong: 0.2, balance: 0.9, minSize: 1, maxSizeRatio: 2 },
  ],
  2: [
    { elong: 0.5, balance: 0.7, minSize: 2, maxSizeRatio: 2 },
    { elong: 0.8, balance: 0.5, minSize: 2, maxSizeRatio: 2 },
  ],
  3: [
    { elong: 0.5, balance: 0.7, minSize: 2, maxSizeRatio: 2 },
    { elong: 0.2, balance: 0.9, minSize: 2, maxSizeRatio: 2 },
    { elong: 0.8, balance: 0.5, minSize: 2, maxSizeRatio: 2 },
  ],
  4: [
    { elong: 0.5, balance: 0.7, minSize: 2, maxSizeRatio: 2 },
    { elong: 0.2, balance: 0.9, minSize: 2, maxSizeRatio: 2 },
    { elong: 0.8, balance: 0.5, minSize: 2, maxSizeRatio: 2 },
  ],
};
const MAX_LONE_REGIONS = 2; // 1 格区域的数量上限

function parseArgs(argv) {
  const opts = { sizes: [5, 6, 7], perTier: 20, seed: 20261222, out: resolve(ROOT, 'src/data/levels.json'), stats: false, maxAttempts: 20000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--sizes') opts.sizes = next().split(',').map(Number);
    else if (a === '--per-tier') opts.perTier = Number(next());
    else if (a === '--seed') opts.seed = Number(next());
    else if (a === '--out') opts.out = resolve(next());
    else if (a === '--stats') opts.stats = true;
    else if (a === '--max-attempts') opts.maxAttempts = Number(next());
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

/** 外观质量过滤：1 格区域不能太多 */
function looksGood(regions, N) {
  const cells = regionCells(regions, N);
  const lone = cells.filter((c) => c.length === 1).length;
  return lone <= MAX_LONE_REGIONS;
}

function toRecord(level, rating, id) {
  const { tier, score, unique, solved, ...rest } = rating;
  return {
    id,
    size: level.size,
    regions: regionsToString(level.regions),
    solution: level.solution.join(''),
    difficulty: {
      tier,
      name: TIER_NAMES[tier],
      score,
      techniques: {
        singles: rest.singles,
        interactions: rest.interactions,
        conflicts: rest.conflicts,
        subsets: rest.subsets,
        guesses: rest.guesses,
        guessDepth: rest.guessDepth,
      },
    },
  };
}

/** 为某个尺寸的某个难度档生成 count 个互不（对称）重复的关卡 */
function generateTier(N, tier, count, seed, maxAttempts, log) {
  const rng = createRng(seed);
  const presets = PRESETS[tier];
  const seen = new Set();
  const out = [];
  const t0 = performance.now();
  let attempts = 0;
  while (out.length < count && attempts < maxAttempts) {
    attempts++;
    const preset = presets[attempts % presets.length];
    const presetWithMax = { ...preset, maxSize: preset.maxSizeRatio * N };
    let level;
    try {
      level = generateLevel(N, rng, presetWithMax);
    } catch {
      continue;
    }
    if (!looksGood(level.regions, N)) continue;
    const rating = rateLevel(level.regions, N);
    if (rating.tier !== tier) continue;
    const key = canonicalKey(level.regions, N);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ level, rating });
  }
  const ms = performance.now() - t0;
  log(`${N}×${N} ${TIER_NAMES[tier]}: ${out.length}/${count} 关，尝试 ${attempts} 次，${(ms / 1000).toFixed(1)}s`);
  return out;
}

function runStats(opts) {
  const sample = 300;
  for (const N of opts.sizes) {
    console.log(`\n${N}×${N}：每套参数生成 ${sample} 关的难度分布`);
    for (const tier of [1, 2, 3, 4]) {
      for (const preset of PRESETS[tier]) {
        const rng = createRng(opts.seed ^ (N * 7919) ^ tier);
        const presetWithMax = { ...preset, maxSize: preset.maxSizeRatio * N };
        const hist = [0, 0, 0, 0, 0];
        const scores = [[], [], [], [], []];
        const t0 = performance.now();
        for (let i = 0; i < sample; i++) {
          let level;
          try { level = generateLevel(N, rng, presetWithMax); } catch { continue; }
          if (!looksGood(level.regions, N)) continue;
          const r = rateLevel(level.regions, N);
          hist[r.tier]++;
          scores[r.tier].push(r.score);
        }
        const ms = performance.now() - t0;
        const pct = (t) => `${hist[t]}`.padStart(3);
        const spread = (t) => (scores[t].length ? `${Math.min(...scores[t])}~${Math.max(...scores[t])}`.padEnd(8) : '-'.padEnd(8));
        console.log(`  参数 ${JSON.stringify(preset)}  ${(ms / sample).toFixed(1)}ms/关`);
        console.log(`    产出 简单=${pct(1)} 普通=${pct(2)} 困难=${pct(3)} 大师=${pct(4)}   难度分范围 ${[1, 2, 3, 4].map(spread).join(' ')}`);
      }
    }
  }
}

async function runGenerate(opts) {
  const levels = [];
  for (const N of opts.sizes) {
    const byTier = [];
    for (const tier of [1, 2, 3, 4]) {
      const items = generateTier(N, tier, opts.perTier, opts.seed ^ (N * 7919) ^ (tier * 104729), opts.maxAttempts, console.log);
      byTier.push(...items);
    }
    byTier.sort((a, b) => a.rating.tier - b.rating.tier || a.rating.score - b.rating.score);
    byTier.forEach((item, i) => levels.push(toRecord(item.level, item.rating, `${N}-${String(i + 1).padStart(3, '0')}`)));
  }
  await mkdir(dirname(opts.out), { recursive: true });
  await writeFile(opts.out, JSON.stringify(levels, null, 0) + '\n');
  console.log(`\n已写入 ${levels.length} 关 → ${opts.out}`);
}

const opts = parseArgs(process.argv.slice(2));
if (opts.stats) runStats(opts);
else await runGenerate(opts);

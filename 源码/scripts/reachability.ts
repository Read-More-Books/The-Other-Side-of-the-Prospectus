import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { EventChoice, GameData, GameState } from '../src/shared/gameTypes';
import { gameData } from '../src/data/index';
import { simulate } from '../tests/helpers';

/**
 * 结局可达性探针：枚举策略 × 假期选择 × 计划组合，验证修复后有多少结局可被走到。
 * 模拟内核统一走 tests/helpers.ts 的 simulate()，本文件不再保留私有循环。
 */
type Mode = 'safe' | 'stake' | 'relational' | 'flat' | 'club' | 'job' | 'kaoyan' | 'abroad' | 'civil';
const MODES: Mode[] = ['safe', 'stake', 'relational', 'flat', 'club', 'job', 'kaoyan', 'abroad', 'civil'];
const PLAN_SETS = {
  academic: ['P01', 'P09'],
  'social-self': ['P05', 'P13']
};

const ROUTE_FLAGS: Partial<Record<Mode, string>> = {
  club: 'orgLeader',
  job: 'jobSearch',
  kaoyan: 'kaoyanRegistered',
  abroad: 'abroadOffer',
  civil: 'civilPass'
};

function pick(choices: EventChoice[], mode: Mode): number {
  const routeFlag = ROUTE_FLAGS[mode];
  if (routeFlag) {
    const hit = choices.findIndex((choice) => Boolean(choice.effects.flags?.[routeFlag]));
    if (hit >= 0) return hit;
    const mid = choices.findIndex((choice) => choice.effects.flags?.thesisMidterm === true);
    if (mid >= 0) return mid;
    // 非求职路线：避开会写 jobSearch 的选项，否则会被“毕业待业”抢先。
    const clean = choices.findIndex(
      (choice) =>
        !choice.effects.flags?.jobSearch &&
        (mode === 'kaoyan' || !choice.effects.flags?.kaoyanPass)
    );
    if (mode !== 'job' && clean >= 0) return clean;
    const safe = choices.findIndex((choice) => choice.archetype === 'safe');
    if (safe >= 0) return safe;
  }
  const index = choices.findIndex((choice) => choice.archetype === mode);
  if (index >= 0) return index;
  return 0;
}

function pickHoliday(state: GameState, data: GameData, mode: Mode): number {
  if (mode !== 'club' && mode !== 'job' && mode !== 'abroad' && mode !== 'civil' && mode !== 'kaoyan') return 0;
  const semesterId = data.semesters[state.semesterIndex]?.id;
  const options = data.holidays.find((item) => item.afterSemesterId === semesterId)?.options ?? [];
  let best = 0;
  let bestScore = -Infinity;
  options.forEach((option, i) => {
    const effects = option.effects as { flags?: Record<string, boolean>; counter?: Record<string, number> };
    const flagHit = mode === 'job' ? Boolean(effects.flags?.jobSearch) : false;
    const jobNoise = mode !== 'job' && effects.flags?.jobSearch ? 10 : 0;
    const progress = mode === 'kaoyan' ? (effects.counter?.kaoyanProgress ?? 0) : 0;
    const score = progress * 10 + (flagHit ? 10 : 0) - jobNoise - (effects.counter?.offers ?? 0) * 10;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

function play(seed: number, mode: Mode, holiday: number, planSet: keyof typeof PLAN_SETS) {
  const [planA, planB] = PLAN_SETS[planSet];
  const state = simulate({
    seed,
    data: gameData,
    timeMode: 'nodes',
    planA,
    planB,
    strategy: (choices) => pick(choices, mode),
    holiday: mode === 'safe' || mode === 'stake' || mode === 'relational' || mode === 'flat'
      ? holiday
      : (current, currentData) => pickHoliday(current, currentData, mode),
    checkpoint: () => mode !== 'club' && mode !== 'job' && mode !== 'abroad' && mode !== 'civil'
  });
  return {
    ending: state.ending?.title ?? state.phase,
    offers: state.counters.offers ?? 0,
    maxAffection: Math.max(
      0,
      ...Object.values(state.relationshipStates)
        .filter((rel) => rel.type !== 'family' && rel.type !== 'lover')
        .map((rel) => rel.affection)
    )
  };
}

const seeds = [1001, 1008, 1015, 1022];
const results: { seed: number; mode: Mode; holiday: number; planSet: string; ending: string; offers: number }[] = [];
for (const seed of seeds) {
  for (const mode of MODES) {
    for (const holiday of [0, 1, 2, 3]) {
      for (const planSet of Object.keys(PLAN_SETS) as (keyof typeof PLAN_SETS)[]) {
        results.push({ seed, mode, holiday, planSet, ...play(seed, mode, holiday, planSet) });
      }
    }
  }
}
const distribution: Record<string, number> = {};
const byMode: Record<string, Record<string, number>> = {};
for (const row of results) {
  distribution[row.ending] = (distribution[row.ending] ?? 0) + 1;
  byMode[row.mode] = byMode[row.mode] ?? {};
  byMode[row.mode][row.ending] = (byMode[row.mode][row.ending] ?? 0) + 1;
}
const examples = new Map<string, (typeof results)[number]>();
for (const row of results) if (!examples.has(row.ending)) examples.set(row.ending, row);

const output = {
  kernel: 'tests/helpers.ts simulate()',
  timeMode: 'nodes',
  attempts: results.length,
  distribution,
  byMode,
  examples: [...examples.values()],
  results
};
const outPath = fileURLToPath(new URL('../../文档/结局可达性.json', import.meta.url));
fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ attempts: output.attempts, distribution, examples: output.examples }, null, 2));

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { EventChoice, GameData, GameState } from '../src/shared/gameTypes';
import { gameData } from '../src/data/index';
import { setPressureTrace } from '../src/core/engine';
import { simulate } from '../tests/helpers';

/**
 * 无头数值扫描：只读数据副本，不改 config.json、不改任何现有数值。
 * 模拟内核统一走 tests/helpers.ts 的 simulate()，本文件不再保留私有循环。
 * 运行：npx tsx scripts/scan-values.ts [输出路径]
 */

type Strategy = 'steady' | 'bet' | 'social' | 'flat' | 'kaoyan' | 'abroad' | 'civil' | 'job';
type PlanSet = 'academic' | 'academic-livelihood' | 'social-self';

const STRATEGIES: Strategy[] = ['steady', 'bet', 'social', 'flat', 'kaoyan', 'abroad', 'civil', 'job'];
const ROUTE_STRATEGIES: Strategy[] = ['kaoyan', 'abroad', 'civil', 'job'];
const ROUTE_FLAGS: Partial<Record<Strategy, string>> = {
  kaoyan: 'kaoyanRegistered',
  abroad: 'abroadOffer',
  civil: 'civilPass',
  job: 'jobSearch'
};
const PLAN_SETS: Record<PlanSet, string[]> = {
  academic: ['P01', 'P09'],
  'academic-livelihood': ['P01', 'P18'],
  'social-self': ['P05', 'P13']
};

interface Params {
  pressure: number;
  decay: number;
  relGain: number;
  study: number;
  gpa: number;
}

const NOW: Params = { pressure: 1, decay: 1, relGain: 1, study: 1, gpa: 1 };

function cloneData(params: Params): GameData {
  const data = JSON.parse(JSON.stringify(gameData)) as GameData & {
    config: { baseline: { pressureBase: number }; gpaSlope?: number };
  };
  if (params.pressure !== 1) {
    data.config.baseline.pressureBase *= params.pressure;
    data.config.baseline.pressureSleepDebt *= params.pressure;
  }
  if (params.decay !== 1) {
    for (const type of data.relations.types) {
      type.decay.affection *= params.decay;
      type.decay.trust *= params.decay;
      type.decay.tension *= params.decay;
    }
  }
  if (params.relGain !== 1) {
    for (const event of data.events) {
      for (const choice of event.choices) {
        for (const id of Object.keys(choice.effects.rel ?? {})) {
          choice.effects.rel![id] = choice.effects.rel![id] * params.relGain;
        }
      }
    }
  }
  if (params.study !== 1) {
    for (const plan of data.plans) {
      if (typeof plan.effects.study === 'number') plan.effects.study *= params.study;
    }
  }
  data.config.gpaSlope = params.gpa;
  return data;
}

/** 策略只负责“选哪个选项”，不复刻任何模拟流程。 */
function pickChoice(choices: EventChoice[], strategy: Strategy): number {
  if (choices.length === 0) return 0;
  const pick = (archetype: string): number => choices.findIndex((choice) => choice.archetype === archetype);
  const routeFlag = ROUTE_FLAGS[strategy];
  if (routeFlag) {
    const hit = choices.findIndex((choice) => Boolean(choice.effects.flags?.[routeFlag]));
    if (hit >= 0) return hit;
    const mid = choices.findIndex((choice) => choice.effects.flags?.thesisMidterm === true);
    if (mid >= 0) return mid;
    const clean = choices.findIndex(
      (choice) =>
        !choice.effects.flags?.jobSearch &&
        (strategy === 'kaoyan' || !choice.effects.flags?.kaoyanPass)
    );
    if (strategy !== 'job' && clean >= 0) return clean;
    const safe = pick('safe');
    if (safe >= 0) return safe;
    return 0;
  }
  const cost = (index: number): number => {
    const effects = choices[index].effects;
    return (effects.pressure ?? 0) - (effects.energy ?? 0) * 0.5 - (effects.selfTrust ?? 0) * 0.3;
  };
  if (strategy === 'steady') {
    const index = pick('safe');
    if (index >= 0) return index;
  }
  if (strategy === 'bet') {
    const index = pick('stake');
    if (index >= 0) return index;
  }
  if (strategy === 'social') {
    const index = pick('relational');
    if (index >= 0) return index;
  }
  if (strategy === 'flat') {
    const index = pick('exit');
    if (index >= 0) return index;
    return choices.map((_, i) => i).sort((a, b) => cost(a) - cost(b))[0];
  }
  return 0;
}

/** 路线策略在假期按进度选去向；其余策略沿用第一个选项。 */
function pickHoliday(state: GameState, data: GameData, strategy: Strategy): number {
  if (!ROUTE_FLAGS[strategy]) return 0;
  const semesterId = data.semesters[state.semesterIndex]?.id;
  const options = data.holidays.find((item) => item.afterSemesterId === semesterId)?.options ?? [];
  let best = 0;
  let bestScore = -Infinity;
  options.forEach((option, i) => {
    const effects = option.effects as { flags?: Record<string, boolean>; counter?: Record<string, number> };
    const flagHit = strategy === 'job' ? Boolean(effects.flags?.jobSearch) : false;
    const jobNoise = strategy !== 'job' && effects.flags?.jobSearch ? 10 : 0;
    const progress = strategy === 'kaoyan' ? (effects.counter?.kaoyanProgress ?? 0) : 0;
    const score = progress * 10 + (flagHit ? 10 : 0) - jobNoise - (effects.counter?.offers ?? 0) * 10;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

interface Row {
  seed: number;
  strategy: Strategy;
  planSet: PlanSet;
  params: Params;
  nodes: number;
  gpa: number;
  rank: number | null;
  money: number;
  pressurePeak: number;
  pressureEnd: number;
  /** 未钳位压力：从 0 起累计原始写入的净额。 */
  pressureRawPeak: number;
  pressureRawEnd: number;
  /** 钳位压力 ≥60 的推进步数。 */
  highSteps: number;
  energy: number;
  focus: number;
  top1: number;
  top3: string[];
  ending: string;
  endingId: string;
  caps: number;
  thesisMidterm: boolean;
  thesisFail: boolean;
}

function play(seed: number, strategy: Strategy, planSet: PlanSet, params: Params): Row {
  const data = cloneData(params);
  const [planA, planB] = PLAN_SETS[planSet];
  let peak = 0;
  let caps = 0;
  let highSteps = 0;
  let raw = 0;
  let rawPeak = 0;
  setPressureTrace((_source, delta) => {
    raw += delta;
    if (raw > rawPeak) rawPeak = raw;
  });
  const state = simulate({
    seed,
    data,
    timeMode: 'nodes',
    planA,
    planB,
    strategy: (choices) => pickChoice(choices, strategy),
    holiday: (current, currentData) => pickHoliday(current, currentData, strategy),
    checkpoint: () => strategy !== 'abroad' && strategy !== 'civil' && strategy !== 'job',
    onStep: ({ after }) => {
      const pressure = after.stats.pressure;
      peak = Math.max(peak, pressure);
      if (pressure >= 100) caps += 1;
      if (pressure >= 60) highSteps += 1;
    }
  });
  setPressureTrace(null);
  const relations = Object.values(state.relationshipStates)
    .filter((item) => item.type !== 'family' && item.type !== 'lover')
    .sort((a, b) => b.affection - a.affection || a.id.localeCompare(b.id));
  return {
    seed,
    strategy,
    planSet,
    params,
    nodes: state.nodeLog.attended.length,
    gpa: Math.round(state.cumulativeGpa * 100) / 100,
    rank: state.ending?.rank ?? null,
    money: Math.round(state.stats.money),
    pressurePeak: Math.round(peak),
    pressureEnd: Math.round(state.stats.pressure),
    pressureRawPeak: Math.round(rawPeak),
    pressureRawEnd: Math.round(raw),
    highSteps,
    energy: Math.round(state.stats.energy),
    focus: Math.round(state.stats.focus),
    top1: Math.round(relations[0]?.affection ?? 0),
    top3: relations.slice(0, 3).map((item) => `${item.id}:${Math.round(item.affection)}`),
    ending: state.ending?.title ?? '',
    endingId: state.ending?.id ?? '',
    caps,
    thesisMidterm: Boolean(state.flags.thesisMidterm),
    thesisFail: Boolean(state.flags.thesisFail)
  };
}

function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}
const r1 = (value: number): number => Math.round(value * 10) / 10;
const r2 = (value: number): number => Math.round(value * 100) / 100;

function aggregate(rows: Row[]) {
  return {
    runs: rows.length,
    gpa: r2(mean(rows.map((row) => row.gpa))),
    rank: r1(mean(rows.map((row) => row.rank ?? 200))),
    money: Math.round(mean(rows.map((row) => row.money))),
    pressurePeak: r1(mean(rows.map((row) => row.pressurePeak))),
    pressureEnd: r1(mean(rows.map((row) => row.pressureEnd))),
    pressureRawPeak: r1(mean(rows.map((row) => row.pressureRawPeak))),
    pressureRawEnd: r1(mean(rows.map((row) => row.pressureRawEnd))),
    highSteps: r1(mean(rows.map((row) => row.highSteps))),
    energy: r1(mean(rows.map((row) => row.energy))),
    focus: r1(mean(rows.map((row) => row.focus))),
    top1: r1(mean(rows.map((row) => row.top1))),
    retireRate: r2(rows.filter((row) => row.ending.includes('延毕')).length / Math.max(1, rows.length)),
    capRate: r2(mean(rows.map((row) => row.caps)))
  };
}

const started = Date.now();
const baselineRows: Row[] = [];
const seeds = Array.from({ length: 20 }, (_, index) => 1001 + index * 7);
for (const seed of seeds) {
  for (const strategy of STRATEGIES) {
    for (const planSet of Object.keys(PLAN_SETS) as PlanSet[]) {
      baselineRows.push(play(seed, strategy, planSet, NOW));
    }
  }
}
const baselineMs = Date.now() - started;

function sweep(axis: 'pressure' | 'decay' | 'relGain' | 'study' | 'gpa', values: number[], seedsIn: number[]) {
  return values.map((value) => {
    const params = { ...NOW, [axis]: value } as Params;
    const rows: Row[] = [];
    for (const seed of seedsIn) {
      for (const strategy of STRATEGIES) rows.push(play(seed, strategy, 'academic', params));
    }
    return { value, rows, aggregate: aggregate(rows) };
  });
}

const sweepSeeds = seeds.slice(0, 8);
const pressureSweep = sweep('pressure', [0.5, 0.75, 1, 1.25, 1.5], sweepSeeds);
const studySweep = sweep('study', [0.8, 1, 1.2, 1.4, 1.6], sweepSeeds);
const gpaSweep = sweep('gpa', [0.8, 1, 1.2, 1.4, 1.6], sweepSeeds);

const relSeeds = seeds.slice(0, 6);
const relGrid: { decay: number; relGain: number; aggregate: ReturnType<typeof aggregate>; rows: Row[] }[] = [];
for (const decay of [0.3, 0.6, 0.9, 1.2]) {
  for (const relGain of [1, 2, 3]) {
    const params = { ...NOW, decay, relGain };
    const rows: Row[] = [];
    for (const seed of relSeeds) {
      for (const strategy of ['steady', 'social'] as Strategy[]) {
        rows.push(play(seed, strategy, 'social-self', params));
      }
    }
    relGrid.push({ decay, relGain, rows, aggregate: aggregate(rows) });
  }
}

const byStrategy = Object.fromEntries(
  STRATEGIES.map((strategy) => [strategy, aggregate(baselineRows.filter((row) => row.strategy === strategy))])
);
const byPlan = Object.fromEntries(
  (Object.keys(PLAN_SETS) as PlanSet[]).map((planSet) => [
    planSet,
    aggregate(baselineRows.filter((row) => row.planSet === planSet))
  ])
);
const endingCounts: Record<string, number> = {};
for (const row of baselineRows) endingCounts[row.ending] = (endingCounts[row.ending] ?? 0) + 1;

const swing = (series: { value: number; aggregate: ReturnType<typeof aggregate> }[]) => {
  const gpa = series.map((item) => item.aggregate.gpa);
  const pressure = series.map((item) => item.aggregate.pressureRawPeak);
  const top1 = series.map((item) => item.aggregate.top1);
  const retire = series.map((item) => item.aggregate.retireRate);
  const base = series.find((item) => item.value === 1)?.aggregate;
  const norm = (values: number[], anchor: number) =>
    anchor ? (Math.max(...values) - Math.min(...values)) / Math.abs(anchor) : Math.max(...values) - Math.min(...values);
  return {
    gpaSwing: r2(Math.max(...gpa) - Math.min(...gpa)),
    pressureSwing: r1(Math.max(...pressure) - Math.min(...pressure)),
    top1Swing: r1(Math.max(...top1) - Math.min(...top1)),
    retireSwing: r2(Math.max(...retire) - Math.min(...retire)),
    score: r2(
      norm(gpa, base?.gpa ?? 1) +
        norm(pressure, base?.pressureRawPeak ?? 1) +
        norm(top1, base?.top1 ?? 1) +
        Math.max(...retire) -
        Math.min(...retire)
    )
  };
};

const sensitivity = {
  pressure: swing(pressureSweep),
  study: swing(studySweep),
  gpa: swing(gpaSweep),
  decay: swing([0.3, 0.6, 0.9, 1.2].map((value) => ({
    value,
    aggregate: aggregate(relGrid.filter((item) => item.decay === value).flatMap((item) => item.rows))
  }))),
  relGain: swing([1, 2, 3].map((value) => ({
    value,
    aggregate: aggregate(relGrid.filter((item) => item.relGain === value).flatMap((item) => item.rows))
  })))
};
const ranking = Object.entries(sensitivity)
  .sort((a, b) => b[1].score - a[1].score)
  .map(([axis, value], index) => ({ rank: index + 1, axis, ...value }));

function bandsFor(rows: Row[]) {
  const steadyRows = rows.filter((row) => row.strategy === 'steady');
  const socialRows = rows.filter((row) => row.strategy === 'social');
  const betRows = rows.filter((row) => row.strategy === 'bet');
  const retire = steadyRows.filter((row) => row.ending.includes('延毕')).length / Math.max(1, steadyRows.length);
  const peakInBand =
    steadyRows.filter((row) => row.pressureRawPeak >= 60 && row.pressureRawPeak <= 84).length / Math.max(1, steadyRows.length);
  const endInBand = steadyRows.filter((row) => row.pressureRawEnd >= 60 && row.pressureRawEnd <= 84).length / Math.max(1, steadyRows.length);
  const socialTop = mean(socialRows.map((row) => row.top1));
  const steadyTop = mean(steadyRows.map((row) => row.top1));
  const steadyGpa = mean(steadyRows.map((row) => row.gpa));
  const socialGpa = mean(socialRows.map((row) => row.gpa));
  const betGpa = mean(betRows.map((row) => row.gpa));
  const steadyPeak = mean(steadyRows.map((row) => row.pressureRawPeak));
  const betPeak = mean(betRows.map((row) => row.pressureRawPeak));
  const route: Record<string, { retire: number; top1: number; gpa: number }> = {};
  for (const strategy of ROUTE_STRATEGIES) {
    const subset = rows.filter((row) => row.strategy === strategy);
    route[strategy] = {
      retire: r2(subset.filter((row) => row.ending.includes('延毕')).length / Math.max(1, subset.length)),
      top1: r1(mean(subset.map((row) => row.top1))),
      gpa: r2(mean(subset.map((row) => row.gpa)))
    };
  }
  return {
    retire: { value: r2(retire), pass: retire < 0.15 },
    pressure: {
      rawPeakInBand: r2(peakInBand),
      rawEndInBand: r2(endInBand),
      pass: peakInBand >= 0.5 && endInBand >= 0.5
    },
    relation: {
      socialTop: r1(socialTop),
      steadyTop: r1(steadyTop),
      socialMaxTop: Math.max(...socialRows.map((row) => row.top1)),
      pass: socialTop >= 60 && steadyTop >= 30
    },
    academic: {
      steadyGpa: r2(steadyGpa),
      socialGpa: r2(socialGpa),
      betGpa: r2(betGpa),
      steadyPeak: r1(steadyPeak),
      betPeak: r1(betPeak),
      pass: steadyGpa >= 2 && steadyGpa <= 3 && betGpa > 3 && betPeak > steadyPeak && socialGpa >= 2
    },
    route
  };
}

const bands = bandsFor(baselineRows);

/** 每个参数取值下，四条主策略是否同时落带（用于给出可接受区间）。 */
const axisBands = {
  pressure: pressureSweep.map(({ value, rows }) => ({ value, bands: bandsFor(rows) })),
  study: studySweep.map(({ value, rows }) => ({ value, bands: bandsFor(rows) })),
  gpa: gpaSweep.map(({ value, rows }) => ({ value, bands: bandsFor(rows) })),
  decay: [0.3, 0.6, 0.9, 1.2].map((value) => ({
    value,
    bands: bandsFor(relGrid.filter((item) => item.decay === value).flatMap((item) => item.rows))
  })),
  relGain: [1, 2, 3].map((value) => ({
    value,
    bands: bandsFor(relGrid.filter((item) => item.relGain === value).flatMap((item) => item.rows))
  }))
};

const PACKAGES: { name: string; params: Params; note: string }[] = [
  {
    name: '保守',
    params: { pressure: 0.8, decay: 0.9, relGain: 1.5, study: 1.2, gpa: 1.1 },
    note: '小幅降压、关系增益与学业各加一档'
  },
  {
    name: '推荐',
    params: { pressure: 0.5, decay: 0.6, relGain: 2.5, study: 1.6, gpa: 1.6 },
    note: '压力减半、关系增益 2.5×、学业与换算拉满'
  },
  {
    name: '激进',
    params: { pressure: 1.2, decay: 0.3, relGain: 3, study: 1.6, gpa: 1.6 },
    note: '不降压，关系与学业拉到上限，用压力换产出'
  }
];
const packageSeeds = seeds.slice(0, 10);
const packages = PACKAGES.map((pkg) => {
  const rows: Row[] = [];
  for (const seed of packageSeeds) {
    for (const strategy of STRATEGIES) rows.push(play(seed, strategy, 'academic', pkg.params));
  }
  return {
    name: pkg.name,
    note: pkg.note,
    params: pkg.params,
    aggregate: aggregate(rows),
    byStrategy: Object.fromEntries(
      STRATEGIES.map((strategy) => [strategy, aggregate(rows.filter((row) => row.strategy === strategy))])
    ),
    bands: bandsFor(rows)
  };
});

const output = {
  meta: {
    generatedAt: new Date().toISOString(),
    kernel: 'tests/helpers.ts simulate()',
    timeMode: 'nodes',
    runs:
      baselineRows.length +
      pressureSweep.reduce((n, item) => n + item.rows.length, 0) +
      studySweep.reduce((n, item) => n + item.rows.length, 0) +
      gpaSweep.reduce((n, item) => n + item.rows.length, 0) +
      relGrid.reduce((n, item) => n + item.rows.length, 0) +
      packages.length * packageSeeds.length * STRATEGIES.length,
    baselineRuns: baselineRows.length,
    sweepRuns:
      pressureSweep.reduce((n, item) => n + item.rows.length, 0) +
      studySweep.reduce((n, item) => n + item.rows.length, 0) +
      gpaSweep.reduce((n, item) => n + item.rows.length, 0) +
      relGrid.reduce((n, item) => n + item.rows.length, 0) +
      packages.length * packageSeeds.length * STRATEGIES.length,
    baselineMs,
    totalMs: Date.now() - started,
    seeds,
    strategies: STRATEGIES,
    planSets: PLAN_SETS,
    params: NOW
  },
  byStrategy,
  byPlan,
  endingCounts,
  baselineRows,
  sweeps: {
    pressure: pressureSweep.map(({ value, aggregate: agg }) => ({ value, aggregate: agg })),
    study: studySweep.map(({ value, aggregate: agg }) => ({ value, aggregate: agg })),
    gpa: gpaSweep.map(({ value, aggregate: agg }) => ({ value, aggregate: agg })),
    decayGain: relGrid.map(({ decay, relGain, aggregate: agg }) => ({ decay, relGain, aggregate: agg }))
  },
  sensitivity,
  ranking,
  bands,
  axisBands,
  packages
};

const outPath =
  process.argv[2] ?? fileURLToPath(new URL('../../文档/数值扫描明细.json', import.meta.url));
fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
console.log(
  JSON.stringify({
    outPath,
    runs: output.meta.runs,
    baselineRuns: output.meta.baselineRuns,
    baselineMs,
    totalMs: output.meta.totalMs,
    ranking,
    bands
  }, null, 2)
);

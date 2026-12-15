import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gameData } from '../src/data/index';
import { setPressureTrace } from '../src/core/engine';
import { simulate } from '../tests/helpers';

/**
 * 压力轨迹探针：只读诊断。
 * 模拟内核统一走 tests/helpers.ts 的 simulate()，本文件不再保留私有循环。
 */
const labels: Record<string, { pos: number; neg: number; count: number }> = {};
let traced = 0;
setPressureTrace((source, delta) => {
  const b = (labels[source] ??= { pos: 0, neg: 0, count: 0 });
  b.count += 1;
  if (delta > 0) b.pos += delta; else b.neg += -delta;
  traced += delta;
});

const writes: { phase: string; node: number; before: number; after: number; delta: number }[] = [];
let peak = 0;
let rawPeak = 0;
let rawStepTotal = 0;
let clampedStepTotal = 0;
let lastTraced = 0;

const state = simulate({
  seed: 1001,
  data: gameData,
  timeMode: 'nodes',
  planA: 'P01',
  planB: 'P09',
  strategy: (choices) => {
    const index = choices.findIndex((choice) => choice.archetype === 'safe');
    return index >= 0 ? index : 0;
  },
  onStep: ({ phase, before, after }) => {
    // 每步原始写入与钳位后的实际变化分开记，残差按未钳位口径校验。
    rawStepTotal += traced - lastTraced;
    lastTraced = traced;
    rawPeak = Math.max(rawPeak, traced);
    const actual = after.stats.pressure - before.stats.pressure;
    clampedStepTotal += actual;
    if (Math.abs(actual) > 1e-9) {
      writes.push({ phase, node: before.nodeIndex, before: before.stats.pressure, after: after.stats.pressure, delta: actual });
    }
    peak = Math.max(peak, after.stats.pressure);
  }
});
setPressureTrace(null);

// 事件覆盖：节点模式下本轮见到的事件 ID
const seen = new Set(Object.keys(state.seen));
const laterMissing = gameData.events.filter((e) => e.semesterId !== 's1' && !seen.has(e.id)).map((e) => `${e.id}@${e.semesterId}`);
const s1Missing = gameData.events.filter((e) => e.semesterId === 's1' && !seen.has(e.id)).length;
const totalPositive = writes.filter((w) => w.delta > 0).reduce((a, w) => a + w.delta, 0);
const labelTotal = Object.values(labels).reduce((a, b) => a + b.pos - b.neg, 0);
const table = Object.entries(labels)
  .map(([k, v]) => ({ label: k, pos: v.pos, neg: v.neg, count: v.count, share: totalPositive > 0 ? `${((v.pos / totalPositive) * 100).toFixed(1)}%` : '0%' }))
  .sort((a, b) => b.pos - a.pos);
const out = {
  seed: 1001, strategy: 'steady', mode: 'nodes', kernel: 'tests/helpers.ts simulate()',
  peak, final: state.stats.pressure, endCapped: Math.abs(state.stats.pressure - 100) < 1e-9,
  rawPeak: Math.round(rawPeak * 10) / 10,
  rawEnd: Math.round(traced * 10) / 10,
  rawStepTotal: Math.round(rawStepTotal * 10) / 10,
  clampedStepTotal: Math.round(clampedStepTotal * 10) / 10,
  residualRaw: Math.round((labelTotal - rawStepTotal) * 1e6) / 1e6,
  clampGap: Math.round((rawStepTotal - clampedStepTotal) * 10) / 10,
  table, tracedTotal: labelTotal, pressureNetChange: writes.reduce((a, w) => a + w.delta, 0),
  laterMissing, s1Missing, seenTotal: seen.size,
  nodes: state.nodeLog.attended.length,
  slots: Object.keys(state.nodeLog.slots).length,
  semesters: state.semesterRecords.length,
  top: [...writes].sort((a, b) => b.delta - a.delta).slice(0, 6)
};
const path = fileURLToPath(new URL('../../文档/压力轨迹.json', import.meta.url));
fs.writeFileSync(path, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(out, null, 2));

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { EventChoice, GameData, GameState } from '../src/shared/gameTypes';
import { gameData } from '../src/data/index';
import { simulate } from '../tests/helpers';

/**
 * 只读诊断：不改数值、不改玩法。
 * 模拟内核统一走 tests/helpers.ts 的 simulate()，本文件不再保留私有循环。
 */
type Strategy = 'steady' | 'bet' | 'social';

function choiceIndex(choices: EventChoice[], strategy: Strategy): number {
  const pick = (archetype: string) => choices.findIndex((choice) => choice.archetype === archetype);
  if (strategy === 'steady') {
    const index = pick('safe');
    if (index >= 0) return index;
  }
  if (strategy === 'social') {
    const index = pick('relational');
    if (index >= 0) return index;
  }
  if (strategy === 'bet') {
    const index = pick('stake');
    if (index >= 0) return index;
  }
  return 0;
}

const affectionTotal = (state: GameState): number =>
  Object.values(state.relationshipStates).reduce((sum, rel) => sum + rel.affection, 0);

interface RunReport {
  seed: number;
  strategy: Strategy;
  ending: string;
  nodes: number;
  finalCredits: number | null;
  finalFailed: number;
  finalThesisFail: boolean;
  finalThesisMidterm: boolean;
  proposalFailed: boolean;
  ledgerIds: string[];
  conditions: { credits: boolean; failed: boolean; thesis: boolean };
  firstHit: { credits: string | null; failed: string | null; thesis: string | null };
  semesters: {
    semesterId: string;
    credits: number;
    totalCredits: number;
    failed: number;
    cumulativeFailed: number;
    gpa: number;
    week: number;
  }[];
  pressure: {
    eventChoice: number;
    weekly: number;
    eventSettle: number;
    exam: number;
    other: number;
    positiveTotal: number;
    negativeTotal: number;
    positiveBy: { eventChoice: number; weekly: number; eventSettle: number; exam: number; other: number };
    maxStep: { phase: string; delta: number };
  };
  relation: { gainEvents: number; gainTotal: number; decayTotal: number; positiveSteps: number; negativeSteps: number };
}

function nodeKey(data: GameData, state: GameState): string {
  const semesterId = data.semesters[state.semesterIndex]?.id ?? '?';
  const node = state.nodeTransition?.nodeId ?? `#${state.nodeIndex}`;
  return `${semesterId}:${node}`;
}

function run(seed: number, strategy: Strategy): RunReport {
  const data = gameData;
  const firstHit = { credits: null as string | null, failed: null as string | null, thesis: null as string | null };
  const semesters: RunReport['semesters'] = [];
  const pressure = {
    eventChoice: 0,
    weekly: 0,
    eventSettle: 0,
    exam: 0,
    other: 0,
    positiveTotal: 0,
    negativeTotal: 0,
    positiveBy: { eventChoice: 0, weekly: 0, eventSettle: 0, exam: 0, other: 0 },
    maxStep: { phase: '', delta: 0 }
  };
  const relation = { gainEvents: 0, gainTotal: 0, decayTotal: 0, positiveSteps: 0, negativeSteps: 0 };
  const seenSemesters = new Set<string>();

  const state = simulate({
    seed,
    data,
    timeMode: 'nodes',
    planA: 'P01',
    planB: 'P09',
    strategy: (choices) => choiceIndex(choices, strategy),
    onStep: ({ phase, before, after }) => {
      const delta = after.stats.pressure - before.stats.pressure;
      if (delta > 0) pressure.positiveTotal += delta;
      if (delta < 0) pressure.negativeTotal += -delta;
      const source: keyof RunReport['pressure']['positiveBy'] =
        phase === 'event'
          ? 'eventChoice'
          : phase === 'plan'
            ? 'weekly'
            : phase === 'eventResult'
              ? 'eventSettle'
              : phase === 'final' || phase === 'mid' || phase === 'checkpoint' || phase === 'checkpointResult' || phase === 'transition'
                ? 'exam'
                : 'other';
      if (delta > 0) pressure.positiveBy[source] += delta;
      if (Math.abs(delta) > Math.abs(pressure.maxStep.delta)) pressure.maxStep = { phase, delta };
      if (phase === 'event') pressure.eventChoice += delta;
      else if (phase === 'plan') pressure.weekly += delta;
      else if (phase === 'eventResult') pressure.eventSettle += delta;
      else if (phase === 'final' || phase === 'mid' || phase === 'checkpoint' || phase === 'checkpointResult' || phase === 'transition') {
        pressure.exam += delta;
      } else pressure.other += delta;

      const affectionDelta = affectionTotal(after) - affectionTotal(before);
      if (affectionDelta > 0) {
        relation.positiveSteps += 1;
        relation.gainTotal += affectionDelta;
        if (phase === 'event') relation.gainEvents += 1;
      }
      if (affectionDelta < 0) {
        relation.negativeSteps += 1;
        relation.decayTotal += -affectionDelta;
      }

      if (after.semesterRecords.length > before.semesterRecords.length) {
        const record = after.semesterRecords[after.semesterRecords.length - 1];
        if (!seenSemesters.has(record.semesterId)) {
          seenSemesters.add(record.semesterId);
          semesters.push({
            semesterId: record.semesterId,
            credits: record.credits,
            totalCredits: after.totalCredits,
            failed: record.failed,
            cumulativeFailed: after.counters.failedCount ?? 0,
            gpa: record.gpa,
            week: after.week
          });
        }
      }

      if (firstHit.credits === null && !(after.totalCredits >= 100)) firstHit.credits = nodeKey(data, after);
      if (firstHit.failed === null && (after.counters.failedCount ?? 0) >= 3) firstHit.failed = nodeKey(data, after);
      if (firstHit.thesis === null && Boolean(after.flags.thesisFail)) firstHit.thesis = nodeKey(data, after);
    }
  });

  return {
    seed,
    strategy,
    ending: state.ending?.title ?? state.phase,
    nodes: state.nodeLog.attended.length,
    finalCredits: typeof state.totalCredits === 'number' ? state.totalCredits : null,
    finalFailed: state.counters.failedCount ?? 0,
    finalThesisFail: Boolean(state.flags.thesisFail),
    finalThesisMidterm: Boolean(state.flags.thesisMidterm),
    proposalFailed: Boolean(state.flags.proposalFailed),
    ledgerIds: state.ledgerRecords.map((record) => record.id),
    conditions: {
      credits: !(state.totalCredits >= 100),
      failed: (state.counters.failedCount ?? 0) >= 3,
      thesis: Boolean(state.flags.thesisFail)
    },
    firstHit,
    semesters,
    pressure: {
      ...pressure,
      eventChoice: Math.round(pressure.eventChoice),
      weekly: Math.round(pressure.weekly),
      eventSettle: Math.round(pressure.eventSettle),
      exam: Math.round(pressure.exam),
      other: Math.round(pressure.other),
      positiveBy: Object.fromEntries(
        Object.entries(pressure.positiveBy).map(([key, value]) => [key, Math.round(value)])
      ) as RunReport['pressure']['positiveBy']
    },
    relation: {
      ...relation,
      gainTotal: Math.round(relation.gainTotal * 10) / 10,
      decayTotal: Math.round(relation.decayTotal * 10) / 10
    }
  };
}

// gradePoint 已是唯一换算来源（分段曲线），不再与旧表对照。

const seeds = [1001, 1008, 1015, 1022, 1029, 1036, 1043, 1050];
const reports: RunReport[] = [];
for (const seed of seeds) {
  for (const strategy of ['steady', 'bet'] as Strategy[]) reports.push(run(seed, strategy));
}

const totals = {
  runs: reports.length,
  creditsHit: reports.filter((item) => item.conditions.credits).length,
  failedHit: reports.filter((item) => item.conditions.failed).length,
  thesisHit: reports.filter((item) => item.conditions.thesis).length,
  allThree: reports.filter((item) => item.conditions.credits && item.conditions.failed && item.conditions.thesis).length,
  creditsOnly: reports.filter((item) => item.conditions.credits && !item.conditions.failed && !item.conditions.thesis).length,
  endingDelay: reports.filter((item) => item.ending.includes('延毕')).length,
  midtermTrue: reports.filter((item) => item.finalThesisMidterm).length,
  midtermFalse: reports.filter((item) => !item.finalThesisMidterm).length,
  thesisFailTrue: reports.filter((item) => item.finalThesisFail).length
};
const pressureTotals = reports.reduce(
  (acc, item) => {
    acc.eventChoice += item.pressure.eventChoice;
    acc.weekly += item.pressure.weekly;
    acc.eventSettle += item.pressure.eventSettle;
    acc.exam += item.pressure.exam;
    acc.other += item.pressure.other;
    acc.positive += item.pressure.positiveTotal;
    acc.negative += item.pressure.negativeTotal;
    acc.eventChoicePos += item.pressure.positiveBy.eventChoice;
    acc.weeklyPos += item.pressure.positiveBy.weekly;
    acc.eventSettlePos += item.pressure.positiveBy.eventSettle;
    acc.examPos += item.pressure.positiveBy.exam;
    return acc;
  },
  { eventChoice: 0, weekly: 0, eventSettle: 0, exam: 0, other: 0, positive: 0, negative: 0, eventChoicePos: 0, weeklyPos: 0, eventSettlePos: 0, examPos: 0 }
);
const relationTotals = reports.reduce(
  (acc, item) => {
    acc.gainEvents += item.relation.gainEvents;
    acc.gainTotal += item.relation.gainTotal;
    acc.decayTotal += item.relation.decayTotal;
    return acc;
  },
  { gainEvents: 0, gainTotal: 0, decayTotal: 0 }
);

const summary = {
  version: '1.3.3',
  kernel: 'tests/helpers.ts simulate()',
  timeMode: 'nodes',
  totals,
  firstHitCredits: [...new Set(reports.map((item) => item.firstHit.credits))],
  firstHitFailed: reports.map((item) => item.firstHit.failed).filter(Boolean),
  semesterCredits: reports.slice(0, 2).map((item) => ({ seed: item.seed, strategy: item.strategy, semesters: item.semesters })),
  finalCredits: reports.map((item) => item.finalCredits),
  finalFailed: reports.map((item) => item.finalFailed),
  pressureTotals,
  pressureMaxStep: reports.map((item) => item.pressure.maxStep),
  relationTotals,
  relationPerRun: {
    gainEvents: relationTotals.gainEvents / reports.length,
    gainTotal: relationTotals.gainTotal / reports.length,
    decayTotal: relationTotals.decayTotal / reports.length,
    ratio: relationTotals.gainTotal / Math.max(1, relationTotals.decayTotal)
  },
  reports
};

const outPath = fileURLToPath(new URL('../../文档/延毕成因诊断.json', import.meta.url));
fs.writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  outPath,
  totals,
  firstHitCredits: summary.firstHitCredits,
  firstHitFailed: summary.firstHitFailed,
  finalCredits: [...new Set(reports.map((item) => item.finalCredits))],
  finalFailed: [...new Set(reports.map((item) => item.finalFailed))],
  pressureTotals,
  relationPerRun: summary.relationPerRun,
  semesterSample: summary.semesterCredits[0]
}, null, 2));

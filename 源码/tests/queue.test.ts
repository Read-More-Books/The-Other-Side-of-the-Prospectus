import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import { createGame } from '../src/core/engine';
import { declineSlot, familyCounts, mergeQueue, queueInvariant, settleMiss } from '../src/core/nodeRules';
import type { GameState } from '../src/shared/gameTypes';

const FIXED = 1_760_000_000_000;
const NODE = 'evt.node.s1_06';

function fresh(): GameState {
  return createGame(gameData, 91, FIXED, { timeMode: 'nodes' });
}

function miss(state: GameState, suffix: string): void {
  settleMiss(state, {
    threadId: `th.family.${suffix}`,
    eventId: `E-${suffix}`,
    nodeId: NODE,
    semesterId: 's1',
    family: 'family',
    replayable: true,
    text: `错过 ${suffix}`,
    yearbookText: `错过 ${suffix}`
  });
}

describe('第 6 条 队列与合并', () => {
  it('FIFO 上限 3：达到 3 条时合并最早两条为 summary，保留最新一条', () => {
    const state = fresh();
    miss(state, 'a');
    miss(state, 'b');
    miss(state, 'c');
    const result = mergeQueue(state, 's1');
    expect(result.merged).toHaveLength(1);
    expect(result.merged[0].mergedThreadIds).toEqual(['th.family.a', 'th.family.b']);
    expect(state.missQueue).toHaveLength(1);
    expect(state.missQueue[0].threadId).toBe('th.family.c');
    const summary = state.yearbook.missed.find((entry) => entry.recordType === 'missed-summary');
    expect(summary?.mergedThreadIds).toEqual(['th.family.a', 'th.family.b']);
    expect(queueInvariant(state)).toBe(true);
  });

  it('summary 按 thread 展开计数：两条 family 错过算 2', () => {
    const state = fresh();
    miss(state, 'a');
    miss(state, 'b');
    miss(state, 'c');
    mergeQueue(state, 's1');
    const counts = familyCounts(state, 'family');
    expect(counts.missedFamilyCount).toBe(2);
    expect(counts.declinedFamilyCount).toBe(0);
  });

  it('declined 永不入队、永不合并、不计入 missedFamilyCount', () => {
    const state = fresh();
    declineSlot(state, {
      threadId: 'th.family.x',
      eventId: 'EX',
      nodeId: NODE,
      semesterId: 's1',
      family: 'family',
      text: '选择不去'
    });
    declineSlot(state, {
      threadId: 'th.family.y',
      eventId: 'EY',
      nodeId: NODE,
      semesterId: 's1',
      family: 'family',
      text: '选择退出'
    });
    mergeQueue(state, 's1');
    const counts = familyCounts(state, 'family');
    expect(state.missQueue).toHaveLength(0);
    expect(counts.missedFamilyCount).toBe(0);
    expect(counts.declinedFamilyCount).toBe(2);
    expect(state.yearbook.missed).toHaveLength(0);
  });

  it('TTL 过期：两次节点开场合计 2 节点后转入年鉴', () => {
    const state = fresh();
    miss(state, 'late');
    mergeQueue(state, 's1');
    expect(state.missQueue).toHaveLength(1);
    const second = mergeQueue(state, 's1');
    expect(second.expired).toEqual(['th.family.late']);
    expect(state.missQueue).toHaveLength(0);
    expect(state.yearbook.missed.filter((entry) => entry.threadId === 'th.family.late')).toHaveLength(1);
  });

  it('年鑑只增不减：每次合并都只追加条目', () => {
    const state = fresh();
    miss(state, 'a');
    miss(state, 'b');
    miss(state, 'c');
    mergeQueue(state, 's1');
    const size = state.yearbook.missed.length;
    mergeQueue(state, 's1');
    expect(state.yearbook.missed.length).toBeGreaterThanOrEqual(size);
    expect(queueInvariant(state)).toBe(true);
  });
});

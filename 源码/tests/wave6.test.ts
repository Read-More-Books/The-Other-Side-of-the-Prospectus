import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import { FIXED_NOW } from './helpers';

function resolveEventOnce(state: ReturnType<typeof Engine.createGame>) {
  let next = Engine.resolveChoice(state, gameData, 0);
  next = Engine.commitEventResult(next, gameData);
  if (next.phase === 'checkpoint') {
    next = Engine.resolveCheckpoint(next, gameData, true);
    next = Engine.advanceAfterCheckpoint(next, gameData);
  }
  return next;
}

describe('剧情主导周循环', () => {
  it('首周先给剧情节点，但保留一次入学准备计划', () => {
    const state = Engine.createGame(gameData, 21, FIXED_NOW);
    expect(state.phase).toBe('plan');
    expect(state.story).toBeTruthy();
    expect(state.story?.eventId).toBe('E02A');
    expect(state.story?.interrupt).toBe(false);
  });

  it('计划阶段推进时使用预选剧情，而不是重新随机', () => {
    let state = Engine.createGame(gameData, 22, FIXED_NOW);
    const storyId = state.story!.eventId;
    state = Engine.togglePlan(state, gameData, 'P01');
    state = Engine.togglePlan(state, gameData, 'P09');
    state = Engine.startWeek(state, gameData);
    expect(state.phase).toBe('event');
    expect(state.currentEvent).toBe(storyId);
    expect(state.story).toBeNull();
    expect(state.weekEventInterrupt).toBe(false);
  });

  it('军训第二周直接打断周循环，不给排计划的机会', () => {
    let state = Engine.createGame(gameData, 23, FIXED_NOW);
    state = Engine.togglePlan(state, gameData, 'P01');
    state = Engine.togglePlan(state, gameData, 'P09');
    state = Engine.startWeek(state, gameData);
    state = resolveEventOnce(state);
    expect(state.week).toBe(2);
    expect(state.phase).toBe('event');
    expect(state.weekEventInterrupt).toBe(true);
    expect(state.weekPlans).toEqual([]);
    expect(state.story?.eventId).toBe('E02');
    // 事件阶段不能通过常规入口塞计划。
    const blocked = Engine.togglePlan(state, gameData, 'P01');
    expect(blocked.selected).toEqual([]);
  });

  it('打断周结束后回到下一周的计划阶段，并重新给出剧情', () => {
    let state = Engine.createGame(gameData, 24, FIXED_NOW);
    state = Engine.togglePlan(state, gameData, 'P01');
    state = Engine.togglePlan(state, gameData, 'P09');
    state = Engine.startWeek(state, gameData);
    state = resolveEventOnce(state);
    state = resolveEventOnce(state);
    expect(state.week).toBe(3);
    expect(state.phase).toBe('plan');
    expect(state.weekEventInterrupt).toBe(false);
    expect(state.story).toBeTruthy();
    expect(state.story?.interrupt).toBe(false);
  });

  it('与剧情倾向一致的计划获得本周加成', () => {
    const base = Engine.createGame(gameData, 25, FIXED_NOW);
    const prepared = Engine.togglePlan(Engine.togglePlan(base, gameData, 'P01'), gameData, 'P02');
    const aligned = {
      ...prepared,
      story: {
        eventId: 'E01',
        rngState: prepared.rngState,
        interrupt: false,
        scale: 'main' as const,
        planCapacity: 2,
        directiveGroup: '学业',
        directiveLabel: '剧情把进度推到了课本上',
        bonus: 0.1,
        lockedGroups: [],
        lockedPlanIds: [],
        reason: ''
      }
    };
    const offbeat = {
      ...prepared,
      story: { ...aligned.story, directiveGroup: '人际' }
    };
    const boosted = Engine.startWeek(aligned, gameData);
    const plain = Engine.startWeek(offbeat, gameData);
    expect(boosted.weekStudy).toBeGreaterThan(plain.weekStudy);
    expect(boosted.log.some((line) => line.includes('剧情'))).toBe(true);
  });

  it('关键剧情打断时不重复结算周基础消耗', () => {
    let state = Engine.createGame(gameData, 26, FIXED_NOW);
    state = Engine.togglePlan(state, gameData, 'P01');
    state = Engine.togglePlan(state, gameData, 'P09');
    state = Engine.startWeek(state, gameData);
    state = resolveEventOnce(state);
    // 第二周已经在进入事件前结算过餐费与基线压力，事件结束后不再扣一次。
    const before = state.stats.money;
    state = resolveEventOnce(state);
    expect(state.stats.money).toBeGreaterThan(before - 400);
  });
});

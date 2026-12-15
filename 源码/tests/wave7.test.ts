import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import type { GameState } from '../src/shared/gameTypes';
import { FIXED_NOW } from './helpers';

function act(state: GameState, planId: string): GameState {
  return Engine.togglePlan(state, gameData, planId);
}

function fillPlans(state: GameState): GameState {
  const capacity = Engine.planCapacity(state);
  let next = state;
  const candidates = ['P09', 'P01', 'P10', 'P02', 'P04'];
  for (const id of candidates) {
    if (next.selected.length >= capacity) break;
    if (next.selected.includes(id)) continue;
    if (Engine.planBlocker(next, gameData, id)) continue;
    next = Engine.togglePlan(next, gameData, id);
  }
  return next;
}

function startOrResolve(state: GameState): GameState {
  if (state.phase === 'plan') {
    return Engine.startWeek(fillPlans(state), gameData);
  }
  if (state.phase === 'event') {
    let next = Engine.resolveChoice(state, gameData, 0);
    next = Engine.commitEventResult(next, gameData);
    if (next.phase === 'checkpoint') {
      next = Engine.resolveCheckpoint(next, gameData, true);
      next = Engine.advanceAfterCheckpoint(next, gameData);
    }
    return next;
  }
  if (state.phase === 'mid') return Engine.advanceAfterMidterm(state, gameData);
  if (state.phase === 'final') return Engine.advanceAfterFinal(state, gameData);
  if (state.phase === 'transition') return Engine.chooseHoliday(state, gameData, 0);
  return state;
}

function reachWeek(target: number): GameState {
  let state = Engine.createGame(gameData, 61, FIXED_NOW);
  for (let guard = 0; guard < 60; guard += 1) {
    if (state.week === target && state.phase === 'plan') return state;
    state = startOrResolve(state);
  }
  throw new Error(`没有到达第 ${target} 周`);
}

describe('剧情主干预计划容量与封锁', () => {
  it('普通周恢复两个计划位，剧情只提供方向加成', () => {
    const state = reachWeek(3);
    expect(Engine.planCapacity(state)).toBe(2);
    expect(state.story?.scale).toBe('main');
    const first = act(state, 'P09');
    expect(first.selected).toHaveLength(1);
    const second = act(first, 'P01');
    expect(second.selected).toHaveLength(2);
    expect(second.selected).toEqual(['P09', 'P01']);
  });

  it('剧情封锁学业时，自习类计划不可选', () => {
    const state = reachWeek(3);
    const locked: GameState = {
      ...state,
      story: state.story
        ? {
            ...state.story,
            lockedGroups: ['学业'],
            reason: '社团活动排满了晚上'
          }
        : null
    };
    const afterStudy = act(locked, 'P01');
    expect(afterStudy.selected).not.toContain('P01');
    const afterSurvive = act(locked, 'P09');
    expect(afterSurvive.selected).toContain('P09');
  });

  it('期中周成为剧情节点，计划容量为 0', () => {
    const state = reachWeek(7);
    expect(state.story?.title).toBe('期中考试周');
    expect(state.story?.scale).toBe('key');
    expect(Engine.planCapacity(state)).toBe(0);
    const blocked = act(state, 'P09');
    expect(blocked.selected).toHaveLength(0);
  });

  it('考试周不排计划也能推进，事件后进入期中结算', () => {
    let state = reachWeek(7);
    state = Engine.startWeek(state, gameData);
    expect(state.phase).toBe('event');
    expect(state.weekPlans).toEqual([]);
    state = Engine.resolveChoice(state, gameData, 0);
    state = Engine.commitEventResult(state, gameData);
    if (state.phase === 'checkpoint') {
      state = Engine.resolveCheckpoint(state, gameData, true);
      state = Engine.advanceAfterCheckpoint(state, gameData);
    }
    expect(state.phase).toBe('mid');
  });
});

describe('保研填报链不再被同组上限截断', () => {
  const byId = (id: string) => {
    const def = gameData.windows.find((w) => w.id === id);
    if (!def) throw new Error(`缺少窗口 ${id}`);
    return def;
  };

  function s6Ready(): GameState {
    const next = Engine.cloneState(Engine.createGame(gameData, 61, FIXED_NOW));
    next.semesterIndex = 5;
    next.week = 10;
    next.phase = 'plan';
    next.cumulativeGpa = 3.4;
    next.counters.failedCount = 0;
    next.windows = Object.fromEntries(
      gameData.windows.map((w) => [w.id, { info: 3, status: 'open', semesterId: w.semesterId }])
    );
    return next;
  }

  it('预推免 → 系统填报 → 推免确认 都可进入', () => {
    let state = s6Ready();
    expect(Engine.windowAvailable(state, gameData, byId('W6-03'))).toBe(true);
    expect(Engine.selectWindow(state, gameData, 'W6-03').weekAction).toEqual({ type: 'window', id: 'W6-03' });

    state.windows['W6-03'].status = 'done';
    state.flags.baoyan = true;
    state.week = 13;
    expect(Engine.windowAvailable(state, gameData, byId('W6-04'))).toBe(true);
    expect(Engine.selectWindow(state, gameData, 'W6-04').weekAction).toEqual({ type: 'window', id: 'W6-04' });

    state.windows['W6-04'].status = 'done';
    state.flags.baoyanFinal = true;
    state.semesterIndex = 6;
    state.week = 1;
    expect(Engine.windowAvailable(state, gameData, byId('W7-01'))).toBe(true);
    expect(Engine.selectWindow(state, gameData, 'W7-01').weekAction).toEqual({ type: 'window', id: 'W7-01' });
  });
});

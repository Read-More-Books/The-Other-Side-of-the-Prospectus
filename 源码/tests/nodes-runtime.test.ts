import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import type { GameState } from '../src/shared/gameTypes';

const PLAN_CANDIDATES = ['P01', 'P09', 'P10', 'P02', 'P06'];

function fillPlans(state: GameState): GameState {
  let next = state;
  for (const id of PLAN_CANDIDATES) {
    if (next.selected.length >= 2) break;
    if (next.selected.includes(id)) continue;
    if (Engine.planBlocker(next, gameData, id)) continue;
    next = Engine.togglePlan(next, gameData, id);
  }
  return next;
}

/** 只跑 S1，节点周模式：六节点 + 期中 + 期末 + 四级。 */
function playS1NodeMode(seed: number): { state: GameState; nodesEntered: number[] } {
  let state = Engine.createGame(gameData, seed, 1_760_000_000_000, { timeMode: 'nodes' });
  const nodesEntered = new Set<number>();
  let steps = 0;
  while (steps < 400 && !(state.semesterIndex > 0 || state.phase === 'ending')) {
    steps += 1;
    switch (state.phase) {
      case 'courseSelect':
        state = Engine.selectCourses(state, gameData, gameData.semesters[state.semesterIndex].selection?.options[0].id ?? '');
        break;
      case 'plan':
        nodesEntered.add(state.nodeIndex);
        state = Engine.startWeek(fillPlans(state), gameData);
        break;
      case 'event':
        state = Engine.resolveChoice(state, gameData, 0);
        break;
      case 'eventResult':
        state = Engine.commitEventResult(state, gameData);
        break;
      case 'checkpoint':
        state = Engine.resolveCheckpoint(state, gameData, true);
        break;
      case 'checkpointResult':
        state = Engine.advanceAfterCheckpoint(state, gameData);
        break;
      case 'mid':
        state = Engine.advanceAfterMidterm(state, gameData);
        break;
      case 'final': {
        expect(state.semesterIndex).toBe(0);
        expect(state.week).toBe(14);
        const before = state;
        state = Engine.advanceAfterFinal(state, gameData);
        if (state.phase !== 'transition') return { state, nodesEntered: [...nodesEntered].sort((a, b) => a - b) };
        expect(state.phase).toBe('transition');
        state = Engine.chooseHoliday(state, gameData, 0);
        void before;
        break;
      }
      case 'transition':
        state = Engine.chooseHoliday(state, gameData, 0);
        break;
      default:
        throw new Error(`未处理的阶段：${state.phase}`);
    }
  }
  return { state, nodesEntered: [...nodesEntered].sort((a, b) => a - b) };
}

describe('S1 节点周运行时', () => {
  it('开启 timeMode=nodes 后可完整走完大一上六个节点并进入期末结算', () => {
    const { state, nodesEntered } = playS1NodeMode(20261208);
    expect(nodesEntered).toEqual([0, 1, 2, 3, 4, 5]);
    expect(state.semesterIndex).toBe(1);
    expect(state.semesterRecords[0]?.semesterId).toBe('s1');
    expect(state.transcript).toBeNull();
  });

  it('关闭开关时仍走旧 14 周流程（nodeIndex 不推进）', () => {
    let state = Engine.createGame(gameData, 20261208, 1_760_000_000_000, { timeMode: 'weeks' });
    expect(state.nodeMode).toBe(false);
    expect(state.week).toBe(1);
    state = Engine.startWeek(fillPlans(state), gameData);
    expect(state.phase).toBe('event');
    expect(state.nodeIndex).toBe(0);
    expect(state.nodeEventQueue).toEqual([]);
  });
});

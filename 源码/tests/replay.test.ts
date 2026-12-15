import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import {
  advanceAfterCheckpoint,
  advanceAfterFinal,
  advanceAfterMidterm,
  chooseHoliday,
  commitEventResult,
  createGame,
  planBlocker,
  resolveCheckpoint,
  resolveChoice,
  selectCourses,
  startWeek,
  togglePlan
} from '../src/core/engine';
import type { GameState } from '../src/shared/gameTypes';

const FIXED = 1_760_000_000_000;
const PLANS = ['P01', 'P09', 'P10', 'P02'];

function fillPlans(state: GameState): GameState {
  let next = state;
  for (const id of PLANS) {
    if (next.selected.length >= 2) break;
    if (next.selected.includes(id)) continue;
    if (planBlocker(next, gameData, id)) continue;
    next = togglePlan(next, gameData, id);
  }
  return next;
}

function playS1(seed: number): GameState {
  let state = createGame(gameData, seed, FIXED, { timeMode: 'nodes' });
  for (let step = 0; step < 300; step += 1) {
    if (state.semesterIndex > 0 || state.phase === 'ending') return state;
    switch (state.phase) {
      case 'courseSelect':
        state = selectCourses(state, gameData, gameData.semesters[state.semesterIndex].selection?.options[0].id ?? '');
        break;
      case 'plan':
        state = startWeek(fillPlans(state), gameData);
        break;
      case 'event': {
        const event = gameData.events.find((item) => item.id === state.currentEvent);
        const safe = event?.choices.findIndex((choice) => choice.archetype === 'safe') ?? 0;
        state = resolveChoice(state, gameData, Math.max(0, safe));
        break;
      }
      case 'eventResult':
        state = commitEventResult(state, gameData);
        break;
      case 'checkpoint':
        state = resolveCheckpoint(state, gameData, true);
        break;
      case 'checkpointResult':
        state = advanceAfterCheckpoint(state, gameData);
        break;
      case 'mid':
        state = advanceAfterMidterm(state, gameData);
        break;
      case 'final':
        state = advanceAfterFinal(state, gameData);
        break;
      case 'transition':
        state = chooseHoliday(state, gameData, 0);
        break;
      default:
        return state;
    }
  }
  return state;
}

describe('第 7 条 E046 重放一致', () => {
  it('同种子同操作：节点快照、队列、年鉴逐字段相等', () => {
    const a = playS1(20261211);
    const b = playS1(20261211);
    expect(JSON.stringify(a.nodeSnapshot)).toBe(JSON.stringify(b.nodeSnapshot));
    expect(JSON.stringify(a.missQueue)).toBe(JSON.stringify(b.missQueue));
    expect(JSON.stringify(a.yearbook)).toBe(JSON.stringify(b.yearbook));
    expect(JSON.stringify(a.nodeLog)).toBe(JSON.stringify(b.nodeLog));
    expect(a.rngState).toBe(b.rngState);
  });

  it('stake 判定只读快照：同一状态解析两次结果完全一致，不重掷', () => {
    let state = createGame(gameData, 88, FIXED, { timeMode: 'nodes' });
    state = startWeek(fillPlans(state), gameData);
    const event = gameData.events.find((item) => item.id === state.currentEvent);
    const stakeIndex = event?.choices.findIndex((choice) => choice.archetype === 'stake') ?? -1;
    expect(stakeIndex).toBeGreaterThanOrEqual(0);
    const first = resolveChoice(state, gameData, stakeIndex);
    const second = resolveChoice(state, gameData, stakeIndex);
    expect(JSON.stringify(first.nodeLog.rolls)).toBe(JSON.stringify(second.nodeLog.rolls));
    expect(JSON.stringify(first.nodeSnapshot?.checks)).toBe(JSON.stringify(second.nodeSnapshot?.checks));
    expect(JSON.stringify(first.stats)).toBe(JSON.stringify(second.stats));
  });
});

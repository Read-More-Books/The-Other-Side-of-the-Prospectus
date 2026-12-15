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

function playFull(seed: number): { state: GameState; visited: string[] } {
  let state = createGame(gameData, seed, FIXED, { timeMode: 'nodes' });
  const visited: string[] = [];
  for (let step = 0; step < 2000; step += 1) {
    if (state.phase === 'ending') break;
    if (state.nodeTransition && visited[visited.length - 1] !== state.nodeTransition.nodeId) {
      visited.push(state.nodeTransition.nodeId);
    }
    switch (state.phase) {
      case 'courseSelect':
        state = selectCourses(state, gameData, gameData.semesters[state.semesterIndex].selection?.options[0].id ?? '');
        break;
      case 'plan': {
        const nodePlans = gameData.nodes.find(
          (node) => node.semester === (gameData.semesters[state.semesterIndex]?.id ?? 's1')
        );
        void nodePlans;
        state = startWeek(fillPlans(state), gameData);
        break;
      }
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
        return { state, visited };
    }
  }
  return { state, visited };
}

describe('节点模式全程（S1 → S8）', () => {
  it('走完 38 个节点并到达结局', () => {
    const { state, visited } = playFull(20261211);
    expect(visited.length).toBe(38);
    expect(new Set(visited).size).toBe(38);
    expect(state.semesterIndex).toBe(7);
    expect(state.nodeIndex).toBe(2);
    expect(state.phase).toBe('ending');
    expect(state.ending).not.toBeNull();
    expect(state.yearbook.missed.length + state.yearbook.declined.length).toBeGreaterThanOrEqual(0);
  });
});

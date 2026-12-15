import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import { createGame, resolveChoice, startWeek, togglePlan } from '../src/core/engine';
import { settleMiss } from '../src/core/nodeRules';

const FIXED = 1_760_000_000_000;

function openFirstNode(): ReturnType<typeof createGame> {
  let state = createGame(gameData, 20261211, FIXED, { timeMode: 'nodes' });
  state = togglePlan(state, gameData, 'P01');
  state = togglePlan(state, gameData, 'P09');
  return startWeek(state, gameData);
}

describe('第 6 条 witness 判据', () => {
  it('B 位同角色在场但 thread 未渲染 → report', () => {
    const state = createGame(gameData, 7, FIXED, { timeMode: 'nodes' });
    // 角色确实出现在 B 位，但该 thread 事件没有被渲染过。
    state.lastNodeByCharacter.zhao = 'evt.node.s1_01';
    const outcome = settleMiss(state, {
      threadId: 'th.zhao',
      eventId: 'E27',
      nodeId: 'evt.node.s1_01',
      semesterId: 's1',
      family: 'zhao',
      replayable: true,
      text: '张火善的那条线'
    });
    expect(outcome.slotState).toBe('missed');
    expect(outcome.factMode).toBe('report');
  });

  it('B 位事件被渲染且玩家做出选择 → witness（resolved）', () => {
    const state = openFirstNode();
    const bSlot = state.nodeSnapshot?.slots.find((slot) => slot.slot === 'B');
    expect(bSlot).toBeTruthy();
    // 把 B 位事件推到当前，模拟玩家在关系位做选择。
    const withB = { ...state, currentEvent: bSlot?.eventId ?? null, phase: 'event' as const };
    const next = resolveChoice(withB, gameData, 0);
    const ref = next.nodeLog.slots[`${next.nodeSnapshot?.nodeId}:B`];
    expect(ref?.slotState).toBe('resolved');
    expect(ref?.factMode).toBe('witness');
  });

  it('exit 走 declined → witness，并写 closedThreads 与“该线关闭”', () => {
    const state = openFirstNode();
    const event = gameData.events.find((item) => item.id === state.currentEvent);
    const exitIndex = event?.choices.findIndex((choice) => choice.archetype === 'exit') ?? -1;
    expect(exitIndex).toBeGreaterThanOrEqual(0);
    const next = resolveChoice(state, gameData, exitIndex);
    expect(next.yearbook.declined).toHaveLength(1);
    expect(next.yearbook.declined[0].slotState).toBe('declined');
    expect(next.yearbook.declined[0].factMode).toBe('witness');
    expect(next.closedThreads).toContain('th.node.s1_01');
    expect(next.missQueue).toHaveLength(0);
    expect(next.log.some((line) => line.includes('该线关闭'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import { createGame } from '../src/core/engine';
import { declineSlot, FACT_MODES, factModeFor, SLOT_STATES, settleMiss } from '../src/core/nodeRules';
import { validateTerms } from '../scripts/validate-data';

describe('第 6 条 术语隔离', () => {
  it('事件位层与事实层枚举不重叠', () => {
    for (const slotState of SLOT_STATES) {
      expect(FACT_MODES).not.toContain(slotState);
    }
    for (const factMode of FACT_MODES) {
      expect(SLOT_STATES).not.toContain(factMode);
    }
  });

  it('数据层不出现 slotState / factMode 交叉字段，且结构字段完整', () => {
    expect(validateTerms(gameData.events)).toEqual([]);
  });

  it('结算映射：missed → report，resolved / declined → witness', () => {
    expect(factModeFor('missed')).toBe('report');
    expect(factModeFor('resolved')).toBe('witness');
    expect(factModeFor('declined')).toBe('witness');
  });

  it('settleMiss 与 declineSlot 写出的字段各自只用本层枚举', () => {
    const state = createGame(gameData, 11, 1_760_000_000_000, { timeMode: 'nodes' });
    const missed = settleMiss(state, {
      threadId: 'th.family.one',
      eventId: 'E01',
      nodeId: 'evt.node.s1_01',
      semesterId: 's1',
      family: 'family',
      replayable: false,
      text: '没赶上'
    });
    expect(missed.slotState).toBe('missed');
    expect(missed.factMode).toBe('report');
    expect(SLOT_STATES).toContain(missed.slotState);
    expect(FACT_MODES).toContain(missed.factMode);

    const declined = declineSlot(state, {
      threadId: 'th.family.two',
      eventId: 'E01',
      nodeId: 'evt.node.s1_01',
      semesterId: 's1',
      family: 'family',
      text: '主动不要'
    });
    expect(declined.slotState).toBe('declined');
    expect(declined.factMode).toBe('witness');
    expect(state.yearbook.declined).toHaveLength(1);
    for (const entry of state.yearbook.declined) {
      expect(SLOT_STATES).toContain(entry.slotState);
      expect(FACT_MODES).toContain(entry.factMode);
    }
  });
});

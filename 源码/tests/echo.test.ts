import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import { createGame, togglePlan } from '../src/core/engine';
import { buildNodeSlots, pickEchoSlot } from '../src/core/nodeRules';

const FIXED = 1_760_000_000_000;

function stateWithPlans(): ReturnType<typeof createGame> {
  let state = createGame(gameData, 31, FIXED, { timeMode: 'nodes' });
  state = togglePlan(state, gameData, 'P01'); // study
  state = togglePlan(state, gameData, 'P09'); // health
  return state;
}

describe('第 4 条 事件位与 C 位纯度', () => {
  it('pickEchoSlot 不含队列调用（源码级纯度）', () => {
    // Windows 上 core.autocrlf=true 可能把检出内容转成 CRLF；源码检查不应依赖检出换行风格。
    const source = fs.readFileSync(path.resolve('src/core/nodeRules.ts'), 'utf8').replace(/\r\n/g, '\n');
    const start = source.indexOf('export function pickEchoSlot');
    expect(start).toBeGreaterThanOrEqual(0);
    const end = source.indexOf('\n}\n', start);
    const body = source.slice(start, end === -1 ? source.length : end);
    expect(body).not.toMatch(/missQueue/);
    expect(body).not.toMatch(/queue/i);
  });

  it('S1：A+B+C 三位，C 命中 tag 的 thread 且不与 B 重复', () => {
    const state = stateWithPlans();
    const node = gameData.nodes.find((item) => item.id === 'evt.node.s1_01');
    expect(node).toBeTruthy();
    const plan = buildNodeSlots(state, gameData, node!);
    expect(plan.A).toBe('E28');
    expect(plan.B).toBe('E01');
    expect(plan.C).toBeTruthy();
    const bEvent = gameData.events.find((event) => event.id === plan.B);
    const cEvent = gameData.events.find((event) => event.id === plan.C);
    expect(cEvent?.threadId).not.toBe(bEvent?.threadId);
    const echo = pickEchoSlot(state, gameData, node!, plan.planTags, bEvent?.threadId ?? null);
    expect(echo.mode).toBe('thread');
  });

  it('S5–S7：只有 A+B，B 兼回声，无 C 位；固定抽检 S5N2 / S6N1 / S7N3', () => {
    const ids = ['evt.node.s5_02', 'evt.node.s6_01', 'evt.node.s7_03'];
    for (const id of ids) {
      const node = gameData.nodes.find((item) => item.id === id);
      expect(node).toBeTruthy();
      const state = createGame(gameData, 41, FIXED, { timeMode: 'nodes' });
      state.semesterIndex = node!.semester === 's5' ? 4 : node!.semester === 's6' ? 5 : 6;
      const plan = buildNodeSlots(state, gameData, node!);
      // 断言 1：B 位存在。
      expect(plan.B).toBeTruthy();
      // 断言 2：C 位不存在，回声由 B 承担。
      expect(plan.C).toBeNull();
      expect(plan.echoByB).toBe(true);
      expect(plan.candidates.C).toEqual([]);
      // 断言 3：关系线可推进（B 事件至少有一个带关系收益的选项）。
      const bEvent = gameData.events.find((event) => event.id === plan.B);
      expect(bEvent).toBeTruthy();
      const canAdvance = bEvent!.choices.some(
        (choice) => choice.effects.rel && Object.keys(choice.effects.rel).length > 0
      );
      expect(canAdvance).toBe(true);
      // 同位不出现 A 事件，也不出现重复事件。
      expect(plan.B).not.toBe(plan.A);
    }
  });

  it('S8：仅 A 一位，不设 B/C', () => {
    const state = createGame(gameData, 51, FIXED, { timeMode: 'nodes' });
    state.semesterIndex = 7;
    const node = gameData.nodes.find((item) => item.id === 'evt.node.s8_01');
    const plan = buildNodeSlots(state, gameData, node!);
    expect(plan.A).toBeTruthy();
    expect(plan.B).toBeNull();
    expect(plan.C).toBeNull();
    expect(plan.echoByB).toBe(false);
  });

  it('同标签两张计划：降级 tag 命中并给出“本周没有推进关系线”提示', () => {
    let state = createGame(gameData, 61, FIXED, { timeMode: 'nodes' });
    state = togglePlan(state, gameData, 'P01');
    state = togglePlan(state, gameData, 'P02');
    const node = gameData.nodes.find((item) => item.id === 'evt.node.s1_01');
    const plan = buildNodeSlots(state, gameData, node!);
    expect(plan.tagHint).toBe('本周没有推进关系线');
  });
});

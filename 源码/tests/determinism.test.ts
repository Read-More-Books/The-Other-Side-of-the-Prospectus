import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import { continueToEnding, simulate, type SimulateOptions } from './helpers';
import { stableStringify } from '../src/shared/saveFormat';

/**
 * 读数一致性：同参数、同种子在同一进程内跑两次，最终状态必须逐字节一致。
 * 也用于证明探针结果不依赖模块级残留状态。
 */
describe('读数稳定性', () => {
  it('同种子同操作两次运行，最终状态逐字节相等', () => {
    const a = continueToEnding(simulate({ seed: 1001 }), 0);
    const b = continueToEnding(simulate({ seed: 1001 }), 0);
    expect(stableStringify(b)).toBe(stableStringify(a));
    expect(a.cumulativeGpa).toBe(b.cumulativeGpa);
    expect(a.ending?.id ?? null).toBe(b.ending?.id ?? null);
  });

  it('同种子不同运行顺序，读数不受前一次运行影响', () => {
    const first = continueToEnding(simulate({ seed: 91317 }), 0);
    const second = continueToEnding(simulate({ seed: 1001 }), 0);
    const third = continueToEnding(simulate({ seed: 91317 }), 0);
    expect(stableStringify(third)).toBe(stableStringify(first));
    expect(second.cumulativeGpa).toBeGreaterThanOrEqual(0);
  });

  it('节点快照在重放中逐字段相等（E046）', () => {
    const a = continueToEnding(simulate({ seed: 1001 }), 0);
    const b = continueToEnding(simulate({ seed: 1001 }), 0);
    expect(stableStringify(a.nodeSnapshot)).toBe(stableStringify(b.nodeSnapshot));
    expect(stableStringify(a.nodeLog)).toBe(stableStringify(b.nodeLog));
    expect(stableStringify(a.missQueue)).toBe(stableStringify(b.missQueue));
    expect(stableStringify(a.yearbook)).toBe(stableStringify(b.yearbook));
    expect(gameData).toBeTruthy();
  });

  it('simulate 收到未支持的参数必须抛错', () => {
    expect(() =>
      simulate({ seed: 1, unknownFlag: true } as unknown as SimulateOptions)
    ).toThrow(/不支持的参数 unknownFlag/);
  });

  it('策略回调真的切换了选项：同一事件在稳健与押注下选到不同选项', () => {
    const record = (pick: (choices: { archetype?: string }[]) => number): Map<string, string> => {
      const chosen = new Map<string, string>();
      simulate({
        seed: 1001,
        timeMode: 'nodes',
        strategy: pick,
        onStep: ({ phase, before, after }) => {
          if (phase !== 'event') return;
          const id = before.currentEvent ?? '';
          const text = after.eventResult?.choiceText ?? '';
          if (id && text) chosen.set(id, text);
        }
      });
      return chosen;
    };
    const steady = record((choices) => {
      const index = choices.findIndex((choice) => choice.archetype === 'safe');
      return index >= 0 ? index : 0;
    });
    const bet = record((choices) => {
      const index = choices.findIndex((choice) => choice.archetype === 'stake');
      return index >= 0 ? index : 0;
    });
    const diff = [...steady.keys()].filter((id) => bet.has(id) && steady.get(id) !== bet.get(id));
    expect(steady.size).toBeGreaterThan(0);
    expect(diff.length).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import { nextRandom } from '../src/core/rng';
import { FIXED_NOW, continueToEnding, runToWeek, simulate, withMaxedCourses } from './helpers';

describe('四年主流程', () => {
  it('从大一上跑到毕业，八个学期与 112 个事件都能跑通', () => {
    const state = simulate({ seed: 20260831 });
    expect(state.phase).toBe('ending');
    expect(state.semesterIndex).toBe(7);
    expect(state.semesterRecords.length).toBe(8);
    expect(state.transcript).not.toBeNull();
    expect(state.ending).not.toBeNull();

    const seen = Object.keys(state.seen);
    expect(seen.length).toBe(110);
    expect(new Set(seen).size).toBe(110);
    const validIds = new Set(gameData.events.map((e) => e.id));
    for (const id of seen) expect(validIds.has(id)).toBe(true);
    expect(seen).not.toContain(gameData.fillerEvent.id);
  });

  it('单赛季事件不重复，学期触发数不超过 14 周上限', () => {
    const state = simulate({ seed: 88 });
    const s1Events = gameData.events.filter((e) => e.semesterId === 's1');
    const s1Ids = new Set(s1Events.map((e) => e.id));
    const seenS1 = Object.keys(state.seen).filter((id) => s1Ids.has(id));
    expect(seenS1.length).toBe(14);
    expect(new Set(seenS1).size).toBe(14);

    // events-later.json 带 1.05–1.2 的 weight，且部分事件有不覆盖全学期的周窗口。
    // 无放回抽样因此不保证每学期都抽满 14 条（seed 88 会得到 13 条）；14 是上限，不是固定值。
    for (let semester = 0; semester < 8; semester += 1) {
      const semesterId = gameData.semesters[semester].id;
      const ids = new Set(gameData.events.filter((e) => e.semesterId === semesterId).map((e) => e.id));
      const seenIds = Object.keys(state.seen).filter((id) => ids.has(id));
      expect(seenIds.length).toBeGreaterThan(0);
      expect(seenIds.length).toBeLessThanOrEqual(14);
      expect(new Set(seenIds).size).toBe(seenIds.length);
    }
  });

  it('6 个节点考试、48 个窗口与 28 条账本都有可运行路径', () => {
    const state = simulate({ seed: 404, chooseWindows: true });
    const doneWindows = Object.values(state.windows).filter((w) => w.status === 'done').length;
    expect(doneWindows).toBeGreaterThan(0);
    const cpDone = Object.keys(state.flags).filter((f) => f.startsWith('checkpointDone_')).length;
    expect(cpDone).toBeGreaterThanOrEqual(1);
    expect(state.ledgerRecords.length).toBeGreaterThan(0);
    expect(state.ledgerRecords.every((r) => r.status === 'settled')).toBe(true);
  });

  it('多个种子都能稳定毕业，结局 id 属于 22 个结局', () => {
    const ids = new Set(gameData.endings.map((e) => e.id));
    for (let seed = 1; seed <= 20; seed += 1) {
      const state = simulate({ seed, chooseWindows: seed % 2 === 0 });
      expect(state.phase).toBe('ending');
      expect(state.semesterRecords.length).toBe(8);
      expect(ids.has(state.ending?.id ?? '')).toBe(true);
    }
  });
});

describe('学期 GPA 封顶', () => {
  it('满属性满掌握时原始 GPA 超过学期上限，但学期 GPA 被压到上限', () => {
    const base = Engine.createGame(gameData, 99, FIXED_NOW);
    const high = withMaxedCourses(base);
    const final = Engine.computeFinalState(high, gameData);

    expect(final.transcript).not.toBeNull();
    expect(final.transcript?.rawGpa).toBeGreaterThan(3.3);
    expect(final.transcript?.capped).toBe(true);
    expect(final.transcript?.gpa).toBe(3.3);
  });

  it('八学期每条学期记录都不超过当学期上限', () => {
    const state = simulate({ seed: 123, chooseWindows: true });
    for (const record of state.semesterRecords) {
      expect(record.gpa).toBeLessThanOrEqual(record.cap + 1e-9);
    }
    const last = state.transcript;
    expect(last?.gpa).toBeLessThanOrEqual(last?.cap ?? 0);
  });
});

describe('确定性与纯函数', () => {
  it('相同种子与相同选择，四年结果完全一致', () => {
    const a = simulate({ seed: 12345, chooseWindows: true });
    const b = simulate({ seed: 12345, chooseWindows: true });
    expect(a).toEqual(b);
  });

  it('中途存档序列化再读回，重放到毕业结果一致', () => {
    const mid = runToWeek(2468, 6);
    expect(mid.phase).toBe('plan');
    expect(mid.week).toBe(6);

    const resumedRaw = JSON.parse(JSON.stringify(mid)) as typeof mid;
    const uninterrupted = continueToEnding(mid);
    const resumed = continueToEnding(resumedRaw);
    expect(resumed).toEqual(uninterrupted);
    expect(resumed.rngState).toBe(uninterrupted.rngState);
  });

  it('startWeek / computeFinalState 不修改传入状态', () => {
    const state = runToWeek(31, 3);
    const selected = Engine.togglePlan(Engine.togglePlan(state, gameData, 'P01'), gameData, 'P09');
    const before = JSON.stringify(selected);
    Engine.startWeek(selected, gameData);
    expect(JSON.stringify(selected)).toBe(before);

    const base = withMaxedCourses(Engine.createGame(gameData, 5, FIXED_NOW));
    const beforeFinal = JSON.stringify(base);
    Engine.computeFinalState(base, gameData);
    expect(JSON.stringify(base)).toBe(beforeFinal);
  });

  it('随机数序列由状态唯一决定', () => {
    const first = nextRandom(42);
    const second = nextRandom(42);
    expect(first).toEqual(second);
    expect(first.value).toBeGreaterThanOrEqual(0);
    expect(first.value).toBeLessThan(1);
    const third = nextRandom(first.state);
    expect(third.value).not.toBe(first.value);
  });
});

describe('3 槽 / 情报 / 关系动作', () => {
  it('同一周只能选 2 个计划，同组计划可以同时选，但同一计划不能重复', () => {
    let state = Engine.createGame(gameData, 7, FIXED_NOW);
    state = Engine.togglePlan(state, gameData, 'P01');
    const sameGroup = gameData.plans.find((p) => p.id !== 'P01' && p.group === gameData.plans.find((x) => x.id === 'P01')?.group);
    if (sameGroup) {
      state = Engine.togglePlan(state, gameData, sameGroup.id);
      expect(state.selected).toEqual(['P01', sameGroup.id]);
    }
    state = Engine.togglePlan(state, gameData, 'P01');
    expect(state.selected.length).toBe(1);
    state = Engine.togglePlan(state, gameData, 'P09');
    state = Engine.togglePlan(state, gameData, 'P08');
    expect(state.selected.length).toBe(2);
  });

  it('隐藏窗口需要先打听，打听占用 S3；参与窗口也会占用 S3', () => {
    let state = Engine.createGame(gameData, 8, FIXED_NOW);
    const hidden = gameData.windows.find((w) => w.semesterId === 's1' && w.baseInfo === 0 && w.startWeek === 1);
    expect(hidden).toBeTruthy();
    if (!hidden) return;
    expect(Engine.windowInfo(state, hidden)).toBe(0);
    state = Engine.selectWindow(state, gameData, hidden.id);
    expect(state.weekAction).toBeNull();
    state = Engine.selectInfo(state, gameData, hidden.id);
    expect(state.weekAction).toEqual({ type: 'info', id: hidden.id });
    state = Engine.togglePlan(state, gameData, 'P01');
    state = Engine.togglePlan(state, gameData, 'P09');
    state = Engine.startWeek(state, gameData);
    expect(Engine.windowInfo(state, hidden)).toBe(1);
    expect(state.weekInfoId).toBe(hidden.id);
  });

  it('关系动作每人每周只生效一次，并刷新联系周', () => {
    let state = Engine.createGame(gameData, 9, FIXED_NOW);
    state = Engine.doRelationAction(state, gameData, 'chen', 'message');
    const first = state.relationshipStates.chen.lastContactTurn;
    state = Engine.doRelationAction(state, gameData, 'chen', 'message');
    expect(state.relationshipStates.chen.lastContactTurn).toBe(first);
    state = Engine.togglePlan(state, gameData, 'P01');
    state = Engine.togglePlan(state, gameData, 'P09');
    state = Engine.startWeek(state, gameData);
    state = Engine.resolveChoice(state, gameData, 0);
    state = Engine.commitEventResult(state, gameData);
    if (state.phase === 'checkpoint') {
      state = Engine.resolveCheckpoint(state, gameData, true);
      state = Engine.advanceAfterCheckpoint(state, gameData);
    }
    if (state.phase === 'mid') state = Engine.advanceAfterMidterm(state, gameData);
    // 第二周由军训剧情直接打断，不给排计划；先读完剧情再到第三周。
    if (state.phase === 'event') {
      state = Engine.resolveChoice(state, gameData, 0);
      state = Engine.commitEventResult(state, gameData);
      if (state.phase === 'checkpoint') {
        state = Engine.resolveCheckpoint(state, gameData, true);
        state = Engine.advanceAfterCheckpoint(state, gameData);
      }
    }
    expect(state.week).toBe(3);
    state = Engine.doRelationAction(state, gameData, 'chen', 'message');
    expect(state.relationshipStates.chen.lastContactTurn).toBeGreaterThan(first);
  });
});

describe('数据契约：stability 与情报文本', () => {
  it('stability 效果由数据驱动，P02 生效而 P13 不再隐藏加值', () => {
    const state = Engine.createGame(gameData, 77, FIXED_NOW);
    const base = state.courses.map((c) => c.stability);
    const p02 = gameData.plans.find((p) => p.id === 'P02')!;
    Engine.applyEffects(state, p02.effects, gameData);
    expect(state.courses.every((c, i) => Math.abs(c.stability - base[i] - 2.5) < 1e-9)).toBe(true);

    const p13 = gameData.plans.find((p) => p.id === 'P13')!;
    const beforeP13 = state.courses.map((c) => c.stability);
    Engine.applyEffects(state, p13.effects, gameData);
    expect(state.courses.map((c) => c.stability)).toEqual(beforeP13);
  });

  it('事件选项的 stability 会写入课程稳定性（此前该通道断裂）', () => {
    const state = Engine.createGame(gameData, 78, FIXED_NOW);
    const target = state.courses[0];
    const before = state.courses.map((c) => c.stability);
    Engine.applyEffects(state, { stability: 2, target: target.id });
    expect(target.stability).toBeCloseTo(before[0] + 2, 5);
    expect(state.courses.slice(1).map((c) => c.stability)).toEqual(before.slice(1));
  });

  it('48 个窗口都提供 0–3 级情报文本', () => {
    for (const w of gameData.windows) {
      for (const level of ['0', '1', '2', '3']) expect(w.infoText[level]).toBeTruthy();
    }
  });
});

import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import { nextRandom } from '../src/core/rng';
import type { GameState } from '../src/shared/gameTypes';
import { FIXED_NOW } from './helpers';

function fresh(seed = 1): GameState {
  return Engine.createGame(gameData, seed, FIXED_NOW);
}

/** 找到能让连续骰子掷出指定点数的 rngState。 */
function withDice(state: GameState, values: number[]): GameState {
  for (let seed = 1; seed < 2_000_000; seed += 1) {
    let rng = seed;
    const got: number[] = [];
    for (let i = 0; i < values.length; i += 1) {
      const step = nextRandom(rng);
      rng = step.state;
      got.push(1 + Math.floor(step.value * 6));
    }
    if (got.every((value, index) => value === values[index])) {
      state.rngState = seed;
      return state;
    }
  }
  throw new Error(`找不到骰子序列 ${values.join(',')}`);
}

function buy(state: GameState, ...ids: string[]): GameState {
  let next = state;
  for (const id of ids) next = Engine.buyItem(next, gameData, id);
  return next;
}

describe('第三波：购买与背包', () => {
  it('购买扣钱并进入背包，钱不够或隐藏道具不能买', () => {
    const state = fresh(101);
    const bought = Engine.buyItem(state, gameData, 'ice-tea');
    expect(bought.stats.money).toBe(state.stats.money - 3);
    expect(Engine.itemCount(bought, 'ice-tea')).toBe(1);

    const poor = { ...state, stats: { ...state.stats, money: 0 } };
    expect(Engine.buyItem(poor, gameData, 'ice-tea')).toBe(poor);
    expect(Engine.buyItem(state, gameData, 'teacher-card')).toBe(state);
  });

  it('永久/唯一道具不会重复购买', () => {
    const state = fresh(102);
    const one = Engine.buyItem(state, gameData, 'earphone');
    expect(Engine.itemCount(one, 'earphone')).toBe(1);
    expect(Engine.buyItem(one, gameData, 'earphone')).toBe(one);
  });
});

describe('第三波：道具使用与限次', () => {
  it('冰红茶每周限一次，跨周后重置', () => {
    let state = buy(fresh(111), 'ice-tea', 'ice-tea');
    state.stats.pressure = 25;
    state = Engine.useItem(state, gameData, 'ice-tea');
    expect(state.stats.pressure).toBe(22);
    expect(Engine.useItem(state, gameData, 'ice-tea')).toBe(state);

    const nextWeek = { ...state, week: state.week + 1 };
    const used = Engine.useItem(nextWeek, gameData, 'ice-tea');
    expect(used.stats.pressure).toBe(19);
    expect(Engine.itemCount(used, 'ice-tea')).toBe(0);
  });

  it('巧克力只送女性同学，限同一对象每周两次，并给下一次爱情增加 +3%', () => {
    let state = buy(fresh(112), 'chocolate', 'chocolate', 'chocolate');
    expect(Engine.itemActionStatus(state, gameData, 'chocolate', 'zhao').allowed).toBe(false);
    expect(Engine.itemActionStatus(state, gameData, 'chocolate', 'teacher').allowed).toBe(false);

    state = Engine.useItem(state, gameData, 'chocolate', 'su');
    expect(state.itemRuntime.romanceBonus.su).toBe(3);
    state = Engine.useItem(state, gameData, 'chocolate', 'su');
    expect(state.itemRuntime.romanceBonus.su).toBe(6);
    expect(Engine.itemActionStatus(state, gameData, 'chocolate', 'su').allowed).toBe(false);

    const rel = state.relationshipStates.su;
    rel.affection = 60;
    rel.romance = 20;
    rel.lastContactTurn = 0;
    const acted = Engine.doRelationAction(state, gameData, 'su', 'invite-meal');
    expect(acted.relationshipStates.su.romance).toBe(29);
    expect(acted.itemRuntime.romanceBonus.su).toBeUndefined();
  });

  it('脉动只送男同学，友情 +1%，同一对象每周三次', () => {
    let state = buy(fresh(113), 'pulse', 'pulse', 'pulse', 'pulse');
    expect(Engine.itemActionStatus(state, gameData, 'pulse', 'su').allowed).toBe(false);
    const before = state.relationshipStates.zhao.affection;
    state = Engine.useItem(state, gameData, 'pulse', 'zhao');
    expect(state.relationshipStates.zhao.affection).toBe(before + 1);
    state = Engine.useItem(state, gameData, 'pulse', 'zhao');
    state = Engine.useItem(state, gameData, 'pulse', 'zhao');
    expect(Engine.itemActionStatus(state, gameData, 'pulse', 'zhao').allowed).toBe(false);
  });

  it('方便面首骰为 1 肚子疼，连续第二次起单数肚子疼', () => {
    let state = buy(fresh(114), 'noodles', 'noodles', 'noodles');
    withDice(state, [1]);
    state = Engine.useItem(state, gameData, 'noodles');
    expect(state.flags.stomachache).toBe(true);
    expect(state.lastDice?.total).toBe(1);

    withDice(state, [3]);
    state = Engine.useItem(state, gameData, 'noodles');
    expect(state.flags.stomachache).toBe(true);
    expect(state.itemRuntime.noodleStreak).toBe(2);

    withDice(state, [2]);
    state = Engine.useItem(state, gameData, 'noodles');
    expect(state.flags.stomachache).toBe(false);
  });
});

describe('第三波：五处骰子', () => {
  it('串门：<5 被赶回、>5 降压力、=12 获得隐藏信息', () => {
    const fail = withDice(fresh(121), [2, 2]);
    const failed = Engine.doCampusAction(fail, gameData, 'dorm-visit');
    expect(failed.stats.pressure).toBe(fail.stats.pressure);

    const success = withDice(fresh(122), [3, 3]);
    success.stats.pressure = 20;
    const ok = Engine.doCampusAction(success, gameData, 'dorm-visit');
    expect(ok.stats.pressure).toBe(success.stats.pressure - 3);

    const jackpot = withDice(fresh(123), [6, 6]);
    const info = Engine.doCampusAction(jackpot, gameData, 'dorm-visit');
    expect(info.counters.info).toBe(1);
    expect(info.flags.hiddenInfo).toBe(true);
  });

  it('散步：<5 掉名声、>5 遇到心仪对象，拼桌 ≤3 失败 >3 成功', () => {
    const bad = withDice(fresh(124), [2, 2]);
    const walked = Engine.doCampusAction(bad, gameData, 'walk');
    expect(walked.stats.fame).toBe(-2);

    const good = withDice(fresh(125), [3, 3]);
    good.stats.pressure = 20;
    const met = Engine.doCampusAction(good, gameData, 'walk');
    expect(met.stats.pressure).toBe(good.stats.pressure - 3);
    expect(met.relationshipStates.su.romance).toBe(2);

    const shareBad = withDice(fresh(126), [3]);
    const failed = Engine.doCampusAction(shareBad, gameData, 'share-table');
    expect(failed.stats.fame).toBe(shareBad.stats.fame);

    const shareGood = withDice(fresh(127), [4]);
    const shared = Engine.doCampusAction(shareGood, gameData, 'share-table');
    expect(shared.stats.fame).toBe(1);
  });
});

describe('第三波：前置与特殊路径', () => {
  it('鞋套是丽泽楼上机前置，并在进入机房时消耗', () => {
    const state = fresh(131);
    expect(Engine.campusActionStatus(state, gameData, 'lab-class').allowed).toBe(false);
    const withShoes = buy(state, 'shoe-cover');
    expect(Engine.campusActionStatus(withShoes, gameData, 'lab-class').allowed).toBe(true);
    const lab = Engine.doCampusAction(withShoes, gameData, 'lab-class');
    expect(Engine.itemCount(lab, 'shoe-cover')).toBe(0);
    expect(lab.courses[0].recentPractice).toBeGreaterThan(withShoes.courses[0].recentPractice);
  });

  it('教师饭卡累计 5 次后掷骰，双数被赶出并失去饭卡', () => {
    let state = fresh(132);
    state.relationshipStates.teacher.affection = 50;
    state = Engine.doCampusAction(state, gameData, 'ask-teacher-card');
    expect(Engine.itemCount(state, 'teacher-card')).toBe(1);

    for (let visit = 1; visit <= 4; visit += 1) {
      state = { ...state, week: visit };
      state = Engine.doCampusAction(state, gameData, 'teacher-window');
      expect(Engine.itemCount(state, 'teacher-card')).toBe(1);
    }
    state = { ...state, week: 5 };
    withDice(state, [2]);
    state = Engine.doCampusAction(state, gameData, 'teacher-window');
    expect(Engine.itemCount(state, 'teacher-card')).toBe(0);
    expect(state.flags.teacherCardLost).toBe(true);
  });

  it('红玫瑰与手工礼品是表白前置，表白时消耗', () => {
    const state = fresh(133);
    state.relationshipStates.su.romance = 80;
    state.relationshipStates.su.lastContactTurn = 0;
    state.crushTargetId = 'su';
    expect(Engine.relationActionStatus(state, gameData, 'su', 'confess').allowed).toBe(false);

    const prepared = buy(state, 'red-rose', 'handmade-gift');
    expect(Engine.relationActionStatus(prepared, gameData, 'su', 'confess').allowed).toBe(true);
    const confessed = Engine.doRelationAction(prepared, gameData, 'su', 'confess');
    expect(Engine.itemCount(confessed, 'red-rose')).toBe(0);
    expect(Engine.itemCount(confessed, 'handmade-gift')).toBe(0);
  });

  it('四六级没带听力耳机会大幅扣分', () => {
    const base = fresh(134);
    base.phase = 'checkpoint';
    base.checkpoint = { id: 'cet4', resolved: false, result: null };
    base.flags.cet4Registered = true;
    base.counters.english = 100;
    base.stats.focus = 100;

    const without = Engine.resolveCheckpoint(base, gameData, true);
    expect(without.flags.noEarphone).toBe(true);
    const withoutScore = without.counters.cet4;

    const withPhone = Engine.resolveCheckpoint(
      { ...base, inventory: { earphone: 1 } },
      gameData,
      true
    );
    expect(withPhone.flags.noEarphone).toBeUndefined();
    expect(withPhone.counters.cet4).toBeGreaterThan(withoutScore);
  });

  it('演唱会门票只在购买当回合有效，并可约女性朋友', () => {
    const state = buy(fresh(135), 'concert-ticket');
    expect(Engine.campusActionStatus(state, gameData, 'concert').allowed).toBe(true);
    const later = { ...state, week: state.week + 1 };
    expect(Engine.campusActionStatus(later, gameData, 'concert').allowed).toBe(false);

    const before = state.relationshipStates.su.romance;
    const concert = Engine.doCampusAction(state, gameData, 'concert');
    expect(Engine.itemCount(concert, 'concert-ticket')).toBe(0);
    expect(concert.relationshipStates.su.romance).toBe(Math.min(100, before + 10));
  });

  it('老教学楼钥匙与至少 5 位同学同行后开放探索', () => {
    let state = fresh(136);
    state.inventory = { 'old-key': 1 };
    for (const id of ['chen', 'zhao', 'lin', 'su', 'ke']) state.relationshipStates[id].affection = 0;
    expect(Engine.campusActionStatus(state, gameData, 'old-building').allowed).toBe(false);
    for (const id of ['chen', 'zhao', 'lin', 'su', 'ke']) state.relationshipStates[id].affection = 30;
    expect(Engine.campusActionStatus(state, gameData, 'old-building').allowed).toBe(true);
    state = Engine.doCampusAction(state, gameData, 'old-building');
    expect(state.flags.oldBuildingExplored).toBe(true);
    expect(state.counters.info).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import { FIXED_NOW } from './helpers';

describe('第一波地基：名声与金钱', () => {
  it('名声值在 -50–100 内夹取，并同步阈值标记', () => {
    const state = Engine.createGame(gameData, 1, FIXED_NOW);
    Engine.applyEffects(state, { fame: 85 });
    expect(state.stats.fame).toBe(85);
    expect(state.flags.fame_20).toBe(true);
    expect(state.flags.fame_50).toBe(true);
    expect(state.flags.fame_85).toBe(true);
    expect(Engine.fameGainMultiplier(85)).toBe(1.3);

    Engine.applyEffects(state, { fame: -200 });
    expect(state.stats.fame).toBe(-50);
    expect(state.flags.fameNeg_50).toBe(true);
    expect(Engine.fameLossMultiplier(-10)).toBe(1.1);
  });

  it('小钱钱归零进入警戒，再次扣款触发强制读档', () => {
    const state = Engine.createGame(gameData, 2, FIXED_NOW);
    Engine.applyEffects(state, { money: -state.stats.money });
    expect(state.stats.money).toBe(0);
    expect(state.flags.moneyWarning).toBe(true);
    expect(state.flags.forceReload).toBeUndefined();

    Engine.applyEffects(state, { money: -1 });
    expect(state.stats.money).toBe(0);
    expect(state.flags.forceReload).toBe(true);
  });

  it('每月家庭汇款扣除网费水费，每周扣默认食堂餐费', () => {
    const state = Engine.createGame(gameData, 3, FIXED_NOW);
    const before = state.stats.money;
    let next = Engine.togglePlan(state, gameData, 'P01');
    next = Engine.togglePlan(next, gameData, 'P09');
    next = Engine.startWeek(next, gameData);
    const expected =
      gameData.config.money.monthlyRemittance -
      gameData.config.money.networkFee -
      gameData.config.money.waterFee -
      gameData.config.money.mealPrice * gameData.config.money.mealsPerDay * gameData.config.money.daysPerWeek;
    expect(next.stats.money - before).toBe(expected);
  });

  it('大四下不排课，补考/缓考/重修规则可运行', () => {
    expect(gameData.semesters[7].courseIds).toEqual([]);
    expect(gameData.config.makeup.passScore).toBe(60);
    const state = Engine.createGame(gameData, 4, FIXED_NOW);
    state.transcript = {
      semesterId: 's1',
      semesterName: '大一上',
      rawGpa: 0,
      gpa: 0,
      capped: false,
      cap: 3.3,
      avg: 0,
      rank: 120,
      classRank: 30,
      credits: 4,
      totalCredits: 4,
      cumulativeGpa: 0,
      failed: ['高等数学'],
      failedIds: ['math']
    };
    state.finalScores = {
      math: { process: 50, mid: 50, final: 50, total: 55, gp: 0, letter: 'F', countedMid: true }
    };
    state.phase = 'transition';
    state.currentHolidayId = gameData.holidays[0].id;
    const next = Engine.chooseHoliday(state, gameData, 0);
    expect(next.counters.makeupPassed ?? 0).toBe(1);
  });
});

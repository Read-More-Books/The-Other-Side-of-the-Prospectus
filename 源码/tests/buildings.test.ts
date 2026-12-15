import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import type { GameState } from '../src/shared/gameTypes';
import { FIXED_NOW } from './helpers';

function fresh(seed = 1): GameState {
  return Engine.createGame(gameData, seed, FIXED_NOW);
}

function pick(state: GameState, planA: string, planB: string): GameState {
  let next = Engine.togglePlan(state, gameData, planA);
  next = Engine.togglePlan(next, gameData, planB);
  return next;
}

function withItem(state: GameState, id: string, count = 1): GameState {
  return { ...state, inventory: { ...state.inventory, [id]: count } };
}

describe('第四波：13 个建筑与地点层', () => {
  it('13 个建筑全部存在，且上课计划已加入周计划池', () => {
    expect(Engine.BUILDINGS).toHaveLength(13);
    expect(Engine.BUILDINGS.map((b) => b.name)).toEqual(
      expect.arrayContaining([
        'C区18号公寓',
        'C区26号公寓',
        '凌志楼',
        '汇文楼',
        '丽泽楼',
        '大学生活动中心',
        '食堂',
        '图书馆',
        '医务室',
        '超市',
        '老教学楼',
        '体育馆',
        '体育场'
      ])
    );
    expect(gameData.plans.some((p) => p.id === 'P19')).toBe(true);
  });

  it('图书馆自习效率高于默认，并且在周结算后写入本周地点', () => {
    const base = Engine.startWeek(pick(fresh(201), 'P01', 'P09'), gameData);
    const planned = pick(fresh(201), 'P01', 'P09');
    const assigned = Engine.assignPlanLocation(planned, gameData, 0, 'library', 'study-library');
    expect(assigned).not.toBe(planned);
    const state = Engine.startWeek(assigned, gameData);
    expect(state.weekStudy).toBeGreaterThan(base.weekStudy);
    expect(state.planLocations[0]?.buildingId).toBe('library');
  });

  it('地点只承接匹配的计划；没有目标对象时运动不能安排', () => {
    const state = pick(fresh(202), 'P01', 'P10');
    expect(Engine.planLocationStatus(state, gameData, 1, 'library', 'study-library').allowed).toBe(false);
    expect(Engine.planLocationStatus(state, gameData, 1, 'gym', 'sport-gym').allowed).toBe(false);
    expect(Engine.planLocationStatus(state, gameData, 1, 'gym', 'sport-gym', 0, 'zhao').allowed).toBe(true);
  });

  it('丽泽楼上机需要并消耗鞋套', () => {
    const state = pick(fresh(203), 'P19', 'P09');
    expect(Engine.planLocationStatus(state, gameData, 0, 'lize', 'class-lize').allowed).toBe(false);
    const withShoe = withItem(state, 'shoe-cover', 1);
    expect(Engine.planLocationStatus(withShoe, gameData, 0, 'lize', 'class-lize').allowed).toBe(true);
    const assigned = Engine.assignPlanLocation(withShoe, gameData, 0, 'lize', 'class-lize');
    const next = Engine.startWeek(assigned, gameData);
    expect(Engine.itemCount(next, 'shoe-cover')).toBe(0);
  });

  it('体育场浇冰后不能安排运动，体育馆不受影响', () => {
    const fall = pick({ ...fresh(204), week: 9 }, 'P01', 'P10');
    expect(Engine.planLocationStatus(fall, gameData, 1, 'stadium', 'sport-stadium', 0, 'zhao').allowed).toBe(
      false
    );
    expect(Engine.planLocationStatus(fall, gameData, 1, 'gym', 'sport-gym', 0, 'zhao').allowed).toBe(true);
  });

  it('心理干预与义务劳动按压力/名声门槛开放', () => {
    const state = fresh(205);
    expect(
      Engine.buildingActionStatus({ ...state, stats: { ...state.stats, pressure: 69 } }, gameData, 'lize', 'psych')
        .allowed
    ).toBe(false);
    expect(
      Engine.buildingActionStatus({ ...state, stats: { ...state.stats, pressure: 70 } }, gameData, 'lize', 'psych')
        .allowed
    ).toBe(true);

    expect(
      Engine.buildingActionStatus({ ...state, stats: { ...state.stats, fame: -49 } }, gameData, 'activity', 'labor')
        .allowed
    ).toBe(false);
    expect(
      Engine.buildingActionStatus({ ...state, stats: { ...state.stats, fame: -50 } }, gameData, 'activity', 'labor')
        .allowed
    ).toBe(true);
  });

  it('老教学楼需要钥匙与 5 位同学', () => {
    const noKey = fresh(206);
    expect(Engine.buildingActionStatus(noKey, gameData, 'oldbuilding', 'old-building').allowed).toBe(false);
    const keyed = withItem(noKey, 'old-key', 1);
    for (const id of ['chen', 'zhao', 'lin', 'su', 'zhou']) {
      if (keyed.relationshipStates[id]) keyed.relationshipStates[id].affection = 40;
    }
    expect(Engine.buildingActionStatus(keyed, gameData, 'oldbuilding', 'old-building').allowed).toBe(true);
  });

  it('食堂选择会改变本周餐费，咖啡提高本周学习效率', () => {
    const a = Engine.startWeek(pick(fresh(207), 'P01', 'P09'), gameData);
    const cState = pick(fresh(207), 'P01', 'P09');
    const cMeal = Engine.doBuildingAction(cState, gameData, 'canteen', 'meal-c');
    expect(cMeal.mealPlan).toBe('C');
    const c = Engine.startWeek(cMeal, gameData);
    expect(c.stats.money).toBeLessThan(a.stats.money);
    expect(c.mealPlan).toBe('A');

    const coffeeState = pick(fresh(207), 'P01', 'P09');
    const coffee = Engine.doBuildingAction(coffeeState, gameData, 'library', 'coffee');
    const withCoffee = Engine.startWeek(coffee, gameData);
    expect(withCoffee.weekStudy).toBeGreaterThan(a.weekStudy);
  });

  it('购物后取快递可用，取完后关闭', () => {
    let state = Engine.buyItem(fresh(208), gameData, 'ice-tea');
    expect(Engine.buildingActionStatus(state, gameData, 'huiwen', 'pickup').allowed).toBe(true);
    state = Engine.doBuildingAction(state, gameData, 'huiwen', 'pickup');
    expect(state.flags.packagePending).toBe(false);
    expect(Engine.buildingActionStatus(state, gameData, 'huiwen', 'pickup').allowed).toBe(false);
  });

  it('未实现的建筑行动会给出明确原因，而不是静默失败', () => {
    const status = Engine.buildingActionStatus(fresh(209), gameData, 'activity', 'volunteer-activity');
    expect(status.allowed).toBe(false);
    expect(status.reason).toContain('社团周');
  });
});

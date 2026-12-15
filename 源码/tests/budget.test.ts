import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import { pendingNodeIds, unpatchedEventCount, validateBudget } from '../scripts/validate-data';

const eventSlots = gameData.semesters.reduce(
  (sum, semester) => sum + (semester.nodePlan ? semester.nodePlan.count * semester.nodePlan.eventSlotsPerNode : 0),
  0
);
const planSlots = gameData.semesters.reduce(
  (sum, semester) => sum + (semester.nodePlan ? semester.nodePlan.planNodes * semester.nodePlan.planSlotsPerNode : 0),
  0
);
const planNodes = gameData.semesters.reduce(
  (sum, semester) => sum + (semester.nodePlan ? semester.nodePlan.planNodes : 0),
  0
);

describe('第 1 条 配额与预算', () => {
  it('三条预算断言：nodes 38 / eventSlots 97 / planSlots 70', () => {
    expect(gameData.nodes).toHaveLength(38);
    expect(eventSlots).toBe(97);
    expect(planSlots).toBe(70);
    expect(planNodes).toBe(35);
  });

  it('S8 三个固定节点不设计划槽', () => {
    const s8 = gameData.semesters.find((semester) => semester.id === 's8');
    expect(s8?.nodePlan?.planSlotsPerNode).toBe(0);
    const s8Nodes = gameData.nodes.filter((node) => node.semester === 's8');
    expect(s8Nodes).toHaveLength(3);
    expect(s8Nodes.every((node) => node.planSlots === 0)).toBe(true);
  });

  it('每学期节点数与 nodePlan.count 一致', () => {
    for (const semester of gameData.semesters) {
      const list = gameData.nodes.filter((node) => node.semester === semester.id);
      expect(list).toHaveLength(semester.nodePlan?.count ?? 0);
    }
  });

  it('预算校验器不报 error', () => {
    expect(validateBudget(gameData.semesters, gameData.nodes)).toEqual([]);
  });

  it('待改造清单已清零：38 张卡全部 active', () => {
    expect(pendingNodeIds(gameData.nodes)).toHaveLength(0);
    expect(unpatchedEventCount(gameData.events)).toBe(0);
    expect(gameData.nodes.every((node) => node.status === 'active')).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { validateNodeData } from '../scripts/validate-data';
import { nodes } from '../src/data/nodes';
import { gameData } from '../src/data/index';
import type { NodeDef } from '../src/shared/gameTypes';

function cloneNodes(): NodeDef[] {
  return structuredClone(nodes);
}

describe('节点卡数据校验', () => {
  it('S1 六张节点卡通过 E041/E042/E044/E045', () => {
    const issues = validateNodeData(nodes, gameData.semesters, gameData.events, gameData.endings);
    expect(issues).toEqual([]);
    const s1 = nodes.filter((n) => n.semester === 's1');
    expect(s1.map((n) => n.elapsedWeeks)).toEqual([0, 1, 2, 3, 4, 4]);
    expect(s1.reduce((sum, n) => sum + n.elapsedWeeks, 0)).toBe(14);
    expect(nodes).toHaveLength(38);
  });

  it('E041：缺 x_window 时报出具体节点 ID 与期望值', () => {
    const bad = cloneNodes();
    bad[2].x_window = '';
    const issues = validateNodeData(bad, gameData.semesters, gameData.events);
    const hit = issues.find((i) => i.path === 'nodes.evt.node.s1_03.x_window');
    expect(hit).toBeTruthy();
    expect(hit?.message).toContain('E041');
    expect(hit?.message).toContain('evt.node.s1_03');
    expect(hit?.message).toContain('期望 1 个');
  });

  it('E045：ΣelapsedWeeks 不等于 14 时报出学期与期望值', () => {
    const bad = cloneNodes();
    bad[5].elapsedWeeks = 3;
    const issues = validateNodeData(bad, gameData.semesters, gameData.events);
    const hit = issues.find((i) => i.path === 'nodes.s1.elapsedWeeks');
    expect(hit).toBeTruthy();
    expect(hit?.message).toContain('E045');
    expect(hit?.message).toContain('应为 14');
    expect(hit?.message).toContain('实际 13');
    expect(hit?.message).toContain('evt.node.s1_06:3');
  });

  it('E044：事件位不足配额时报出节点 ID 与下限', () => {
    const bad = cloneNodes();
    bad[0].events = { node: null, relation: null, encounter: null };
    const issues = validateNodeData(bad, gameData.semesters, gameData.events);
    const hit = issues.find((i) => i.path === 'nodes.evt.node.s1_01.events');
    expect(hit).toBeTruthy();
    expect(hit?.message).toContain('E044');
    expect(hit?.message).toContain('evt.node.s1_01');
    expect(hit?.message).toContain('配额下限 3');
  });

  it('E042：x_nodeName 超 10 字时报错', () => {
    const bad = cloneNodes();
    bad[1].x_nodeName = '军训最后一天的那个下午';
    const issues = validateNodeData(bad, gameData.semesters, gameData.events);
    const hit = issues.find((i) => i.path === 'nodes.evt.node.s1_02.x_nodeName');
    expect(hit?.message).toContain('E042');
    expect(hit?.message).toContain('超过 10 字');
  });
});

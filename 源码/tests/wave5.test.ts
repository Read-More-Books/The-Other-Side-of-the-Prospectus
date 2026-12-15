import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import type { GameState } from '../src/shared/gameTypes';

const NOW = 1_760_000_000_000;

function fresh(seed = 11): GameState {
  return Engine.createGame(gameData, seed, NOW);
}

function at(semesterIndex: number, week: number): GameState {
  const state = fresh();
  state.semesterIndex = semesterIndex;
  state.week = week;
  state.phase = 'plan';
  return state;
}

describe('第五波：选课', () => {
  it('大一下进入选课阶段，选项决定本学期课程', () => {
    const state = at(1, 1);
    state.phase = 'courseSelect';
    state.courses = [];
    const next = Engine.selectCourses(state, gameData, 'data');
    expect(next.phase).toBe('plan');
    expect(next.courseSelections.s2).toBe('data');
    expect(next.courses.map((c) => c.id)).toContain('elective-data');
    expect(next.courses.map((c) => c.id)).not.toContain('elective-ai');
  });

  it('不同选课选项会得到不同的选修课', () => {
    const a = Engine.selectCourses({ ...at(1, 1), phase: 'courseSelect', courses: [] }, gameData, 'ai');
    expect(a.courses.map((c) => c.id)).toContain('elective-ai');
    expect(a.courses.map((c) => c.id)).not.toContain('elective-data');
  });

  it('大一上不需要选课，开始时直接是计划阶段', () => {
    expect(fresh().phase).toBe('plan');
    expect(gameData.semesters[0].selection).toBeUndefined();
  });
});

describe('第五波：军训强制链', () => {
  it('第一周强制军训开营，第二周强制军训', () => {
    expect(Engine.pickEvent(at(0, 1), gameData).eventId).toBe('E02A');
    expect(Engine.pickEvent(at(0, 2), gameData).eventId).toBe('E02');
  });
});

describe('第五波：校历年度节点', () => {
  it('运动会当周结算并写入年度节点记录', () => {
    let state = at(0, 4);
    state = Engine.togglePlan(state, gameData, 'P01');
    state = Engine.togglePlan(state, gameData, 'P09');
    const beforeFame = state.stats.fame;
    const next = Engine.startWeek(state, gameData);
    expect(next.annualNodes['s1:sports-meet']).toBe(true);
    expect(next.log.some((line) => line.includes('运动会'))).toBe(true);
    expect(next.stats.fame).toBeGreaterThan(beforeFame);
  });

  it('未加入社团时大二下第 9 周触发美食周而不是社团周', () => {
    const nodes = Engine.dueAnnualNodes(at(3, 9), gameData).map((n) => n.id);
    expect(nodes).toContain('food-week');
    expect(nodes).not.toContain('club-week');
  });
});

describe('第五波：学期清单', () => {
  it('校园跑每周只能完成一次', () => {
    const state = at(0, 3);
    const once = Engine.doChecklistItem(state, gameData, 'campus-run');
    expect(once.checklist.campusRun).toBe(1);
    const twice = Engine.doChecklistItem(once, gameData, 'campus-run');
    expect(twice.checklist.campusRun).toBe(1);
  });

  it('校园跑跑满 7 次发放奖励', () => {
    const state = at(0, 5);
    state.checklist.campusRun = 6;
    const next = Engine.doChecklistItem(state, gameData, 'campus-run');
    expect(next.checklist.campusRun).toBe(7);
    expect(next.checklist.campusRunRewarded).toBe(true);
    expect(next.stats.fame).toBeGreaterThan(state.stats.fame);
    expect(next.stats.money).toBeGreaterThan(state.stats.money);
  });

  it('早自习军训结束后才开放', () => {
    expect(Engine.doChecklistItem(at(0, 2), gameData, 'morning-study').checklist.morningStudy).toBe(0);
    expect(Engine.doChecklistItem(at(0, 3), gameData, 'morning-study').checklist.morningStudy).toBe(1);
  });
});

describe('第五波：社团互斥与例会', () => {
  it('科协与学生会互斥，加入后可开例会', () => {
    let state = at(0, 3);
    state = Engine.doBuildingAction(state, gameData, 'lize', 'tech-club');
    expect(state.flags.techClub).toBe(true);
    expect(Engine.buildingActionStatus(state, gameData, 'lize', 'student-union').allowed).toBe(false);
    expect(Engine.buildingActionStatus(state, gameData, 'lize', 'meeting-tech').allowed).toBe(true);
    const afterMeeting = Engine.doBuildingAction(state, gameData, 'lize', 'meeting-tech');
    expect(afterMeeting.counters.techMeetings).toBe(1);
  });
});

describe('第五波：特殊行动开放条件', () => {
  it('体检只在体检周开放', () => {
    expect(Engine.buildingActionStatus(at(2, 4), gameData, 'clinic', 'physical-exam').allowed).toBe(false);
    expect(Engine.buildingActionStatus(at(2, 5), gameData, 'clinic', 'physical-exam').allowed).toBe(true);
  });

  it('公益活动只在社团周或美食周开放', () => {
    expect(Engine.buildingActionStatus(at(3, 8), gameData, 'activity', 'volunteer-activity').allowed).toBe(false);
    expect(Engine.buildingActionStatus(at(3, 9), gameData, 'activity', 'volunteer-activity').allowed).toBe(true);
  });

  it('大四上成绩确认按绩点与挂科记录给出保研资格', () => {
    const state = at(6, 1);
    state.cumulativeGpa = 3.6;
    state.counters.failedCount = 0;
    const next = Engine.doBuildingAction(state, gameData, 'lize', 'grade-confirm');
    expect(next.flags.gradeConfirmed).toBe(true);
    expect(next.flags.graduateRecommend).toBe(true);
  });
});

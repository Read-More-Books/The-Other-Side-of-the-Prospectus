import { describe, expect, it } from 'vitest';
import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import type { GameState } from '../src/shared/gameTypes';
import { FIXED_NOW } from './helpers';

function fresh(seed = 1): GameState {
  return Engine.createGame(gameData, seed, FIXED_NOW);
}

function setRel(state: GameState, id: string, affection: number, romance: number, trust = 60): void {
  const rel = state.relationshipStates[id];
  rel.affection = affection;
  rel.romance = romance;
  rel.trust = trust;
  rel.lastContactTurn = 0;
}

describe('第二波：友情 / 爱情阈值', () => {
  it('友情 20/30/50/80/100 逐档解锁具体动作', () => {
    const state = fresh(11);
    setRel(state, 'chen', 19, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'ask-study').allowed).toBe(false);
    setRel(state, 'chen', 20, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'ask-study').allowed).toBe(true);
    setRel(state, 'chen', 29, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'hang-out').allowed).toBe(false);
    setRel(state, 'chen', 30, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'hang-out').allowed).toBe(true);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'group-work').allowed).toBe(true);
    setRel(state, 'chen', 49, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'cover-answer').allowed).toBe(false);
    setRel(state, 'chen', 50, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'cover-answer').allowed).toBe(true);
    setRel(state, 'chen', 79, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'proxy-sign').allowed).toBe(false);
    setRel(state, 'chen', 80, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'proxy-sign').allowed).toBe(true);
    setRel(state, 'chen', 99, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'become-best').allowed).toBe(false);
    setRel(state, 'chen', 100, 0);
    expect(Engine.relationActionStatus(state, gameData, 'chen', 'become-best').allowed).toBe(true);
  });

  it('爱情 20/30/50/80/100 逐档解锁具体动作', () => {
    const state = fresh(12);
    setRel(state, 'su', 60, 19);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'invite-meal').allowed).toBe(false);
    setRel(state, 'su', 60, 20);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'invite-meal').allowed).toBe(true);
    setRel(state, 'su', 60, 29);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'shopping').allowed).toBe(false);
    setRel(state, 'su', 60, 30);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'shopping').allowed).toBe(true);
    setRel(state, 'su', 60, 49);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'gift').allowed).toBe(false);
    setRel(state, 'su', 60, 50);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'gift').allowed).toBe(true);
    setRel(state, 'su', 60, 79);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'date').allowed).toBe(false);
    setRel(state, 'su', 60, 80);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'date').allowed).toBe(true);
    expect(Engine.relationActionStatus(state, gameData, 'su', 'set-crush').allowed).toBe(true);
  });

  it('阈值动作有真实效果，且每人每周只生效一次', () => {
    const state = fresh(13);
    setRel(state, 'chen', 30, 0);
    const next = Engine.doRelationAction(state, gameData, 'chen', 'ask-study');
    expect(next.relationshipStates.chen.affection).toBe(31);
    expect(next.relationshipStates.chen.trust).toBe(61);
    expect(next.courses[0].recentPractice).toBeGreaterThan(state.courses[0].recentPractice);
    const repeated = Engine.doRelationAction(next, gameData, 'chen', 'ask-study');
    expect(repeated).toBe(next);
  });
});

describe('第二波：挚友与暗恋状态机', () => {
  it('挚友唯一，解除后名声下降、对方友情 -40%', () => {
    const state = fresh(21);
    setRel(state, 'chen', 100, 0);
    const best = Engine.doRelationAction(state, gameData, 'chen', 'become-best');
    expect(best.bestFriendId).toBe('chen');

    setRel(best, 'zhao', 100, 0);
    const blocked = Engine.relationActionStatus(best, gameData, 'zhao', 'become-best');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain('只能有一位挚友');
    expect(Engine.doRelationAction(best, gameData, 'zhao', 'become-best')).toBe(best);

    const dismissed = Engine.doRelationAction(best, gameData, 'chen', 'dismiss-best');
    expect(dismissed.bestFriendId).toBeNull();
    expect(dismissed.stats.fame).toBe(gameData.config.relationships.bestFriend.dismissFame);
    expect(dismissed.relationshipStates.chen.affection).toBeCloseTo(60, 5);
  });

  it('暗恋目标 80% 解锁；锁定后其他角色爱情值不再增长', () => {
    const state = fresh(22);
    setRel(state, 'su', 50, 80);
    setRel(state, 'ke', 50, 30);
    const locked = Engine.doRelationAction(state, gameData, 'su', 'set-crush');
    expect(locked.crushTargetId).toBe('su');

    const other = Engine.doRelationAction(locked, gameData, 'ke', 'invite-meal');
    expect(other.relationshipStates.ke.romance).toBe(30);
    expect(other.relationshipStates.su.romance).toBe(80);

    locked.relationshipStates.su.lastContactTurn = 0;
    const target = Engine.doRelationAction(locked, gameData, 'su', 'date');
    expect(target.relationshipStates.su.romance).toBe(88);
  });

  it('表白失败加压力，爱情 100% 且信任达标后接受并成为唯一情侣', () => {
    const state = fresh(23);
    setRel(state, 'su', 60, 99, 90);
    state.inventory = { 'red-rose': 2, 'handmade-gift': 2 };
    const crushed = Engine.doRelationAction(state, gameData, 'su', 'set-crush');
    crushed.relationshipStates.su.lastContactTurn = 0;
    const failed = Engine.doRelationAction(crushed, gameData, 'su', 'confess');
    expect(failed.partnerId).toBeNull();
    expect(failed.stats.pressure).toBe(state.stats.pressure + gameData.config.relationships.confess.failPressure);
    expect(failed.flags.confessRejected).toBe(true);

    failed.relationshipStates.su.romance = 100;
    failed.relationshipStates.su.lastContactTurn = 0;
    const accepted = Engine.doRelationAction(failed, gameData, 'su', 'confess');
    expect(accepted.partnerId).toBe('su');
    expect(accepted.flags.couple).toBe(true);
    expect(accepted.flags.romance).toBe(true);
    expect(Engine.relationActionStatus(accepted, gameData, 'ke', 'confess').allowed).toBe(false);
  });
});

describe('第二波：借钱与逾期', () => {
  it('好友额度 500，暗恋目标额度 300，名声 ≤ -20 不可借', () => {
    const state = fresh(31);
    setRel(state, 'chen', 80, 0);
    expect(Engine.loanLimitFor(state, gameData, 'chen')).toBe(500);
    expect(Engine.borrowMoney(state, gameData, 'chen', 600)).toBe(state);

    const borrowed = Engine.borrowMoney(state, gameData, 'chen', 500);
    expect(borrowed.stats.money).toBe(state.stats.money + 500);
    expect(borrowed.loans.length).toBe(1);
    expect(borrowed.loans[0].dueTurn).toBe(
      borrowed.loans[0].borrowedTurn + gameData.config.relationships.loan.dueWeeks
    );

    setRel(borrowed, 'su', 30, 80);
    borrowed.crushTargetId = 'su';
    expect(Engine.loanLimitFor(borrowed, gameData, 'su')).toBe(300);
    expect(Engine.borrowMoney(borrowed, gameData, 'su', 400)).toBe(borrowed);

    borrowed.stats.fame = gameData.config.relationships.loan.minFame;
    setRel(borrowed, 'ke', 80, 0);
    expect(Engine.loanLimitFor(borrowed, gameData, 'ke')).toBe(0);
  });

  it('逾期后大幅降名声，友情 -50%，暗恋借款同时扣爱情 -50%', () => {
    const state = fresh(32);
    setRel(state, 'su', 80, 90);
    state.crushTargetId = 'su';
    const borrowed = Engine.borrowMoney(state, gameData, 'su', 300);
    borrowed.week = 1;
    borrowed.semesterIndex = 0;
    borrowed.loans[0].borrowedTurn = 1;
    borrowed.loans[0].dueTurn = 5;
    borrowed.week = 5;
    Engine.settleLoans(borrowed, gameData);
    expect(borrowed.loans[0].status).toBe('overdue');
    expect(borrowed.stats.fame).toBe(gameData.config.relationships.loan.overdueFame);
    expect(borrowed.relationshipStates.su.affection).toBeCloseTo(40, 5);
    expect(borrowed.relationshipStates.su.romance).toBeCloseTo(45, 5);
    expect(borrowed.flags.loanOverdue_su).toBe(true);
  });

  it('还款需要钱够，归还后不再计入逾期', () => {
    const state = fresh(33);
    setRel(state, 'chen', 80, 0);
    const borrowed = Engine.borrowMoney(state, gameData, 'chen', 300);
    const loanId = borrowed.loans[0].id;
    const repaid = Engine.repayLoan(borrowed, gameData, loanId);
    expect(repaid.stats.money).toBe(borrowed.stats.money - 300);
    expect(repaid.loans[0].status).toBe('repaid');

    const poor = { ...borrowed, stats: { ...borrowed.stats, money: 0 } };
    expect(Engine.repayLoan(poor, gameData, loanId)).toBe(poor);
  });
});

describe('第二波：低名声与挚友分析', () => {
  it('名声 ≤ -40 时阈值动作也不能增加友情 / 爱情；≤ -50 时全部归零', () => {
    const state = fresh(41);
    state.stats.fame = -40;
    setRel(state, 'chen', 30, 30);
    const afterFriend = Engine.doRelationAction(state, gameData, 'chen', 'ask-study');
    expect(afterFriend.relationshipStates.chen.affection).toBe(30);

    state.relationshipStates.chen.lastContactTurn = 0;
    const afterLove = Engine.doRelationAction(state, gameData, 'chen', 'invite-meal');
    expect(afterLove.relationshipStates.chen.romance).toBe(30);

    Engine.applyEffects(state, { fame: -10 });
    expect(state.stats.fame).toBe(-50);
    for (const rel of Object.values(state.relationshipStates)) {
      expect(rel.affection).toBe(0);
      expect(rel.romance).toBe(0);
    }
  });

  it('挚友每周只能分析两次选项', () => {
    const state = fresh(42);
    expect(Engine.analyzeChargesLeft(state, gameData)).toBe(0);
    state.bestFriendId = 'chen';
    state.phase = 'event';
    state.currentEvent = gameData.fillerEvent.id;
    expect(Engine.analyzeChargesLeft(state, gameData)).toBe(2);
    const once = Engine.analyzeEvent(state, gameData);
    expect(once.flags[`analyze_${gameData.fillerEvent.id}`]).toBe(true);
    expect(Engine.analyzeChargesLeft(once, gameData)).toBe(1);
    const twice = Engine.analyzeEvent(once, gameData);
    expect(Engine.analyzeChargesLeft(twice, gameData)).toBe(0);
    expect(Engine.analyzeEvent(twice, gameData)).toBe(twice);
  });
});

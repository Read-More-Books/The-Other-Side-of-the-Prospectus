#!/usr/bin/env node
/**
 * 大学四年 · 数值平衡蒙特卡洛模拟器
 * 对应文档：D:\DMGAME\大学四年游戏设计文档\60_数值与难度\
 *
 * 用途：在不改游戏代码的前提下，验证金钱 / 友情 / 爱情 / 名声 / 压力 / 学业
 * 六套数值在四种极端策略下的终局分布，找出过强与必死策略。
 *
 * 运行：
 *   node scripts/sim-balance.mjs
 *   node scripts/sim-balance.mjs --runs=2000 --seed=20261202
 *   node scripts/sim-balance.mjs --json=scripts/sim-balance-results.json
 *
 * 说明：这是“设计探针”而非成品引擎复刻。它刻意只保留可解释的主干公式，
 * 用于判断趋势与量级，不用于逐帧复现游戏。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* ============================== 参数区 ============================== */

export const CFG = {
  // 时间
  weeksPerSemester: 16,
  semesters: 8,
  totalWeeks: 128,
  monthsPerWeek: 0.25,
  freeSlotsPerWeek: 2,

  // 初始值（严格按用户设定）
  startMoney: 2000,
  startFriend: 5 + 5, // 友情初始 5%，开学室友事件 +5%
  startLove: 0,
  startReputation: 0,
  startStress: 0,

  // 经济：用户补充的三档月度开销
  monthlyIncome: 1500,
  monthlyTiers: {
    thrifty: { name: '省吃俭用', fixed: 900, socialFloor: 60, healthStress: 0.4, extraFriendDecay: 0.3 },
    normal: { name: '正常', fixed: 1180, socialFloor: 120, healthStress: 0, extraFriendDecay: 0 },
    decent: { name: '体面', fixed: 1600, socialFloor: 120, healthStress: 0, extraFriendDecay: 0 }
  },
  monthlyEventChance: 0.45,
  monthlyEventMin: 60,
  monthlyEventMax: 260,
  monthlyPositiveChance: 0.10,
  monthlyPositiveMoney: 100,

  // 兼职（每次 1 时间槽）
  job: {
    wipe: { name: '擦桌子', money: 100, stress: 1.5, rep: 0 },
    flyer: { name: '发传单', money: 200, stress: 3.0, rep: -0.2 },
    tutor: { name: '家教', money: 250, stress: 2.0, rep: 0.5, studyGate: 180, repGate: 20 }
  },

  // 行动
  studyGain: 8,
  social: { money: -90, stress: -1.5, friend: 3.0, rep: 0.6 },
  loveAction: { money: -80, stress: -1.5, love: 2.5, friend: 0.5 },
  restStress: -5,
  intervention: { money: -50, stress: -15, cooldown: 4 },
  breakIce: { money: -50, stress: 2, rep: -1, cooldown: 4 },
  talk: { rep: 3, stress: 2, cooldown: 4 },
  service: { rep: 5, money: -100, stress: 3, cooldown: 4 },

  // 压力
  stressBaselinePerWeek: 2.0,
  forcedSlotRest: -1.5,
  stressStudy: 0.9,
  stressWork: 2.5,
  stressSocial: -1.5,
  stressRest: -5,
  skipTable: [
    { min: 90, p: 0.35 },
    { min: 80, p: 0.25 },
    { min: 70, p: 0.18 },
    { min: 60, p: 0.12 },
    { min: 50, p: 0.07 },
    { min: 40, p: 0.03 }
  ],

  // 关系
  friendDecay: 1.0,
  loveDecay: 0.6,
  repDecay: 0.6,
  friendFloor: -30,
  repFloor: -50,
  repGainWeeklyCap: 2,
  repBonusTiers: [
    { min: 85, bonus: 0.30 },
    { min: 50, bonus: 0.20 },
    { min: 20, bonus: 0.10 }
  ],

  // 借钱
  friendLoanLimit: 500,
  crushLoanLimit: 300,
  loanTermWeeks: 4,
  overdueRep: -15,
  overdueStress: 10,

  // 学业
  gpaBase: 1.3,
  gpaPerStudyPoint: 0.0068,
  gpaNoise: 0.22,
  passGpa: 1.8,
  scholarship: [
    { min: 3.5, money: 1000 },
    { min: 3.0, money: 800 },
    { min: 2.6, money: 500 }
  ]
};

const STRATEGIES = ['study', 'social', 'work', 'balanced'];
const STRATEGY_LABEL = {
  study: '只学习',
  social: '只社交',
  work: '只打工',
  balanced: '均衡'
};

/* ============================== 工具函数 ============================== */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = (v) => Math.round(v * 100) / 100;
const TRACE = process.env.SIM_TRACE === '1';

function gaussian(rng) {
  // Box-Muller，均值 0，方差 1
  const u = Math.max(rng(), 1e-9);
  const v = Math.max(rng(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function stressEfficiency(stress) {
  if (stress < 30) return 1.10;
  if (stress < 40) return 1.00;
  if (stress < 50) return 0.95;
  if (stress < 60) return 0.90;
  if (stress < 70) return 0.80;
  if (stress < 80) return 0.70;
  if (stress < 90) return 0.50;
  return 0.20;
}

function stressGpaPenalty(stress) {
  if (stress >= 85) return 0.35;
  if (stress >= 70) return 0.15;
  return 0;
}

function skipProbability(stress) {
  for (const row of CFG.skipTable) {
    if (stress >= row.min) return row.p;
  }
  return 0;
}

function reputationBonus(rep) {
  for (const row of CFG.repBonusTiers) {
    if (rep >= row.min) return row.bonus;
  }
  return 0;
}

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

/* ============================== 单局模拟 ============================== */

function createState(seed) {
  return {
    rng: mulberry32(seed),
    week: 0,
    semester: 0,
    weekInSemester: 0,
    money: CFG.startMoney,
    friend: CFG.startFriend,
    love: CFG.startLove,
    rep: CFG.startReputation,
    stress: CFG.startStress,
    studyPointsSemester: 0,
    studyPointsTotal: 0,
    attendance: 100,
    partner: false,
    confessed: false,
    debt: 0,
    debtDueWeek: 0,
    debtOverdue: false,
    debtSource: null,
    familyRescueUsedSemester: false,
    workRepayUsedSemester: 0,
    forcedWorkSlots: 0,
    currentTier: 'normal',
    interventionCooldown: 0,
    breakIceCooldown: 0,
    talkCooldown: 0,
    serviceCooldown: 0,
    socialThisWeek: false,
    loveThisWeek: false,
    repGainThisWeek: 0,
    failStreak: 0,
    stress100Weeks: 0,
    highStressWeeks: 0,
    repBadSemesters: 0,
    reportCount: 0,
    rescueCount: 0,
    borrowCount: 0,
    breakIceCount: 0,
    interventionCount: 0,
    scholarshipTotal: 0,
    semesterGpas: [],
    flags: {},
    ending: null,
    deathWeek: null
  };
}

function payOrRescue(s, reason) {
  if (s.money >= 0) return;
  s.rescueCount++;
  if (TRACE) console.log(`  [rescue] week=${s.week} money=${s.money.toFixed(1)} debt=${s.debt} friend=${s.friend.toFixed(1)}`);

  // 月末为负：三选一（跟家里开口 / 借钱 / 打工还债），不是强制读档
  // 1) 跟家里开口：每学期 1 次，+500，压力 +5
  if (!s.familyRescueUsedSemester) {
    s.familyRescueUsedSemester = true;
    s.money += 500;
    s.stress += 5;
    s.flags.rescueFamily = (s.flags.rescueFamily ?? 0) + 1;
    return;
  }

  // 2) 借钱：朋友上限 500（友情≥80），暗恋对象上限 300（爱情≥50）
  if (s.debt === 0 && s.friend >= 80) {
    s.debt = CFG.friendLoanLimit;
    s.debtDueWeek = s.week + CFG.loanTermWeeks;
    s.debtOverdue = false;
    s.debtSource = 'friend';
    s.money += CFG.friendLoanLimit;
    s.borrowCount++;
    s.flags.rescueBorrow = (s.flags.rescueBorrow ?? 0) + 1;
    return;
  }
  if (s.debt === 0 && s.love >= 50) {
    s.debt = CFG.crushLoanLimit;
    s.debtDueWeek = s.week + CFG.loanTermWeeks;
    s.debtOverdue = false;
    s.debtSource = 'crush';
    s.money += CFG.crushLoanLimit;
    s.borrowCount++;
    s.flags.rescueBorrow = (s.flags.rescueBorrow ?? 0) + 1;
    return;
  }

  // 3) 打工还债：+300，压力 +6，接下来两周各强制 1 个打工槽；每学期最多 2 次
  const canWorkToRepay = s.workRepayUsedSemester < 2 && s.stress < 85;
  if (canWorkToRepay) {
    s.workRepayUsedSemester++;
    s.money += 300;
    s.stress += 6;
    s.forcedWorkSlots += 2;
    s.flags.rescueWork = (s.flags.rescueWork ?? 0) + 1;
    return;
  }

  // 三条通道全部不可用，才判定破产读档
  s.ending = '破产读档';
  s.deathWeek = s.week;
  s.flags.bankrupt = true;
  if (reason) s.flags.bankruptReason = reason;
}

function chooseJob(s) {
  const canTutor = s.studyPointsTotal >= CFG.job.tutor.studyGate || s.rep >= CFG.job.tutor.repGate;
  if (s.rep <= -30) return CFG.job.wipe;
  if (canTutor && s.rep > -20) return CFG.job.tutor;
  if (s.rep > -10) return CFG.job.flyer;
  return CFG.job.wipe;
}

function chooseAction(s, strategy, slotIndex) {
  // 通用保命：名声 -50 无法上课，必须先恢复
  if (s.rep <= -50) {
    if (s.talkCooldown <= 0) return 'talk';
    if (s.serviceCooldown <= 0) return 'service';
    return 'rest';
  }

  // 通用保命：压力濒危
  if (s.stress >= 85) return 'rest';
  if (s.stress >= 70 && s.money >= -CFG.intervention.money && s.interventionCooldown <= 0) {
    return 'intervention';
  }

  if (strategy === 'study') {
    return 'study';
  }

  if (strategy === 'work') {
    if (s.stress >= 65) return 'rest';
    return 'work';
  }

  if (strategy === 'social') {
    if (s.friend < 0 && s.breakIceCooldown <= 0) return 'breakice';
    return 'social';
  }

  // balanced
  if (s.friend < 0 && s.breakIceCooldown <= 0) return 'breakice';
  if (s.money < 350) return slotIndex === 0 ? 'work' : 'study';
  if (s.stress >= 55) return slotIndex === 0 ? 'rest' : 'social';
  if (slotIndex === 1) return 'study';
  if (s.friend < 50) return 'social';
  if (!s.partner && s.love < 80) return s.week % 2 === 0 ? 'study' : 'social';
  return s.week % 2 === 0 ? 'study' : 'social';
}

function applyStudy(s) {
  const eff = stressEfficiency(s.stress);
  const friendBonus = s.friend >= 20 ? 1.04 : 1.0;
  const gain = CFG.studyGain * eff * friendBonus;
  s.studyPointsSemester += gain;
  s.studyPointsTotal += gain;
  s.stress += CFG.stressStudy;
}

function applySocial(s, strategy) {
  s.socialThisWeek = true;
  s.stress += CFG.stressSocial * (s.stress >= 70 ? 0.5 : 1);
  const bonus = reputationBonus(s.rep);
  let friendBase = CFG.social.friend * (1 + bonus);
  if (s.friend >= 95) friendBase *= 0.2;
  else if (s.friend >= 80) friendBase *= 0.4;
  else if (s.friend >= 60) friendBase *= 0.7;
  if (s.friend >= 0) {
    s.friend = clamp(s.friend + friendBase, CFG.friendFloor, 100);
  } else if (s.friend >= 100) {
    s.friend = 100;
  }

  // 社交路线会把一部分社交投入到恋爱线
  const investLove = (strategy === 'social' || strategy === 'balanced') && s.friend >= 20 && !s.partner;
  if (investLove && s.rng() < 0.45 && s.love < 100) {
    s.loveThisWeek = true;
    s.love = clamp(s.love + CFG.loveAction.love * (1 + bonus), 0, 100);
    s.money += CFG.loveAction.money;
    s.stress += CFG.loveAction.stress * (s.stress >= 70 ? 0.5 : 1);
  } else {
    s.money += CFG.social.money;
  }

  if (s.repGainThisWeek < CFG.repGainWeeklyCap) {
    let gain = CFG.social.rep;
    if (s.rep >= 85) gain *= 0.5;
    else if (s.rep >= 50) gain *= 0.7;
    gain = Math.min(gain, CFG.repGainWeeklyCap - s.repGainThisWeek);
    s.rep = clamp(s.rep + gain, CFG.repFloor, 100);
    s.repGainThisWeek += gain;
  }
}

function applyWork(s) {
  const job = chooseJob(s);
  const bonus = reputationBonus(s.rep);
  let wage = job.money * (1 + bonus);
  if (s.rep <= -20) wage *= 0.85; // 名声负向：兼职机会变差
  if (s.rep <= -30) wage = CFG.job.wipe.money; // 只能做最低档
  s.money += wage;
  s.stress += job.stress;
  s.rep = clamp(s.rep + job.rep, CFG.repFloor, 100);
}

function applyAction(s, action, strategy) {
  switch (action) {
    case 'study':
      applyStudy(s);
      break;
    case 'social':
      applySocial(s, strategy);
      break;
    case 'work':
      applyWork(s);
      break;
    case 'rest':
      s.stress += CFG.stressRest * (s.stress >= 70 ? 0.5 : 1);
      break;
    case 'intervention':
      s.money += CFG.intervention.money;
      s.stress += CFG.intervention.stress;
      s.interventionCooldown = CFG.intervention.cooldown;
      s.interventionCount++;
      break;
    case 'breakice':
      s.money += CFG.breakIce.money;
      s.friend = 0;
      s.stress += CFG.breakIce.stress;
      s.rep = clamp(s.rep + CFG.breakIce.rep, CFG.repFloor, 100);
      s.breakIceCooldown = CFG.breakIce.cooldown;
      s.breakIceCount++;
      break;
    case 'talk':
      s.rep = clamp(s.rep + CFG.talk.rep, CFG.repFloor, 100);
      s.stress += CFG.talk.stress;
      s.talkCooldown = CFG.talk.cooldown;
      break;
    case 'service':
      s.rep = clamp(s.rep + CFG.service.rep, CFG.repFloor, 100);
      s.money += CFG.service.money;
      s.stress += CFG.service.stress;
      s.serviceCooldown = CFG.service.cooldown;
      break;
    default:
      break;
  }
}

function rollSemesterExpense(s) {
  let cost = 300 + s.rng() * 200; // 教材 300–500
  if (s.rng() < 0.5) cost += 100 + s.rng() * 100; // 宿舍整改 100–200
  if (s.semester % 2 === 0 && s.rng() < 0.5) cost += 200; // 换季衣物
  if (s.rng() < 0.4) cost += 30 + s.rng() * 20; // 四六级报名
  if (s.rng() < 0.25) cost += 100; // 计算机二级
  if (s.semester >= 6 && s.rng() < 0.5) cost += 200; // 考研报名
  if (s.rng() < 0.5) cost += 50 + s.rng() * 50; // 同学生日
  if (s.love >= 30) cost += 100 + s.rng() * 200; // 恋爱礼物
  if (s.partner) cost += 100; // 约会
  if (s.rng() < 0.6) cost += 100 + s.rng() * 200; // 回家车票
  return Math.round(cost);
}

function weeklyTick(s, strategy) {
  s.week++;
  s.weekInSemester = ((s.week - 1) % CFG.weeksPerSemester) + 1;
  s.semester = Math.floor((s.week - 1) / CFG.weeksPerSemester);
  s.socialThisWeek = false;
  s.loveThisWeek = false;
  s.repGainThisWeek = 0;
  s.interventionCooldown = Math.max(0, s.interventionCooldown - 1);
  s.breakIceCooldown = Math.max(0, s.breakIceCooldown - 1);
  s.talkCooldown = Math.max(0, s.talkCooldown - 1);
  s.serviceCooldown = Math.max(0, s.serviceCooldown - 1);

  if (s.weekInSemester === 1) {
    s.studyPointsSemester = 0;
    s.attendance = 100;
    s.familyRescueUsedSemester = false;
    s.workRepayUsedSemester = 0;
    s.flags.usedProxyThisSemester = false;
    s.money -= rollSemesterExpense(s);
  }

  // 每周基础压力与强制槽
  s.stress += CFG.stressBaselinePerWeek + CFG.forcedSlotRest;

  // 两个自由时间槽（打工还债会强制占用）
  for (let i = 0; i < CFG.freeSlotsPerWeek; i++) {
    let action;
    if (s.forcedWorkSlots > 0) {
      action = 'work';
      s.forcedWorkSlots--;
    } else {
      action = chooseAction(s, strategy, i);
    }
    applyAction(s, action, strategy);
  }

  // 省吃俭用的健康代价
  if (s.currentTier === 'thrifty') {
    s.stress += 0.4;
    if (!s.socialThisWeek) {
      s.friend = clamp(s.friend - 0.3, CFG.friendFloor, 100);
    }
  }

  // 期中 / 期末周压力尖峰
  if (s.weekInSemester === 8 || s.weekInSemester === 16) {
    s.stress += 6;
  }

  // 压力导致的被动逃课
  if (s.rng() < skipProbability(s.stress)) {
    if (s.friend >= 50 && !s.flags.usedProxyThisSemester) {
      s.flags.usedProxyThisSemester = true; // 代答豁免一次
    } else {
      s.attendance = clamp(s.attendance - 6, 0, 100);
      s.studyPointsSemester = Math.max(0, s.studyPointsSemester - 3);
      s.stress += 2;
      s.friend = clamp(s.friend - 0.4, CFG.friendFloor, 100);
    }
  }

  // 关系衰减
  if (!s.socialThisWeek) {
    s.friend = clamp(s.friend - CFG.friendDecay, CFG.friendFloor, 100);
  }
  if (!s.loveThisWeek) {
    s.love = clamp(s.love - CFG.loveDecay, 0, 100);
  }

  // 名声自然回落 / 负名声不自动恢复
  if (!s.socialThisWeek && s.rep > 0) {
    s.rep = clamp(s.rep - CFG.repDecay, 0, 100);
  }

  // 情侣被动
  if (s.partner) {
    s.stress -= 1;
    s.love = clamp(s.love + 0.15, 0, 100);
  }

  // 月度结算：用户补充的三档开销
  if (s.week % 4 === 0) {
    let tier = 'normal';
    if (strategy === 'study') tier = 'thrifty';
    else if (strategy === 'social') tier = 'decent';
    else if (strategy === 'balanced' && s.money < 300) tier = 'thrifty';
    s.currentTier = tier;
    const tierDef = CFG.monthlyTiers[tier];
    const before = s.money;
    s.money += CFG.monthlyIncome - tierDef.fixed;
    if (TRACE) console.log(`  [month] week=${s.week} tier=${tierDef.name} money ${before.toFixed(1)} -> ${s.money.toFixed(1)}`);
    if (s.rng() < CFG.monthlyEventChance) {
      const cost = CFG.monthlyEventMin + s.rng() * (CFG.monthlyEventMax - CFG.monthlyEventMin);
      s.money -= cost;
      s.stress += 1 + s.rng() * 2;
      if (TRACE) console.log(`  [month] week=${s.week} money ${before.toFixed(1)} -> ${s.money.toFixed(1)} (event ${cost.toFixed(0)})`);
    } else if (s.rng() < CFG.monthlyPositiveChance) {
      s.money += CFG.monthlyPositiveMoney;
    }
  }

  // 债务到期
  if (s.debt > 0 && s.week >= s.debtDueWeek) {
    if (s.money >= s.debt) {
      s.money -= s.debt;
      s.debt = 0;
      s.debtOverdue = false;
      s.debtSource = null;
    } else if (!s.debtOverdue) {
      s.debtOverdue = true;
      s.rep = clamp(s.rep + CFG.overdueRep, CFG.repFloor, 100);
      s.stress += CFG.overdueStress;
      if (s.debtSource === 'crush') {
        s.love = Math.floor(s.love * 0.5);
      } else {
        s.friend = Math.floor(s.friend * 0.5);
      }
    }
  }

  // 有钱时优先还债，避免长期逾期
  if (s.debt > 0 && s.money >= s.debt + 100) {
    s.money -= s.debt;
    s.debt = 0;
    s.debtOverdue = false;
    s.debtSource = null;
  }

  // 恋爱表白：只在社交/均衡策略里尝试
  if (!s.partner && !s.confessed && s.love >= 80 && (strategy === 'social' || strategy === 'balanced')) {
    s.confessed = true;
    const p = 0.65 + (s.rep >= 20 ? 0.1 : 0) + (s.friend >= 50 ? 0.1 : 0);
    if (s.rng() < p) {
      s.partner = true;
    } else {
      s.love = clamp(s.love - 15, 0, 100);
      s.stress += 8;
      s.rep = clamp(s.rep - 2, CFG.repFloor, 100);
    }
  }

  // 月度情侣开销
  if (s.partner && s.week % 4 === 0) {
    s.money -= 150;
  }

  // 压力红线计数
  if (s.stress >= 100) s.stress100Weeks++;
  else s.stress100Weeks = 0;
  if (s.stress >= 90) s.highStressWeeks++;
  else s.highStressWeeks = 0;

  // 金钱兜底
  payOrRescue(s, `week ${s.week}`);

  // 数值夹紧
  s.money = Math.round(s.money * 100) / 100;
  s.friend = round2(clamp(s.friend, CFG.friendFloor, 100));
  s.love = round2(clamp(s.love, 0, 100));
  s.rep = round2(clamp(s.rep, CFG.repFloor, 100));
  s.stress = round2(clamp(s.stress, 0, 100));
  s.attendance = round2(clamp(s.attendance, 0, 100));

  // 即时死亡判定
  if (!s.ending) {
    if (s.stress100Weeks >= 2) {
      s.ending = '心理休学';
      s.deathWeek = s.week;
    } else if (s.highStressWeeks >= 8) {
      s.ending = '心理休学';
      s.deathWeek = s.week;
    }
  }

  // 学期末结算
  if (s.weekInSemester === CFG.weeksPerSemester && !s.ending) {
    if (TRACE) console.log(`[sem ${s.semester + 1}] week=${s.week} money=${s.money.toFixed(1)} stress=${s.stress.toFixed(1)} friend=${s.friend.toFixed(1)} attendance=${s.attendance.toFixed(1)}`);
    settleSemester(s);
  }
}

function settleSemester(s) {
  // 低友情 + 低出勤 → 举报
  if (s.attendance < 90 && s.friend < 20) {
    let p = clamp(((20 - s.friend) / 40) * 0.8, 0, 0.5);
    if (s.friend < 0) p = 0.6;
    if (s.rng() < p) {
      s.rep = clamp(s.rep - 10, CFG.repFloor, 100);
      s.stress += 8;
      s.reportCount++;
    }
  }

  let gpa =
    CFG.gpaBase +
    CFG.gpaPerStudyPoint * s.studyPointsSemester -
    stressGpaPenalty(s.stress) +
    (s.friend >= 100 ? 0.10 : 0) +
    gaussian(s.rng) * CFG.gpaNoise;

  if (s.rep <= -50) gpa = Math.min(gpa, 0.8); // 无法上课
  gpa = clamp(gpa, 0, 4);
  s.semesterGpas.push(round2(gpa));

  // 奖学金：每学年春季学期末评定（第 2/4/6/8 学期）
  if (s.semester % 2 === 1 && gpa >= 2.0) {
    for (const tier of CFG.scholarship) {
      if (gpa >= tier.min) {
        s.money += tier.money;
        s.scholarshipTotal += tier.money;
        s.rep = clamp(s.rep + 2, CFG.repFloor, 100);
        break;
      }
    }
  }

  if (gpa < CFG.passGpa) {
    s.failStreak++;
  } else {
    s.failStreak = 0;
  }

  if (s.rep <= -50) s.repBadSemesters++;
  else s.repBadSemesters = 0;

  if (s.repBadSemesters >= 2) {
    s.ending = '退学（名声）';
    s.deathWeek = s.week;
  } else if (s.failStreak >= 2) {
    s.ending = '退学（学业）';
    s.deathWeek = s.week;
  } else if (s.semester === CFG.semesters - 1) {
    const avg =
      s.semesterGpas.reduce((a, b) => a + b, 0) / Math.max(1, s.semesterGpas.length);
    if (avg >= CFG.passGpa) {
      if (s.partner) s.ending = '毕业·情侣';
      else if (s.friend >= 100) s.ending = '毕业·挚友';
      else if (s.rep >= 85) s.ending = '毕业·名声显赫';
      else if (s.friend <= -20) s.ending = '毕业·孤独';
      else s.ending = '毕业·普通';
    } else {
      s.ending = '延毕/退学';
    }
  }
}

function runOne(strategy, seed) {
  const s = createState(seed);
  while (s.week < CFG.totalWeeks && !s.ending) {
    weeklyTick(s, strategy);
  }
  if (!s.ending) {
    const avg = s.semesterGpas.reduce((a, b) => a + b, 0) / Math.max(1, s.semesterGpas.length);
    s.ending = avg >= CFG.passGpa ? '毕业·普通' : '延毕/退学';
  }
  return s;
}

/* ============================== 汇总 ============================== */

function summarize(list) {
  const n = list.length;
  const nums = (key) => list.map((r) => r[key]).sort((a, b) => a - b);
  const stat = (key) => {
    const arr = nums(key);
    return {
      mean: round2(arr.reduce((a, b) => a + b, 0) / n),
      p10: round2(quantile(arr, 0.1)),
      p50: round2(quantile(arr, 0.5)),
      p90: round2(quantile(arr, 0.9)),
      min: round2(arr[0]),
      max: round2(arr[n - 1])
    };
  };

  const endings = {};
  for (const r of list) endings[r.ending] = (endings[r.ending] ?? 0) + 1;
  const endingPct = Object.fromEntries(
    Object.entries(endings)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => [k, round2((v / n) * 100)])
  );

  const rate = (fn) => round2((list.filter(fn).length / n) * 100);

  return {
    runs: n,
    endings: endingPct,
    money: stat('money'),
    gpa: (() => {
      const arr = list
        .map((r) => r.semesterGpas.reduce((a, b) => a + b, 0) / Math.max(1, r.semesterGpas.length))
        .sort((a, b) => a - b);
      return {
        mean: round2(arr.reduce((a, b) => a + b, 0) / n),
        p10: round2(quantile(arr, 0.1)),
        p50: round2(quantile(arr, 0.5)),
        p90: round2(quantile(arr, 0.9))
      };
    })(),
    friend: stat('friend'),
    love: stat('love'),
    reputation: stat('rep'),
    stress: stat('stress'),
    deathWeek: (() => {
      const arr = list.filter((r) => r.deathWeek).map((r) => r.deathWeek).sort((a, b) => a - b);
      if (!arr.length) return { mean: 0, p10: 0, p50: 0, p90: 0 };
      return {
        mean: round2(arr.reduce((a, b) => a + b, 0) / arr.length),
        p10: round2(quantile(arr, 0.1)),
        p50: round2(quantile(arr, 0.5)),
        p90: round2(quantile(arr, 0.9))
      };
    })(),
    rates: {
      graduate: rate((r) => r.ending?.startsWith('毕业')),
      dropout: rate((r) => r.ending?.startsWith('退学') || r.ending === '延毕/退学'),
      bankrupt: rate((r) => r.ending === '破产读档'),
      mentalLeave: rate((r) => r.ending === '心理休学'),
      partner: rate((r) => r.partner),
      bestFriend: rate((r) => r.friend >= 100),
      repHigh: rate((r) => r.rep >= 85),
      repNegativeDeadEnd: rate((r) => r.rep <= -50),
      friendLocked: rate((r) => r.friend < 0),
      stressOver70: rate((r) => r.stress >= 70),
      usedRescue: rate((r) => r.rescueCount > 0),
      usedBreakIce: rate((r) => r.breakIceCount > 0),
      usedIntervention: rate((r) => r.interventionCount > 0)
    },
    averages: {
      scholarshipTotal: round2(list.reduce((a, b) => a + b.scholarshipTotal, 0) / n),
      borrowCount: round2(list.reduce((a, b) => a + b.borrowCount, 0) / n),
      reportCount: round2(list.reduce((a, b) => a + b.reportCount, 0) / n),
      rescueCount: round2(list.reduce((a, b) => a + b.rescueCount, 0) / n)
    }
  };
}

function fmtPct(v) {
  return `${v.toFixed(1)}%`;
}

function printReport(results, runs) {
  console.log('');
  console.log('='.repeat(92));
  console.log(`大学四年 · 数值平衡模拟（每策略 ${runs} 局，共 ${runs * STRATEGIES.length} 局）`);
  console.log('='.repeat(92));

  console.log('\n[1] 终局类型分布');
  const endingKeys = [...new Set(STRATEGIES.flatMap((s) => Object.keys(results[s].endings)))];
  const header = ['策略', ...endingKeys];
  console.log(header.join('\t'));
  for (const s of STRATEGIES) {
    const row = [STRATEGY_LABEL[s], ...endingKeys.map((k) => fmtPct(results[s].endings[k] ?? 0))];
    console.log(row.join('\t'));
  }

  console.log('\n[2] 核心指标（均值 / P10 / P50 / P90）');
  for (const s of STRATEGIES) {
    const r = results[s];
    console.log(
      `\n${STRATEGY_LABEL[s]}：毕业 ${fmtPct(r.rates.graduate)}｜退学 ${fmtPct(r.rates.dropout)}｜破产 ${fmtPct(
        r.rates.bankrupt
      )}｜心理休学 ${fmtPct(r.rates.mentalLeave)}`
    );
    console.log(
      `  钱 ${r.money.mean} (${r.money.p10}/${r.money.p50}/${r.money.p90})｜GPA ${r.gpa.mean} (${r.gpa.p10}/${r.gpa.p50}/${r.gpa.p90})`
    );
    console.log(
      `  友情 ${r.friend.mean} (${r.friend.p10}/${r.friend.p50}/${r.friend.p90})｜爱情 ${r.love.mean} (${r.love.p10}/${r.love.p50}/${r.love.p90})`
    );
    console.log(
      `  名声 ${r.reputation.mean} (${r.reputation.p10}/${r.reputation.p50}/${r.reputation.p90})｜压力 ${r.stress.mean} (${r.stress.p10}/${r.stress.p50}/${r.stress.p90})｜死亡周中位 ${r.deathWeek.p50}`
    );
    console.log(
      `  触发 -50 名声 ${fmtPct(r.rates.repNegativeDeadEnd)}｜友情负数 ${fmtPct(r.rates.friendLocked)}｜压力≥70 ${fmtPct(
        r.rates.stressOver70
      )}｜破冰 ${fmtPct(r.rates.usedBreakIce)}｜心理干预 ${fmtPct(r.rates.usedIntervention)}`
    );
    console.log(
      `  奖学金累计 ${r.averages.scholarshipTotal}｜借款次数 ${r.averages.borrowCount}｜被举报 ${r.averages.reportCount}｜救急次数 ${r.averages.rescueCount}`
    );
  }

  console.log('\n[3] 结论速览');
  const ranked = [...STRATEGIES].sort((a, b) => results[b].rates.graduate - results[a].rates.graduate);
  for (const s of ranked) {
    console.log(`  ${STRATEGY_LABEL[s]}：毕业率 ${fmtPct(results[s].rates.graduate)}`);
  }
}

/* ============================== 入口 ============================== */

function parseArgs(argv) {
  const out = { runs: 1500, seed: 20261202, json: path.join(__dirname, 'sim-balance-results.json') };
  for (const arg of argv.slice(2)) {
    const m = arg.match(/^--([^=]+)=(.*)$/);
    if (!m) continue;
    const [, k, v] = m;
    if (k === 'runs') out.runs = Math.max(1, Number(v) || out.runs);
    else if (k === 'seed') out.seed = Number(v) || out.seed;
    else if (k === 'json') out.json = v;
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv);
  const started = Date.now();
  const results = {};
  const rawSample = {};

  for (let si = 0; si < STRATEGIES.length; si++) {
    const strategy = STRATEGIES[si];
    const runs = [];
    for (let i = 0; i < args.runs; i++) {
      const seed = (args.seed + si * 1000003 + i * 7919) >>> 0;
      const r = runOne(strategy, seed);
      runs.push(r);
      if (i === 0) {
        rawSample[strategy] = {
          ending: r.ending,
          deathWeek: r.deathWeek,
          money: r.money,
          gpa: round2(r.semesterGpas.reduce((a, b) => a + b, 0) / Math.max(1, r.semesterGpas.length)),
          friend: r.friend,
          love: r.love,
          reputation: r.rep,
          stress: r.stress,
          semesterGpas: r.semesterGpas
        };
      }
    }
    results[strategy] = summarize(runs);
  }

  printReport(results, args.runs);
  console.log(`\n耗时 ${((Date.now() - started) / 1000).toFixed(2)}s`);

  const payload = {
    generatedAt: new Date().toISOString(),
    config: CFG,
    runsPerStrategy: args.runs,
    seed: args.seed,
    results,
    rawSample
  };

  if (args.json) {
    fs.mkdirSync(path.dirname(args.json), { recursive: true });
    fs.writeFileSync(args.json, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`结果已写入 ${args.json}`);
  }
}

main();

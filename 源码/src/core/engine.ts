import type {
  AnnualNodeDef,
  CheckpointDef,
  CheckpointResult,
  CourseDef,
  CourseState,
  Effects,
  EndingResult,
  EventChoice,
  EventDef,
  EventResult,
  FinalRow,
  GameData,
  GameState,
  ItemDef,
  MemoryRecord,
  NodeDef,
  NodeSlotRef,
  PlanDef,
  PlanLocationState,
  RelationField,
  SemesterDef,
  SemesterRecord,
  SlotKind,
  Snapshot,
  StatDiff,
  Stats,
  Strategy,
  Transcript,
  WindowDef,
  WeekAction
} from '../shared/gameTypes';
import { GAME_STATE_VERSION } from '../shared/saveFormat';
import { evalCondition, getMetric, turnOf } from './conditions';
import { nextGaussian, nextRandom } from './rng';
import {
  buildNodeSlots,
  declineSlot,
  mergeQueue,
  recordSlot,
  settleMiss,
  threadFamily
} from './nodeRules';
import {
  BUILDINGS,
  BUILDING_BY_ID,
  findBuildingAction,
  type BuildingActionDef,
  type BuildingDef
} from './buildings';

export { BUILDINGS, BUILDING_BY_ID, findBuildingAction };
export type { BuildingActionDef, BuildingDef };

/** 流逝周压力折算；诊断可通过 globalThis.__flowPressureFactor 覆盖。 */
function flowPressureFactor(): number {
  const override = (globalThis as { __flowPressureFactor?: number }).__flowPressureFactor;
  return typeof override === 'number' ? override : 0.2;
}

let pressureTrace: ((source: string, delta: number) => void) | null = null;

/** 依据调用栈给压力写入归类；无法识别时返回 other（残差监控用）。 */
function pressureCallerTag(): string {
  const stack = new Error().stack ?? '';
  if (/settlePlanFulfillment|planGainEffects/.test(stack)) return 'plan';
  if (/settlePromises/.test(stack)) return 'promise';
  if (/settleDueLedgers|recomputeAfterSettlement/.test(stack)) return 'ledger';
  if (/runFlowWeeks|settleWeek|advanceAfterMidterm|advanceAfterFinal|computeMidtermState|computeFinalState/.test(stack)) return 'flow';
  if (/checkpoint|Checkpoint|exam/i.test(stack)) return 'exam';
  if (/relationDecay/.test(stack)) return 'decay';
  if (/resolveChoice|commitEventResult/.test(stack)) return 'event';
  return 'other';
}

export function setPressureTrace(fn: ((source: string, delta: number) => void) | null): void {
  pressureTrace = fn;
}

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const round1 = (v: number): number => Math.round(v * 10) / 10;
export const round2 = (v: number): number => Math.round(v * 100) / 100;

/** slope 仅由扫描脚本注入，默认 1 时与既有换算完全一致。 */
export function gradePoint(score: number, slope = 1): number {
  // 分段曲线：低分段平缓、高分段陡升；难度门槛（及格线、考试难度）不变。
  const raw =
    score >= 90
      ? 4.0
      : score >= 85
        ? 3.8
        : score >= 80
          ? 3.5
          : score >= 75
            ? 3.2
            : score >= 70
              ? 3.2
              : score >= 65
                ? 2.85
                : score >= 60
                  ? 2.3
                  : score >= 55
                    ? 1.9
                    : score >= 50
                      ? 1.5
                      : 0;
  return clamp(raw * slope, 0, 4);
}

export function gradeLetter(score: number): string {
  if (score >= 90) return 'A';
  if (score >= 85) return 'A-';
  if (score >= 82) return 'B+';
  if (score >= 78) return 'B';
  if (score >= 75) return 'B-';
  if (score >= 72) return 'C+';
  if (score >= 68) return 'C';
  if (score >= 64) return 'C-';
  if (score >= 60) return 'D';
  return 'F';
}

/** 压力档位沿用飞书基线：30 以下神清气爽，40 起效率下降，50 失眠，60 发烧，70 需要心理干预。 */
export function pressureLabel(v: number): string {
  if (v >= 70) return '濒临崩溃';
  if (v >= 60) return '发烧';
  if (v >= 50) return '失眠';
  if (v >= 40) return '紧绷';
  if (v >= 30) return '正常';
  return '神清气爽';
}

function pressurePenalty(p: number): number {
  if (p >= 70) return -15;
  if (p >= 60) return -10;
  if (p >= 50) return -6;
  if (p >= 40) return -3;
  return 0;
}

function energyPenalty(e: number): number {
  if (e < 20) return -10;
  if (e < 30) return -6;
  if (e < 40) return -3;
  if (e < 50) return -1;
  return 0;
}

function pressureVarMult(p: number): number {
  if (p >= 70) return 2.0;
  if (p >= 60) return 1.5;
  if (p >= 50) return 1.2;
  return 1.0;
}

export function rankFromScore(score: number, mean: number, sd: number, size: number): number {
  const percentile = 1 / (1 + Math.exp((1.702 * (score - mean)) / Math.max(0.1, sd)));
  return Math.max(1, Math.min(size, Math.ceil(percentile * size)));
}

export function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function semesterOf(state: GameState, data: GameData): SemesterDef {
  return data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
}

/** 当前学期实际修读的课程：优先使用选课结果，否则退回学期默认课表。 */
export function semesterCourseIds(state: GameState, data: GameData): string[] {
  const semester = semesterOf(state, data);
  const optionId = state.courseSelections?.[semester.id];
  const option = semester.selection?.options.find((o) => o.id === optionId);
  return option ? option.courseIds : semester.courseIds;
}

export function initialChecklist(semesterId: string) {
  return {
    semesterId,
    campusRun: 0,
    morningStudy: 0,
    eveningStudy: 0,
    campusRunRewarded: false,
    lastWeek: {} as Record<string, number>
  };
}

export function annualNodeKey(semesterId: string, nodeId: string): string {
  return `${semesterId}:${nodeId}`;
}

/** 本周应结算的校历节点；社团周与美食周按是否加入社团二选一。 */
export function dueAnnualNodes(state: GameState, data: GameData): AnnualNodeDef[] {
  if (!Array.isArray(data.annualNodes)) return [];
  const semester = semesterOf(state, data);
  return data.annualNodes.filter((node) => {
    if (!node.semesterIds.includes(semester.id)) return false;
    if (node.week !== state.week) return false;
    if (state.annualNodes?.[annualNodeKey(semester.id, node.id)]) return false;
    if (node.id === 'club-week' && !state.flags.club) return false;
    if (node.id === 'food-week' && state.flags.club) return false;
    return true;
  });
}

/** 本学期全部校历节点，供计划页与校历面板展示。 */
export function semesterAnnualNodes(state: GameState, data: GameData): AnnualNodeDef[] {
  if (!Array.isArray(data.annualNodes)) return [];
  const semester = semesterOf(state, data);
  return data.annualNodes.filter((node) => {
    if (!node.semesterIds.includes(semester.id)) return false;
    if (node.id === 'club-week' && !state.flags.club) return false;
    if (node.id === 'food-week' && state.flags.club) return false;
    return true;
  });
}

export function annualNodeDone(state: GameState, data: GameData, node: AnnualNodeDef): boolean {
  const semester = semesterOf(state, data);
  return Boolean(state.annualNodes?.[annualNodeKey(semester.id, node.id)]);
}

/** 当前是否存在某类校历节点在开放（体检、公益等特殊行动使用）。 */
export function activeAnnualNodeKind(state: GameState, data: GameData, kind: AnnualNodeDef['kind']): boolean {
  return dueAnnualNodes(state, data).some((node) => node.kind === kind);
}

/** 选课：仅课程选择阶段可用，选项决定本学期课程与考试内容。 */
export function selectCourses(state: GameState, data: GameData, optionId: string): GameState {
  const next = cloneState(state);
  if (next.phase !== 'courseSelect') return next;
  const semester = semesterOf(next, data);
  const option = semester.selection?.options.find((o) => o.id === optionId);
  if (!option) return next;
  next.courseSelections = next.courseSelections ?? {};
  next.courseSelections[semester.id] = option.id;
  next.courses = option.courseIds
    .map((id) => data.courses.find((c) => c.id === id))
    .filter((c): c is CourseDef => Boolean(c))
    .map(courseStateFromDef);
  next.checklist = initialChecklist(semester.id);
  if (option.effects) applyEffects(next, option.effects, data);
  next.log.push(`【选课】${semester.name}选择了「${option.name}」，本学期修读 ${next.courses.length} 门课程。`);
  next.phase = 'plan';
  if (next.nodeMode) settleSchedule(next);
  // 选课完成后同样要先确定本周剧情，否则会退回默认 2 卡且没有剧情。
  return primeWeekStory(next, data);
}

function courseStateFromDef(def: CourseDef): CourseState {
  return {
    id: def.id,
    mastery: def.initial.mastery,
    baseMastery: def.initial.mastery,
    recentPractice: def.initial.recentPractice,
    stability: def.initial.stability,
    confidence: def.initial.confidence,
    attendance: def.initial.attendance,
    homework: def.initial.homework,
    quiz: def.initial.quiz,
    curve: def.initial.curve
  };
}

function createRelationships(state: GameState, data: GameData): void {
  for (const character of data.characters) {
    const initial = data.config.initialRelations[character.id] ?? (character.relatable ? 30 : 20);
    if (!state.relationshipStates[character.id]) {
      state.relationshipStates[character.id] = {
        id: character.id,
        type: character.type,
        affection: initial,
        trust: character.id === 'family' ? 55 : 40,
        reliance: character.id === 'family' ? 45 : 30,
        tension: 0,
        romance: 0,
        lastContactTurn: 0,
        route: character.type === 'family' ? 'family' : character.type === 'lover' ? 'none' : 'friend',
        explosions: 0
      };
    } else {
      const rel = state.relationshipStates[character.id];
      rel.type = character.type;
      if (typeof rel.romance !== 'number') rel.romance = 0;
    }
    if (state.relations[character.id] === undefined) state.relations[character.id] = initial;
  }
  syncRelations(state);
}

function syncRelations(state: GameState): void {
  for (const [id, rel] of Object.entries(state.relationshipStates)) {
    state.relations[id] = round1(rel.affection);
  }
}

function ensureRelation(state: GameState, id: string): void {
  if (state.relationshipStates[id]) return;
  state.relationshipStates[id] = {
    id,
    type: 'classmate',
    affection: state.relations[id] ?? 30,
    trust: 40,
    reliance: 30,
    tension: 0,
    romance: 0,
    lastContactTurn: 0,
    route: 'friend',
    explosions: 0
  };
}

function initWindows(state: GameState, data: GameData): void {
  for (const def of data.windows) {
    if (!state.windows[def.id]) {
      state.windows[def.id] = { info: def.baseInfo, status: 'open', semesterId: def.semesterId };
    }
  }
}

function initialCounters(): Record<string, number> {
  return {
    english: 32,
    kaoyanProgress: 0,
    internshipCount: 0,
    competition: 0,
    research: 0,
    clubCount: 0,
    leadership: 0,
    offers: 0,
    summerCampOffer: 0,
    partTimeWeeks: 0,
    missedWindows: 0,
    failedCount: 0,
    clearedFails: 0,
    highPressureWeeks: 0,
    info: 0
  };
}

export interface CreateOptions {
  ngPlus?: number;
  collectionCount?: number;
  runNo?: number;
  /** 覆盖 config.timeMode；smoke / QA 用，缺省走 config。 */
  timeMode?: 'weeks' | 'nodes';
  /** 二周目携带的记忆，最多 3 条；当前仅接口预留。 */
  memories?: MemoryRecord[];
}

export function createGame(data: GameData, seed: number, now = Date.now(), options: CreateOptions = {}): GameState {
  const rng = nextRandom(seed >>> 0);
  const loverName = data.config.loverNames[rng.value < 0.5 ? 0 : 1] ?? data.config.loverNames[0] ?? '沈知夏';
  const semester = data.semesters[0];
  const ngPlus = Math.max(0, Math.round(options.ngPlus ?? 0));
  const bonus = ngPlus > 0
    ? Math.min(
        data.config.newGamePlus.maxBonus,
        Math.max(0, Math.round(options.collectionCount ?? 0)) * data.config.newGamePlus.trustBonusPerEnding
      )
    : 0;
  const stats: Stats = { ...data.config.initialStats };
  stats.selfTrust = clamp(stats.selfTrust + bonus, 0, 100);
  if (ngPlus > 0) stats.money += data.config.newGamePlus.money;
  const state: GameState = {
    version: GAME_STATE_VERSION,
    rngState: rng.state,
    runNo: Math.max(1, Math.round(options.runNo ?? 1)),
    ngPlus,
    semesterIndex: 0,
    week: 1,
    phase: 'plan',
    nodeMode: (options.timeMode ?? data.config.timeMode) === 'nodes',
    nodeIndex: 0,
    nodeEventQueue: [],
    missQueue: [],
    yearbook: { missed: [], declined: [] },
    closedThreads: [],
    nodeLog: { attended: [], slots: {}, rolls: {}, lastNodeIndex: 0 },
    lastNodeByCharacter: {},
    nodeSnapshot: null,
    nodeTransition: null,
    selected: [],
    weekAction: null,
    seen: {},
    flags: ngPlus > 0 ? { ngPlus: true } : {},
    counters: initialCounters(),
    planCounts: {},
    stats,
    courses: [],
    semesterMasteryCap: semester.masteryCap,
    courseSelections: {},
    annualNodes: {},
    checklist: initialChecklist(semester.id),
    relations: {},
    relationshipStates: {},
    bestFriendId: null,
    crushTargetId: null,
    partnerId: null,
    loans: [],
    inventory: {},
    itemUsage: {},
    itemRuntime: {
      pressureGainReduction: 0,
      nightPressureRelief: 0,
      mealCredits: 0,
      romanceBonus: {},
      noodleStreak: 0,
      noodleLastTurn: 0,
      teacherCardVisits: 0,
      ticketTurn: 0,
      studyBonus: 0,
      coffeePenalty: 0
    },
    lastDice: null,
    planLocations: [null, null],
    mealPlan: 'A',
    loverName,
    weekStart: null,
    weekPlans: [],
    weekStudy: 0,
    weekEvidence: [],
    weekPlanTiers: {},
    lastPlanTags: [],
    promises: [],
    memories: [],
    carriedMemories: (options.memories ?? []).slice(0, 3),
    weekWindowId: null,
    weekInfoId: null,
    weekLine: '',
    story: null,
    weekEventInterrupt: false,
    currentEvent: null,
    eventResult: null,
    checkpoint: null,
    midScores: null,
    midAvg: null,
    midRank: null,
    finalScores: null,
    transcript: null,
    semesterRecords: [],
    cumulativeGpa: 0,
    gpaAdjustment: 0,
    totalCredits: 0,
    experiences: [],
    ledgerRecords: [],
    windows: {},
    currentHolidayId: null,
    strategy: 'steady',
    ending: null,
    log: [],
    createdAt: now
  };
  createRelationships(state, data);
  initWindows(state, data);
  state.courses = semester.courseIds
    .map((id) => data.courses.find((c) => c.id === id))
    .filter((c): c is CourseDef => Boolean(c))
    .map(courseStateFromDef);
  // 首周保留一次排计划作为入学准备；军训第二周起由关键剧情直接打断。
  if (state.nodeMode) {
    // 节点周模式：第一节点前补一次第 1 周固定结算（汇款 / 餐费 / 压力漂移）。
    settleWeekBase(state, data);
    const first = data.nodes.find((n) => n.semester === semester.id);
    if (first) openNodeTransition(state, data, first);
    return state;
  }
  return primeWeekStory(state, data, false);
}

/** 读档后补齐数据侧新增的课程、角色、窗口字段。 */
export function hydrateState(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  next.version = GAME_STATE_VERSION;
  const semester = semesterOf(next, data);
  next.semesterIndex = semester.index;
  next.semesterMasteryCap = semester.masteryCap;
  if (next.week < 1 || next.week > semester.weeks) next.week = 1;

  if (!next.courseSelections || typeof next.courseSelections !== 'object') next.courseSelections = {};
  if (!next.annualNodes || typeof next.annualNodes !== 'object') next.annualNodes = {};
  if (!Array.isArray(next.promises)) next.promises = [];
  if (!Array.isArray(next.memories)) next.memories = [];
  if (!Array.isArray(next.carriedMemories)) next.carriedMemories = [];
  if (!Array.isArray(next.weekEvidence)) next.weekEvidence = [];
  if (!Array.isArray(next.missQueue)) next.missQueue = [];
  if (!next.yearbook || typeof next.yearbook !== 'object') next.yearbook = { missed: [], declined: [] };
  if (!Array.isArray(next.yearbook.missed)) next.yearbook.missed = [];
  if (!Array.isArray(next.yearbook.declined)) next.yearbook.declined = [];
  if (!Array.isArray(next.closedThreads)) next.closedThreads = [];
  if (!next.nodeLog || typeof next.nodeLog !== 'object') {
    next.nodeLog = { attended: [], slots: {}, rolls: {}, lastNodeIndex: 0 };
  }
  if (!Array.isArray(next.nodeLog.attended)) next.nodeLog.attended = [];
  if (!next.nodeLog.slots || typeof next.nodeLog.slots !== 'object') next.nodeLog.slots = {};
  if (!next.nodeLog.rolls || typeof next.nodeLog.rolls !== 'object') next.nodeLog.rolls = {};
  if (typeof next.nodeLog.lastNodeIndex !== 'number') next.nodeLog.lastNodeIndex = 0;
  if (!next.lastNodeByCharacter || typeof next.lastNodeByCharacter !== 'object') next.lastNodeByCharacter = {};
  if (next.nodeSnapshot === undefined) next.nodeSnapshot = null;
  if (next.nodeTransition === undefined) next.nodeTransition = null;
  if (!next.weekPlanTiers || typeof next.weekPlanTiers !== 'object') next.weekPlanTiers = {};
  if (!Array.isArray(next.lastPlanTags)) next.lastPlanTags = [];
  if (!next.checklist || next.checklist.semesterId !== semester.id) {
    next.checklist = initialChecklist(semester.id);
  } else {
    if (typeof next.checklist.campusRun !== 'number') next.checklist.campusRun = 0;
    if (typeof next.checklist.morningStudy !== 'number') next.checklist.morningStudy = 0;
    if (typeof next.checklist.eveningStudy !== 'number') next.checklist.eveningStudy = 0;
    if (typeof next.checklist.campusRunRewarded !== 'boolean') next.checklist.campusRunRewarded = false;
    if (!next.checklist.lastWeek || typeof next.checklist.lastWeek !== 'object') next.checklist.lastWeek = {};
  }

  // 选课阶段尚未确定课程，保留空课表等待玩家选择。
  if (next.phase === 'courseSelect') {
    next.courses = [];
  } else {
    const courseIds = semesterCourseIds(next, data);
    const currentIds = new Set(courseIds);
    const byId = new Map(next.courses.map((c) => [c.id, c]));
    const kept: CourseState[] = [];
    for (const id of courseIds) {
      const def = data.courses.find((c) => c.id === id);
      if (!def) continue;
      const existing = byId.get(id);
      kept.push(
        existing
          ? {
              ...courseStateFromDef(def),
              ...existing,
              id,
              baseMastery: existing.baseMastery ?? existing.mastery ?? def.initial.mastery,
              curve: def.initial.curve
            }
          : courseStateFromDef(def)
      );
    }
    // 老存档若正好是当前学期课程，保留其进度；否则重建为新学期课程。
    const oldIds = next.courses.map((c) => c.id);
    const sameSet = oldIds.length === currentIds.size && oldIds.every((id) => currentIds.has(id));
    if (!sameSet) next.courses = kept;
    else next.courses = next.courses.map((c) => {
      const def = data.courses.find((d) => d.id === c.id);
      return def ? { ...c, curve: def.initial.curve } : c;
    });
  }

  createRelationships(next, data);
  initWindows(next, data);
  if (next.bestFriendId === undefined) next.bestFriendId = null;
  if (next.crushTargetId === undefined) next.crushTargetId = null;
  if (next.partnerId === undefined) next.partnerId = null;
  if (!Array.isArray(next.loans)) next.loans = [];
  if (!next.inventory || typeof next.inventory !== 'object') next.inventory = {};
  if (!next.itemUsage || typeof next.itemUsage !== 'object') next.itemUsage = {};
  if (!next.itemRuntime || typeof next.itemRuntime !== 'object') {
    next.itemRuntime = {
      pressureGainReduction: 0,
      nightPressureRelief: 0,
      mealCredits: 0,
      romanceBonus: {},
      noodleStreak: 0,
      noodleLastTurn: 0,
      teacherCardVisits: 0,
      ticketTurn: 0,
      studyBonus: 0,
      coffeePenalty: 0
    };
  }
  const rt = next.itemRuntime;
  if (typeof rt.pressureGainReduction !== 'number') rt.pressureGainReduction = 0;
  if (typeof rt.nightPressureRelief !== 'number') rt.nightPressureRelief = 0;
  if (typeof rt.mealCredits !== 'number') rt.mealCredits = 0;
  if (!rt.romanceBonus || typeof rt.romanceBonus !== 'object') rt.romanceBonus = {};
  if (typeof rt.noodleStreak !== 'number') rt.noodleStreak = 0;
  if (typeof rt.noodleLastTurn !== 'number') rt.noodleLastTurn = 0;
  if (typeof rt.teacherCardVisits !== 'number') rt.teacherCardVisits = 0;
  if (typeof rt.ticketTurn !== 'number') rt.ticketTurn = 0;
  if (typeof rt.studyBonus !== 'number') rt.studyBonus = 0;
  if (typeof rt.coffeePenalty !== 'number') rt.coffeePenalty = 0;
  if (next.lastDice === undefined) next.lastDice = null;
  if (!Array.isArray(next.planLocations)) next.planLocations = [null, null];
  if (next.mealPlan !== 'B' && next.mealPlan !== 'C') next.mealPlan = 'A';
  if (next.phase === 'checkpoint' && !data.checkpoints.some((c) => c.id === next.checkpoint?.id)) {
    next.phase = 'plan';
    next.checkpoint = null;
  }
  if (next.phase === 'checkpointResult' && !next.checkpoint?.result) {
    next.phase = 'plan';
    next.checkpoint = null;
  }
  if ((next.phase === 'event' || next.phase === 'eventResult') && !data.events.some((e) => e.id === next.currentEvent)) {
    next.phase = 'plan';
    next.currentEvent = null;
    next.eventResult = null;
  }
  if (next.phase === 'eventResult' && !next.eventResult) {
    next.phase = 'plan';
    next.currentEvent = null;
  }
  if (next.phase === 'transition') {
    if (!next.currentHolidayId || !data.holidays.some((h) => h.id === next.currentHolidayId)) {
      const holiday = data.holidays.find((h) => h.afterSemesterId === semester.id);
      if (holiday) next.currentHolidayId = holiday.id;
      else next.phase = 'plan';
    }
  }
  if (next.phase === 'ending' && !next.ending) next.phase = 'plan';
  // 存档里的计划 ID 可能已被删除/改名，清理后再交给界面。
  next.selected = validSelection(next, data);
  next.planLocations = normalizePlanLocations(next, data);
  if (next.phase === 'plan' && !next.story) {
    return primeWeekStory(next, data, !(semester.index === 0 && next.week === 1));
  }
  return next;
}

/**
 * 过滤失效的计划选择：不存在、重复、前置条件不满足。
 * 用于读档迁移与推进周前的自愈，避免脏 ID 让计划阶段永久卡死。
 */
export function validSelection(state: GameState, data: GameData): string[] {
  const out: string[] = [];
  const capacity = planCapacity(state);
  for (const id of state.selected) {
    if (out.length >= capacity) break;
    if (out.includes(id)) continue;
    const plan = data.plans.find((p) => p.id === id);
    if (!plan) continue;
    if (!evalCondition(state, plan.requires)) continue;
    if (plan.repeatable === false && (state.planCounts[id] ?? 0) > 0) continue;
    if (planStoryLock(state, data, id)) continue;
    out.push(id);
  }
  return out;
}

/* ---------- 建筑地点层：把周计划卡安排到具体地点 ---------- */

function normalizePlanLocations(state: GameState, _data: GameData): (PlanLocationState | null)[] {
  const out: (PlanLocationState | null)[] = [null, null];
  const raw = Array.isArray(state.planLocations) ? state.planLocations : [];
  for (const slot of [0, 1] as const) {
    const location = raw[slot];
    const planId = state.selected[slot];
    if (!location || !planId) continue;
    const action = findBuildingAction(location.buildingId, location.actionId);
    if (!action || action.kind !== 'plan' || !(action.planIds ?? []).includes(planId)) continue;
    out[slot] = {
      slot,
      buildingId: location.buildingId,
      actionId: location.actionId,
      companions: Math.max(0, Math.round(location.companions ?? 0)),
      targetId: location.targetId
    };
  }
  return out;
}

function locationWeeklyLimit(action: BuildingActionDef, state: GameState): number {
  if (action.limitSwitchWeek && state.week >= action.limitSwitchWeek) {
    return action.weeklyLimitAfterSwitch ?? action.weeklyLimit ?? 0;
  }
  return action.weeklyLimit ?? 0;
}

function locationUseCount(
  state: GameState,
  buildingId: string,
  actionId: string,
  excludeSlot?: 0 | 1
): number {
  const planned = state.planLocations.filter(
    (location, index) =>
      Boolean(location) &&
      index !== excludeSlot &&
      location!.buildingId === buildingId &&
      location!.actionId === actionId
  ).length;
  return planned + usageCount(state, `loc:${buildingId}:${actionId}`);
}

function locationTargetOK(data: GameData, targetId: string, target: BuildingActionDef['target']): boolean {
  if (!target) return true;
  const character = data.characters.find((c) => c.id === targetId);
  if (!character || !character.relatable) return false;
  if (character.type === 'family' || character.type === 'mentor' || character.type === 'lover') return false;
  if (target === 'femaleFriend') return character.gender === 'female';
  if (target === 'maleFriend') return character.gender === 'male';
  return true;
}

export interface LocationActionStatus {
  allowed: boolean;
  reason: string;
}

/** 周计划卡能否放到某个建筑行动上：地点、前置、对象、人数与次数都在这里判定。 */
export function planLocationStatus(
  state: GameState,
  data: GameData,
  slot: 0 | 1,
  buildingId: string,
  actionId: string,
  companions = 0,
  targetId?: string
): LocationActionStatus {
  if (state.phase !== 'plan') return { allowed: false, reason: '只有在每周计划阶段才能安排地点' };
  const planId = state.selected[slot];
  if (!planId) return { allowed: false, reason: slot === 0 ? '先安排主计划' : '先安排副计划' };
  const action = findBuildingAction(buildingId, actionId);
  if (!action || action.kind !== 'plan') return { allowed: false, reason: '这个行动不能承接周计划' };
  if (!(action.planIds ?? []).includes(planId)) return { allowed: false, reason: '当前计划不适合在这个地点进行' };
  const semester = semesterOf(state, data);
  if (action.minSemester !== undefined && semester.index < action.minSemester) {
    return { allowed: false, reason: `需要到大二以后才能使用这里` };
  }
  if (action.maxWeek !== undefined && state.week > action.maxWeek) return { allowed: false, reason: '本周已经过了开放时间' };
  if (action.winterBlocked && semester.season === 'fall' && state.week >= 9) {
    return { allowed: false, reason: '体育场已经浇冰，无法安排室外运动' };
  }
  if (action.minPressure !== undefined && state.stats.pressure < action.minPressure) {
    return { allowed: false, reason: `压力达到 ${action.minPressure} 才会开放` };
  }
  if (action.maxPressure !== undefined && state.stats.pressure > action.maxPressure) {
    return { allowed: false, reason: `压力高于 ${action.maxPressure} 时不适合` };
  }
  if (action.minFame !== undefined && state.stats.fame < action.minFame) {
    return { allowed: false, reason: `名声达到 ${action.minFame} 才会开放` };
  }
  if (action.maxFame !== undefined && state.stats.fame > action.maxFame) {
    return { allowed: false, reason: `名声高于 ${action.maxFame} 时才会开放` };
  }
  if (action.requiresFlag && !state.flags[action.requiresFlag]) return { allowed: false, reason: '前置条件未满足' };
  if (action.requiresNoFlag && state.flags[action.requiresNoFlag]) return { allowed: false, reason: '这件事已经做过了' };
  if (action.requiresItem) {
    const already = state.planLocations.filter(
      (location, index) =>
        Boolean(location) &&
        index !== slot &&
        findBuildingAction(location!.buildingId, location!.actionId)?.consumeItem === action.consumeItem
    ).length;
    if (itemCount(state, action.requiresItem) <= already) {
      return { allowed: false, reason: `需要携带「${findItem(data, action.requiresItem)?.name ?? action.requiresItem}」` };
    }
  }
  if (action.target) {
    if (!targetId) return { allowed: false, reason: '需要选择一位同学' };
    if (!locationTargetOK(data, targetId, action.target)) return { allowed: false, reason: '这位同学不能作为本次对象' };
  }
  if (action.companions) {
    if (companions < action.companions.min || companions > action.companions.max) {
      return {
        allowed: false,
        reason: `结伴人数需要在 ${action.companions.min}–${action.companions.max} 人之间`
      };
    }
  }
  const limit = locationWeeklyLimit(action, state);
  if (limit > 0 && locationUseCount(state, buildingId, actionId, slot) >= limit) {
    return { allowed: false, reason: `本周这个地点最多安排 ${limit} 次` };
  }
  return { allowed: true, reason: action.desc };
}

export function assignPlanLocation(
  state: GameState,
  data: GameData,
  slot: 0 | 1,
  buildingId: string,
  actionId: string,
  companions = 0,
  targetId?: string
): GameState {
  if (!planLocationStatus(state, data, slot, buildingId, actionId, companions, targetId).allowed) return state;
  const next = cloneState(state);
  next.planLocations[slot] = {
    slot,
    buildingId,
    actionId,
    companions: Math.max(0, Math.round(companions)),
    targetId
  };
  return next;
}

export function clearPlanLocation(state: GameState, slot: 0 | 1): GameState {
  if (!state.planLocations[slot]) return state;
  const next = cloneState(state);
  next.planLocations[slot] = null;
  return next;
}

/** 槽位上的地点标签；计划或地点失效时返回空字符串。 */
export function planLocationLabel(state: GameState, slot: 0 | 1): string {
  const location = state.planLocations[slot];
  if (!location) return '';
  const building = BUILDING_BY_ID.get(location.buildingId);
  const action = findBuildingAction(location.buildingId, location.actionId);
  if (!building || !action) return '';
  const extra = action.companions && location.companions > 0 ? ` · ${location.companions} 人` : '';
  return `${building.name} · ${action.name}${extra}`;
}

/** 单次建筑行动的可用性；plan 行动通过 planLocationStatus 分槽判定。 */
export function buildingActionStatus(
  state: GameState,
  data: GameData,
  buildingId: string,
  actionId: string,
  targetId?: string
): LocationActionStatus {
  if (state.phase !== 'plan') return { allowed: false, reason: '只有在每周计划阶段才能行动' };
  const action = findBuildingAction(buildingId, actionId);
  if (!action) return { allowed: false, reason: '无效的地点行动' };
  if (action.kind === 'unsupported') return { allowed: false, reason: action.unavailableReason ?? '暂未开放' };
  if (action.kind === 'link') return { allowed: true, reason: action.desc };
  if (action.kind === 'plan') return { allowed: true, reason: action.desc };

  const delegated: Record<string, string> = {
    'dorm-visit': 'dorm-visit',
    walk: 'walk',
    'share-table': 'share-table',
    'teacher-window': 'teacher-window',
    'old-building': 'old-building',
    concert: 'concert',
    'concert-gift': 'concert-gift',
    'ask-teacher-card': 'ask-teacher-card',
    'ask-old-key': 'ask-old-key'
  };
  if (action.special && delegated[action.special]) {
    return campusActionStatus(state, data, delegated[action.special], targetId);
  }
  if (action.special === 'join-tech-club' && state.flags.studentUnion) {
    return { allowed: false, reason: '已经加入学生会，科协与学生会只能选一个' };
  }
  if (action.special === 'join-student-union' && state.flags.techClub) {
    return { allowed: false, reason: '已经加入科协，科协与学生会只能选一个' };
  }
  if (action.special === 'volunteer-activity' && !activeAnnualNodeKind(state, data, 'club') && !activeAnnualNodeKind(state, data, 'food')) {
    return { allowed: false, reason: '公益活动只在社团周或美食周开放' };
  }
  if (action.special === 'physical-exam' && !activeAnnualNodeKind(state, data, 'checkup')) {
    return { allowed: false, reason: '体检只在学校的体检周开放' };
  }

  const semester = semesterOf(state, data);
  if (action.minSemester !== undefined && semester.index < action.minSemester) {
    return { allowed: false, reason: '还没到开放的学年' };
  }
  if (action.winterBlocked && semester.season === 'fall' && state.week >= 9) {
    return { allowed: false, reason: '体育场已经浇冰' };
  }
  if (action.minPressure !== undefined && state.stats.pressure < action.minPressure) {
    return { allowed: false, reason: `压力达到 ${action.minPressure} 才会开放` };
  }
  if (action.maxPressure !== undefined && state.stats.pressure > action.maxPressure) {
    return { allowed: false, reason: `压力高于 ${action.maxPressure} 时不适合` };
  }
  if (action.minFame !== undefined && state.stats.fame < action.minFame) {
    return { allowed: false, reason: `名声达到 ${action.minFame} 才会开放` };
  }
  if (action.maxFame !== undefined && state.stats.fame > action.maxFame) {
    return { allowed: false, reason: `名声高于 ${action.maxFame} 时才会开放` };
  }
  if (action.requiresFlag && !state.flags[action.requiresFlag]) return { allowed: false, reason: '前置条件未满足' };
  if (action.requiresNoFlag && state.flags[action.requiresNoFlag]) return { allowed: false, reason: '这件事已经做过了' };
  if (action.requiresItem && itemCount(state, action.requiresItem) <= 0) {
    return { allowed: false, reason: `需要「${findItem(data, action.requiresItem)?.name ?? action.requiresItem}」` };
  }
  if (action.target) {
    if (!targetId) return { allowed: false, reason: '需要选择一位同学' };
    if (!locationTargetOK(data, targetId, action.target)) return { allowed: false, reason: '这位同学不能作为本次对象' };
  }
  if (action.oncePerYear) {
    const year = semester.academicYear;
    if (state.flags[`buildingYear_${action.id}_${year}`]) return { allowed: false, reason: '今年已经做过了' };
  }
  const limit = locationWeeklyLimit(action, state);
  if (limit > 0 && locationUseCount(state, buildingId, actionId) >= limit) {
    return { allowed: false, reason: `本周这个行动最多 ${limit} 次` };
  }
  return { allowed: true, reason: action.desc };
}

export function doBuildingAction(
  state: GameState,
  data: GameData,
  buildingId: string,
  actionId: string,
  targetId?: string
): GameState {
  const status = buildingActionStatus(state, data, buildingId, actionId, targetId);
  if (!status.allowed) return state;
  const action = findBuildingAction(buildingId, actionId);
  if (!action || action.kind === 'plan' || action.kind === 'link' || action.kind === 'unsupported') return state;

  const delegated = [
    'dorm-visit',
    'walk',
    'share-table',
    'teacher-window',
    'old-building',
    'concert',
    'concert-gift',
    'ask-teacher-card',
    'ask-old-key'
  ];
  if (action.special && delegated.includes(action.special)) {
    return doCampusAction(state, data, action.special, targetId);
  }

  const next = cloneState(state);
  const semester = semesterOf(next, data);
  const isMealSwitch = action.id === 'meal-a' || action.id === 'meal-b' || action.id === 'meal-c';
  if (!isMealSwitch) bumpUsage(next, `loc:${buildingId}:${actionId}`);

  switch (action.special) {
    case 'meal-a':
      next.mealPlan = 'A';
      next.log.push('【食堂】本周默认在 A 食堂用餐。');
      break;
    case 'meal-b':
      next.mealPlan = 'B';
      next.log.push('【食堂】本周改在 B 食堂用餐，以快餐为主。');
      break;
    case 'meal-c':
      next.mealPlan = 'C';
      next.log.push('【食堂】已经预定 C 食堂聚餐；本周餐费按 C 食堂结算。');
      break;
    case 'coffee':
      next.itemRuntime.studyBonus = round2(next.itemRuntime.studyBonus + 0.1);
      next.itemRuntime.coffeePenalty = 1;
      next.log.push('【咖啡】本周学习效率 +10%，但今晚睡觉少恢复 1 点压力。');
      break;
    case 'send-back': {
      if (!targetId) break;
      addRelationField(next, targetId, 'affection', 2);
      addRelationField(next, targetId, 'romance', 1);
      next.flags.wentOutFemale = false;
      const name = data.characters.find((c) => c.id === targetId)?.name ?? targetId;
      next.log.push(`【送她回寝室】你把${name}送到楼下，友情与爱情都近了一点。`);
      break;
    }
    case 'pickup':
      next.flags.packagePending = false;
      next.log.push('【快递】你在汇文楼驿站取回了本周的快递。');
      break;
    case 'visit-teacher':
      applyEffects(next, { pressure: 1, selfTrust: 1 }, data);
      addRelationField(next, 'teacher', 'affection', 2);
      next.log.push('【拜访赵老师】你和他聊了聊竞赛想法，压力多了一点，底气也多了一点。');
      break;
    case 'contact-mentor':
      applyEffects(next, { pressure: -3 }, data);
      addRelationField(next, 'teacher', 'affection', 1);
      next.log.push('【联系导员】戚姐让你别把一切都扛在自己身上。');
      break;
    case 'psych':
      applyEffects(next, { pressure: -8 }, data);
      next.log.push('【心理干预】你和心理医生聊了很久，压力明显下降。');
      break;
    case 'clinic-volunteer':
      applyEffects(next, { fame: 2, energy: -2 }, data);
      next.log.push('【志愿服务】你在医务室帮了一下午忙，名声上升。');
      break;
    case 'checkup':
      applyEffects(next, { money: -10, pressure: -4 }, data);
      next.log.push('【检查身体】花了 10 元做检查，压力下降。');
      break;
    case 'social-practice':
      applyEffects(next, { fame: 3, pressure: 1, energy: -3 }, data);
      next.log.push('【社会实践】你跟着队伍出了一次校，名声上升。');
      break;
    case 'job-talk':
      applyEffects(next, { pressure: 1 }, data);
      next.counters.jobTalks = (next.counters.jobTalks ?? 0) + 1;
      next.log.push('【企业宣讲】你听了一场宣讲，对就业多了一点概念。');
      break;
    case 'labor':
      applyEffects(next, { fame: 5, pressure: 3 }, data);
      next.log.push('【义务劳动】你把名声一点点挣回来了一些。');
      break;
    case 'host-event': {
      applyEffects(next, { fame: 8, money: -100 }, data);
      next.flags[`buildingYear_${action.id}_${semester.academicYear}`] = true;
      next.log.push('【举行活动】你办了一场校级小活动，名声上升，也花掉了一些钱。');
      break;
    }
    case 'campus-run': {
      next.checklist.campusRun += 1;
      next.checklist.lastWeek['campus-run'] = next.week;
      next.counters.campusRunSemester = semester.index;
      next.counters.campusRun = next.checklist.campusRun;
      applyEffects(next, { pressure: -2, energy: -3, selfTrust: 1 }, data);
      if (next.checklist.campusRun >= 7 && !next.checklist.campusRunRewarded) {
        next.checklist.campusRunRewarded = true;
        applyEffects(next, { fame: 3, money: 100 }, data);
        next.log.push('【校园跑】本学期已跑满 7 次，学校发了一点奖励，名声上升。');
      }
      next.log.push(`【校园跑】第 ${next.checklist.campusRun} 次；本学期至少需要 7 次。`);
      break;
    }
    case 'join-tech-club':
      next.flags.techClub = true;
      next.flags.club = true;
      applyEffects(next, { fame: 2, selfTrust: 1, pressure: 1 }, data);
      next.log.push('【科协】你加入了科技创新者协会，之后每周可以来丽泽楼开会。');
      break;
    case 'join-student-union':
      next.flags.studentUnion = true;
      next.flags.club = true;
      applyEffects(next, { fame: 2, boundary: 1, pressure: 1 }, data);
      next.log.push('【学生会】你加入了学生会，之后每周可以来丽泽楼开会。');
      break;
    case 'meeting-tech':
      applyEffects(next, { fame: 1, energy: -1, pressure: -1, selfTrust: 1 }, data);
      next.counters.techMeetings = (next.counters.techMeetings ?? 0) + 1;
      next.log.push('【科协例会】你和协会的人过了一遍项目进度，技能与名声都在积累。');
      break;
    case 'meeting-union':
      applyEffects(next, { fame: 2, energy: -1, pressure: -1 }, data);
      next.counters.unionMeetings = (next.counters.unionMeetings ?? 0) + 1;
      next.counters.leadership = (next.counters.leadership ?? 0) + 1;
      next.log.push('【学生会例会】你对接了本周的班级与学院事务，组织和协调能力上升。');
      break;
    case 'physical-exam':
      applyEffects(next, { energy: -2, pressure: -2 }, data);
      next.flags[`physicalExam_${semester.id}`] = true;
      next.log.push('【体检】你按学校安排完成了体检，身体没什么大问题。');
      break;
    case 'volunteer-activity':
      applyEffects(next, { fame: 3, energy: -3, pressure: -2, selfTrust: 1 }, data);
      next.counters.volunteerWeeks = (next.counters.volunteerWeeks ?? 0) + 1;
      next.log.push('【公益活动】你在活动中心做了一周志愿者，认识了几个新面孔。');
      break;
    case 'grade-confirm': {
      const eligible = next.cumulativeGpa >= 3.2 && (next.counters.failedCount ?? 0) === 0;
      next.flags.gradeConfirmed = true;
      next.flags.graduateRecommend = eligible;
      next.log.push(
        eligible
          ? `【成绩确认】累计绩点 ${next.cumulativeGpa.toFixed(2)}、无挂科，你拿到了保研申请资格。`
          : `【成绩确认】累计绩点 ${next.cumulativeGpa.toFixed(2)}，暂时不满足保研名额的绩点与挂科要求。`
      );
      break;
    }
    default:
      applyEffects(next, action.effects ?? {}, data);
      next.log.push(`【${action.name}】${action.desc}`);
      break;
  }

  clampStats(next);
  syncRelations(next);
  return next;
}

export interface ChecklistItemStatus {
  id: 'campus-run' | 'morning-study' | 'evening-study';
  name: string;
  desc: string;
  allowed: boolean;
  reason: string;
  progress: string;
}

/** 学期清单：校园跑、早自习、晚自习，不占用计划卡。 */
export function checklistStatus(state: GameState, _data: GameData): ChecklistItemStatus[] {
  const week = state.week;
  const afterMilitary = week > 2;
  const withinStudyWindow = week >= 3 && week <= 12;
  const campusWeek = state.checklist.lastWeek['campus-run'] === week;
  const morningWeek = state.checklist.lastWeek['morning-study'] === week;
  const eveningWeek = state.checklist.lastWeek['evening-study'] === week;
  const phaseOK = state.phase === 'plan';
  const reasonPhase = phaseOK ? '' : '只有在周计划阶段才能完成清单';

  return [
    {
      id: 'campus-run',
      name: '校园跑',
      desc: '每周一次，计入本学期 7 次目标；跑满后学校会发奖励。',
      allowed: phaseOK && !campusWeek,
      reason: reasonPhase || (campusWeek ? '本周已经跑过了' : ''),
      progress: `${state.checklist.campusRun} / 7${state.checklist.campusRunRewarded ? '（已领奖）' : ''}`
    },
    {
      id: 'morning-study',
      name: '早自习',
      desc: '军训结束后至第 12 周开放，每周一次，换一点专注与自信。',
      allowed: phaseOK && afterMilitary && withinStudyWindow && !morningWeek,
      reason:
        reasonPhase ||
        (!afterMilitary ? '军训还没结束' : !withinStudyWindow ? '早自习只在第 3–12 周开放' : morningWeek ? '本周已经去过' : ''),
      progress: `本学期 ${state.checklist.morningStudy} 次`
    },
    {
      id: 'evening-study',
      name: '晚自习',
      desc: '军训结束后至第 12 周开放，每周一次，推进一点课程掌握。',
      allowed: phaseOK && afterMilitary && withinStudyWindow && !eveningWeek,
      reason:
        reasonPhase ||
        (!afterMilitary ? '军训还没结束' : !withinStudyWindow ? '晚自习只在第 3–12 周开放' : eveningWeek ? '本周已经去过' : ''),
      progress: `本学期 ${state.checklist.eveningStudy} 次`
    }
  ];
}

export function doChecklistItem(
  state: GameState,
  data: GameData,
  id: ChecklistItemStatus['id']
): GameState {
  const status = checklistStatus(state, data).find((item) => item.id === id);
  if (!status?.allowed) return state;
  const next = cloneState(state);
  const week = next.week;
  if (id === 'campus-run') {
    next.checklist.lastWeek['campus-run'] = week;
    next.checklist.campusRun += 1;
    next.counters.campusRunSemester = next.semesterIndex;
    next.counters.campusRun = next.checklist.campusRun;
    applyEffects(next, { pressure: -2, energy: -3, selfTrust: 1 }, data);
    next.log.push(`【校园跑】第 ${next.checklist.campusRun} 次；本学期至少需要 7 次。`);
    if (next.checklist.campusRun >= 7 && !next.checklist.campusRunRewarded) {
      next.checklist.campusRunRewarded = true;
      applyEffects(next, { fame: 3, money: 100 }, data);
      next.log.push('【校园跑】跑满 7 次，学校发了一点奖励，名声上升。');
    }
  } else if (id === 'morning-study') {
    next.checklist.lastWeek['morning-study'] = week;
    next.checklist.morningStudy += 1;
    applyEffects(next, { energy: -1, focus: 2, selfTrust: 1, pressure: -1 }, data);
    next.log.push('【早自习】你在空教室里背了一会儿单词，头脑清醒了一点。');
  } else {
    next.checklist.lastWeek['evening-study'] = week;
    next.checklist.eveningStudy += 1;
    applyWeeklyStudy(next, 1.5);
    applyEffects(next, { energy: -2, focus: 1, pressure: 1 }, data);
    next.log.push('【晚自习】你在图书馆坐到闭馆，课程掌握推进了一点。');
  }
  clampStats(next);
  return next;
}

export function planBlocker(state: GameState, data: GameData, planId: string): string | null {
  if (state.phase !== 'plan') return '当前不是计划阶段';
  const plan = data.plans.find((p) => p.id === planId);
  if (!plan) return '计划不存在';
  if (!evalCondition(state, plan.requires)) return '前置条件未满足';
  if (plan.repeatable === false && (state.planCounts[planId] ?? 0) > 0) return '该计划整个存档只能执行一次';
  const storyLock = planStoryLock(state, data, planId);
  if (storyLock) return storyLock;
  if (state.selected.includes(planId)) return null;
  return null;
}

export function togglePlan(state: GameState, data: GameData, planId: string): GameState {
  const next = cloneState(state);
  if (next.phase !== 'plan') return next;
  const index = next.selected.indexOf(planId);
  if (index >= 0) {
    next.selected.splice(index, 1);
    next.planLocations = normalizePlanLocations(next, data);
    return next;
  }
  const blocker = planBlocker(next, data, planId);
  if (blocker) return next;
  const capacity = planCapacity(next);
  if (capacity <= 0) return next;
  if (next.selected.length >= capacity) {
    // 剧情占掉一个行动位时，新计划替换唯一/最后一个自由位，而不是悄悄挤掉。
    next.selected[capacity - 1] = planId;
    next.planLocations = normalizePlanLocations(next, data);
    return next;
  }
  next.selected.push(planId);
  next.planLocations = normalizePlanLocations(next, data);
  return next;
}

/** 桌面周计划的 1 / 2 键：把计划直接放进主槽或副槽，仍走同一套计划校验。 */
export function planSlotBlocker(state: GameState, data: GameData, planId: string, slot: 0 | 1): string | null {
  if (state.phase !== 'plan') return '当前不是计划阶段';
  const plan = data.plans.find((p) => p.id === planId);
  if (!plan) return '计划不存在';
  if (!evalCondition(state, plan.requires)) return '前置条件未满足';
  if (plan.repeatable === false && (state.planCounts[planId] ?? 0) > 0) return '该计划整个存档只能执行一次';
  const storyLock = planStoryLock(state, data, planId);
  if (storyLock) return storyLock;
  const capacity = planCapacity(state);
  if (capacity <= 0) return state.story?.reason || '本周剧情占满了所有行动位';
  if (slot >= capacity) return '本周剧情占用了这个行动位';
  const existing = state.selected.indexOf(planId);
  if (existing === slot) return null;
  if (existing >= 0) {
    if (state.selected.length < 2) return slot === 1 ? '它已经是主计划，副计划请另选一个' : '先安排第二个计划，再交换主副';
    return null;
  }
  if (slot === 1 && state.selected.length === 0) return '先安排主计划，再选副计划';
  return null;
}

export function assignPlanSlot(state: GameState, data: GameData, planId: string, slot: 0 | 1): GameState {
  const next = cloneState(state);
  if (planSlotBlocker(next, data, planId, slot)) return next;
  const existing = next.selected.indexOf(planId);
  if (existing === slot) return next;
  if (existing >= 0) {
    // 两个槽都满了：交换主副，而不是把另一个计划挤掉。
    const [main, sub] = next.selected;
    next.selected = [sub, main];
    next.planLocations = normalizePlanLocations(next, data);
    return next;
  }
  if (slot === 0) {
    if (next.selected.length === 0) next.selected.push(planId);
    else next.selected[0] = planId;
    next.planLocations = normalizePlanLocations(next, data);
    return next;
  }
  if (next.selected.length === 1) next.selected.push(planId);
  else next.selected[1] = planId;
  next.planLocations = normalizePlanLocations(next, data);
  return next;
}

function clampStats(state: GameState): void {
  const keys: (keyof Stats)[] = ['energy', 'pressure', 'focus', 'selfTrust', 'boundary'];
  for (const key of keys) state.stats[key] = clamp(state.stats[key], 0, 100);
  state.stats.sleepDebt = clamp(state.stats.sleepDebt, 0, 8);
  state.stats.money = Math.max(0, Math.round(state.stats.money));
  state.stats.fame = clamp(state.stats.fame, -50, 100);
}

/** 名声值达到 20 / 50 / 85 时，对话带来的正向数值额外加成。 */
export function fameGainMultiplier(fame: number): number {
  if (fame >= 85) return 1.3;
  if (fame >= 50) return 1.2;
  if (fame >= 20) return 1.1;
  return 1;
}

/** 名声值低于 -10 时，对话带来的负向数值额外放大 10%。 */
export function fameLossMultiplier(fame: number): number {
  return fame <= -10 ? 1.1 : 1;
}

/** 名声值阈值对应的派生标记，供条件 DSL 与后续系统读取。 */
function syncFameFlags(state: GameState): void {
  const fame = state.stats.fame;
  state.flags.fame_20 = fame >= 20;
  state.flags.fame_50 = fame >= 50;
  state.flags.fame_70 = fame >= 70;
  state.flags.fame_85 = fame >= 85;
  state.flags.fame_100 = fame >= 100;
  state.flags.fameNeg_10 = fame <= -10;
  state.flags.fameNeg_20 = fame <= -20;
  state.flags.fameNeg_30 = fame <= -30;
  state.flags.fameNeg_40 = fame <= -40;
  state.flags.fameNeg_50 = fame <= -50;
  if (fame <= -50) {
    // 人品预警：所有人的友情值/爱情值归零。
    for (const rel of Object.values(state.relationshipStates)) {
      rel.affection = 0;
      rel.romance = 0;
    }
  }
}

const FAME_SCALED_KEYS = [
  'study',
  'english',
  'energy',
  'pressure',
  'focus',
  'selfTrust',
  'boundary',
  'money',
  'stability'
] as const;
const LOWER_IS_BETTER = new Set<string>(['pressure', 'sleepDebt']);

/** 「对话导致的其他数值」按名声档位缩放；fame 本身不参与缩放。 */
function scaleEffectsByFame(state: GameState, effects: Effects): Effects {
  const gain = fameGainMultiplier(state.stats.fame);
  const loss = fameLossMultiplier(state.stats.fame);
  if (gain === 1 && loss === 1) return effects;
  const out: Effects = { ...effects };
  for (const key of FAME_SCALED_KEYS) {
    const value = effects[key];
    if (typeof value !== 'number' || value === 0) continue;
    const beneficial = LOWER_IS_BETTER.has(key) ? value < 0 : value > 0;
    if (beneficial && gain > 1) out[key] = value * gain;
    else if (!beneficial && loss > 1) out[key] = value * loss;
  }
  if (effects.rel) {
    out.rel = {};
    for (const [id, value] of Object.entries(effects.rel)) {
      out.rel[id] = value > 0 ? value * gain : value < 0 ? value * loss : value;
    }
  }
  if (effects.relFields) {
    out.relFields = effects.relFields.map((item) => ({
      ...item,
      value: item.value > 0 ? item.value * gain : item.value < 0 ? item.value * loss : item.value
    }));
  }
  return out;
}

function applyWeeklyStudy(state: GameState, gain: number): void {
  const cap = state.semesterMasteryCap;
  for (const course of state.courses) {
    course.mastery = Math.min(course.baseMastery + cap, course.mastery + gain * 0.13);
    course.recentPractice = clamp(course.recentPractice + gain * 0.05, 0, 100);
    course.homework = clamp(course.homework + gain * 0.08, 0, 100);
    course.quiz = clamp(course.quiz + gain * 0.08, 0, 100);
  }
}

function applyEventStudy(state: GameState, points: number, target?: string): void {
  const cap = state.semesterMasteryCap;
  for (const course of state.courses) {
    if (target && target !== 'all' && course.id !== target) continue;
    course.mastery = Math.min(course.baseMastery + cap, course.mastery + points * 0.2);
    course.recentPractice = clamp(course.recentPractice + points * 0.2, 0, 100);
    course.homework = clamp(course.homework + points * 0.1, 0, 100);
    course.quiz = clamp(course.quiz + points * 0.1, 0, 100);
  }
}

function addMastery(state: GameState, courseId: string, points: number): void {
  const cap = state.semesterMasteryCap;
  for (const course of state.courses) {
    if (course.id !== courseId) continue;
    course.mastery = Math.min(course.baseMastery + cap, course.mastery + points);
    course.recentPractice = clamp(course.recentPractice + points * 0.5, 0, 100);
    course.quiz = clamp(course.quiz + points * 0.3, 0, 100);
  }
}

export function recordLedger(state: GameState, id: string): void {
  if (state.ledgerRecords.some((r) => r.id === id)) return;
  state.ledgerRecords.push({
    id,
    recordedSemester: state.semesterIndex,
    recordedWeek: state.week,
    status: 'pending'
  });
}

function applyExperience(state: GameState, effects: Effects, data?: GameData): void {
  for (const gain of effects.experience ?? []) {
    const def = data?.experiences.find((e) => e.id === gain.id);
    const existing = state.experiences.find((e) => e.id === gain.id);
    const level = clamp(Math.round(gain.level ?? 1), 0, def?.maxLevel ?? 3);
    const weeks = Math.max(1, Math.round(gain.weeks ?? 1));
    const evidence = clamp(Math.round(gain.evidence ?? 0), 0, 3);
    if (existing) {
      existing.level = Math.max(existing.level, level);
      existing.weeks = Math.max(existing.weeks, weeks);
      existing.evidence = Math.max(existing.evidence, evidence);
    } else {
      state.experiences.push({
        id: gain.id,
        name: def?.name ?? gain.id,
        type: def?.type ?? 'club',
        weeks,
        level,
        evidence,
        resumeWeight: def?.resumeWeight ?? 0.2,
        expiresAtSemester: def?.expiresAtSemester ?? 7,
        acquiredSemester: state.semesterIndex
      });
    }
  }
}

function recomputeCumulative(state: GameState): void {
  const credits = state.semesterRecords.reduce((sum, r) => sum + r.credits, 0);
  const points = state.semesterRecords.reduce((sum, r) => sum + r.gpa * r.credits, 0);
  const base = credits > 0 ? points / credits : state.cumulativeGpa;
  state.cumulativeGpa = round2(clamp(base + state.gpaAdjustment, 0, 4));
  state.totalCredits = Math.round(credits);
}

/* ---------- 道具、限次与骰子 ---------- */

export function findItem(data: GameData, id: string): ItemDef | null {
  return data.items.find((item) => item.id === id) ?? null;
}

export function itemCount(state: GameState, id: string): number {
  return Math.max(0, state.inventory[id] ?? 0);
}

function addItem(state: GameState, id: string, count = 1): void {
  state.inventory[id] = Math.max(0, (state.inventory[id] ?? 0) + count);
  if (state.inventory[id] <= 0) delete state.inventory[id];
}

/** 辣条：消耗一次「下次压力增加减少 0.5」。 */
function consumePressureReduction(state: GameState, value: number): number {
  if (value <= 0) return value;
  const reduce = Math.min(state.itemRuntime.pressureGainReduction, value);
  if (reduce <= 0) return value;
  state.itemRuntime.pressureGainReduction = round2(state.itemRuntime.pressureGainReduction - reduce);
  return round2(value - reduce);
}

/** 巧克力：目标下一次爱情值增加时额外补充。 */
function consumeRomanceBonus(state: GameState, charId: string): number {
  const bonus = state.itemRuntime.romanceBonus[charId] ?? 0;
  if (bonus <= 0) return 0;
  delete state.itemRuntime.romanceBonus[charId];
  return bonus;
}

function usageCount(state: GameState, key: string): number {
  const usage = state.itemUsage[key];
  if (!usage) return 0;
  return usage.turn === turnOf(state) ? usage.count : 0;
}

function bumpUsage(state: GameState, key: string): void {
  const turn = turnOf(state);
  const usage = state.itemUsage[key];
  if (!usage || usage.turn !== turn) state.itemUsage[key] = { count: 1, turn };
  else usage.count += 1;
}

export function itemUsageCount(state: GameState, itemId: string, targetId?: string): number {
  return usageCount(state, targetId ? `item:${itemId}:${targetId}` : `item:${itemId}`);
}

export function rollDiceValues(state: GameState, count: number): { dice: number[]; total: number; rngState: number } {
  let rngState = state.rngState;
  const dice: number[] = [];
  for (let i = 0; i < Math.max(1, Math.round(count)); i += 1) {
    const step = nextRandom(rngState);
    rngState = step.state;
    dice.push(1 + Math.min(5, Math.floor(step.value * 6)));
  }
  return { dice, total: dice.reduce((sum, value) => sum + value, 0), rngState };
}

function recordDice(
  state: GameState,
  id: string,
  title: string,
  dice: number[],
  outcome: string
): void {
  const total = dice.reduce((sum, value) => sum + value, 0);
  state.lastDice = { id, title, dice, total, outcome, turn: turnOf(state) };
  state.log.push(`【掷骰】${title}：${dice.join(' + ')} = ${total}。${outcome}`);
  if (state.log.length > 40) state.log.shift();
}

export function isGiftableTarget(data: GameData, charId: string, gender: 'male' | 'female'): boolean {
  const character = data.characters.find((c) => c.id === charId);
  if (!character || !character.relatable) return false;
  if (character.gender !== gender) return false;
  return character.type === 'roommate' || character.type === 'classmate' || character.type === 'org';
}

export interface ItemActionStatus {
  allowed: boolean;
  reason: string;
}

/** 商店购买。 */
export function buyItem(state: GameState, data: GameData, itemId: string): GameState {
  const item = findItem(data, itemId);
  if (!item || state.phase !== 'plan') return state;
  if (item.hidden || item.purchasable === false) return state;
  const owned = itemCount(state, itemId);
  if ((item.unique || item.permanent) && owned > 0) return state;
  if (state.stats.money < item.price) return state;
  const next = cloneState(state);
  next.stats.money = Math.max(0, next.stats.money - item.price);
  addItem(next, itemId, 1);
  next.flags.packagePending = true;
  if (item.id === 'concert-ticket') next.itemRuntime.ticketTurn = turnOf(next);
  next.log.push(`【购买】${item.name} ×1，花费 ${item.price} 元；快递已发往汇文楼驿站。`);
  clampStats(next);
  return next;
}

/** 背包里的道具是否可以使用 / 赠送。UI 与引擎共用。 */
export function itemActionStatus(
  state: GameState,
  data: GameData,
  itemId: string,
  targetId?: string
): ItemActionStatus {
  const item = findItem(data, itemId);
  if (!item) return { allowed: false, reason: '道具不存在' };
  if (state.phase !== 'plan') return { allowed: false, reason: '只有在每周计划阶段才能使用道具' };
  if (itemCount(state, itemId) <= 0) return { allowed: false, reason: '背包里没有这件道具' };
  if (!['drink', 'food', 'gift'].includes(item.kind)) {
    return { allowed: false, reason: '这件道具需要在对应场景使用' };
  }
  if (item.dailyLimit && usageCount(state, `item:${itemId}`) >= item.dailyLimit) {
    return { allowed: false, reason: `本周已经用过 ${item.dailyLimit} 次` };
  }
  if (item.giftTarget) {
    if (!targetId) return { allowed: false, reason: '需要选择赠送对象' };
    if (!isGiftableTarget(data, targetId, item.giftTarget)) {
      return {
        allowed: false,
        reason: item.giftTarget === 'female' ? '只能送给女性同学，且不能送给辅导员' : '只能送给男同学'
      };
    }
    if (item.targetWeeklyLimit && usageCount(state, `item:${itemId}:${targetId}`) >= item.targetWeeklyLimit) {
      return { allowed: false, reason: `同一对象本周已经收过 ${item.targetWeeklyLimit} 次` };
    }
  }
  return { allowed: true, reason: item.desc };
}

/** 使用或赠送道具；赠送对象由 targetId 指定。 */
export function useItem(state: GameState, data: GameData, itemId: string, targetId?: string): GameState {
  if (!itemActionStatus(state, data, itemId, targetId).allowed) return state;
  const item = findItem(data, itemId);
  if (!item) return state;
  const next = cloneState(state);
  addItem(next, itemId, -1);
  bumpUsage(next, `item:${itemId}`);
  if (targetId) bumpUsage(next, `item:${itemId}:${targetId}`);

  if (itemId === 'chocolate' && targetId) {
    next.itemRuntime.romanceBonus[targetId] = (next.itemRuntime.romanceBonus[targetId] ?? 0) + 3;
    const name = data.characters.find((c) => c.id === targetId)?.name ?? targetId;
    next.log.push(`【赠送】把巧克力送给${name}；对方下次爱情值增加时额外 +3%。`);
  } else if (itemId === 'pulse' && targetId) {
    addRelationField(next, targetId, 'affection', 1);
    const name = data.characters.find((c) => c.id === targetId)?.name ?? targetId;
    next.log.push(`【赠送】把脉动递给${name}；友情值 +1%。`);
  } else if (itemId === 'milk-tea') {
    next.itemRuntime.nightPressureRelief += 1;
    next.log.push('【道具】喝下香飘飘；今晚睡觉时额外减少 1 点压力。');
  } else if (itemId === 'latiao') {
    next.itemRuntime.pressureGainReduction = round2(next.itemRuntime.pressureGainReduction + 0.5);
    next.log.push('【道具】吃了辣条；下一次压力增加时增加值减少 0.5。');
  } else if (itemId === 'noodles') {
    next.itemRuntime.mealCredits += 1;
    const turn = turnOf(next);
    const streak =
      next.itemRuntime.noodleLastTurn === turn || next.itemRuntime.noodleLastTurn === turn - 1
        ? next.itemRuntime.noodleStreak + 1
        : 1;
    next.itemRuntime.noodleStreak = streak;
    next.itemRuntime.noodleLastTurn = turn;
    const roll = rollDiceValues(next, 1);
    next.rngState = roll.rngState;
    const value = roll.dice[0];
    const stomachache = streak >= 2 ? value % 2 === 1 : value === 1;
    if (stomachache) {
      applyEffects(next, { energy: -6, pressure: 4 }, data);
      next.flags.stomachache = true;
      recordDice(next, 'noodles', '方便面', roll.dice, `连续第 ${streak} 次，肚子疼，需要去医务室。`);
    } else {
      next.flags.stomachache = false;
      recordDice(next, 'noodles', '方便面', roll.dice, `连续第 ${streak} 次，没有闹肚子。`);
    }
  } else {
    applyEffects(next, item.effects ?? {}, data);
    next.log.push(`【道具】使用了${item.name}。`);
  }
  clampStats(next);
  syncRelations(next);
  return next;
}

/* ---------- 校园地点行动（含五处骰子） ---------- */

export interface CampusActionDef {
  id: string;
  name: string;
  site: string;
  desc: string;
  dice?: number;
}

export const CAMPUS_ACTIONS: CampusActionDef[] = [
  {
    id: 'dorm-visit',
    name: '串门',
    site: '18号公寓',
    desc: '掷 2 个骰子：<5 被宿管发现强制回寝室；>5 串寝成功并降低压力；=12 获得隐藏信息。',
    dice: 2
  },
  {
    id: 'walk',
    name: '在楼下散步',
    site: '26号公寓',
    desc: '掷 2 个骰子：<5 被熟人发现、名声下降；>5 遇到心仪对象，压力下降且爱情值增加；=12 获得隐藏信息。',
    dice: 2
  },
  {
    id: 'share-table',
    name: '拼桌',
    site: '图书馆',
    desc: '掷 1 个骰子：≤3 拼桌失败回宿舍；>3 拼桌成功，学业提升并少量增加名声。',
    dice: 1
  },
  {
    id: 'teacher-window',
    name: '教师窗口用餐',
    site: '食堂',
    desc: '需要教师饭卡。极低价格；累计进入 5 次后每次掷 1 骰，双数会被赶出并失去饭卡。',
    dice: 1
  },
  {
    id: 'lab-class',
    name: '丽泽楼上机',
    site: '丽泽楼',
    desc: '需要鞋套，进入机房时消耗一个。以实验效率修习学业。'
  },
  {
    id: 'old-building',
    name: '探索老教学楼',
    site: '老教学楼',
    desc: '需要老教学楼钥匙，且至少 5 位友情 30% 以上的同学同行。'
  },
  {
    id: 'concert',
    name: '看演唱会',
    site: '体育馆',
    desc: '需要当日购买的演唱会门票，约当前爱情值最高的女性朋友双人参加，大幅增加爱情值。'
  },
  {
    id: 'concert-gift',
    name: '把门票送给男性朋友',
    site: '体育馆',
    desc: '把演唱会门票送给一位男性朋友，大幅增加友情值。'
  },
  {
    id: 'ask-teacher-card',
    name: '帮戚姐整理资料',
    site: '辅导员办公室',
    desc: '友情达到 50% 后，戚姐会把教师饭卡借给你；仅限一次。'
  },
  {
    id: 'ask-old-key',
    name: '向宿管打听老教学楼',
    site: '宿舍楼',
    desc: '获得过隐藏信息后，宿管会告诉你老教学楼钥匙放在哪里；仅限一次。'
  }
];

export function campusActionStatus(
  state: GameState,
  data: GameData,
  actionId: string,
  targetId?: string
): ItemActionStatus {
  if (state.phase !== 'plan') return { allowed: false, reason: '只有在每周计划阶段才能行动' };
  const action = CAMPUS_ACTIONS.find((item) => item.id === actionId);
  if (!action) return { allowed: false, reason: '无效的校园行动' };
  if (action.id === 'dorm-visit' || action.id === 'walk' || action.id === 'share-table') {
    if (usageCount(state, `site:${actionId}`) > 0) return { allowed: false, reason: '本周已经做过这件事了' };
    return { allowed: true, reason: action.desc };
  }
  if (action.id === 'teacher-window') {
    if (itemCount(state, 'teacher-card') <= 0) return { allowed: false, reason: '还没有教师饭卡' };
    if (usageCount(state, `site:${actionId}`) > 0) return { allowed: false, reason: '本周已经在教师窗口吃过了' };
    return { allowed: true, reason: action.desc };
  }
  if (action.id === 'lab-class') {
    if (itemCount(state, 'shoe-cover') <= 0) return { allowed: false, reason: '没有鞋套，进不了机房' };
    if (usageCount(state, `site:${actionId}`) > 0) return { allowed: false, reason: '本周已经上过实验课了' };
    return { allowed: true, reason: action.desc };
  }
  if (action.id === 'old-building') {
    if (itemCount(state, 'old-key') <= 0) return { allowed: false, reason: '还没有老教学楼钥匙' };
    if (state.flags.oldBuildingExplored) return { allowed: false, reason: '老教学楼已经探索过了' };
    const friends = Object.values(state.relationshipStates).filter(
      (rel) =>
        rel.affection >= 30 &&
        (rel.type === 'roommate' || rel.type === 'classmate' || rel.type === 'org')
    ).length;
    if (friends < 5) return { allowed: false, reason: `至少需要 5 位友情 30% 以上的同学同行（当前 ${friends} 位）` };
    return { allowed: true, reason: action.desc };
  }
  if (action.id === 'concert') {
    if (itemCount(state, 'concert-ticket') <= 0) return { allowed: false, reason: '没有演唱会门票' };
    if (state.itemRuntime.ticketTurn !== turnOf(state)) return { allowed: false, reason: '门票不是当日购买的，已经作废' };
    if (usageCount(state, `site:${actionId}`) > 0) return { allowed: false, reason: '本周已经看过演唱会了' };
    return { allowed: true, reason: action.desc };
  }
  if (action.id === 'concert-gift') {
    if (itemCount(state, 'concert-ticket') <= 0) return { allowed: false, reason: '没有演唱会门票' };
    if (!targetId) return { allowed: false, reason: '需要选择一位男性朋友' };
    if (!isGiftableTarget(data, targetId, 'male')) return { allowed: false, reason: '只能送给男同学' };
    if (usageCount(state, `site:${actionId}`) > 0) return { allowed: false, reason: '本周已经送过门票了' };
    return { allowed: true, reason: action.desc };
  }
  if (action.id === 'ask-teacher-card') {
    if (state.flags.teacherCardObtained) return { allowed: false, reason: '已经拿过教师饭卡了' };
    const rel = state.relationshipStates.teacher;
    if (!rel || rel.affection < 50) return { allowed: false, reason: '戚姐还没有把饭卡借给你的理由（友情 50%）' };
    return { allowed: true, reason: action.desc };
  }
  if (action.id === 'ask-old-key') {
    if (state.flags.oldKeyObtained) return { allowed: false, reason: '已经打听过钥匙的下落了' };
    if ((state.counters.info ?? 0) < 1) return { allowed: false, reason: '还没有获得任何隐藏信息' };
    return { allowed: true, reason: action.desc };
  }
  return { allowed: false, reason: '暂不可用' };
}

function highestRomanceFemale(state: GameState, data: GameData): string | null {
  let best: { id: string; romance: number } | null = null;
  for (const character of data.characters) {
    if (!character.relatable || character.gender !== 'female' || character.type === 'family' || character.type === 'mentor') {
      continue;
    }
    const rel = state.relationshipStates[character.id];
    if (!rel) continue;
    if (!best || rel.romance > best.romance) best = { id: character.id, romance: rel.romance };
  }
  return best?.id ?? null;
}

export function doCampusAction(
  state: GameState,
  data: GameData,
  actionId: string,
  targetId?: string
): GameState {
  if (!campusActionStatus(state, data, actionId, targetId).allowed) return state;
  const action = CAMPUS_ACTIONS.find((item) => item.id === actionId);
  if (!action) return state;
  const next = cloneState(state);
  bumpUsage(next, `site:${actionId}`);

  if (actionId === 'dorm-visit' || actionId === 'walk' || actionId === 'share-table') {
    const roll = rollDiceValues(next, action.dice ?? 2);
    next.rngState = roll.rngState;
    const total = roll.total;
    if (actionId === 'dorm-visit') {
      if (total === 12) {
        next.counters.info = (next.counters.info ?? 0) + 1;
        next.flags.hiddenInfo = true;
        applyEffects(next, { pressure: -3 }, data);
        recordDice(next, actionId, '串门', roll.dice, '你混进了别的寝室，还听到了些有用的消息。隐藏信息 +1。');
      } else if (total > 5) {
        applyEffects(next, { pressure: -3 }, data);
        recordDice(next, actionId, '串门', roll.dice, '串寝成功，压力下降。');
      } else if (total === 5) {
        recordDice(next, actionId, '串门', roll.dice, '平局：没有成功，也没有被记名。');
      } else {
        recordDice(next, actionId, '串门', roll.dice, '被宿管发现，强制回了寝室。');
      }
    } else if (actionId === 'walk') {
      if (total === 12) {
        next.counters.info = (next.counters.info ?? 0) + 1;
        next.flags.hiddenInfo = true;
        applyEffects(next, { pressure: -3 }, data);
        const target = next.crushTargetId ?? next.partnerId ?? highestRomanceFemale(next, data);
        if (target) addRelationField(next, target, 'romance', 2);
        recordDice(next, actionId, '散步', roll.dice, '你在楼下遇到了心仪的人，还听到了些隐藏消息。隐藏信息 +1。');
      } else if (total > 5) {
        applyEffects(next, { pressure: -3 }, data);
        const target = next.crushTargetId ?? next.partnerId ?? highestRomanceFemale(next, data);
        if (target) addRelationField(next, target, 'romance', 2);
        recordDice(next, actionId, '散步', roll.dice, target ? '遇到了心仪对象，压力下降，爱情值上升。' : '散了一圈，压力下降。');
      } else if (total === 5) {
        recordDice(next, actionId, '散步', roll.dice, '平局：什么也没发生。');
      } else {
        applyEffects(next, { fame: -2 }, data);
        recordDice(next, actionId, '散步', roll.dice, '被熟人撞见，名声下降。');
      }
    } else {
      if (total <= 3) {
        recordDice(next, actionId, '拼桌', roll.dice, '拼桌失败，只能回宿舍。');
      } else {
        applyEffects(next, { study: 2, fame: 1 }, data);
        recordDice(next, actionId, '拼桌', roll.dice, '拼桌成功，学业提升，名声小幅增加。');
      }
    }
  } else if (actionId === 'teacher-window') {
    const moneyCfg = data.config.money;
    applyEffects(next, { money: -2, pressure: -1 }, data);
    next.itemRuntime.teacherCardVisits += 1;
    const visits = next.itemRuntime.teacherCardVisits;
    next.log.push(`【教师窗口】第 ${visits} 次用餐（约 ${Math.min(moneyCfg.mealPrice, 2)} 元）。`);
    if (visits >= 5) {
      const roll = rollDiceValues(next, 1);
      next.rngState = roll.rngState;
      const even = roll.dice[0] % 2 === 0;
      if (even) {
        addItem(next, 'teacher-card', -1);
        next.flags.teacherCardLost = true;
        recordDice(next, actionId, '教师窗口', roll.dice, '被赶出教师食堂，失去了教师饭卡。');
      } else {
        recordDice(next, actionId, '教师窗口', roll.dice, '阿姨看了你一眼，没有赶你走。');
      }
    }
  } else if (actionId === 'lab-class') {
    addItem(next, 'shoe-cover', -1);
    applyEffects(next, { study: 2, pressure: 2 }, data);
    next.log.push('【丽泽楼】套上鞋套进了机房，完成了一次实验。');
  } else if (actionId === 'old-building') {
    next.flags.oldBuildingExplored = true;
    next.counters.info = (next.counters.info ?? 0) + 1;
    next.flags.hiddenInfo = true;
    applyEffects(next, { selfTrust: 2, pressure: -2 }, data);
    next.log.push('【老教学楼】五个人打着手电进去转了一圈，发现了一些旧东西。隐藏信息 +1。');
  } else if (actionId === 'concert') {
    const target = highestRomanceFemale(next, data);
    addItem(next, 'concert-ticket', -1);
    if (target) {
      addRelationField(next, target, 'romance', 10);
      const name = data.characters.find((c) => c.id === target)?.name ?? target;
      applyEffects(next, { pressure: -4 }, data);
      next.log.push(`【演唱会】你和${name}挤在人群里看完了整场，爱情值大幅上升。`);
    } else {
      applyEffects(next, { pressure: -2 }, data);
      next.log.push('【演唱会】你一个人看完了整场，票没有浪费，但也没有特别的人。');
    }
  } else if (actionId === 'concert-gift' && targetId) {
    addItem(next, 'concert-ticket', -1);
    addRelationField(next, targetId, 'affection', 8);
    const name = data.characters.find((c) => c.id === targetId)?.name ?? targetId;
    next.log.push(`【赠票】你把演唱会门票送给了${name}，友情值大幅上升。`);
  } else if (actionId === 'ask-teacher-card') {
    addItem(next, 'teacher-card', 1);
    next.flags.teacherCardObtained = true;
    next.log.push('【教师饭卡】戚姐把饭卡借给了你，教师窗口开放。');
  } else if (actionId === 'ask-old-key') {
    addItem(next, 'old-key', 1);
    next.flags.oldKeyObtained = true;
    next.log.push('【老教学楼钥匙】宿管告诉你钥匙放在哪里；老教学楼探索开放。');
  }

  clampStats(next);
  syncRelations(next);
  return next;
}

export function applyEffects(state: GameState, effects: Effects = {}, data?: GameData): void {
  for (const key of ['energy', 'pressure', 'focus', 'selfTrust', 'boundary', 'fame'] as const) {
    const value = effects[key];
    if (typeof value !== 'number') continue;
    const delta = key === 'pressure' ? consumePressureReduction(state, value) : value;
    state.stats[key] += delta;
    if (key === 'pressure') pressureTrace?.(pressureCallerTag(), delta);
  }
  // 小钱钱归零进入警戒；警戒状态下再次扣款触发强制读档。
  if (typeof effects.money === 'number' && effects.money !== 0) {
    if (effects.money < 0 && state.stats.money <= 0) {
      state.flags.forceReload = true;
      state.log.push('【警戒】小钱钱已经归零，再次扣款触发了强制读档。');
    } else {
      state.stats.money += effects.money;
      if (state.stats.money <= 0) state.flags.moneyWarning = true;
      else state.flags.moneyWarning = false;
    }
  }
  if (typeof effects.sleep === 'number') state.stats.sleepDebt += effects.sleep;
  clampStats(state);
  syncFameFlags(state);
  if (typeof effects.study === 'number' && effects.study !== 0) {
    applyEventStudy(state, effects.study, effects.target);
  }
  if (typeof effects.stability === 'number' && effects.stability !== 0) {
    for (const course of state.courses) {
      if (effects.target && effects.target !== 'all' && course.id !== effects.target) continue;
      course.stability = clamp(course.stability + effects.stability, 0, 100);
    }
  }
  if (typeof effects.english === 'number') {
    state.counters.english = (state.counters.english ?? 0) + effects.english;
    const languageIds = data
      ? data.courses.filter((c) => c.type === 'language' && state.courses.some((s) => s.id === c.id)).map((c) => c.id)
      : ['english'];
    for (const id of languageIds) addMastery(state, id, effects.english);
  }
  // 名声低于 -40：所有人的友情值/爱情值无法增加，但仍可减少。
  const relFrozen = state.stats.fame <= -40;
  if (effects.rel) {
    for (const [id, value] of Object.entries(effects.rel)) {
      ensureRelation(state, id);
      const delta = relFrozen && value > 0 ? 0 : value;
      state.relationshipStates[id].affection = clamp(state.relationshipStates[id].affection + delta, 0, 100);
    }
  }
  for (const rf of effects.relFields ?? []) {
    ensureRelation(state, rf.id);
    const rel = state.relationshipStates[rf.id];
    const frozen =
      relFrozen &&
      (rf.field === 'affection' || rf.field === 'romance') &&
      rf.value > 0;
    const locked = rf.field === 'romance' && rf.value > 0 && !canRomanceGrow(state, rf.id);
    let delta = frozen || locked ? 0 : rf.value;
    if (rf.field === 'romance' && delta > 0) delta += consumeRomanceBonus(state, rf.id);
    rel[rf.field] = clamp(rel[rf.field] + delta, 0, 100);
  }
  if (effects.flags) {
    for (const [flag, value] of Object.entries(effects.flags)) state.flags[flag] = value;
  }
  if (effects.unflag) {
    for (const flag of effects.unflag) state.flags[flag] = false;
  }
  if (effects.strategy) state.strategy = effects.strategy;
  if (effects.counter) {
    for (const [key, value] of Object.entries(effects.counter)) {
      state.counters[key] = (state.counters[key] ?? 0) + value;
    }
  }
  if (typeof effects.gpaDelta === 'number') {
    state.gpaAdjustment = round2(state.gpaAdjustment + effects.gpaDelta);
    recomputeCumulative(state);
  }
  applyExperience(state, effects, data);
  for (const id of effects.ledger ?? []) recordLedger(state, id);
  if (effects.promise) {
    const madeTurn = turnOf(state);
    const id = effects.promise.id ?? `${effects.promise.who}:${madeTurn}:${(state.promises ?? []).length}`;
    const promises = state.promises ?? (state.promises = []);
    if (!promises.some((p) => p.id === id)) {
      const weeks = effects.promise.weeks ?? 1;
      promises.push({
        id,
        who: effects.promise.who,
        text: effects.promise.text,
        madeTurn,
        dueTurn: madeTurn + weeks,
        status: 'open',
        sourceEventId: state.currentEvent ?? undefined
      });
      state.log.push(`【承诺】你答应了${effects.promise.who}：${effects.promise.text}（${weeks} 周内）。`);
    }
  }
  if (effects.promiseResult) {
    const record = (state.promises ?? []).find((p) => p.id === effects.promiseResult?.id);
    if (record && record.status === 'open') {
      record.status = effects.promiseResult.status;
      record.resolvedTurn = turnOf(state);
      const label = effects.promiseResult.status === 'kept' ? '兑现' : effects.promiseResult.status === 'broken' ? '食言' : '错过';
      state.log.push(`【承诺】${record.text} → ${label}。`);
    }
  }
  clampStats(state);
  syncFameFlags(state);
  syncRelations(state);
}

function snapshot(state: GameState): Snapshot {
  return {
    stats: { ...state.stats },
    relations: { ...state.relations },
    courses: state.courses.map((c) => ({ id: c.id, mastery: c.mastery, stability: c.stability }))
  };
}

export function diffSnapshots(before: Snapshot, after: Snapshot): StatDiff {
  const stats: StatDiff['stats'] = {};
  for (const key of Object.keys(after.stats) as (keyof Stats)[]) {
    const delta = after.stats[key] - before.stats[key];
    if (Math.abs(delta) >= 0.05) stats[key] = delta;
  }
  const rel: Record<string, number> = {};
  for (const key of Object.keys(after.relations)) {
    const delta = after.relations[key] - (before.relations[key] ?? after.relations[key]);
    if (Math.abs(delta) >= 0.05) rel[key] = delta;
  }
  const mastery: Record<string, number> = {};
  const stability: Record<string, number> = {};
  for (const course of after.courses) {
    const old = before.courses.find((c) => c.id === course.id);
    const delta = course.mastery - (old ? old.mastery : course.mastery);
    if (Math.abs(delta) >= 0.05) mastery[course.id] = delta;
    const stabilityDelta = (course.stability ?? 0) - (old?.stability ?? 0);
    if (Math.abs(stabilityDelta) >= 0.05) stability[course.id] = stabilityDelta;
  }
  return { stats, rel, mastery, stability };
}

function eventReqOK(state: GameState, event: EventDef): boolean {
  if (event.requirements && !evalCondition(state, event.requirements)) return false;
  if (!event.req) return true;
  if (event.req.flags && !event.req.flags.every((flag) => state.flags[flag])) return false;
  if (event.req.notFlags && event.req.notFlags.some((flag) => state.flags[flag])) return false;
  if (event.req.minRel) {
    for (const [id, min] of Object.entries(event.req.minRel)) {
      if ((state.relations[id] ?? 0) < min) return false;
    }
  }
  return true;
}

/** 计划组 ↔ 事件选项证据域：两者都使用 学业/人际/生存/生计/自我。 */
export function effectsDomains(effects: Effects): string[] {
  const out = new Set<string>();
  if ((effects.study ?? 0) > 0 || (effects.english ?? 0) > 0) out.add('学业');
  if ((effects.money ?? 0) > 0 || (effects.counter?.partTimeWeeks ?? 0) > 0) out.add('生计');
  if ((effects.energy ?? 0) > 0 || (effects.sleep ?? 0) < 0 || (effects.pressure ?? 0) < 0) out.add('生存');
  if ((effects.selfTrust ?? 0) > 0 || (effects.boundary ?? 0) > 0 || (effects.focus ?? 0) > 0) out.add('自我');
  if (Object.values(effects.rel ?? {}).some((v) => v > 0)) out.add('人际');
  if ((effects.relFields ?? []).some((r) => (r.field === 'affection' || r.field === 'romance') && r.value > 0)) {
    out.add('人际');
  }
  return [...out];
}

export function planCostEffects(effects: Effects): Effects {
  const cost: Effects = {};
  for (const key of ['energy', 'focus', 'selfTrust', 'boundary', 'money', 'fame'] as const) {
    const value = effects[key];
    if (typeof value === 'number' && value < 0) cost[key] = value;
  }
  if (typeof effects.pressure === 'number' && effects.pressure > 0) cost.pressure = effects.pressure;
  if (typeof effects.sleep === 'number' && effects.sleep > 0) cost.sleep = effects.sleep;
  if (effects.rel) {
    const rel = Object.fromEntries(Object.entries(effects.rel).filter(([, v]) => v < 0));
    if (Object.keys(rel).length) cost.rel = rel;
  }
  const relFields = (effects.relFields ?? []).filter((r) => r.value < 0);
  if (relFields.length) cost.relFields = relFields;
  return cost;
}

function planGainEffects(effects: Effects, tier: number): Effects {
  const gain: Effects = {};
  for (const key of ['energy', 'focus', 'selfTrust', 'boundary', 'money', 'fame', 'stability', 'english'] as const) {
    const value = effects[key];
    if (typeof value === 'number' && value > 0) gain[key] = value * tier;
  }
  if (typeof effects.pressure === 'number' && effects.pressure < 0) gain.pressure = effects.pressure * tier;
  if (typeof effects.sleep === 'number' && effects.sleep < 0) gain.sleep = effects.sleep * tier;
  if (typeof effects.gpaDelta === 'number' && effects.gpaDelta > 0) gain.gpaDelta = effects.gpaDelta * tier;
  if (effects.rel) {
    const rel = Object.fromEntries(Object.entries(effects.rel).filter(([, v]) => v > 0).map(([k, v]) => [k, v * tier]));
    if (Object.keys(rel).length) gain.rel = rel;
  }
  const relFields = (effects.relFields ?? []).filter((r) => r.value > 0).map((r) => ({ ...r, value: r.value * tier }));
  if (relFields.length) gain.relFields = relFields;
  if (effects.flags) gain.flags = effects.flags;
  if (effects.unflag) gain.unflag = effects.unflag;
  if (effects.counter) gain.counter = effects.counter;
  if (effects.experience) gain.experience = effects.experience;
  if (effects.ledger) gain.ledger = effects.ledger;
  if (effects.promise) gain.promise = effects.promise;
  if (effects.promiseResult) gain.promiseResult = effects.promiseResult;
  return gain;
}

/**
 * 周末兑现：用本周事件选项留下的证据判定主/副计划完成度。
 * 主计划与副计划均为 1 条证据即完成；未兑现的学习计划保留 25% 保底。
 */
function settlePlanFulfillment(state: GameState, data: GameData): void {
  const plans = state.weekPlans
    .map((id) => data.plans.find((p) => p.id === id))
    .filter((p): p is PlanDef => Boolean(p));
  if (!plans.length) return;
  const evidence = state.weekEvidence ?? [];
  const tiers: Record<string, number> = {};
  const hitsMap: Record<string, number> = {};
  let studyWeight = 0;
  let studyCredit = 0;
  plans.forEach((plan) => {
    const hits = evidence.filter((d) => d === plan.group).length;
    const tier = hits >= 1 ? 1 : 0;
    tiers[plan.id] = tier;
    hitsMap[plan.id] = hits;
    const study = plan.effects.study ?? 0;
    if (study > 0) {
      studyWeight += study;
      studyCredit += study * (tier > 0 ? 1 : 0.25);
    }
  });
  state.weekPlanTiers = tiers;
  const studyTier = studyWeight > 0 ? studyCredit / studyWeight : 0;
  if (state.weekStudy > 0 && studyTier > 0) applyWeeklyStudy(state, state.weekStudy * studyTier);
  for (const plan of plans) {
    const tier = tiers[plan.id] ?? 0;
    if (tier > 0) applyEffects(state, planGainEffects(plan.effects, tier), data);
    const label = tier >= 1 ? '完成' : '未完成';
    const fallback =
      tier === 0 && (plan.effects.study ?? 0) > 0 ? '，学习保底 25%' : '';
    state.log.push(`【计划兑现】${plan.name}：${label}（${plan.group}证据 ${hitsMap[plan.id] ?? 0} 条${fallback}）`);
  }
}

/** 承诺到期未结算：标记 missed，并留下可供后续事件引用的 flag。 */
function settlePromises(state: GameState): void {
  const turn = turnOf(state);
  for (const promise of state.promises ?? []) {
    if (promise.status !== 'open' || turn <= promise.dueTurn) continue;
    promise.status = 'missed';
    promise.resolvedTurn = turn;
    state.flags[`promiseMissed_${promise.id}`] = true;
    state.log.push(`【承诺】对${promise.who}的承诺「${promise.text}」到期未兑现。`);
  }
}

/** 事件调度：同一种子 + 同一存档状态，选中的事件必然一致。 */
export function pickEvent(state: GameState, data: GameData): { eventId: string; rngState: number } {
  const semester = semesterOf(state, data);
  // 强制事件优先：军训、期中/期末周等，先到先触发，不进入随机池。
  const forced = data.events.find(
    (e) =>
      e.semesterId === semester.id &&
      e.forced &&
      !state.seen[e.id] &&
      state.week >= e.weeks[0] &&
      state.week <= e.weeks[1] &&
      eventReqOK(state, e)
  );
  if (forced) return { eventId: forced.id, rngState: state.rngState };
  const semesterEvents = data.events.filter(
    (e) => e.semesterId === semester.id && !e.forced && !state.seen[e.id] && eventReqOK(state, e)
  );
  const pool = semesterEvents.filter((e) => state.week >= e.weeks[0] && state.week <= e.weeks[1]);
  // 周区间留空时退回到本学期尚未触发的事件，避免单局重复与兜底事件滥用。
  const candidates = pool.length > 0 ? pool : semesterEvents;
  if (candidates.length === 0) return { eventId: data.fillerEvent.id, rngState: state.rngState };
  const rng = nextRandom(state.rngState);
  // 加权随机：未配置 weight 时等价于等概率；上周计划会提高同域事件的出现概率。
  const planTags = state.lastPlanTags ?? [];
  const weights = candidates.map((e) => {
    const base = Math.max(0.01, e.weight ?? 1);
    if (!planTags.length) return base;
    const domains = new Set(e.choices.flatMap((c) => effectsDomains(c.effects)));
    const hits = planTags.filter((t) => domains.has(t)).length;
    return base * (1 + 0.45 * hits);
  });
  const total = weights.reduce((sum, w) => sum + w, 0);
  let roll = rng.value * total;
  let index = 0;
  for (; index < candidates.length - 1; index += 1) {
    roll -= weights[index];
    if (roll < 0) break;
  }
  return { eventId: candidates[index].id, rngState: rng.state };
}

function buildWeekLine(state: GameState, data: GameData): string {
  const base = state.weekStart ? state.weekStart.stats : state.stats;
  const names: Record<string, string> = {
    energy: '精力',
    pressure: '压力',
    focus: '专注',
    selfTrust: '自信',
    boundary: '边界',
    fame: '名声'
  };
  const parts: string[] = [];
  for (const [key, label] of Object.entries(names)) {
    const delta = Math.round(state.stats[key as keyof Stats] - base[key as keyof Stats]);
    if (delta !== 0) parts.push(`${label} ${delta > 0 ? '+' : ''}${delta}`);
  }
  const moneyDelta = Math.round(state.stats.money - base.money);
  if (moneyDelta !== 0) parts.push(`金钱 ${moneyDelta > 0 ? '+' : ''}${moneyDelta}`);
  if (parts.length === 0) parts.push('状态平稳');
  const planNames = state.weekPlans
    .map((id, index) => {
      const name = data.plans.find((p) => p.id === id)?.name ?? id;
      const venue = planLocationLabel(state, index as 0 | 1);
      return venue ? `${name}（${venue}）` : name;
    })
    .join(' / ');
  const event = data.events.find((e) => e.id === state.currentEvent);
  const window = data.windows.find((w) => w.id === state.weekWindowId);
  const semester = semesterOf(state, data);
  const action = window ? `窗口：${window.title}` : state.weekInfoId ? '打听情报' : '系统补位';
  return `${semester.shortName} 第${state.week}周｜${planNames || '—'}｜${action}｜${parts.join(' · ')}｜计划学习 ${round1(
    state.weekStudy
  )}｜${event ? event.title : '事件'}`;
}

function resetWeekFields(state: GameState): void {
  state.selected = [];
  state.weekAction = null;
  state.weekStart = null;
  state.weekStudy = 0;
  state.weekPlans = [];
  state.planLocations = [null, null];
  state.mealPlan = 'A';
  state.weekWindowId = null;
  state.weekInfoId = null;
  state.currentEvent = null;
  state.eventResult = null;
  state.checkpoint = null;
  state.weekLine = '';
  state.story = null;
  state.weekEventInterrupt = false;
  state.weekEvidence = [];
  state.weekPlanTiers = {};
}

/* ---------- 节点周模式（S1） ---------- */

export function nodeModeActive(state: GameState, data: GameData): boolean {
  if (!state.nodeMode) return false;
  return data.nodes.some((node) => node.semester === semesterOf(state, data).id);
}

function semesterNodes(data: GameData, semesterId: string): NodeDef[] {
  return data.nodes.filter((n) => n.semester === semesterId);
}

/** 节点对应的校历周：Σ 当前节点及之前节点的 elapsedWeeks，末节点落在期末周。 */
function nodeWeekFor(nodes: NodeDef[], index: number, semester: SemesterDef): number {
  let elapsed = 0;
  for (let i = 0; i <= index && i < nodes.length; i += 1) elapsed += nodes[i].elapsedWeeks;
  return Math.min(semester.weeks, 1 + elapsed);
}

/** 流逝管线：节点之间按 elapsedWeeks 一次性补结算。不消耗 rng.event，也不参与槽位分配。 */
function runFlowWeeks(state: GameState, data: GameData, weeks: number): void {
  for (let i = 0; i < weeks; i += 1) {
    state.week += 1;
    settleWeekBase(state, data);
  }
}

/** 课表自动结算：出勤与课程进度。节点开场第 2 步，必须早于计划选择。 */
function settleSchedule(state: GameState): void {
  for (const course of state.courses) {
    course.attendance = clamp(course.attendance + 2, 0, 100);
    course.recentPractice = clamp(course.recentPractice + 1, 0, 100);
  }
}

/** 只让排播表注册过的事件参与 thread 到期结算，避免未排期的事件被误判为错过。 */
function scheduledEventIds(data: GameData): Set<string> {
  const ids = new Set<string>();
  for (const node of data.nodes) {
    for (const id of Object.values(node.events ?? {})) {
      if (typeof id === 'string' && id.length > 0) ids.add(id);
    }
  }
  return ids;
}

/** thread 到期未渲染 → missed：事实层 report，可回填的入队，不可回填的直接记年鉴。 */
function settleDueThreads(state: GameState, data: GameData, node: NodeDef): void {
  const scheduled = scheduledEventIds(data);
  const refs = Object.values(state.nodeLog.slots);
  const touched = new Set(
    refs.map((ref) => ref.threadId).filter((id): id is string => typeof id === 'string' && id.length > 0)
  );
  const handled = new Set<string>();
  for (const event of data.events) {
    if (event.semesterId !== node.semester) continue;
    if (!event.threadId || !event.id) continue;
    if (event.threadDueNode !== node.id) continue;
    if (!scheduled.has(event.id)) continue;
    if (touched.has(event.threadId) || handled.has(event.threadId)) continue;
    if (state.closedThreads.includes(event.threadId)) continue;
    handled.add(event.threadId);
    settleMiss(state, {
      threadId: event.threadId,
      eventId: event.id,
      nodeId: node.id,
      semesterId: node.semester,
      family: threadFamily(event.threadId),
      replayable: event.replayable !== false,
      text: event.title,
      yearbookText: event.yearbookText ?? event.title
    });
  }
}

/**
 * 节点开场过渡带（顺序不可交换）：
 * elapsedWeeks 推进 → 课表自动结算 → 关系衰减 → 队列合并 → 回填呈现 → 进入计划选择。
 * 回填不占事件位与计划槽，UI 也不排成可选卡片。
 */
function openNodeTransition(state: GameState, data: GameData, node: NodeDef): void {
  const semester = semesterOf(state, data);
  settleSchedule(state);
  relationDecay(state, data);
  settleDueThreads(state, data, node);
  const merged = mergeQueue(state, semester.id);
  const head = state.missQueue[0] ?? null;
  state.nodeTransition = {
    nodeId: node.id,
    order: ['elapsedWeeks', 'schedule', 'decay', 'mergeQueue', 'backfill', 'plan'],
    backfill: head
      ? { threadId: head.threadId, eventId: head.eventId, text: head.text || head.yearbookText }
      : null,
    catchUpDone: false,
    tagHint: null,
    merged: merged.merged.length > 0,
    merges: merged.merged
  };
  if (merged.merged.length > 0) state.log.push('【年鉴】两条错过已合并为一条摘要。');
  if (state.nodeTransition.backfill) {
    state.log.push(`【回填】${state.nodeTransition.backfill.text}`);
  }
  state.nodeSnapshot = null;
}

function enterNextNode(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  const semester = semesterOf(next, data);
  const nodes = semesterNodes(data, semester.id);
  next.nodeIndex += 1;
  const node = nodes[next.nodeIndex];
  if (node) {
    // 流逝只补到校历最后一周，避免末节点越过 14 周；总结算周数与旧流程一致。
    runFlowWeeks(next, data, Math.min(node.elapsedWeeks, semester.weeks - next.week));
  }
  next.week = nodeWeekFor(nodes, next.nodeIndex, semester);
  next.nodeEventQueue = [];
  next.selected = [];
  next.weekAction = null;
  resetWeekFields(next);
  if (node) openNodeTransition(next, data, node);
  next.phase = 'plan';
  return next;
}

export function windowInfo(state: GameState, def: WindowDef): number {
  return state.windows[def.id]?.info ?? def.baseInfo;
}

export function windowStatus(state: GameState, def: WindowDef): string {
  return state.windows[def.id]?.status ?? 'open';
}

export function windowAvailable(state: GameState, data: GameData, def: WindowDef): boolean {
  if (def.semesterId !== semesterOf(state, data).id) return false;
  if (windowStatus(state, def) !== 'open') return false;
  if (state.week < def.startWeek || state.week > def.endWeek) return false;
  if (windowInfo(state, def) < 1) return false;
  if (!evalCondition(state, def.requires)) return false;
  const limit = data.config.windowGroupLimits[def.group] ?? 1;
  const used = data.windows.filter(
    (w) => w.semesterId === def.semesterId && w.group === def.group && windowStatus(state, w) === 'done'
  ).length;
  return used < limit;
}

export function selectWindow(state: GameState, data: GameData, id: string): GameState {
  const next = cloneState(state);
  if (next.phase !== 'plan') return next;
  const def = data.windows.find((w) => w.id === id);
  if (!def || !windowAvailable(next, data, def)) return next;
  if (next.weekAction?.type === 'window' && next.weekAction.id === id) {
    next.weekAction = null;
  } else {
    next.weekAction = { type: 'window', id };
  }
  return next;
}

export function selectInfo(state: GameState, data: GameData, id: string): GameState {
  const next = cloneState(state);
  if (next.phase !== 'plan') return next;
  const def = data.windows.find((w) => w.id === id && w.semesterId === semesterOf(next, data).id);
  if (!def || windowStatus(next, def) !== 'open') return next;
  if (windowInfo(next, def) >= 3) return next;
  if (next.weekAction?.type === 'info' && next.weekAction.id === id) {
    next.weekAction = null;
  } else {
    next.weekAction = { type: 'info', id };
  }
  return next;
}

function settleExpiredWindows(state: GameState, data: GameData): void {
  // 节点周制没有旧周窗口的参与入口：若仍按周结算，会把所有窗口判为错过并触发 missEffects
  // （例如开题未过 → proposalFailed → thesisFail），导致结局被硬门槛永久遮蔽。
  if (state.nodeMode) return;
  const semester = semesterOf(state, data);
  for (const def of data.windows) {
    if (def.semesterId !== semester.id) continue;
    const st = state.windows[def.id];
    if (!st || st.status !== 'open') continue;
    if (def.endWeek > state.week) continue;
    st.status = 'missed';
    st.resolvedWeek = state.week;
    state.counters.missedWindows = (state.counters.missedWindows ?? 0) + 1;
    applyEffects(state, def.missEffects, data);
    state.log.push(`【错过】${def.title}：${def.missText}`);
  }
}

function relationDecay(state: GameState, data: GameData): void {
  const turn = turnOf(state);
  /** 只有真正在意的人沉默才扣压力：亲密度阈值 + 每节点最多 4 次。 */
  const SILENCE_AFFECTION = 50;
  const SILENCE_LIMIT = 4;
  let silenceWrites = 0;
  for (const rel of Object.values(state.relationshipStates)) {
    const type = data.relations.types.find((t) => t.type === rel.type);
    const silent = Math.max(0, turn - rel.lastContactTurn);
    if (type && silent >= type.contactGraceWeeks) {
      rel.affection = clamp(rel.affection - type.decay.affection * (1 - type.proximity), 0, 100);
      rel.trust = clamp(rel.trust - type.decay.trust * (1 - type.proximity), 0, 100);
      if (rel.type !== 'lover') rel.tension = clamp(rel.tension + type.decay.tension, 0, 100);
      if (type.pressureIfSilent && silent > 4 && rel.affection >= SILENCE_AFFECTION && silenceWrites < SILENCE_LIMIT) {
        const silenceDelta = consumePressureReduction(state, type.pressureIfSilent);
        state.stats.pressure = clamp(state.stats.pressure + silenceDelta, 0, 100);
        pressureTrace?.('decay', silenceDelta);
        silenceWrites += 1;
      }
    }
    if (rel.type === 'lover') {
      rel.tension = clamp(rel.tension + (type?.decay.tension ?? 0.8), 0, 100);
    }
    if (rel.tension >= data.relations.tension.threshold) {
      rel.tension = data.relations.tension.reset;
      rel.affection = clamp(rel.affection - 8, 0, 100);
      rel.trust = clamp(rel.trust - 5, 0, 100);
      rel.explosions += 1;
      state.stats.pressure = clamp(state.stats.pressure + 2, 0, 100);
      state.flags[`conflict_${rel.id}`] = true;
      state.log.push(`【关系张力】${rel.id} 的矛盾爆发了一次。`);
    }
    if (rel.route === 'romance' || (rel.id === 'lover' && rel.affection >= 60 && rel.trust >= 50)) {
      if (rel.affection >= data.relations.romance.affection && rel.trust >= data.relations.romance.trust) {
        state.counters.romanceWeeks = (state.counters.romanceWeeks ?? 0) + 1;
        if (state.counters.romanceWeeks >= data.relations.romance.weeks) {
          rel.route = 'romance';
          state.flags.romance = true;
        }
      } else {
        state.counters.romanceWeeks = 0;
      }
    }
    if (state.flags[`conflict_${rel.id}`] && rel.tension <= 20 && rel.affection >= 40) {
      state.flags.reconciled = true;
    }
  }
  syncRelations(state);
}

/* ---------- 友情 / 爱情阈值、挚友、暗恋、情侣与借贷 ---------- */

/** 名声 ≤ -40 时，友情值与爱情值都无法增加。 */
export function relationshipFrozen(state: GameState): boolean {
  return state.stats.fame <= -40;
}

/** 爱情值是否还能增长：名声冻结、已锁暗恋他人、已有他人情侣时都不再增长。 */
export function canRomanceGrow(state: GameState, charId: string): boolean {
  if (relationshipFrozen(state)) return false;
  if (state.partnerId && state.partnerId !== charId) return false;
  if (state.crushTargetId && state.crushTargetId !== charId) return false;
  return true;
}

function addRelationField(state: GameState, charId: string, field: RelationField, value: number): void {
  const rel = state.relationshipStates[charId];
  if (!rel || value === 0) return;
  if (value > 0) {
    if (field === 'affection' && relationshipFrozen(state)) return;
    if (field === 'romance' && !canRomanceGrow(state, charId)) return;
  }
  let delta = value;
  if (field === 'romance' && value > 0) delta += consumeRomanceBonus(state, charId);
  rel[field] = clamp(rel[field] + delta, 0, 100);
}

export interface RelationActionStatus {
  allowed: boolean;
  reason: string;
}

/** 统一的关系动作解锁判定，UI 与引擎共用，避免「按钮能点但没效果」。 */
export function relationActionStatus(
  state: GameState,
  data: GameData,
  charId: string,
  actionId: string
): RelationActionStatus {
  const action = data.relations.actions.find((a) => a.id === actionId);
  const character = data.characters.find((c) => c.id === charId);
  if (!action || !character) return { allowed: false, reason: '无效的关系动作' };
  const rel = state.relationshipStates[charId];
  if (!rel) return { allowed: false, reason: '还不认识这个人' };
  if (state.phase !== 'plan') return { allowed: false, reason: '只有在每周计划阶段才能联系他人' };
  if (!evalCondition(state, action.requires)) return { allowed: false, reason: action.desc };
  if (action.kind === 'friend' && action.minFriend !== undefined && rel.affection < action.minFriend) {
    return { allowed: false, reason: `友情达到 ${action.minFriend}% 解锁` };
  }
  if (action.kind === 'love' && action.minLove !== undefined && (rel.romance ?? 0) < action.minLove) {
    return { allowed: false, reason: `爱情达到 ${action.minLove}% 解锁` };
  }
  if (action.kind === 'couple' && state.partnerId !== charId) {
    return { allowed: false, reason: '还没有确认情侣关系' };
  }
  if (actionId !== 'dismiss-best' && rel.lastContactTurn >= turnOf(state)) {
    return { allowed: false, reason: '本周已经联系过对方' };
  }
  switch (actionId) {
    case 'become-best':
      if (state.bestFriendId === charId) return { allowed: false, reason: '对方已经是你的挚友' };
      if (state.bestFriendId) return { allowed: false, reason: '只能有一位挚友，需先解除' };
      break;
    case 'dismiss-best':
      if (state.bestFriendId !== charId) return { allowed: false, reason: '对方不是你的挚友' };
      break;
    case 'set-crush':
      if (state.crushTargetId === charId) return { allowed: false, reason: '对方已经是暗恋目标' };
      if (state.crushTargetId) return { allowed: false, reason: '已锁定暗恋目标，不能再改' };
      break;
    case 'confess':
      if (state.partnerId) return { allowed: false, reason: state.partnerId === charId ? '你们已经是情侣' : '已经有一位情侣' };
      if (state.crushTargetId !== charId) return { allowed: false, reason: '需要先选定为暗恋目标' };
      if (itemCount(state, 'red-rose') <= 0 || itemCount(state, 'handmade-gift') <= 0) {
        return { allowed: false, reason: '表白需要同时携带红玫瑰和精心手工礼品' };
      }
      break;
    default:
      break;
  }
  return { allowed: true, reason: action.desc };
}

/** 可借额度：暗恋目标 300，友情 80% 的好友 500；名声 ≤ -20 或已有未还借款时为 0。 */
export function loanLimitFor(state: GameState, data: GameData, lenderId: string): number {
  const rel = state.relationshipStates[lenderId];
  if (!rel) return 0;
  const cfg = data.config.relationships;
  if (state.stats.fame <= cfg.loan.minFame) return 0;
  if (state.loans.some((loan) => loan.lenderId === lenderId && loan.status === 'pending')) return 0;
  if (state.crushTargetId === lenderId && (rel.romance ?? 0) >= cfg.loveTiers.date) return cfg.loan.crushMax;
  if (rel.affection >= cfg.friendTiers.proxy) return cfg.loan.friendMax;
  return 0;
}

export function borrowMoney(state: GameState, data: GameData, lenderId: string, amount: number): GameState {
  if (state.phase !== 'plan') return state;
  const limit = loanLimitFor(state, data, lenderId);
  const value = Math.floor(amount);
  if (limit <= 0 || value <= 0 || value > limit) return state;
  const next = cloneState(state);
  const cfg = data.config.relationships.loan;
  const turn = turnOf(next);
  next.stats.money += value;
  clampStats(next);
  next.loans.push({
    id: `loan_${turn}_${lenderId}`,
    lenderId,
    amount: value,
    borrowedTurn: turn,
    dueTurn: turn + cfg.dueWeeks,
    status: 'pending',
    isCrush: next.crushTargetId === lenderId
  });
  const name = data.characters.find((c) => c.id === lenderId)?.name ?? lenderId;
  next.log.push(`【借款】向${name}借了 ${value} 元，${cfg.dueWeeks} 周内需归还。`);
  return next;
}

export function repayLoan(state: GameState, data: GameData, loanId: string): GameState {
  if (state.phase !== 'plan') return state;
  const loan = state.loans.find((l) => l.id === loanId);
  if (!loan || loan.status !== 'pending') return state;
  if (state.stats.money < loan.amount) return state;
  const next = cloneState(state);
  next.stats.money -= loan.amount;
  clampStats(next);
  const target = next.loans.find((l) => l.id === loanId);
  if (!target) return state;
  target.status = 'repaid';
  target.repaidTurn = turnOf(next);
  const rel = next.relationshipStates[target.lenderId];
  if (rel) rel.trust = clamp(rel.trust + 1, 0, 100);
  const name = data.characters.find((c) => c.id === target.lenderId)?.name ?? target.lenderId;
  next.log.push(`【还款】归还${name} ${target.amount} 元。`);
  return next;
}

/** 每过一周/一学期检查到期的借款：逾期大幅降名声，并按文档扣友情/爱情 50%。 */
export function settleLoans(state: GameState, data: GameData): void {
  const cfg = data.config.relationships.loan;
  const turn = turnOf(state);
  for (const loan of state.loans) {
    if (loan.status !== 'pending' || turn < loan.dueTurn) continue;
    loan.status = 'overdue';
    applyEffects(state, { fame: cfg.overdueFame }, data);
    const rel = state.relationshipStates[loan.lenderId];
    if (rel) {
      rel.affection = clamp(rel.affection * (1 - cfg.friendLossPct), 0, 100);
      if (loan.isCrush) rel.romance = clamp(rel.romance * (1 - cfg.loveLossPct), 0, 100);
    }
    state.flags[`loanOverdue_${loan.lenderId}`] = true;
    const name = data.characters.find((c) => c.id === loan.lenderId)?.name ?? loan.lenderId;
    state.log.push(`【借款逾期】${name} 的钱一直没还，名声下降，对方友情值大幅降低。`);
  }
  syncRelations(state);
}

/** 本周还能让挚友分析几次选项。 */
export function analyzeChargesLeft(state: GameState, data: GameData): number {
  if (!state.bestFriendId) return 0;
  const cfg = data.config.relationships.analyze;
  const turn = turnOf(state);
  const used = state.counters.analyzeTurn === turn ? state.counters.analyzeUsed ?? 0 : 0;
  return Math.max(0, cfg.perWeek - used);
}

/** 在事件选择前让挚友分析选项利弊，每周限 2 次。 */
export function analyzeEvent(state: GameState, data: GameData): GameState {
  if (state.phase !== 'event' || !state.currentEvent) return state;
  if (analyzeChargesLeft(state, data) <= 0) return state;
  const next = cloneState(state);
  const turn = turnOf(next);
  if (next.counters.analyzeTurn !== turn) {
    next.counters.analyzeTurn = turn;
    next.counters.analyzeUsed = 0;
  }
  next.counters.analyzeUsed = (next.counters.analyzeUsed ?? 0) + 1;
  next.flags[`analyze_${next.currentEvent}`] = true;
  next.log.push('【挚友分析】挚友帮你把每个选项的利弊拆开看了一遍。');
  return next;
}

/** 回合开始前的公共清理：作废过期门票、清掉过期限次记录。 */
function prepareTurn(state: GameState): void {
  const turn = turnOf(state);
  if (itemCount(state, 'concert-ticket') > 0 && state.itemRuntime.ticketTurn !== turn) {
    addItem(state, 'concert-ticket', -1);
    state.log.push('【作废】演唱会门票不是当日购买，已经作废。');
  }
  for (const [key, usage] of Object.entries(state.itemUsage)) {
    if (usage.turn < turn - 1) delete state.itemUsage[key];
  }
}

/** 与计划无关的每周固定结算：课程衰减、基线压力、餐费、关系衰减、校历节点。 */
function settleWeekBase(state: GameState, data: GameData): void {
  if (state.weekStudy < 5) {
    for (const course of state.courses) {
      course.recentPractice = clamp(course.recentPractice - 1.2, 0, 100);
      course.homework = clamp(course.homework - 0.8, 0, 100);
      course.quiz = clamp(course.quiz - 0.8, 0, 100);
      course.stability = clamp(course.stability - 0.4, 0, 100);
    }
  }
  for (const course of state.courses) {
    course.stability = clamp(course.stability + 0.6, 0, 100);
    course.confidence = clamp(
      course.confidence + (state.stats.selfTrust - course.confidence) * 0.05 + (state.weekStudy > 7 ? 0.3 : 0),
      0,
      100
    );
  }

  const baseline = data.config.baseline;
  const baselinePressure =
    baseline.pressureBase +
    (state.stats.sleepDebt >= baseline.sleepDebtDanger ? baseline.pressureSleepDebt : 0) +
    state.itemRuntime.coffeePenalty;
  const relievedPressure = Math.max(0, baselinePressure - state.itemRuntime.nightPressureRelief);
  state.itemRuntime.nightPressureRelief = 0;
  state.itemRuntime.coffeePenalty = 0;
  const flowDelta = consumePressureReduction(state, relievedPressure * flowPressureFactor());
  state.stats.pressure = clamp(state.stats.pressure + flowDelta, 0, 100);
  pressureTrace?.('flow', flowDelta);
  state.stats.energy += baseline.energyRecover;
  state.stats.focus -= baseline.focusBase + state.stats.sleepDebt * baseline.focusSleepDebt;

  // 金钱：每月（按 4 周计）1 号家庭汇款，同时扣寝室网费与水费；每周扣默认食堂餐费。
  const moneyCfg = data.config.money;
  if ((state.week - 1) % moneyCfg.monthEveryWeeks === 0) {
    applyEffects(state, { money: moneyCfg.monthlyRemittance - moneyCfg.networkFee - moneyCfg.waterFee }, data);
    state.log.push(
      `【家庭汇款】+${moneyCfg.monthlyRemittance}，扣网费 ${moneyCfg.networkFee}、水费 ${moneyCfg.waterFee}。`
    );
  }
  const mealRate = state.mealPlan === 'C' ? 30 : state.mealPlan === 'B' ? 20 : moneyCfg.mealPrice;
  if (state.mealPlan !== 'A') {
    state.log.push(`【食堂】本周在 ${state.mealPlan} 食堂用餐，按 ${mealRate} 元/顿结算。`);
  }
  let mealCost = mealRate * moneyCfg.mealsPerDay * moneyCfg.daysPerWeek;
  const mealCredits = Math.min(state.itemRuntime.mealCredits, moneyCfg.mealsPerDay);
  if (mealCredits > 0) {
    mealCost = Math.max(0, mealCost - mealCredits * mealRate);
    state.itemRuntime.mealCredits = 0;
    state.log.push(`【方便面】替代了 ${mealCredits} 餐，本周餐费相应减少。`);
  } else {
    state.itemRuntime.mealCredits = 0;
  }
  applyEffects(state, { money: -mealCost }, data);
  state.mealPlan = 'A';

  relationDecay(state, data);

  if (state.stats.energy < 30 || (state.week >= 15 && state.stats.energy < 40)) state.stats.sleepDebt += 1;
  state.stats.sleepDebt = clamp(state.stats.sleepDebt, 0, 8);
  if (state.stats.energy < 25) {
    for (const course of state.courses) course.attendance = clamp(course.attendance - 1.5, 0, 100);
  }
  if (state.stats.pressure >= data.config.highPressureThreshold) {
    state.counters.highPressureWeeks = (state.counters.highPressureWeeks ?? 0) + 1;
  } else {
    state.counters.highPressureWeeks = 0;
  }
  clampStats(state);

  const nodeSemester = semesterOf(state, data);
  for (const node of dueAnnualNodes(state, data)) {
    state.annualNodes[annualNodeKey(nodeSemester.id, node.id)] = true;
    if (node.effects) applyEffects(state, node.effects, data);
    state.log.push(node.log ?? `【校历】${node.title}`);
  }
  clampStats(state);
}

/** 从事件选项的收益反推本周剧情倾向，让计划成为「剧情给出的手段」。 */
function inferStoryDirective(event: EventDef): { group: string; label: string } {
  if (event.category === 'military') return { group: '生存', label: '先把军训扛过去' };
  const score: Record<string, number> = { 学业: 0, 人际: 0, 生计: 0, 生存: 0, 自我: 0 };
  const add = (group: string, value: number): void => {
    score[group] += Math.abs(value);
  };
  for (const choice of event.choices) {
    const e = choice.effects;
    add('学业', (e.study ?? 0) + (e.english ?? 0));
    add('人际', (e.fame ?? 0) + Object.keys(e.rel ?? {}).length * 4 + (e.relFields?.length ?? 0) * 4);
    add('人际', (e.counter?.clubCount ?? 0) * 4 + (e.counter?.leadership ?? 0) * 4);
    add('生计', (e.money ?? 0) / 10 + (e.counter?.internshipCount ?? 0) * 4 + (e.counter?.partTimeWeeks ?? 0) * 4);
    add('生存', -(e.energy ?? 0) * 0.5 + Math.max(0, e.sleep ?? 0) * 2 + Math.max(0, e.pressure ?? 0) * 0.5);
    add('自我', (e.selfTrust ?? 0) + (e.boundary ?? 0) + (e.focus ?? 0) * 0.5);
    if (e.counter?.research) add('学业', e.counter.research * 4);
    if (e.counter?.competition) add('学业', e.counter.competition * 2);
  }
  const group = (Object.entries(score).sort((a, b) => b[1] - a[1])[0] ?? ['自我', 0])[0];
  const labels: Record<string, string> = {
    学业: '剧情把进度推到了课本上',
    人际: '这周绕不开身边的人',
    生计: '先稳住生活再谈其他',
    生存: '身体先扛住，才轮得到安排',
    自我: '先听听自己真正想要什么'
  };
  return { group, label: labels[group] };
}

/** 考试周 / 毕业季这类系统节点：不靠日历悄悄结算，而是作为本周剧情出现。 */
function systemStoryFor(
  state: GameState,
  data: GameData
): { title: string; teaser: string; scale: 'key' | 'main'; planCapacity: number; lockedGroups: string[]; reason: string } | null {
  const semester = semesterOf(state, data);
  if (semester.hasMidterm && state.week === semester.midtermWeek) {
    return {
      title: '期中考试周',
      teaser: '这一周没有从容安排的空间，考试占住了全部注意力。',
      scale: 'key',
      planCapacity: 0,
      lockedGroups: ['学业', '人际', '生计', '生存', '自我'],
      reason: '期中考试周由考试占据整周'
    };
  }
  if (state.week === semester.finalWeek) {
    return {
      title: '期末周',
      teaser: '最后一门考试就在这周，其他事情都得往后放。',
      scale: 'key',
      planCapacity: 0,
      lockedGroups: ['学业', '人际', '生计', '生存', '自我'],
      reason: '期末周由考试占据整周'
    };
  }
  if (semester.index === 7 && state.week === 13) {
    return {
      title: '毕业季：告别与收尾',
      teaser: '毕业照、散伙饭、退宿手续，这一周被告别塞满了。',
      scale: 'main',
      planCapacity: 1,
      lockedGroups: ['学业'],
      reason: '毕业季的告别和手续占住了时间，没空再去自习'
    };
  }
  return null;
}

/** 剧情对计划的封锁：有些周不是“效率低”，而是根本轮不到你做这件事。 */
function storyLocksFor(event: EventDef | undefined): { groups: string[]; ids: string[]; reason: string } {
  if (!event) return { groups: [], ids: [], reason: '' };
  if (event.scene === 'home') {
    return { groups: ['学业', '生计'], ids: [], reason: '家里的事占住了这一周，静不下心去自习' };
  }
  if (event.scene === 'office') {
    return { groups: ['学业'], ids: [], reason: '老师/单位临时叫走，这周没有整块学习时间' };
  }
  if (event.scene === 'city') {
    return { groups: ['学业'], ids: [], reason: '这周要进城办事，自习只能往后放' };
  }
  if (event.scene === 'club') {
    return { groups: ['学业'], ids: [], reason: '社团活动排满了晚上，自习室去不成' };
  }
  if (event.scene === 'sports') {
    return { groups: ['学业'], ids: [], reason: '训练和比赛占住了体力，坐下也看不进书' };
  }
  if (event.scene === 'gate') {
    return { groups: ['学业'], ids: [], reason: '这周在路上奔波，没有完整的学习时间' };
  }
  return { groups: [], ids: [], reason: '' };
}

/** 计划容量：0 整周被剧情占满；1 剧情占一个行动位；2 轻剧情周。 */
export function planCapacity(state: GameState): number {
  if (!state.story) return 2;
  return Math.max(0, Math.min(2, state.story.planCapacity));
}

/** 某个计划是否被本周剧情封死；返回给界面和引擎共用的原因文本。 */
export function planStoryLock(state: GameState, data: GameData, planId: string): string | null {
  const beat = state.story;
  if (!beat) return null;
  const plan = data.plans.find((p) => p.id === planId);
  if (!plan) return null;
  if (beat.lockedPlanIds.includes(planId)) return beat.reason || '本周剧情不允许这个计划';
  if (beat.lockedGroups.includes(plan.group)) {
    return beat.reason || `本周剧情占住了${plan.group}的时间`;
  }
  return null;
}

/**
 * 每周剧情节点：在进入计划阶段时先确定本周故事。
 * 剧情占一个行动位（普通周）或整周（关键周）；计划只能围绕它做补充。
 */
export function primeWeekStory(state: GameState, data: GameData, allowInterrupt = true): GameState {
  const next = cloneState(state);
  // 节点周制不使用每周剧情抽取：事件位由节点排播表决定，计划槽由节点配额决定。
  if (next.nodeMode) return next;
  if (next.phase !== 'plan' || next.story) return next;
  const system = systemStoryFor(next, data);
  const picked = pickEvent(next, data);
  const event =
    data.events.find((e) => e.id === picked.eventId) ??
    (picked.eventId === data.fillerEvent.id ? data.fillerEvent : undefined);
  const directive = event ? inferStoryDirective(event) : { group: '自我', label: '先把这一周过完' };
  const isFirstWeek = semesterOf(next, data).index === 0 && next.week === 1;
  const locks = system
    ? { groups: system.lockedGroups, ids: [], reason: system.reason }
    : isFirstWeek
      ? { groups: [], ids: [], reason: '' }
      : storyLocksFor(event);
  const autoInterrupt =
    allowInterrupt &&
    !system &&
    Boolean(event?.interrupt || event?.forced || event?.scene === 'home' || event?.scene === 'office');
  const scale: 'key' | 'main' | 'light' = system
    ? system.scale
    : autoInterrupt
      ? 'key'
      : isFirstWeek || event?.id === data.fillerEvent.id
        ? 'light'
        : 'main';
  next.story = {
    eventId: picked.eventId,
    rngState: picked.rngState,
    interrupt: autoInterrupt,
    scale,
    planCapacity: system ? system.planCapacity : scale === 'key' ? 0 : 2,
    directiveGroup: directive.group,
    directiveLabel: directive.label,
    bonus: 0.1,
    lockedGroups: locks.groups,
    lockedPlanIds: locks.ids,
    reason: locks.reason,
    title: system?.title,
    teaser: system?.teaser
  };
  if (!autoInterrupt) return next;

  prepareTurn(next);
  next.selected = [];
  next.weekStart = snapshot(next);
  next.weekPlans = [];
  next.weekStudy = 0;
  next.weekLine = '';
  next.weekEventInterrupt = true;
  if (picked.eventId !== data.fillerEvent.id) next.seen[picked.eventId] = true;
  next.currentEvent = picked.eventId;
  next.rngState = picked.rngState;
  next.eventResult = null;
  settleWeekBase(next, data);
  next.phase = 'event';
  return next;
}

/** 计划页顶部展示的本周剧情摘要。 */
export function currentStoryBrief(
  state: GameState,
  data: GameData
): {
  eventId: string;
  title: string;
  scene: string;
  teaser: string;
  group: string | null;
  label: string;
  bonus: number;
  scale: 'key' | 'main' | 'light';
  planCapacity: number;
  lockedGroups: string[];
  reason: string;
} | null {
  const beat = state.story;
  if (!beat) return null;
  const event =
    data.events.find((e) => e.id === beat.eventId) ??
    (beat.eventId === data.fillerEvent.id ? data.fillerEvent : undefined);
  return {
    eventId: beat.eventId,
    title: beat.title ?? event?.title ?? '本周剧情',
    scene: event?.scene ?? '',
    teaser: beat.teaser ?? event?.lines?.find((line) => line.text)?.text ?? '',
    group: beat.directiveGroup,
    label: beat.directiveLabel,
    bonus: beat.bonus,
    scale: beat.scale,
    planCapacity: beat.planCapacity,
    lockedGroups: beat.lockedGroups,
    reason: beat.reason
  };
}

function scaleStoryBonus(effects: Effects, factor: number): Effects {
  if (factor <= 1) return effects;
  const next: Effects = { ...effects };
  const keys: (keyof Effects)[] = ['study', 'english', 'energy', 'focus', 'selfTrust', 'boundary', 'money', 'fame', 'stability'];
  for (const key of keys) {
    const value = next[key];
    if (typeof value === 'number' && value > 0) {
      (next[key] as number) = round1(value * factor);
    }
  }
  return next;
}

export function startWeek(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  if (next.phase !== 'plan') return next;
  const turn = turnOf(next);
  prepareTurn(next);
  const node = next.nodeMode ? semesterNodes(data, semesterOf(next, data).id)[next.nodeIndex] : undefined;
  // S8 固定节点没有计划槽：清空选择，避免用 2 张计划去比较 0 容量。
  next.selected = node && (node.planSlots ?? 2) === 0 ? [] : validSelection(next, data);
  const plans = next.selected
    .map((id) => data.plans.find((p) => p.id === id))
    .filter((p): p is PlanDef => Boolean(p));
  const capacity = node ? node.planSlots ?? 2 : planCapacity(next);
  if (plans.length !== capacity) return next;

  const storyGroup = next.story?.directiveGroup ?? null;
  const storyFactor = next.story ? 1 + next.story.bonus : 1;
  // 计划只作为“机会标签”：记录本周偏好用于事件池，收益留到事件后按证据结算。
  next.lastPlanTags = [...new Set(plans.map((p) => p.group))];
  next.weekEvidence = storyGroup ? [storyGroup] : [];
  next.weekPlanTiers = {};
  let storyMatched = false;
  next.weekStart = snapshot(next);
  next.weekPlans = plans.map((p) => p.id);
  next.planLocations = normalizePlanLocations(next, data);
  const usedLocations: PlanLocationState[] = [];
  let weightedStudy = 0;
  for (const [index, plan] of plans.entries()) {
    const used = next.planCounts[plan.id] ?? 0;
    let efficiency = Math.max(0.4, 1 - 0.08 * used);
    const slot = index as 0 | 1;
    const matched = Boolean(storyGroup && plan.group === storyGroup);
    if (matched) storyMatched = true;
    let location = next.planLocations[slot];
    let locationAction = location
      ? findBuildingAction(location.buildingId, location.actionId)
      : null;
    if (location && locationAction) {
      const check = planLocationStatus(
        next,
        data,
        slot,
        location.buildingId,
        location.actionId,
        location.companions,
        location.targetId
      );
      if (!check.allowed) {
        next.log.push(`【地点】${locationAction.name}未能安排：${check.reason}`);
        next.planLocations[slot] = null;
        location = null;
        locationAction = null;
      }
    }
    const study = (plan.effects.study ?? 0) * (matched ? storyFactor : 1);
    if (location && locationAction && study > 0) {
      let locationEfficiency = locationAction.efficiency ?? 1;
      if (locationAction.pressureEfficiency) {
        // 飞书基线：压力 40 起上课效率 -10%，50 起 -15%。
        locationEfficiency *= next.stats.pressure >= 50 ? 0.85 : next.stats.pressure >= 40 ? 0.9 : 1;
      }
      if (locationAction.companions?.bonus) {
        locationEfficiency += Math.min(
          locationAction.companions.maxBonus ?? 1,
          location.companions * locationAction.companions.bonus
        );
      }
      efficiency *= locationEfficiency;
      usedLocations.push(location);
    }
    weightedStudy += study * efficiency;
    next.planCounts[plan.id] = used + 1;
  }
  const focusFactor = Math.max(0.55, 1 + next.stats.focus / 200 - next.stats.sleepDebt * 0.03);
  const coffeeMultiplier = 1 + Math.max(0, next.itemRuntime.studyBonus);
  next.weekStudy = round1(Math.max(0, weightedStudy * focusFactor * coffeeMultiplier));
  if (next.itemRuntime.studyBonus > 0) {
    next.log.push(`【咖啡】本周学习效率加成 ${Math.round(next.itemRuntime.studyBonus * 100)}%。`);
    next.itemRuntime.studyBonus = 0;
  }

  if (storyMatched && next.story) {
    next.log.push(
      `【剧情】本周顺着「${next.story.directiveLabel}」的安排，${next.story.directiveGroup}类计划效果提升 ${Math.round(
        next.story.bonus * 100
      )}%。`
    );
  }
  for (const plan of plans) {
    const matched = Boolean(storyGroup && plan.group === storyGroup);
    const raw = matched ? scaleStoryBonus(plan.effects, storyFactor) : plan.effects;
    // 本周只结算计划的成本；正向收益在 afterEventWeek 依据事件证据分档发放。
    applyEffects(next, planCostEffects(raw), data);
    for (const id of Object.keys(plan.effects.rel ?? {})) {
      ensureRelation(next, id);
      next.relationshipStates[id].lastContactTurn = turn;
    }
  }
  for (const location of usedLocations) {
    const action = findBuildingAction(location.buildingId, location.actionId);
    if (!action) continue;
    if (action.effects) applyEffects(next, action.effects, data);
    if (action.consumeItem) {
      addItem(next, action.consumeItem, -1);
      next.log.push(
        `【${BUILDING_BY_ID.get(location.buildingId)?.name ?? '地点'}】消耗了 1 个${
          findItem(data, action.consumeItem)?.name ?? action.consumeItem
        }。`
      );
    }
    if (location.targetId) {
      if (action.special === 'date-female') {
        addRelationField(next, location.targetId, 'affection', 1);
        next.flags.wentOutFemale = true;
        const name = data.characters.find((c) => c.id === location.targetId)?.name ?? location.targetId;
        next.log.push(`【约饭】你和${name}一起吃了饭，送她回寝室的功能已经解锁。`);
      } else if (action.id === 'sport-gym' || action.id === 'sport-stadium') {
        addRelationField(next, location.targetId, 'affection', 1);
        const name = data.characters.find((c) => c.id === location.targetId)?.name ?? location.targetId;
        next.log.push(`【运动】你和${name}一起出了一身汗，友情值上升。`);
      }
    }
  }
  syncRelations(next);

  if (nodeModeActive(next, data)) {
    // 节点周：2 个计划槽照常结算；事件位由 buildNodeSlots 决定（A / B / C，确定性顺序）。
    const semester = semesterOf(next, data);
    const nodes = semesterNodes(data, semester.id);
    const node = nodes[next.nodeIndex] ?? nodes[nodes.length - 1];
    const plan = buildNodeSlots(next, data, node);
    const slotEvents: { slot: SlotKind; id: string | null }[] = [
      { slot: 'A', id: plan.A },
      { slot: 'B', id: plan.B },
      { slot: 'C', id: plan.C }
    ];
    const refs: NodeSlotRef[] = [];
    for (const item of slotEvents) {
      if (!item.id) continue;
      const event = data.events.find((e) => e.id === item.id);
      if (!event) continue;
      recordSlot(next, {
        nodeId: node.id,
        slot: item.slot,
        eventId: item.id,
        threadId: event.threadId ?? null,
        characterId: event.characterId ?? null,
        rendered: true
      });
      if (event.characterId) next.lastNodeByCharacter[event.characterId] = node.id;
      refs.push({
        slot: item.slot,
        eventId: item.id,
        threadId: event.threadId ?? null,
        characterId: event.characterId ?? null,
        rendered: true
      });
    }
    if (!next.nodeLog.attended.includes(node.id)) next.nodeLog.attended.push(node.id);
    const queueNow = next.missQueue.map((entry) => entry.threadId);
    next.nodeSnapshot = {
      nodeId: node.id,
      nodeOrdinal: node.nodeOrdinal ?? next.nodeIndex,
      semesterId: semester.id,
      planTags: plan.planTags,
      slots: refs,
      candidates: plan.candidates,
      queueBefore: queueNow,
      queueAfter: queueNow,
      slotState: {},
      factMode: {},
      recordType: null,
      merges: next.nodeTransition?.merges ?? [],
      checks: {},
      tagHint: plan.tagHint,
      backfill: next.nodeTransition?.backfill?.threadId ?? null,
      order: plan.order
    };
    if (next.nodeTransition) next.nodeTransition.tagHint = plan.tagHint;
    if (plan.tagHint) next.log.push(`【关系】${plan.tagHint}`);
    const queue = refs.map((ref) => ref.eventId).filter((id): id is string => typeof id === 'string');
    next.nodeEventQueue = queue.slice(1);
    next.currentEvent = queue[0] ?? data.fillerEvent.id;
    if (next.currentEvent && next.currentEvent !== data.fillerEvent.id) next.seen[next.currentEvent] = true;
    next.eventResult = null;
    next.weekLine = '';
    next.weekEventInterrupt = false;
    next.story = null;
    next.weekWindowId = null;
    next.weekInfoId = null;
    next.phase = 'event';
    return next;
  }

  const action: WeekAction = next.weekAction;
  next.weekWindowId = null;
  next.weekInfoId = null;
  if (action?.type === 'window') {
    const def = data.windows.find((w) => w.id === action.id);
    if (def && windowAvailable(next, data, def)) {
      applyEffects(next, def.effects, data);
      next.windows[def.id].status = 'done';
      next.windows[def.id].resolvedWeek = next.week;
      next.weekWindowId = def.id;
      next.log.push(`【窗口】${def.title}：${def.description}`);
    } else {
      applyEffects(next, data.config.autoSlot, data);
    }
  } else if (action?.type === 'info') {
    const def = data.windows.find((w) => w.id === action.id && w.semesterId === semesterOf(next, data).id);
    if (def && windowStatus(next, def) === 'open') {
      next.windows[def.id].info = clamp(windowInfo(next, def) + 1, 0, 3);
      next.weekInfoId = def.id;
      next.log.push(`【打听】关于「${def.title}」的情报提升到 ${next.windows[def.id].info} 级。`);
    } else {
      applyEffects(next, data.config.autoSlot, data);
    }
  } else {
    applyEffects(next, data.config.autoSlot, data);
  }

  settleWeekBase(next, data);

  const story = next.story;
  const picked = story
    ? { eventId: story.eventId, rngState: story.rngState }
    : pickEvent(next, data);
  if (picked.eventId !== data.fillerEvent.id) next.seen[picked.eventId] = true;
  next.currentEvent = picked.eventId;
  next.rngState = picked.rngState;
  next.eventResult = null;
  next.weekLine = '';
  next.weekEventInterrupt = false;
  next.story = null;
  next.phase = 'event';
  return next;
}

/** 当前事件在节点快照中的位置；结算只读快照，不现算候选。 */
function currentNodeSlot(state: GameState, eventId: string): NodeSlotRef | null {
  return state.nodeSnapshot?.slots.find((ref) => ref.eventId === eventId) ?? null;
}

/**
 * stake 判定：默认纯阈值；带 dice 时掷骰结果写入 nodeLog.rolls，重放直接读取、不重掷。
 */
function resolveStakeCheck(
  state: GameState,
  choice: EventChoice,
  ref: NodeSlotRef | null
): { passed: boolean; value: number; roll?: number } {
  const check = choice.check;
  if (!check) return { passed: true, value: 0 };
  const metric = getMetric(state, check.metric);
  const value = typeof metric === 'number' ? metric : metric ? 1 : 0;
  const key = `${state.nodeSnapshot?.nodeId ?? 'node'}:${ref?.slot ?? '?'}:${choice.text}`;
  if (typeof check.dice === 'number') {
    let roll = state.nodeLog.rolls[key];
    if (roll === undefined) {
      const rng = nextRandom(state.rngState);
      roll = rng.value;
      state.rngState = rng.state;
      state.nodeLog.rolls[key] = roll;
    }
    const passed = roll <= check.dice && value >= (check.gte ?? -Infinity) && value <= (check.lte ?? Infinity);
    if (state.nodeSnapshot) state.nodeSnapshot.checks[key] = { metric: check.metric, value, passed, roll };
    return { passed, value, roll };
  }
  const passed = value >= (check.gte ?? -Infinity) && value <= (check.lte ?? Infinity);
  if (state.nodeSnapshot) state.nodeSnapshot.checks[key] = { metric: check.metric, value, passed };
  return { passed, value };
}

export function resolveChoice(state: GameState, data: GameData, index: number): GameState {
  const next = cloneState(state);
  if (next.phase !== 'event' || !next.currentEvent) return next;
  const event = data.events.find((e) => e.id === next.currentEvent) ?? (next.currentEvent === data.fillerEvent.id ? data.fillerEvent : undefined);
  const choice = event?.choices[index];
  if (!event || !choice) return next;

  let effects = choice.effects;
  let resultText = choice.result || '你没有立刻想明白这意味着什么。';
  const slotRef = event.id ? currentNodeSlot(next, event.id) : null;
  if (choice.archetype === 'stake' && choice.check) {
    const outcome = resolveStakeCheck(next, choice, slotRef);
    if (!outcome.passed) {
      effects = choice.failEffects ?? {};
      resultText = choice.failResult ?? resultText;
    }
  }

  const before = snapshot(next);
  applyEffects(next, scaleEffectsByFame(next, effects), data);
  // 选项效果映射为计划组证据，供周末兑现判定使用。
  next.weekEvidence = [...new Set([...(next.weekEvidence ?? []), ...effectsDomains(choice.effects)])];
  const diff = diffSnapshots(before, snapshot(next));
  const result: EventResult = {
    title: event.title,
    choiceText: choice.text,
    result: resultText,
    diff
  };
  next.eventResult = result;

  // 事件位状态：resolved 是玩家做了选择；exit 走 declined + closedThreads，永不入队。
  if (nodeModeActive(next, data) && slotRef && event.threadId) {
    const nodeId = next.nodeSnapshot?.nodeId ?? '';
    if (choice.closeThread) {
      declineSlot(next, {
        threadId: event.threadId,
        eventId: event.id,
        nodeId,
        semesterId: next.nodeSnapshot?.semesterId ?? semesterOf(next, data).id,
        family: threadFamily(event.threadId),
        text: choice.text,
        yearbookText: `你选择了${choice.text}。`,
        slot: slotRef.slot
      });
      next.log.push('该线关闭');
    } else {
      recordSlot(next, {
        nodeId,
        slot: slotRef.slot,
        eventId: event.id,
        threadId: event.threadId,
        characterId: event.characterId ?? null,
        rendered: true,
        slotState: 'resolved',
        factMode: 'witness'
      });
      if (next.nodeSnapshot) {
        next.nodeSnapshot.slotState[`${nodeId}:${slotRef.slot}`] = 'resolved';
        next.nodeSnapshot.factMode[`${nodeId}:${slotRef.slot}`] = 'witness';
      }
    }
  }

  next.weekLine = buildWeekLine(next, data);
  next.log.push(next.weekLine);
  if (next.log.length > 24) next.log.shift();
  next.phase = 'eventResult';
  return next;
}

function pendingCheckpoint(state: GameState, data: GameData): CheckpointDef | null {
  const semester = semesterOf(state, data);
  return (
    data.checkpoints.find(
      (c) =>
        c.semesterId === semester.id &&
        c.week === state.week &&
        !state.flags[`checkpointDone_${c.id}`]
    ) ?? null
  );
}

function afterEventWeek(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  const semester = semesterOf(next, data);
  // 先按事件证据兑现本周计划，再做期中/期末结算，保证学习收益计入考试。
  if (next.weekPlans.length > 0 && Object.keys(next.weekPlanTiers ?? {}).length === 0) {
    settlePlanFulfillment(next, data);
  }
  settlePromises(next);
  if (semester.hasMidterm && next.week === semester.midtermWeek) {
    return computeMidtermState(next, data);
  }
  if (next.week === semester.finalWeek) {
    return computeFinalState(next, data);
  }
  settleExpiredWindows(next, data);
  next.week += 1;
  settleLoans(next, data);
  resetWeekFields(next);
  next.phase = 'plan';
  return primeWeekStory(next, data);
}

/**
 * 回填“追一下”：只做短结算（flag 与小效果），不占事件位与计划槽，
 * 也不改变 97 的位次预算。
 */
export function catchUpBackfill(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  const backfill = next.nodeTransition?.backfill;
  if (!backfill || next.nodeTransition?.catchUpDone) return next;
  next.missQueue = next.missQueue.filter(
    (entry) => !(entry.threadId === backfill.threadId && entry.eventId === backfill.eventId)
  );
  const semester = semesterOf(next, data);
  next.yearbook.missed.push({
    recordType: 'single',
    threadId: backfill.threadId,
    slotState: 'missed',
    factMode: 'report',
    node: next.nodeTransition?.nodeId ?? '',
    semesterId: semester.id,
    text: backfill.text,
    yearbookText: `你后来追了一下：${backfill.text}`,
    mergedThreadIds: []
  });
  next.flags[`backfill_${backfill.eventId}`] = true;
  next.log.push(`【追一下】${backfill.text}`);
  if (next.nodeTransition) next.nodeTransition.catchUpDone = true;
  return next;
}

/** 先不管：队列条目留到 TTL 过期或合并时再走年鉴。 */
export function dismissBackfill(state: GameState): GameState {
  const next = cloneState(state);
  if (next.nodeTransition) next.nodeTransition.catchUpDone = true;
  return next;
}

export function commitEventResult(state: GameState, data: GameData): GameState {  const next = cloneState(state);
  if (next.phase !== 'eventResult') return next;

  if (nodeModeActive(next, data)) {
    // 一个节点三个事件位：先依次播放节点 / 关系 / 偶遇。
    if (next.nodeEventQueue.length > 0) {
      next.currentEvent = next.nodeEventQueue.shift() ?? null;
      next.eventResult = null;
      next.weekLine = '';
      next.phase = 'event';
      return next;
    }
    if (next.nodeSnapshot) next.nodeSnapshot.queueAfter = next.missQueue.map((entry) => entry.threadId);
    const semester = semesterOf(next, data);
    const nodes = semesterNodes(data, semester.id);
    if (next.weekPlans.length > 0 && Object.keys(next.weekPlanTiers ?? {}).length === 0) {
      settlePlanFulfillment(next, data);
    }
    settlePromises(next);
    if (semester.hasMidterm && next.week === semester.midtermWeek) {
      return computeMidtermState(next, data);
    }
    const isLastNode = next.nodeIndex >= nodes.length - 1;
    if (isLastNode || next.week >= semester.finalWeek) {
      // S1 的四级节点考试落在节点之间的流逝里，进入期末结算前补一次。
      const cp = data.checkpoints.find(
        (c) =>
          c.semesterId === semester.id &&
          c.week <= next.week &&
          !next.flags[`checkpointDone_${c.id}`]
      );
      if (cp) {
        next.checkpoint = { id: cp.id, resolved: false, result: null };
        next.phase = 'checkpoint';
        return next;
      }
      return computeFinalState(next, data);
    }
    return enterNextNode(next, data);
  }

  const cp = pendingCheckpoint(next, data);
  if (cp) {
    next.checkpoint = { id: cp.id, resolved: false, result: null };
    next.phase = 'checkpoint';
    return next;
  }
  return afterEventWeek(next, data);
}

function checkpointScore(state: GameState, cp: CheckpointDef): number {
  let score = cp.base;
  for (const term of cp.terms) {
    const metric = getMetric(state, term.metric);
    score += (typeof metric === 'number' ? metric : 0) * term.weight;
  }
  const rng = nextGaussian(state.rngState);
  score += rng.value * cp.sigma;
  return round1(clamp(score, cp.minScore, cp.maxScore));
}

export function resolveCheckpoint(state: GameState, data: GameData, participate: boolean): GameState {
  const next = cloneState(state);
  if (next.phase !== 'checkpoint' || !next.checkpoint) return next;
  const cp = data.checkpoints.find((c) => c.id === next.checkpoint?.id);
  if (!cp) return next;
  let result: CheckpointResult;
  const registrationMissing = cp.registrationFlag ? !next.flags[cp.registrationFlag] : false;
  if (!participate || registrationMissing) {
    result = {
      id: cp.id,
      title: cp.title,
      score: 0,
      passed: false,
      text: participate && registrationMissing ? cp.skipText : cp.skipText,
      skipped: true
    };
  } else {
    let score = checkpointScore(next, cp);
    let earphonePenalty = false;
    if ((cp.id === 'cet4' || cp.id === 'cet6') && itemCount(next, 'earphone') <= 0) {
      earphonePenalty = true;
      score = Math.max(0, round1(score - 120));
      next.flags.noEarphone = true;
    }
    const passed = score >= cp.passScore;
    const outcome = [...cp.outcomes].sort((a, b) => b.minScore - a.minScore).find((o) => score >= o.minScore) ?? cp.outcomes[0];
    applyEffects(next, outcome.effects, data);
    next.counters[cp.id] = score;
    const text = earphonePenalty ? `${outcome.text}（没带听力耳机，听力部分几乎没得分。）` : outcome.text;
    result = { id: cp.id, title: cp.title, score, passed, text, skipped: false };
    next.log.push(`【节点考试】${cp.title}：${score} 分。${text}`);
  }
  next.flags[`checkpointDone_${cp.id}`] = true;
  next.flags[`checkpointPassed_${cp.id}`] = result.passed;
  next.checkpoint = { id: cp.id, resolved: true, result };
  next.phase = 'checkpointResult';
  return next;
}

export function advanceAfterCheckpoint(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  if (next.phase !== 'checkpointResult') return next;
  if (nodeModeActive(next, data)) {
    const semester = semesterOf(next, data);
    const nodes = semesterNodes(data, semester.id);
    const isLastNode = next.nodeIndex >= nodes.length - 1;
    if (isLastNode || next.week >= semester.finalWeek) return computeFinalState(next, data);
    return enterNextNode(next, data);
  }
  return afterEventWeek(next, data);
}

export function calcExamScore(course: CourseState, state: GameState, noise: number, data?: GameData): number {
  const prep = course.mastery * 0.55 + course.recentPractice * 0.25 + course.stability * 0.2;
  const conditionScore = Math.min(100, state.stats.energy * 0.54 + state.stats.focus * 0.46);
  const condition =
    (conditionScore - 58) * 0.25 + pressurePenalty(state.stats.pressure) + energyPenalty(state.stats.energy);
  // 规则不再绑定具体计划 ID：由数据标记 examRoutine 的计划累计使用 3 次后提供节奏加成。
  const routinePlan = data?.plans.some(
    (plan) => plan.examRoutine === true && (state.planCounts[plan.id] ?? 0) >= 3
  );
  const routine = Math.min(4, (routinePlan ? 2 : 0) + (state.weekStudy >= 8 ? 2 : 0));
  const execution = (course.confidence - 50) * 0.15 + (state.stats.focus - 50) * 0.1 + routine;
  const strategyDelta: Record<Strategy, number> = { steady: -2, rush: 3, safe: 1 };
  const strategyVar: Record<Strategy, number> = { steady: 1, rush: 2, safe: 0.5 };
  const sigma = 2.5 * pressureVarMult(state.stats.pressure) + strategyVar[state.strategy];
  const score = prep + condition + execution + strategyDelta[state.strategy] + course.curve + noise * sigma;
  return clamp(score, 0, 100);
}

export function computeMidtermState(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  const semester = semesterOf(next, data);
  next.midScores = {};
  let points = 0;
  let credits = 0;
  let rngState = next.rngState;
  for (const course of next.courses) {
    const gaussian = nextGaussian(rngState);
    rngState = gaussian.state;
    const score = round1(calcExamScore(course, next, gaussian.value, data));
    const courseCredits = data.courses.find((c) => c.id === course.id)?.credits ?? 0;
    next.midScores[course.id] = score;
    points += score * courseCredits;
    credits += courseCredits;
  }
  next.rngState = rngState;
  next.midAvg = credits > 0 ? round1(points / credits) : 0;
  next.midRank = rankFromScore(next.midAvg, semester.routineMean, semester.routineSd, data.config.cohortSize);
  next.phase = 'mid';
  return next;
}

export function advanceAfterMidterm(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  if (next.phase !== 'mid') return next;
  if (nodeModeActive(next, data)) {
    settleExpiredWindows(next, data);
    return enterNextNode(next, data);
  }
  const semester = semesterOf(next, data);
  settleExpiredWindows(next, data);
  next.week = semester.midtermWeek + 1;
  resetWeekFields(next);
  next.phase = 'plan';
  return primeWeekStory(next, data);
}

export function computeFinalState(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  const semester = semesterOf(next, data);
  settleExpiredWindows(next, data);
  const rows: Record<string, FinalRow> = {};
  let gpaPoints = 0;
  let credits = 0;
  let scorePoints = 0;
  let rngState = next.rngState;
  const failedNames: string[] = [];
  const failedIds: string[] = [];
  for (const course of next.courses) {
    const gaussian = nextGaussian(rngState);
    rngState = gaussian.state;
    const def = data.courses.find((c) => c.id === course.id);
    const weight = def?.weights ?? { process: 0, mid: 0, final: 1 };
    const process = course.attendance * 0.3 + course.homework * 0.4 + course.quiz * 0.3;
    const finalScore = calcExamScore(course, next, gaussian.value, data);
    const mid = next.midScores && next.midScores[course.id] != null ? next.midScores[course.id] : process;
    const total = clamp(process * weight.process + mid * weight.mid + finalScore * weight.final, 0, 100);
    const gp = gradePoint(total, (data.config as { gpaSlope?: number }).gpaSlope ?? 1);
    rows[course.id] = {
      process: round1(process),
      mid: round1(mid),
      final: round1(finalScore),
      total: round1(total),
      gp,
      letter: gradeLetter(total),
      countedMid: weight.mid > 0
    };
    const courseCredits = def?.credits ?? 0;
    gpaPoints += gp * courseCredits;
    credits += courseCredits;
    scorePoints += total * courseCredits;
    if (total < 60) {
      failedNames.push(def?.name ?? course.id);
      failedIds.push(course.id);
    }
  }
  next.rngState = rngState;
  next.finalScores = rows;
  const rawGpa = credits > 0 ? gpaPoints / credits : 0;
  const cap = semester.gpaCap;
  const gpa = Math.min(rawGpa, cap);
  const avg = credits > 0 ? scorePoints / credits : 0;

  const priorFailed = next.semesterRecords.reduce((sum, r) => sum + r.failed, 0);
  const cleared = next.counters.clearedFails ?? 0;
  const failedTotal = Math.max(0, priorFailed - cleared + failedNames.length);
  next.counters.failedCount = failedTotal;
  if (failedNames.length > 0) next.flags.failedThisSemester = true;
  if (failedTotal > 0) next.flags.failedCourse = true;

  const record: SemesterRecord = {
    semesterId: semester.id,
    semesterName: semester.name,
    gpa: round2(gpa),
    rawGpa: round2(rawGpa),
    avg: round1(avg),
    credits,
    cumulativeGpa: 0,
    failed: failedNames.length,
    rank: rankFromScore(avg, semester.routineMean, semester.routineSd, data.config.cohortSize),
    cap
  };
  const existing = next.semesterRecords.findIndex((r) => r.semesterId === semester.id);
  if (existing >= 0) next.semesterRecords[existing] = record;
  else next.semesterRecords.push(record);

  const totalCredits = next.semesterRecords.reduce((sum, r) => sum + r.credits, 0);
  const weighted = next.semesterRecords.reduce((sum, r) => sum + r.gpa * r.credits, 0);
  next.totalCredits = totalCredits;
  next.cumulativeGpa = round2(clamp((totalCredits > 0 ? weighted / totalCredits : 0) + next.gpaAdjustment, 0, 4));
  record.cumulativeGpa = next.cumulativeGpa;

  const transcript: Transcript = {
    semesterId: semester.id,
    semesterName: semester.name,
    rawGpa: round2(rawGpa),
    gpa: round2(gpa),
    capped: rawGpa > cap + 0.001,
    cap,
    avg: round1(avg),
    rank: record.rank,
    classRank: rankFromScore(avg, semester.routineMean, semester.routineSd, data.config.classSize),
    credits,
    totalCredits,
    cumulativeGpa: next.cumulativeGpa,
    failed: failedNames,
    failedIds
  };
  next.transcript = transcript;

  // 章末记忆：把本学期结果压缩成一条可回响的记忆，供下一学期与二周目引用。
  const memoryId = `memory:${semester.id}`;
  const summary = `${semester.shortName} GPA ${record.gpa.toFixed(2)}（累计 ${next.cumulativeGpa.toFixed(
    2
  )}），均分 ${record.avg}，排名 ${record.rank}/${data.config.cohortSize}，${
    failedNames.length > 0 ? `挂科 ${failedNames.length} 门` : '全部通过'
  }。`;
  record.summary = summary;
  record.memoryId = memoryId;
  if (!(next.memories ?? []).some((m) => m.id === memoryId)) {
    const echo =
      failedNames.length > 0
        ? '补考通知还压在书桌角落，你知道这段日子不能就这么翻过去。'
        : record.gpa >= 3.5
          ? '奖学金名单上有你的名字；那段泡在图书馆的日子，后来还会被你想起。'
          : '那些普通的晚自习，后来想起来，居然是最踏实的一段。';
    next.memories = [
      ...(next.memories ?? []),
      {
        id: memoryId,
        semesterId: semester.id,
        title: `${semester.shortName}的记忆`,
        text: summary,
        echo,
        createdAt: turnOf(next)
      }
    ];
  }
  next.flags[`memory_${semester.id}`] = true;

  // 奖学金：按本学期年级排名发放，前 5% / 10% / 20% 三档。
  const sch = data.config.money.scholarship;
  const pct = data.config.cohortSize > 0 ? record.rank / data.config.cohortSize : 1;
  let award = 0;
  if (pct <= sch.firstPct) award = sch.first;
  else if (pct <= sch.secondPct) award = sch.second;
  else if (pct <= sch.thirdPct) award = sch.third;
  next.flags.scholarshipThisSemester = award > 0;
  if (award > 0) {
    next.stats.money += award;
    next.log.push(`【奖学金】年级排名 ${record.rank}/${data.config.cohortSize}，获得 ${award} 元。`);
  }

  autoRecordLedgers(next, data);
  next.phase = 'final';
  return next;
}

export function autoRecordLedgers(state: GameState, data: GameData): void {
  for (const def of data.ledgers) {
    if (state.ledgerRecords.some((r) => r.id === def.id)) continue;
    if (evalCondition(state, def.recordCondition)) recordLedger(state, def.id);
  }
}

export function settleDueLedgers(state: GameState, data: GameData, point: 'juniorSpring' | 'seniorFall' | 'graduation'): void {
  for (const record of state.ledgerRecords) {
    if (record.status !== 'pending') continue;
    const def = data.ledgers.find((l) => l.id === record.id);
    if (!def || def.settleAt !== point) continue;
    record.status = 'settled';
    record.settledAt = point;
    record.settleText = def.text;
    applyEffects(state, def.effects, data);
    state.log.push(`【账本结算】${def.title}：${def.text}`);
  }
}

function recomputeAfterSettlement(state: GameState): void {
  recomputeCumulative(state);
}

export function advanceAfterFinal(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  if (next.phase !== 'final') return next;
  const semester = semesterOf(next, data);
  const point: LedgerSettlePoint | null =
    semester.index === 5 ? 'juniorSpring' : semester.index === 6 ? 'seniorFall' : null;
  if (point) {
    settleDueLedgers(next, data, point);
    recomputeAfterSettlement(next);
  }
  if (semester.index >= data.semesters.length - 1) {
    for (const p of ['juniorSpring', 'seniorFall', 'graduation'] as const) settleDueLedgers(next, data, p);
    recomputeAfterSettlement(next);
    settleExpiredWindows(next, data);
    computeEnding(next, data);
    next.phase = 'ending';
    return next;
  }
  const holiday = data.holidays.find((h) => h.afterSemesterId === semester.id);
  if (holiday) {
    next.currentHolidayId = holiday.id;
    next.phase = 'transition';
  } else {
    return beginNextSemester(next, data);
  }
  return next;
}

export function chooseHoliday(state: GameState, data: GameData, index: number): GameState {
  const next = cloneState(state);
  if (next.phase !== 'transition') return next;
  const holiday = data.holidays.find((h) => h.id === next.currentHolidayId);
  const option = holiday?.options[index];
  if (!holiday || !option) return next;
  applyEffects(next, option.effects, data);
  // 回家车票按往返 600 元计，每个假期过渡扣一次。
  applyEffects(next, { money: -data.config.money.homeTicket }, data);
  next.log.push(`【回家车票】往返 ${data.config.money.homeTicket} 元。`);
  next.log.push(`【${holiday.title}】${option.text}：${option.result}`);
  return beginNextSemester(next, data);
}

/**
 * 学期开始前的补考 / 缓考 / 重修结算。
 * 规则来自 config.makeup：补考成绩 = 期末总分 + passBonus；缓考在 flag 存在时自动通过；
 * 补考仍未通过则标记重修并增加压力。
 */
function resolveMakeups(state: GameState, data: GameData): void {
  const transcript = state.transcript;
  if (!transcript || transcript.failedIds.length === 0) return;
  const cfg = data.config.makeup;
  const deferred = Boolean(state.flags.deferredExam);
  for (const id of transcript.failedIds) {
    const name = data.courses.find((c) => c.id === id)?.name ?? id;
    const total = state.finalScores?.[id]?.total ?? 0;
    const passed = deferred && cfg.deferredAutoPass ? true : total + cfg.passBonus >= cfg.passScore;
    if (passed) {
      state.stats.pressure = clamp(state.stats.pressure + cfg.passPressure, 0, 100);
      state.counters.makeupPassed = (state.counters.makeupPassed ?? 0) + 1;
      // 补考通过后回写累计挂科，否则 failedCount 只增不减，延毕门槛永远成立。
      state.counters.clearedFails = (state.counters.clearedFails ?? 0) + 1;
      state.log.push(`【${deferred ? '缓考' : '补考'}】${name} 通过。`);
    } else {
      state.stats.pressure = clamp(state.stats.pressure + cfg.retakePressure, 0, 100);
      state.flags[`retake_${id}`] = true;
      state.counters.retakeCount = (state.counters.retakeCount ?? 0) + 1;
      state.log.push(`【重修】${name} 补考未通过，下学期需要重修。`);
    }
  }
  state.flags.deferredExam = false;
}

function beginNextSemester(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  resolveMakeups(next, data);
  next.semesterIndex += 1;
  const lastMemory = (next.memories ?? []).slice(-1)[0];
  if (lastMemory) next.log.push(`【回响】${lastMemory.echo}`);
  settleLoans(next, data);
  if (next.semesterIndex >= data.semesters.length) {
    computeEnding(next, data);
    next.phase = 'ending';
    return next;
  }
  const semester = semesterOf(next, data);
  next.week = 1;
  next.semesterMasteryCap = semester.masteryCap;
  next.checklist = initialChecklist(semester.id);
  if (semester.selection) {
    // 学期初先选课，选课结果决定本学期课程与考试内容。
    next.phase = 'courseSelect';
    next.courses = [];
  } else {
    next.phase = 'plan';
    next.courses = semester.courseIds
      .map((id) => data.courses.find((c) => c.id === id))
      .filter((c): c is CourseDef => Boolean(c))
      .map(courseStateFromDef);
  }
  next.transcript = null;
  next.midScores = null;
  next.midAvg = null;
  next.midRank = null;
  next.finalScores = null;
  next.currentHolidayId = null;
  next.planCounts = {};
  resetWeekFields(next);
  if (next.nodeMode) {
    // 学期切换：节点序号归零，并立刻走一次新学期的节点开场过渡带。
    next.nodeIndex = 0;
    next.nodeEventQueue = [];
    next.nodeSnapshot = null;
    next.nodeTransition = null;
    const first = data.nodes.find((n) => n.semester === semester.id);
    if (first) openNodeTransition(next, data, first);
  }
  if (next.phase === 'plan') return primeWeekStory(next, data);
  return next;
}

export function doRelationAction(state: GameState, data: GameData, charId: string, actionId: string): GameState {
  if (relationActionStatus(state, data, charId, actionId).allowed !== true) return state;
  const next = cloneState(state);
  const action = data.relations.actions.find((a) => a.id === actionId);
  if (!action) return state;
  ensureRelation(next, charId);
  const rel = next.relationshipStates[charId];
  const cfg = data.config.relationships;

  if (actionId === 'dismiss-best') {
    next.stats.fame = clamp(next.stats.fame + cfg.bestFriend.dismissFame, -50, 100);
    rel.affection = clamp(rel.affection * (1 - cfg.bestFriend.dismissFriendPct), 0, 100);
    syncFameFlags(next);
    next.bestFriendId = null;
    next.flags.bestFriend = false;
    next.log.push(`【解除挚友】名声 ${cfg.bestFriend.dismissFame}，对方友情值下降 40%。`);
    syncRelations(next);
    return next;
  }

  applyEffects(next, scaleEffectsByFame(next, action.effects), data);
  for (const item of action.rel) addRelationField(next, charId, item.field, item.value);
  rel.lastContactTurn = turnOf(next);

  if (actionId === 'become-best') {
    next.bestFriendId = charId;
    next.flags.bestFriend = true;
    const name = data.characters.find((c) => c.id === charId)?.name ?? charId;
    next.log.push(`【挚友】你和${name}正式成为挚友；每周可请挚友分析两次选项。`);
  } else if (actionId === 'set-crush') {
    next.crushTargetId = charId;
    next.flags.crush = true;
    const name = data.characters.find((c) => c.id === charId)?.name ?? charId;
    next.log.push(`【暗恋】你把${name}定为暗恋目标；其他角色的爱情值不再增长。`);
  } else if (actionId === 'confess') {
    // 表白无论成败都会用掉红玫瑰与手工礼品。
    addItem(next, 'red-rose', -1);
    addItem(next, 'handmade-gift', -1);
    const name = data.characters.find((c) => c.id === charId)?.name ?? charId;
    if (rel.romance >= cfg.confess.successLove && rel.trust >= cfg.confess.successTrust) {
      next.partnerId = charId;
      rel.route = 'romance';
      next.flags.romance = true;
      next.flags.couple = true;
      next.flags.confessAccepted = true;
      next.flags.confessRejected = false;
      next.log.push(`【表白成功】${name}接受了你的表白，你们成为情侣。`);
    } else {
      next.stats.pressure = clamp(next.stats.pressure + cfg.confess.failPressure, 0, 100);
      next.flags.confessRejected = true;
      next.log.push(`【表白失败】${name}没有接受；压力 +${cfg.confess.failPressure}。`);
    }
  }

  if (rel.type === 'lover' && rel.affection >= data.relations.romance.affection && rel.trust >= data.relations.romance.trust) {
    rel.route = 'romance';
  }
  syncRelations(next);
  return next;
}

function avgRel(state: GameState, data: GameData): number {
  const ids = data.characters.filter((c) => c.relatable).map((c) => c.id);
  const values = ids.map((id) => state.relationshipStates[id]?.affection ?? 0);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function computeEnding(state: GameState, data: GameData): void {
  const eligible = [...data.endings].sort((a, b) => a.priority - b.priority);
  const picked = eligible.find((e) => evalCondition(state, e.condition)) ?? eligible[eligible.length - 1];
  const transcript = state.transcript;
  const ending: EndingResult = {
    id: picked?.id ?? 'ending_ordinary',
    title: picked?.title ?? '普通但完整',
    body: picked?.body ?? ['四年就这样过去了。'],
    giveup: picked?.giveup ?? [],
    tags: picked?.tags ?? ['ordinary'],
    avgRel: round1(avgRel(state, data)),
    gpa: state.cumulativeGpa,
    avg: transcript?.avg ?? 0,
    rank: transcript?.rank ?? data.config.cohortSize,
    credits: state.totalCredits,
    loverName: state.loverName,
    runNo: state.runNo,
    ngPlus: state.ngPlus,
    semesters: state.semesterRecords
  };
  state.ending = ending;
}

/** 供测试与 UI 直接调用（会修改传入状态，调用方通常传 clone）。 */
export function computeEndingState(state: GameState, data: GameData): GameState {
  const next = cloneState(state);
  computeEnding(next, data);
  next.phase = 'ending';
  return next;
}

export type LedgerSettlePoint = 'juniorSpring' | 'seniorFall' | 'graduation';

export function currentSemester(state: GameState, data: GameData): SemesterDef {
  return semesterOf(state, data);
}

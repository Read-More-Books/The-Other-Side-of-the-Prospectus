import { gameData } from '../src/data/index';
import * as Engine from '../src/core/engine';
import type { EventChoice, GameData, GameState, Phase } from '../src/shared/gameTypes';

export const FIXED_NOW = 1_760_000_000_000;

export interface SimulateStep {
  phase: Phase;
  before: GameState;
  after: GameState;
}

/** 唯一模拟口径：所有扫描/诊断脚本与测试都通过它跑完整局。 */
export interface SimulateOptions {
  seed: number;
  planA?: string;
  planB?: string;
  choiceIndex?: number;
  stopAtWeek?: number;
  chooseWindows?: boolean;
  holidayIndex?: number;
  maxSteps?: number;
  /** 模拟口径：缺省沿用 config.timeMode；显式传入优先。 */
  timeMode?: 'weeks' | 'nodes';
  /** 策略选择回调：返回该事件的选项下标。 */
  strategy?: (choices: EventChoice[], state: GameState) => number;
  /** 假期去向：固定下标或按状态动态选择。 */
  holiday?: number | ((state: GameState, data: GameData) => number);
  /** 节点考试是否参加：缺省参加。 */
  checkpoint?: boolean | ((state: GameState, data: GameData) => boolean);
  /** 数据副本（扫描脚本注入参数时使用），缺省用全局 gameData。 */
  data?: GameData;
  /** 每次推进后的钩子，用于逐阶段采集读数。 */
  onStep?: (step: SimulateStep) => void;
}

const SIMULATE_KEYS = new Set([
  'seed',
  'planA',
  'planB',
  'choiceIndex',
  'stopAtWeek',
  'chooseWindows',
  'holidayIndex',
  'maxSteps',
  'timeMode',
  'strategy',
  'holiday',
  'checkpoint',
  'data',
  'onStep'
]);

function assertSimulateOptions(options: Record<string, unknown>): void {
  for (const key of Object.keys(options)) {
    if (!SIMULATE_KEYS.has(key)) throw new Error(`simulate: 不支持的参数 ${key}`);
  }
}

function autoWindow(state: GameState, data: GameData): GameState {
  if (state.phase !== 'plan') return state;
  const candidates = data.windows
    .filter((w) => w.semesterId === data.semesters[state.semesterIndex]?.id)
    .filter((w) => state.week >= w.startWeek && state.week <= w.endWeek)
    .filter((w) => Engine.windowAvailable(state, data, w));
  if (!candidates.length) return state;
  return Engine.selectWindow(state, data, candidates[0].id);
}

function autoSelectCourse(state: GameState, data: GameData): GameState {
  const semester = data.semesters[state.semesterIndex];
  const option = semester?.selection?.options[0];
  return option ? Engine.selectCourses(state, data, option.id) : state;
}

/** 补满本周计划位：优先给定时，再按可用性回退，保证 startWeek 能推进。 */
function fillPlans(state: GameState, data: GameData, preferred: string[] = ['P01', 'P09']): GameState {
  const capacity = Engine.planCapacity(state);
  let next = state;
  const candidates = [
    ...preferred,
    'P09', 'P01', 'P10', 'P02', 'P06', 'P13', 'P14', 'P11', 'P04',
    'P07', 'P16', 'P05', 'P12', 'P03', 'P15', 'P19', 'P08', 'P17', 'P18'
  ];
  for (const id of candidates) {
    if (next.selected.length >= capacity) break;
    if (next.selected.includes(id)) continue;
    if (Engine.planBlocker(next, data, id)) continue;
    next = Engine.togglePlan(next, data, id);
  }
  return next;
}

/** 以固定策略跑一整局：两个计划 + 自动窗口 + 指定选项。 */
export function simulate(options: SimulateOptions): GameState {
  assertSimulateOptions(options as unknown as Record<string, unknown>);
  const data = options.data ?? gameData;
  const {
    seed,
    planA = 'P01',
    planB = 'P09',
    choiceIndex = 0,
    stopAtWeek,
    chooseWindows = true,
    holidayIndex = 0,
    maxSteps = 900
  } = options;
  let state = Engine.createGame(data, seed, FIXED_NOW, options.timeMode ? { timeMode: options.timeMode } : {});
  let steps = 0;
  let stopped = false;

  while (state.phase !== 'ending' && steps < maxSteps) {
    if (stopAtWeek && state.phase === 'plan' && state.week >= stopAtWeek && state.semesterIndex === 0) {
      stopped = true;
      break;
    }
    const before = state;
    const phase = state.phase;
    switch (phase) {
      case 'courseSelect':
        state = autoSelectCourse(state, data);
        break;
      case 'plan': {
        let next = fillPlans(state, data, [planA, planB]);
        if (chooseWindows) next = autoWindow(next, data);
        state = Engine.startWeek(next, data);
        break;
      }
      case 'event': {
        const choices = data.events.find((e) => e.id === state.currentEvent)?.choices ?? [];
        const index = options.strategy ? options.strategy(choices, state) : choiceIndex;
        state = Engine.resolveChoice(state, data, index);
        break;
      }
      case 'eventResult':
        state = Engine.commitEventResult(state, data);
        break;
      case 'checkpoint': {
        const fixed = options.checkpoint ?? true;
        const participate = typeof fixed === 'function' ? fixed(state, data) : fixed;
        state = Engine.resolveCheckpoint(state, data, participate);
        break;
      }
      case 'checkpointResult':
        state = Engine.advanceAfterCheckpoint(state, data);
        break;
      case 'mid':
        state = Engine.advanceAfterMidterm(state, data);
        break;
      case 'final':
        state = Engine.advanceAfterFinal(state, data);
        break;
      case 'transition': {
        const pick = options.holiday ?? holidayIndex;
        const index = typeof pick === 'function' ? pick(state, data) : pick;
        state = Engine.chooseHoliday(state, data, index);
        break;
      }
      default:
        steps = maxSteps;
        continue;
    }
    options.onStep?.({ phase, before, after: state });
    steps += 1;
  }

  if (!stopped && state.phase !== 'ending') {
    throw new Error(`模拟未到达结局，停在 ${state.phase} / 学期 ${state.semesterIndex} / 第 ${state.week} 周`);
  }
  return state;
}

/** 从任意中间状态继续跑到结局，用于读档重放对比。 */
export function continueToEnding(start: GameState, choiceIndex = 0): GameState {
  let state = start;
  let steps = 0;
  while (state.phase !== 'ending' && steps < 900) {
    switch (state.phase) {
      case 'courseSelect':
        state = autoSelectCourse(state, gameData);
        break;
      case 'plan': {
        let next = fillPlans(state, gameData, ['P01', 'P09']);
        next = autoWindow(next, gameData);
        state = Engine.startWeek(next, gameData);
        break;
      }
      case 'event':
        state = Engine.resolveChoice(state, gameData, choiceIndex);
        break;
      case 'eventResult':
        state = Engine.commitEventResult(state, gameData);
        break;
      case 'checkpoint':
        state = Engine.resolveCheckpoint(state, gameData, true);
        break;
      case 'checkpointResult':
        state = Engine.advanceAfterCheckpoint(state, gameData);
        break;
      case 'mid':
        state = Engine.advanceAfterMidterm(state, gameData);
        break;
      case 'final':
        state = Engine.advanceAfterFinal(state, gameData);
        break;
      case 'transition':
        state = Engine.chooseHoliday(state, gameData, 0);
        break;
    }
    steps += 1;
  }
  if (state.phase !== 'ending') throw new Error(`继续模拟未到达结局，停在 ${state.phase}`);
  return state;
}

/** 推进到大一上的指定周计划阶段（用于“存档—读档”对比）。 */
export function runToWeek(seed: number, targetWeek: number): GameState {
  let state = Engine.createGame(gameData, seed, FIXED_NOW);
  let steps = 0;
  while (steps < 200) {
    if (state.phase === 'plan' && state.semesterIndex === 0 && state.week >= targetWeek) return state;
    if (state.phase === 'ending') return state;
    switch (state.phase) {
      case 'courseSelect':
        state = autoSelectCourse(state, gameData);
        break;
      case 'plan': {
        const next = fillPlans(state, gameData, ['P01', 'P09']);
        state = Engine.startWeek(next, gameData);
        break;
      }
      case 'event':
        state = Engine.resolveChoice(state, gameData, 0);
        break;
      case 'eventResult':
        state = Engine.commitEventResult(state, gameData);
        break;
      case 'checkpoint':
        state = Engine.resolveCheckpoint(state, gameData, true);
        break;
      case 'checkpointResult':
        state = Engine.advanceAfterCheckpoint(state, gameData);
        break;
      case 'mid':
        state = Engine.advanceAfterMidterm(state, gameData);
        break;
      case 'final':
        state = Engine.advanceAfterFinal(state, gameData);
        break;
      case 'transition':
        state = Engine.chooseHoliday(state, gameData, 0);
        break;
    }
    steps += 1;
  }
  throw new Error('runToWeek 未到达目标周');
}

export function withMaxedCourses(state: GameState): GameState {
  return {
    ...state,
    stats: {
      energy: 100,
      pressure: 0,
      focus: 100,
      selfTrust: 100,
      boundary: 80,
      money: 5000,
      fame: 0,
      sleepDebt: 0
    },
    courses: state.courses.map((course) => ({
      ...course,
      mastery: 100,
      baseMastery: 100,
      recentPractice: 100,
      stability: 100,
      confidence: 100,
      attendance: 100,
      homework: 100,
      quiz: 100
    })),
    planCounts: { ...state.planCounts, P02: 5 },
    weekStudy: 10,
    strategy: 'steady' as const
  };
}

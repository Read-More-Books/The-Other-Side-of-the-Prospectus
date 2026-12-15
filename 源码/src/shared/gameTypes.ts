/** 全局共享类型：主进程、渲染进程与核心引擎都只依赖这一层。 */

export type StatKey = 'energy' | 'pressure' | 'focus' | 'selfTrust' | 'boundary' | 'money' | 'fame' | 'sleepDebt';

/** 存档槽位：自动档或 1–3 号手动档 */
export type SlotId = 'auto' | 1 | 2 | 3;

export interface SaveMeta {
  week: number;
  phase: Phase;
  gpa: number | null;
  endingId: string | null;
  loverName: string;
  semesterIndex: number;
  semesterName: string;
  runNo: number;
}

export interface Stats {
  energy: number;
  pressure: number;
  focus: number;
  selfTrust: number;
  boundary: number;
  money: number;
  /** 名声值：-50 到 100 */
  fame: number;
  sleepDebt: number;
}

export type Strategy = 'steady' | 'rush' | 'safe';
export type Phase =
  | 'plan'
  | 'courseSelect'
  | 'event'
  | 'eventResult'
  | 'checkpoint'
  | 'checkpointResult'
  | 'mid'
  | 'final'
  | 'transition'
  | 'ending';

export type RelationshipType = 'roommate' | 'classmate' | 'org' | 'mentor' | 'family' | 'lover';
export type RelationField = 'affection' | 'trust' | 'reliance' | 'tension' | 'romance';

/* ---------- 条件 DSL：事件、窗口、账本、结局共用 ---------- */

export interface MetricCondition {
  metric: string;
  gte?: number;
  lte?: number;
  gt?: number;
  lt?: number;
  eq?: number | string | boolean;
}

export type PromiseStatus = 'open' | 'kept' | 'missed' | 'broken';

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { flag: string; value?: boolean }
  /** 承诺账本：判断某条承诺是否存在/处于指定状态。 */
  | { promise: string; status?: PromiseStatus }
  /** 记忆册：判断某条记忆是否已获得。 */
  | { memory: string }
  /** 路线节点：当前以 route:<id> flag 承载，后续可替换为专门路线表。 */
  | { route: string }
  | MetricCondition;

/* ---------- 效果 ---------- */

export interface ExperienceGain {
  id: string;
  level?: number;
  weeks?: number;
  evidence?: number;
}

export interface Effects {
  study?: number;
  english?: number;
  energy?: number;
  pressure?: number;
  focus?: number;
  selfTrust?: number;
  boundary?: number;
  money?: number;
  fame?: number;
  /** 正值表示增加睡眠债，负值表示偿还 */
  sleep?: number;
  stability?: number;
  /** 学习效果的目标课程 id，缺省为全部课程 */
  target?: string;
  /** 关系好感增量（兼容旧数据） */
  rel?: Record<string, number>;
  /** 关系四维增量，例如 { id: "lover", field: "tension", value: -4 } */
  relFields?: { id: string; field: RelationField; value: number }[];
  flags?: Record<string, boolean>;
  unflag?: string[];
  strategy?: Strategy;
  /** 通用计数：cet4、cet6、offers、internshipCount、research、partTimeWeeks 等 */
  counter?: Record<string, number>;
  /** 直接修正累计 GPA，例如 -0.2 */
  gpaDelta?: number;
  /** 记入经历账本 */
  experience?: ExperienceGain[];
  /** 记录延迟结算账本条目 */
  ledger?: string[];
  /** 立下一条承诺：到期未处理会变成 missed。 */
  promise?: { id?: string; who: string; text: string; weeks?: number };
  /** 结算一条承诺。 */
  promiseResult?: { id: string; status: Exclude<PromiseStatus, 'open'> };
}

export interface EventLine {
  who: string;
  text: string;
  ch?: string;
  expr?: string;
}

/* ---------- 节点制条款类型（§25） ---------- */

/** 事件位：A 主线 / B 关系 / C 回声。 */
export type SlotKind = 'A' | 'B' | 'C';
/** 事件位层的三个枚举；与事实层的 witness/report 严格隔离。 */
export type SlotState = 'resolved' | 'declined' | 'missed';
/** 事实层两个枚举。 */
export type FactMode = 'witness' | 'report';
/** 选项原型。 */
export type ChoiceArchetype = 'safe' | 'stake' | 'relational' | 'exit';

export interface ChoiceCheck {
  metric: string;
  gte?: number;
  lte?: number;
  /** 0–1 的概率阈值；使用概率时掷骰结果写入节点快照，重放读取、不得重掷。 */
  dice?: number;
}

export interface MissQueueEntry {
  threadId: string;
  eventId: string;
  /** 事件所属节点 id。 */
  node: string;
  factMode: FactMode;
  family: string;
  replayable: boolean;
  text: string;
  yearbookText: string;
  queuedAtNode: number;
  /** 剩余可呈现的节点数，TTL 2。 */
  ttl: number;
}

export interface YearbookEntry {
  recordType: 'single' | 'missed-summary' | 'choice';
  threadId: string;
  slotState: SlotState;
  factMode: FactMode;
  node: string;
  semesterId: string;
  text: string;
  yearbookText: string;
  mergedThreadIds: string[];
}

export interface Yearbook {
  missed: YearbookEntry[];
  declined: YearbookEntry[];
}

export interface NodeSlotRef {
  slot: SlotKind;
  eventId: string | null;
  threadId: string | null;
  characterId: string | null;
  rendered: boolean;
  slotState?: SlotState;
  factMode?: FactMode;
}

export interface NodeLog {
  /** 玩家实际进入过的节点 id。 */
  attended: string[];
  /** 键为 `${nodeId}:${slot}`。 */
  slots: Record<string, NodeSlotRef>;
  /** check 掷骰结果：键为 `${nodeId}:${slot}:${choiceIndex}`。 */
  rolls: Record<string, number>;
  lastNodeIndex: number;
}

export interface NodeSnapshot {
  nodeId: string;
  nodeOrdinal: number;
  semesterId: string;
  planTags: string[];
  slots: NodeSlotRef[];
  candidates: Record<SlotKind, string[]>;
  queueBefore: string[];
  queueAfter: string[];
  slotState: Record<string, SlotState>;
  factMode: Record<string, FactMode>;
  recordType: string | null;
  merges: { threadId: string; mergedThreadIds: string[] }[];
  checks: Record<string, { metric: string; value: number; passed: boolean; roll?: number }>;
  tagHint: string | null;
  backfill: string | null;
  /** 过渡带执行顺序，验收用。 */
  order: string[];
}

/** 节点开场过渡带：回填只在这里呈现，不占事件位与计划槽。 */
export interface NodeTransition {
  nodeId: string;
  order: string[];
  backfill: { threadId: string; eventId: string; text: string } | null;
  catchUpDone: boolean;
  tagHint: string | null;
  merged: boolean;
  /** 本节点开场合并掉的 thread，写入节点快照。 */
  merges: { threadId: string; mergedThreadIds: string[] }[];
}

export interface EventChoice {
  text: string;
  effects: Effects;
  result: string;
  /** 选项原型：safe / stake / relational / exit，见 §25.5。 */
  archetype?: ChoiceArchetype;
  /** stake 的判定：默认纯阈值；带 dice 时掷骰结果写入节点快照、重放只读。 */
  check?: ChoiceCheck;
  /** 判定失败时的可观测后果（flag / 关 thread / 降关系 / 触发后续）。 */
  failEffects?: Effects;
  failResult?: string;
  /** exit 选项显式关闭 thread，写入 closedThreads。 */
  closeThread?: boolean;
  /** 信息分级 0–3：Lv.2 给区间，Lv.3 给确切值与失败后果。 */
  infoText?: string[];
}

export interface EventReq {
  flags?: string[];
  notFlags?: string[];
  minRel?: Record<string, number>;
}

export interface EventDef {
  id: string;
  semesterId: string;
  title: string;
  category?: string;
  weeks: [number, number];
  scene: string;
  time: 'morning' | 'day' | 'night' | string;
  weather: 'clear' | 'rain' | 'snow' | string;
  forced?: boolean;
  /** 关键剧情节点：直接打断周循环，不进入计划阶段。 */
  interrupt?: boolean;
  /** 同池加权随机；缺省为 1。 */
  weight?: number;
  /** 进入事件时播放的音效，例如 phone / door。 */
  sfx?: string;
  req?: EventReq;
  /** 新的条件入口：与 req 并存，优先使用；支持 flag/关系/承诺/记忆/路线节点。 */
  requirements?: Condition;
  /** 事件位：A 主线 / B 关系 / C 回声；未登记的旧章节事件缺省。 */
  slot?: SlotKind;
  /** 所属 thread；B/C 位按 thread 链继续。 */
  threadId?: string;
  /** 同一 thread 的下一个事件。 */
  threadNext?: string;
  /** thread 到期节点：到期未渲染即 missed。 */
  threadDueNode?: string;
  /** missed 后是否可进回填队列。 */
  replayable?: boolean;
  /** 年鉴文案。 */
  yearbookText?: string;
  /** 计划 tag 命中用标签。 */
  tags?: string[];
  /** B 位决定“谁出现”。 */
  characterId?: string;
  /** C 位无命中时走世界表。 */
  world?: boolean;
  /** 未按条款改造的事件标记（S2–S8 现状保留）。 */
  pending?: boolean;
  lines: EventLine[];
  choices: EventChoice[];
}

export interface PlanDef {
  id: string;
  group: string;
  name: string;
  desc: string;
  effects: Effects;
  requires?: Condition;
  /** false 表示整个存档只能选一次；缺省可重复。 */
  repeatable?: boolean;
  /** 累计使用 3 次后为考试提供 +2 的复习节奏加成。 */
  examRoutine?: boolean;
  /** 选中时作为补充说明显示，缺省不显示。 */
  opportunityText?: string;
  /** 计划标签 1–2 个；未声明按 ["general"]。 */
  tags?: string[];
}

export interface CourseInitial {
  mastery: number;
  recentPractice: number;
  stability: number;
  confidence: number;
  attendance: number;
  homework: number;
  quiz: number;
  curve: number;
}

export interface CourseDef {
  id: string;
  name: string;
  type: string;
  credits: number;
  weights: { process: number; mid: number; final: number };
  initial: CourseInitial;
}

export interface CharacterDef {
  id: string;
  name: string;
  role: string;
  type: RelationshipType;
  relatable: boolean;
  /** 性别用于巧克力/脉动的赠予对象限制。 */
  gender: 'male' | 'female';
}

export interface SceneDef {
  id: string;
  name: string;
}

/* ---------- 学期 / 课程 ---------- */

export interface CourseSelectionOption {
  id: string;
  name: string;
  desc: string;
  courseIds: string[];
  effects?: Effects;
}

/** 学期初选课：选项决定本学期实际修读的课程。 */
export interface SemesterSelection {
  title: string;
  prompt: string;
  options: CourseSelectionOption[];
}

export interface SemesterDef {
  id: string;
  index: number;
  name: string;
  shortName: string;
  academicYear: number;
  season: 'fall' | 'spring';
  weeks: number;
  midtermWeek: number;
  finalWeek: number;
  hasMidterm: boolean;
  gpaCap: number;
  masteryCap: number;
  courseIds: string[];
  routineMean: number;
  routineSd: number;
  /** 节点制配额：节点数 / 每节点事件位 / 每节点计划槽 / 可规划节点数。 */
  nodePlan?: {
    count: number;
    eventSlotsPerNode: number;
    planSlotsPerNode: number;
    planNodes: number;
  };
  /** 有该字段的学期在开始时需要先选课。 */
  selection?: SemesterSelection;
}

/* ---------- 互斥窗口 ---------- */

export interface WindowDef {
  id: string;
  semesterId: string;
  startWeek: number;
  endWeek: number;
  title: string;
  group: string;
  description: string;
  requires?: Condition;
  baseInfo: number;
  infoText: Record<string, string>;
  effects: Effects;
  missEffects: Effects;
  missText: string;
  visibleWhenLocked?: boolean;
}

export interface WindowState {
  info: number;
  status: 'open' | 'done' | 'missed';
  semesterId: string;
  resolvedWeek?: number;
}

/* ---------- 延迟结算账本 ---------- */

export type LedgerSettlePoint = 'juniorSpring' | 'seniorFall' | 'graduation';

export interface LedgerDef {
  id: string;
  title: string;
  source: string;
  recordCondition: Condition;
  settleAt: LedgerSettlePoint;
  effects: Effects;
  text: string;
  visibleToPlayer: 'full' | 'partial' | 'hidden';
}

export interface LedgerRecord {
  id: string;
  recordedSemester: number;
  recordedWeek: number;
  status: 'pending' | 'settled';
  settledAt?: LedgerSettlePoint;
  settleText?: string;
}

/* ---------- 经历账本 ---------- */

export interface ExperienceDef {
  id: string;
  name: string;
  type: 'internship' | 'competition' | 'research' | 'club' | 'volunteer' | 'language';
  maxLevel: number;
  resumeWeight: number;
  expiresAtSemester: number;
}

export interface ExperienceState {
  id: string;
  name: string;
  type: ExperienceDef['type'];
  weeks: number;
  level: number;
  evidence: number;
  resumeWeight: number;
  expiresAtSemester: number;
  acquiredSemester: number;
}

/* ---------- 关系动作 ---------- */

export interface RelationTypeDef {
  type: RelationshipType;
  label: string;
  decay: { affection: number; trust: number; tension: number };
  proximity: number;
  contactGraceWeeks: number;
  pressureIfSilent?: number;
}

export interface RelationActionDef {
  id: string;
  name: string;
  desc: string;
  requires?: Condition;
  effects: Effects;
  rel: { field: RelationField; value: number }[];
  /** friend/love 按友情/爱情阈值解锁；couple 需要已确认情侣。 */
  kind?: 'friend' | 'love' | 'couple' | 'special';
  minFriend?: number;
  minLove?: number;
}

export interface RelationsData {
  types: RelationTypeDef[];
  actions: RelationActionDef[];
  tension: { threshold: number; explosionCooldownWeeks: number; reset: number };
  romance: { affection: number; trust: number; weeks: number };
}

export interface RelationshipState {
  id: string;
  type: RelationshipType;
  /** 友情值（文档「友情值」，旧界面称好感） */
  affection: number;
  trust: number;
  reliance: number;
  tension: number;
  /** 爱情值（文档「爱情值」，0–100） */
  romance: number;
  lastContactTurn: number;
  route: 'friend' | 'romance' | 'mentor' | 'family' | 'none';
  explosions: number;
}

/** 一条承诺：答应了谁、什么事、什么时候到期。 */
export interface PromiseRecord {
  id: string;
  who: string;
  text: string;
  /** 立下承诺时的全局 turn。 */
  madeTurn: number;
  /** 到期 turn；超过后仍未结算变为 missed。 */
  dueTurn: number;
  status: PromiseStatus;
  resolvedTurn?: number;
  sourceEventId?: string;
}

/** 一条章节记忆：章末自动生成，后续可在事件/日志里回响。 */
export interface MemoryRecord {
  id: string;
  semesterId: string;
  title: string;
  text: string;
  echo: string;
  createdAt: number;
}

/** 一笔借款：向好友/暗恋目标借的钱，按周计息到期。 */
export interface LoanRecord {
  id: string;
  lenderId: string;
  amount: number;
  /** 借款时的 turn（semesterIndex * 16 + week） */
  borrowedTurn: number;
  /** 到期 turn；到期未还进入逾期结算。 */
  dueTurn: number;
  status: 'pending' | 'repaid' | 'overdue';
  repaidTurn?: number;
  /** 借款时对方是否为暗恋目标，决定逾期是否同时扣爱情值。 */
  isCrush: boolean;
}

/* ---------- 道具 / 背包 / 骰子 ---------- */

export type ItemKind = 'food' | 'drink' | 'gift' | 'equipment' | 'key' | 'ticket' | 'confession' | 'card';

export interface ItemDef {
  id: string;
  name: string;
  price: number;
  kind: ItemKind;
  desc: string;
  /** 同一回合（本作以一周为一回合）使用上限。 */
  dailyLimit?: number;
  /** 同一赠送对象每回合上限。 */
  targetWeeklyLimit?: number;
  /** 可赠送对象性别；缺省不可赠送。 */
  giftTarget?: 'female' | 'male';
  /** 永久物品，不消耗；重复购买无效。 */
  permanent?: boolean;
  /** 唯一物品，同一时间只能持有一个。 */
  unique?: boolean;
  /** 不出现在商店，只能通过校园行动获得。 */
  hidden?: boolean;
  /** 商店是否可购买，缺省 true。 */
  purchasable?: boolean;
  /** 使用后的直接数值效果；特殊效果由引擎处理。 */
  effects?: Effects;
}

export interface ItemUsage {
  count: number;
  /** 记录最后使用的回合，用于跨周重置限次。 */
  turn: number;
}

export interface ItemRuntime {
  /** 辣条：下一次压力增加时减少的量。 */
  pressureGainReduction: number;
  /** 香飘飘：当晚睡觉额外减少的压力。 */
  nightPressureRelief: number;
  /** 方便面：本周可替代的餐数。 */
  mealCredits: number;
  /** 巧克力：目标下一次爱情值增加时额外增加的百分点。 */
  romanceBonus: Record<string, number>;
  /** 方便面连续食用次数。 */
  noodleStreak: number;
  /** 上一次吃方便面的回合。 */
  noodleLastTurn: number;
  /** 教师饭卡累计进入教师窗口次数。 */
  teacherCardVisits: number;
  /** 演唱会门票购买回合；非当回合使用会作废。 */
  ticketTurn: number;
  /** 图书馆咖啡：本周学习效率加成。 */
  studyBonus: number;
  /** 图书馆咖啡：当晚少恢复的压力。 */
  coffeePenalty: number;
}

/** 一张周计划卡被安排到某个建筑的具体行动上。 */
export interface PlanLocationState {
  slot: 0 | 1;
  buildingId: string;
  actionId: string;
  /** 结伴人数 / 作业组员数；不适用时为 0。 */
  companions: number;
  /** 需要指定对象的行动（约饭、运动、送人回寝室）。 */
  targetId?: string;
}

export interface DiceRoll {
  id: string;
  title: string;
  dice: number[];
  total: number;
  outcome: string;
  turn: number;
}

/* ---------- 假期过渡 ---------- */

export interface HolidayOption {
  text: string;
  desc: string;
  effects: Effects;
  result: string;
}

export interface HolidayDef {
  id: string;
  afterSemesterId: string;
  title: string;
  season: 'winter' | 'summer';
  kicker: string;
  intro: string;
  options: HolidayOption[];
}

/* ---------- 节点考试 ---------- */

export interface CheckpointOutcome {
  minScore: number;
  text: string;
  effects: Effects;
}

export interface CheckpointDef {
  id: string;
  semesterId: string;
  week: number;
  title: string;
  kicker: string;
  description: string;
  registrationFlag?: string;
  base: number;
  terms: { metric: string; weight: number }[];
  sigma: number;
  minScore: number;
  maxScore: number;
  passScore: number;
  outcomes: CheckpointOutcome[];
  skipText: string;
}

export interface CheckpointResult {
  id: string;
  title: string;
  score: number;
  passed: boolean;
  text: string;
  skipped: boolean;
}

/* ---------- 结局 ---------- */

export interface EndingDef {
  id: string;
  title: string;
  hint: string;
  priority: number;
  condition: Condition;
  body: string[];
  giveup: string[];
  tags: string[];
}

/* ---------- 配置 ---------- */

export interface ConfigData {
  timeMode: 'weeks' | 'nodes';
  cohortSize: number;
  classSize: number;
  initialStats: Stats;
  initialRelations: Record<string, number>;
  loverNames: string[];
  baseline: {
    pressureBase: number;
    pressureSleepDebt: number;
    sleepDebtDanger: number;
    energyRecover: number;
    focusBase: number;
    focusSleepDebt: number;
  };
  money: {
    initial: number;
    monthlyRemittance: number;
    monthEveryWeeks: number;
    networkFee: number;
    waterFee: number;
    homeTicket: number;
    mealPrice: number;
    mealsPerDay: number;
    daysPerWeek: number;
    scholarship: {
      first: number;
      second: number;
      third: number;
      firstPct: number;
      secondPct: number;
      thirdPct: number;
    };
    partTime: { clean: number; flyer: number; tutorMonthly: number; tutorSessions: number };
  };
  makeup: {
    passBonus: number;
    passScore: number;
    retakePressure: number;
    passPressure: number;
    deferredAutoPass: boolean;
  };
  autoSlot: Effects;
  windowGroupLimits: Record<string, number>;
  highPressureThreshold: number;
  newGamePlus: { trustBonusPerEnding: number; maxBonus: number; money: number };
  /** 友情 / 爱情阈值、挚友、表白与借贷口径。 */
  relationships: {
    friendTiers: { study: number; outing: number; answer: number; proxy: number; best: number };
    loveTiers: { meal: number; shopping: number; gift: number; date: number; confess: number };
    bestFriend: { dismissFame: number; dismissFriendPct: number };
    confess: { successLove: number; successTrust: number; failPressure: number };
    loan: {
      friendMax: number;
      crushMax: number;
      dueWeeks: number;
      overdueFame: number;
      friendLossPct: number;
      loveLossPct: number;
      minFame: number;
    };
    analyze: { perWeek: number };
  };
  /** 系统上限，供测试断言 */
  content: { semesters: number; windows: number; ledgerEntries: number; endings: number; plans: number };
}

/** 校历年度节点：运动会、音乐节、社团周、美食周、体检、体测。 */
export interface AnnualNodeDef {
  id: string;
  title: string;
  desc: string;
  semesterIds: string[];
  week: number;
  /** 节点类型，供建筑行动的开放判定使用。 */
  kind?: 'sports' | 'music' | 'club' | 'food' | 'checkup' | 'fitness';
  effects?: Effects;
  log?: string;
}

/** 设计文档 §10.7 的节点卡：一个节点 = 一个拐点。 */
export interface NodeDef {
  /** 稳定 ID，如 evt.node.s1_01 */
  id: string;
  /** 显示名，≤10 字，E042 */
  x_nodeName: string;
  semester: string;
  elapsedWeeks: number;
  /** 固定 2 个计划槽 */
  planSlots: number;
  /** 3 个事件位：节点必发 / 关系 / 偶遇 */
  events: {
    node: string | null;
    relation: string | null;
    encounter: string | null;
  };
  /** 本节点唯一窗口，E041 */
  x_window: string;
  /** 场景调度：一个节点只属于一个场景，12 个 scene id 之一（单值）。 */
  sceneId: string;
  /** 与上一节点换场时的过渡句（时间 + 地点）；同场节点可省略。 */
  x_transition?: string;
  facts: { id: string; kind: 'witness' | 'report' }[];
  /** 错过本节点时的兜底文本 */
  fallbackText: string;
  /** 路线节点的卡面标题，仅 26 / 30 / 34 使用 */
  x_variantName?: string;
  /** active = 已按条款改造；pending = 保留现状、校验降为 warning。 */
  status?: 'active' | 'pending';
  /** 学期内序号（0 起），节点快照与固定抽检用。 */
  nodeOrdinal?: number;
}

export interface GameData {
  plans: PlanDef[];
  events: EventDef[];
  fillerEvent: EventDef;
  courses: CourseDef[];
  characters: CharacterDef[];
  scenes: SceneDef[];
  endings: EndingDef[];
  semesters: SemesterDef[];
  windows: WindowDef[];
  ledgers: LedgerDef[];
  holidays: HolidayDef[];
  checkpoints: CheckpointDef[];
  experiences: ExperienceDef[];
  relations: RelationsData;
  items: ItemDef[];
  annualNodes: AnnualNodeDef[];
  nodes: NodeDef[];
  config: ConfigData;
}

/* ---------- 运行时状态 ---------- */

export interface CourseState {
  id: string;
  mastery: number;
  baseMastery: number;
  recentPractice: number;
  stability: number;
  confidence: number;
  attendance: number;
  homework: number;
  quiz: number;
  curve: number;
}

export interface CourseSnapshot {
  id: string;
  mastery: number;
  /** 旧存档可能没有该字段，缺省视为 0 增量。 */
  stability?: number;
}

export interface Snapshot {
  stats: Stats;
  relations: Record<string, number>;
  courses: CourseSnapshot[];
}

export interface StatDiff {
  stats: Partial<Record<StatKey, number>>;
  rel: Record<string, number>;
  mastery: Record<string, number>;
  /** 课程稳定性变化（0–100 的绝对值增量） */
  stability: Record<string, number>;
}

export interface EventResult {
  title: string;
  choiceText: string;
  result: string;
  diff: StatDiff;
}

export interface FinalRow {
  process: number;
  mid: number;
  final: number;
  total: number;
  gp: number;
  letter: string;
  countedMid: boolean;
}

export interface Transcript {
  semesterId: string;
  semesterName: string;
  rawGpa: number;
  gpa: number;
  capped: boolean;
  cap: number;
  avg: number;
  rank: number;
  classRank: number;
  credits: number;
  totalCredits: number;
  cumulativeGpa: number;
  failed: string[];
  failedIds: string[];
}

export interface SemesterRecord {
  semesterId: string;
  semesterName: string;
  gpa: number;
  rawGpa: number;
  avg: number;
  credits: number;
  cumulativeGpa: number;
  failed: number;
  rank: number;
  cap: number;
  /** 章末总结：一句话回顾本学期。 */
  summary?: string;
  /** 对应记忆册条目 id。 */
  memoryId?: string;
}

export interface EndingResult {
  id: string;
  title: string;
  body: string[];
  giveup: string[];
  tags: string[];
  avgRel: number;
  gpa: number;
  avg: number;
  rank: number;
  credits: number;
  loverName: string;
  runNo: number;
  ngPlus: number;
  semesters: SemesterRecord[];
}

export type WeekAction =
  | { type: 'window'; id: string }
  | { type: 'info'; id: string }
  | null;

export interface CheckpointState {
  id: string;
  resolved: boolean;
  result: CheckpointResult | null;
}

/** 学期清单：校园跑与早晚自习，不占计划卡。 */
export interface ChecklistState {
  semesterId: string;
  campusRun: number;
  morningStudy: number;
  eveningStudy: number;
  campusRunRewarded: boolean;
  /** 最近一次完成对应清单项的周，用于每周限次。 */
  lastWeek: Record<string, number>;
}

/** 本周剧情节点：剧情是主干，计划只是围绕它做出的补充。 */
export interface StoryBeat {
  eventId: string;
  /** 选择该事件时消耗的随机状态，保证读档重放一致。 */
  rngState: number;
  /** 关键节点：本周不进入计划阶段。 */
  interrupt: boolean;
  /** key 占满整周；main 占一个行动位；light 只给方向。 */
  scale: 'key' | 'main' | 'light';
  /** 本周还能自由安排几个计划：0 / 1 / 2。 */
  planCapacity: number;
  /** 剧情倾向的计划组，例如「人际」；匹配的计划获得少量加成。 */
  directiveGroup: string | null;
  directiveLabel: string;
  bonus: number;
  /** 这周被剧情封死的计划组，例如家里出事时不能去自习。 */
  lockedGroups: string[];
  lockedPlanIds: string[];
  /** 为什么这周不能做某些计划。 */
  reason: string;
  /** 系统剧情节点（考试周、毕业季）没有独立事件标题时使用。 */
  title?: string;
  teaser?: string;
}

export interface GameState {
  /** GameState 结构版本，与存档信封版本解耦 */
  version: number;  /** mulberry32 的随机状态，随存档保存以保证读档重放一致 */
  rngState: number;
  runNo: number;
  ngPlus: number;
  semesterIndex: number;
  week: number;
  phase: Phase;
  /** 时间模式标记：true = S1 六节点周流程；旧档归一化为 false。 */
  nodeMode: boolean;
  /** 当前节点序号（0–5），仅 nodeMode 使用。 */
  nodeIndex: number;
  /** 当前节点剩余事件位（节点 / 关系 / 偶遇），仅 nodeMode 使用。 */
  nodeEventQueue: string[];
  selected: string[];
  weekAction: WeekAction;
  seen: Record<string, boolean>;
  flags: Record<string, boolean>;
  counters: Record<string, number>;
  planCounts: Record<string, number>;
  stats: Stats;
  courses: CourseState[];
  semesterMasteryCap: number;
  relations: Record<string, number>;
  relationshipStates: Record<string, RelationshipState>;
  /** 唯一挚友；null 表示尚未结为挚友。 */
  bestFriendId: string | null;
  /** 暗恋目标；确定后其他角色爱情值不再增长。 */
  crushTargetId: string | null;
  /** 唯一情侣；表白成功后写入。 */
  partnerId: string | null;
  /** 借款记录（含已还/逾期），用于还款压力与逾期结算。 */
  loans: LoanRecord[];
  /** 背包：道具 id 到数量的映射。 */
  inventory: Record<string, number>;
  /** 限次记录：键为道具 id 或 `道具:对象`，按回合判断是否跨周重置。 */
  itemUsage: Record<string, ItemUsage>;
  /** 道具产生的延迟效果。 */
  itemRuntime: ItemRuntime;
  /** 最近一次骰子结果，供周志与界面展示。 */
  lastDice: DiceRoll | null;
  /** 各学期选课结果：semesterId -> 选项 id。 */
  courseSelections: Record<string, string>;
  /** 已结算的校历年度节点 id。 */
  annualNodes: Record<string, boolean>;
  /** 本学期清单进度。 */
  checklist: ChecklistState;
  /** 主 / 副计划本周安排到的建筑行动。 */
  planLocations: (PlanLocationState | null)[];
  /** 本周食堂：默认 A，B/C 需要先安排。 */
  mealPlan: 'A' | 'B' | 'C';
  loverName: string;
  weekStart: Snapshot | null;
  weekPlans: string[];
  weekStudy: number;
  /** 本周事件留下的证据域：学业/人际/生存/生计/自我。 */
  weekEvidence?: string[];
  /** 本周主/副计划兑现档位：0 未完成、0.5 半额、1 完成。 */
  weekPlanTiers?: Record<string, number>;
  /** 上一周选过的计划组，用于下一周事件池偏好。 */
  lastPlanTags?: string[];
  /** 承诺账本。 */
  promises?: PromiseRecord[];
  /** 记忆册。 */
  memories?: MemoryRecord[];
  /** 二周目携带的记忆（接口预留，最多 3 条）。 */
  carriedMemories?: MemoryRecord[];
  weekWindowId: string | null;
  weekInfoId: string | null;
  weekLine: string;
  /** 本周剧情节点；计划阶段显示在周计划顶部。 */
  story: StoryBeat | null;
  /** 本周是否由关键剧情直接打断，未经过计划阶段。 */
  weekEventInterrupt: boolean;
  currentEvent: string | null;
  eventResult: EventResult | null;
  checkpoint: CheckpointState | null;
  midScores: Record<string, number> | null;
  midAvg: number | null;
  midRank: number | null;
  finalScores: Record<string, FinalRow> | null;
  transcript: Transcript | null;
  semesterRecords: SemesterRecord[];
  cumulativeGpa: number;
  gpaAdjustment: number;
  totalCredits: number;
  experiences: ExperienceState[];
  ledgerRecords: LedgerRecord[];
  windows: Record<string, WindowState>;
  currentHolidayId: string | null;
  strategy: Strategy;
  ending: EndingResult | null;
  /** 错过回填队列：FIFO、上限 3、TTL 2 节点。 */
  missQueue: MissQueueEntry[];
  /** 年鉴两栏：错过与主动放弃，均只读、按学期归档。 */
  yearbook: Yearbook;
  /** exit 显式关闭的 thread。 */
  closedThreads: string[];
  /** 节点到场、事件位与掷骰记录，witness 判据只用这里。 */
  nodeLog: NodeLog;
  /** 角色最近出现的节点 id，用于“最近未出现”排序。 */
  lastNodeByCharacter: Record<string, string>;
  /** 当前节点开场写入的只读快照。 */
  nodeSnapshot: NodeSnapshot | null;
  /** 当前节点过渡带（回填提示，不占事件位与计划槽）。 */
  nodeTransition: NodeTransition | null;
  log: string[];
  createdAt: number;
}

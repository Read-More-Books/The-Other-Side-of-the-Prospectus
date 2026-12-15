import { z } from 'zod';
import type { Condition, Effects, GameData } from '../shared/gameTypes';

const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(conditionSchema) }).strict(),
    z.object({ any: z.array(conditionSchema) }).strict(),
    z.object({ not: conditionSchema }).strict(),
    z.object({ flag: z.string().min(1), value: z.boolean().optional() }).strict(),
    z
      .object({
        promise: z.string().min(1),
        status: z.enum(['open', 'kept', 'missed', 'broken']).optional()
      })
      .strict(),
    z.object({ memory: z.string().min(1) }).strict(),
    z.object({ route: z.string().min(1) }).strict(),
    z
      .object({
        metric: z.string().min(1),
        gte: z.number().optional(),
        lte: z.number().optional(),
        gt: z.number().optional(),
        lt: z.number().optional(),
        eq: z.union([z.number(), z.string(), z.boolean()]).optional()
      })
      .strict()
  ])
);

const experienceGainSchema = z
  .object({
    id: z.string().min(1),
    level: z.number().int().min(0).max(3).optional(),
    weeks: z.number().int().positive().optional(),
    evidence: z.number().int().min(0).max(3).optional()
  })
  .strict();

const effectsSchema = z
  .object({
    study: z.number().optional(),
    english: z.number().optional(),
    energy: z.number().optional(),
    pressure: z.number().optional(),
    focus: z.number().optional(),
    selfTrust: z.number().optional(),
    boundary: z.number().optional(),
    money: z.number().optional(),
    fame: z.number().optional(),
    sleep: z.number().optional(),
    stability: z.number().optional(),
    target: z.string().optional(),
    rel: z.record(z.number()).optional(),
    relFields: z
      .array(
        z
          .object({
            id: z.string().min(1),
            field: z.enum(['affection', 'trust', 'reliance', 'tension', 'romance']),
            value: z.number()
          })
          .strict()
      )
      .optional(),
    flags: z.record(z.boolean()).optional(),
    unflag: z.array(z.string()).optional(),
    strategy: z.enum(['steady', 'rush', 'safe']).optional(),
    counter: z.record(z.number()).optional(),
    gpaDelta: z.number().optional(),
    experience: z.array(experienceGainSchema).optional(),
    ledger: z.array(z.string()).optional(),
    promise: z
      .object({
        id: z.string().min(1).optional(),
        who: z.string().min(1),
        text: z.string().min(1),
        weeks: z.number().int().positive().optional()
      })
      .strict()
      .optional(),
    promiseResult: z
      .object({
        id: z.string().min(1),
        status: z.enum(['kept', 'missed', 'broken'])
      })
      .strict()
      .optional()
  })
  .strict();

const planSchema = z
  .object({
    id: z.string().min(1),
    group: z.string().min(1),
    name: z.string().min(1),
    desc: z.string().min(1),
    effects: effectsSchema,
    requires: conditionSchema.optional(),
    repeatable: z.boolean().optional(),
    examRoutine: z.boolean().optional(),
    opportunityText: z.string().optional(),
    tags: z.array(z.string().min(1)).min(1).max(2).optional()
  })
  .strict();

const lineSchema = z
  .object({
    who: z.string().min(1),
    text: z.string().min(1),
    ch: z.string().optional(),
    expr: z.string().optional()
  })
  .strict();

const reqSchema = z
  .object({
    flags: z.array(z.string()).optional(),
    notFlags: z.array(z.string()).optional(),
    minRel: z.record(z.number()).optional()
  })
  .strict();

const choiceCheckSchema = z
  .object({
    metric: z.string().min(1),
    gte: z.number().optional(),
    lte: z.number().optional(),
    dice: z.number().min(0).max(1).optional()
  })
  .strict();

const choiceSchema = z
  .object({
    text: z.string().min(1),
    effects: effectsSchema,
    result: z.string(),
    archetype: z.enum(['safe', 'stake', 'relational', 'exit']).optional(),
    check: choiceCheckSchema.optional(),
    failEffects: effectsSchema.optional(),
    failResult: z.string().optional(),
    closeThread: z.boolean().optional(),
    infoText: z.array(z.string()).max(4).optional()
  })
  .strict();

const eventSchema = z
  .object({
    id: z.string().min(1),
    semesterId: z.string().min(1),
    title: z.string().min(1),
    category: z.string().optional(),
    weeks: z.tuple([z.number().int(), z.number().int()]),
    scene: z.string().min(1),
    time: z.enum(['morning', 'day', 'night']),
    weather: z.enum(['clear', 'rain', 'snow']),
    forced: z.boolean().optional(),
    interrupt: z.boolean().optional(),
    weight: z.number().positive().optional(),
    sfx: z.string().optional(),
    req: reqSchema.optional(),
    requirements: conditionSchema.optional(),
    slot: z.enum(['A', 'B', 'C']).optional(),
    threadId: z.string().min(1).optional(),
    threadNext: z.string().min(1).optional(),
    threadDueNode: z.string().min(1).optional(),
    replayable: z.boolean().optional(),
    yearbookText: z.string().optional(),
    tags: z.array(z.string().min(1)).max(2).optional(),
    characterId: z.string().min(1).optional(),
    world: z.boolean().optional(),
    pending: z.boolean().optional(),
    lines: z.array(lineSchema).min(1),
    choices: z.array(choiceSchema).min(2)
  })
  .strict();

const courseSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    type: z.string(),
    credits: z.number().positive(),
    weights: z.object({ process: z.number(), mid: z.number(), final: z.number() }).strict(),
    initial: z
      .object({
        mastery: z.number(),
        recentPractice: z.number(),
        stability: z.number(),
        confidence: z.number(),
        attendance: z.number(),
        homework: z.number(),
        quiz: z.number(),
        curve: z.number()
      })
      .strict()
  })
  .strict();

const characterSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    role: z.string(),
    type: z.enum(['roommate', 'classmate', 'org', 'mentor', 'family', 'lover']),
    relatable: z.boolean(),
    gender: z.enum(['male', 'female'])
  })
  .strict();

const itemSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    price: z.number().min(0),
    kind: z.enum(['food', 'drink', 'gift', 'equipment', 'key', 'ticket', 'confession', 'card']),
    desc: z.string(),
    dailyLimit: z.number().int().positive().optional(),
    targetWeeklyLimit: z.number().int().positive().optional(),
    giftTarget: z.enum(['female', 'male']).optional(),
    permanent: z.boolean().optional(),
    unique: z.boolean().optional(),
    hidden: z.boolean().optional(),
    purchasable: z.boolean().optional(),
    effects: effectsSchema.optional()
  })
  .strict();

const sceneSchema = z.object({ id: z.string().min(1), name: z.string().min(1) }).strict();

const courseSelectionOptionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    desc: z.string().min(1),
    courseIds: z.array(z.string().min(1)).min(1).max(6),
    effects: effectsSchema.optional()
  })
  .strict();

const semesterSelectionSchema = z
  .object({
    title: z.string().min(1),
    prompt: z.string().min(1),
    options: z.array(courseSelectionOptionSchema).min(2)
  })
  .strict();

const semesterSchema = z
  .object({
    id: z.string().min(1),
    index: z.number().int().min(0),
    name: z.string().min(1),
    shortName: z.string().min(1),
    academicYear: z.number().int().min(1).max(4),
    season: z.enum(['fall', 'spring']),
    weeks: z.number().int().min(1),
    midtermWeek: z.number().int().min(1),
    finalWeek: z.number().int().min(1),
    hasMidterm: z.boolean(),
    gpaCap: z.number().min(0).max(4),
    masteryCap: z.number().positive(),
    courseIds: z.array(z.string().min(1)).max(6),
    routineMean: z.number(),
    routineSd: z.number(),
    nodePlan: z
      .object({
        count: z.number().int().min(0),
        eventSlotsPerNode: z.number().int().min(0).max(3),
        planSlotsPerNode: z.number().int().min(0).max(2),
        planNodes: z.number().int().min(0)
      })
      .strict()
      .optional(),
    selection: semesterSelectionSchema.optional()
  })
  .strict();

const annualNodeSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    desc: z.string().min(1),
    semesterIds: z.array(z.string().min(1)).min(1),
    week: z.number().int().min(1),
    kind: z.enum(['sports', 'music', 'club', 'food', 'checkup', 'fitness']).optional(),
    effects: effectsSchema.optional(),
    log: z.string().optional()
  })
  .strict();

const windowSchema = z
  .object({
    id: z.string().min(1),
    semesterId: z.string().min(1),
    startWeek: z.number().int().min(1),
    endWeek: z.number().int().min(1),
    title: z.string().min(1),
    group: z.string().min(1),
    description: z.string().min(1),
    requires: conditionSchema.optional(),
    baseInfo: z.number().int().min(0).max(3),
    infoText: z.record(z.string()),
    effects: effectsSchema,
    missEffects: effectsSchema,
    missText: z.string(),
    visibleWhenLocked: z.boolean().optional()
  })
  .strict();

const ledgerSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    source: z.string().min(1),
    recordCondition: conditionSchema,
    settleAt: z.enum(['juniorSpring', 'seniorFall', 'graduation']),
    effects: effectsSchema,
    text: z.string(),
    visibleToPlayer: z.enum(['full', 'partial', 'hidden'])
  })
  .strict();

const endingSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    hint: z.string(),
    priority: z.number().int().positive(),
    condition: conditionSchema,
    body: z.array(z.string()).min(1),
    giveup: z.array(z.string()),
    tags: z.array(z.string())
  })
  .strict();

const holidaySchema = z
  .object({
    id: z.string().min(1),
    afterSemesterId: z.string().min(1),
    title: z.string().min(1),
    season: z.enum(['winter', 'summer']),
    kicker: z.string(),
    intro: z.string(),
    options: z
      .array(
        z
          .object({
            text: z.string().min(1),
            desc: z.string(),
            effects: effectsSchema,
            result: z.string()
          })
          .strict()
      )
      .min(2)
  })
  .strict();

const checkpointSchema = z
  .object({
    id: z.string().min(1),
    semesterId: z.string().min(1),
    week: z.number().int().min(1),
    title: z.string().min(1),
    kicker: z.string(),
    description: z.string(),
    registrationFlag: z.string().optional(),
    base: z.number(),
    terms: z.array(z.object({ metric: z.string().min(1), weight: z.number() }).strict()).min(1),
    sigma: z.number().min(0),
    minScore: z.number(),
    maxScore: z.number(),
    passScore: z.number(),
    outcomes: z
      .array(z.object({ minScore: z.number(), text: z.string(), effects: effectsSchema }).strict())
      .min(1),
    skipText: z.string()
  })
  .strict();

const experienceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    type: z.enum(['internship', 'competition', 'research', 'club', 'volunteer', 'language']),
    maxLevel: z.number().int().min(1).max(3),
    resumeWeight: z.number().min(0).max(1),
    expiresAtSemester: z.number().int()
  })
  .strict();

const relationsSchema = z
  .object({
    types: z
      .array(
        z
          .object({
            type: z.enum(['roommate', 'classmate', 'org', 'mentor', 'family', 'lover']),
            label: z.string().min(1),
            decay: z.object({ affection: z.number(), trust: z.number(), tension: z.number() }).strict(),
            proximity: z.number().min(0).max(1),
            contactGraceWeeks: z.number().int().min(1),
            pressureIfSilent: z.number().optional()
          })
          .strict()
      )
      .length(6),
    actions: z
      .array(
        z
          .object({
            id: z.string().min(1),
            name: z.string().min(1),
            desc: z.string(),
            requires: conditionSchema.optional(),
            effects: effectsSchema,
            rel: z
              .array(
                z.object({
                  field: z.enum(['affection', 'trust', 'reliance', 'tension', 'romance']),
                  value: z.number()
                }).strict()
              )
              .min(1),
            kind: z.enum(['friend', 'love', 'couple', 'special']).optional(),
            minFriend: z.number().optional(),
            minLove: z.number().optional()
          })
          .strict()
      )
      .min(1),
    tension: z.object({ threshold: z.number(), explosionCooldownWeeks: z.number().int(), reset: z.number() }).strict(),
    romance: z.object({ affection: z.number(), trust: z.number(), weeks: z.number().int() }).strict()
  })
  .strict();

const configSchema = z
  .object({
    /** 时间模式：weeks = 旧 14 周流程（默认）；nodes = S1 六节点周流程。 */
    timeMode: z.enum(['weeks', 'nodes']),
    cohortSize: z.number().int().positive(),
    classSize: z.number().int().positive(),
    initialStats: z
      .object({
        energy: z.number(),
        pressure: z.number(),
        focus: z.number(),
        selfTrust: z.number(),
        boundary: z.number(),
        money: z.number(),
        fame: z.number(),
        sleepDebt: z.number()
      })
      .strict(),
    initialRelations: z.record(z.number()),
    loverNames: z.array(z.string()).min(1),
    baseline: z
      .object({
        pressureBase: z.number(),
        pressureSleepDebt: z.number(),
        sleepDebtDanger: z.number(),
        energyRecover: z.number(),
        focusBase: z.number(),
        focusSleepDebt: z.number()
      })
      .strict(),
    money: z
      .object({
        initial: z.number(),
        monthlyRemittance: z.number(),
        monthEveryWeeks: z.number().int().positive(),
        networkFee: z.number(),
        waterFee: z.number(),
        homeTicket: z.number(),
        mealPrice: z.number(),
        mealsPerDay: z.number().int().positive(),
        daysPerWeek: z.number().int().positive(),
        scholarship: z
          .object({
            first: z.number(),
            second: z.number(),
            third: z.number(),
            firstPct: z.number(),
            secondPct: z.number(),
            thirdPct: z.number()
          })
          .strict(),
        partTime: z
          .object({
            clean: z.number(),
            flyer: z.number(),
            tutorMonthly: z.number(),
            tutorSessions: z.number().int().positive()
          })
          .strict()
      })
      .strict(),
    makeup: z
      .object({
        passBonus: z.number(),
        passScore: z.number(),
        retakePressure: z.number(),
        passPressure: z.number(),
        deferredAutoPass: z.boolean()
      })
      .strict(),
    autoSlot: effectsSchema,
    windowGroupLimits: z.record(z.number().int().positive()),
    highPressureThreshold: z.number(),
    gpaSlope: z.number().positive().optional(),
    newGamePlus: z
      .object({
        trustBonusPerEnding: z.number(),
        maxBonus: z.number(),
        money: z.number()
      })
      .strict(),
    relationships: z
      .object({
        friendTiers: z
          .object({
            study: z.number(),
            outing: z.number(),
            answer: z.number(),
            proxy: z.number(),
            best: z.number()
          })
          .strict(),
        loveTiers: z
          .object({
            meal: z.number(),
            shopping: z.number(),
            gift: z.number(),
            date: z.number(),
            confess: z.number()
          })
          .strict(),
        bestFriend: z
          .object({
            dismissFame: z.number(),
            dismissFriendPct: z.number().min(0).max(1)
          })
          .strict(),
        confess: z
          .object({
            successLove: z.number(),
            successTrust: z.number(),
            failPressure: z.number()
          })
          .strict(),
        loan: z
          .object({
            friendMax: z.number(),
            crushMax: z.number(),
            dueWeeks: z.number().int().positive(),
            overdueFame: z.number(),
            friendLossPct: z.number().min(0).max(1),
            loveLossPct: z.number().min(0).max(1),
            minFame: z.number()
          })
          .strict(),
        analyze: z.object({ perWeek: z.number().int().positive() }).strict()
      })
      .strict(),
    content: z
      .object({
        semesters: z.number().int(),
        windows: z.number().int(),
        ledgerEntries: z.number().int(),
        endings: z.number().int(),
        plans: z.number().int()
      })
      .strict()
  })
  .strict();

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}

function addIssues(result: z.SafeParseReturnType<unknown, unknown>, issues: ValidationIssue[], prefix: string): boolean {
  if (result.success) return true;
  for (const issue of result.error.issues) {
    issues.push({ path: [prefix, ...issue.path].join('.'), message: issue.message });
  }
  return false;
}

const METRIC_PREFIXES = [
  'stat.',
  'rel.',
  'counter.',
  'silent.',
  'tension.',
  'semester.',
  'flag.'
];
const METRIC_NAMES = new Set([
  'gpa',
  'semesterGpa',
  'credits',
  'failedCount',
  'maxAffection',
  'minAffection',
  'maxTension',
  'maxSilentWeeks',
  'avgAffection',
  'week',
  'runNo',
  'ngPlus',
  'avgRel'
]);

function checkCondition(condition: Condition, path: string, issues: ValidationIssue[], characterIds: Set<string>): void {
  if ('all' in condition) {
    condition.all.forEach((c, i) => checkCondition(c, `${path}.all.${i}`, issues, characterIds));
    return;
  }
  if ('any' in condition) {
    condition.any.forEach((c, i) => checkCondition(c, `${path}.any.${i}`, issues, characterIds));
    return;
  }
  if ('not' in condition) {
    checkCondition(condition.not, `${path}.not`, issues, characterIds);
    return;
  }
  if ('flag' in condition) return;
  if ('promise' in condition) return;
  if ('memory' in condition) return;
  if ('route' in condition) return;
  const metric = condition.metric;
  if (!METRIC_NAMES.has(metric) && !METRIC_PREFIXES.some((p) => metric.startsWith(p))) {
    issues.push({ path, message: `未知条件指标 "${metric}"` });
  }
  if (metric.startsWith('rel.')) {
    const [, id, field] = metric.split('.');
    if (!characterIds.has(id)) issues.push({ path, message: `条件引用了不存在的角色 "${id}"` });
    if (!['affection', 'trust', 'reliance', 'tension'].includes(field)) {
      issues.push({ path, message: `关系字段 "${field}" 无效` });
    }
  }
  if (metric.startsWith('silent.') || metric.startsWith('tension.')) {
    const id = metric.split('.')[1];
    if (!characterIds.has(id)) issues.push({ path, message: `条件引用了不存在的角色 "${id}"` });
  }
  if (metric.startsWith('semester.')) {
    const field = metric.split('.')[1];
    if (!['index', 'week'].includes(field)) issues.push({ path, message: `学期指标 "${field}" 无效` });
  }
}

function checkEffects(
  effects: Effects,
  path: string,
  issues: ValidationIssue[],
  ctx: { characterIds: Set<string>; courseIds: Set<string>; experienceIds: Set<string>; ledgerIds: Set<string> }
): void {
  for (const id of Object.keys(effects.rel ?? {})) {
    if (!ctx.characterIds.has(id)) issues.push({ path, message: `关系效果引用了不存在的角色 "${id}"` });
  }
  for (const rf of effects.relFields ?? []) {
    if (!ctx.characterIds.has(rf.id)) issues.push({ path, message: `关系维度引用了不存在的角色 "${rf.id}"` });
  }
  if (effects.target && effects.target !== 'all' && !ctx.courseIds.has(effects.target)) {
    issues.push({ path, message: `效果目标课程 "${effects.target}" 不存在` });
  }
  for (const exp of effects.experience ?? []) {
    if (!ctx.experienceIds.has(exp.id)) issues.push({ path, message: `经历 "${exp.id}" 不存在` });
  }
  for (const id of effects.ledger ?? []) {
    if (!ctx.ledgerIds.has(id)) issues.push({ path, message: `账本 "${id}" 不存在` });
  }
}

/**
 * 构建期数据校验：schema + 引用完整性。
 * 任何悬空的事件/角色/场景/课程/窗口/账本引用都会让构建失败。
 */
export function validateGameData(raw: {
  plans: unknown;
  events: unknown;
  fillerEvent: unknown;
  courses: unknown;
  characters: unknown;
  scenes: unknown;
  semesters: unknown;
  windows: unknown;
  ledgers: unknown;
  endings: unknown;
  holidays: unknown;
  checkpoints: unknown;
  experiences: unknown;
  relations: unknown;
  items: unknown;
  annualNodes: unknown;
  config: unknown;
}): ValidationResult {
  const issues: ValidationIssue[] = [];

  const plans = z.array(planSchema).safeParse(raw.plans);
  addIssues(plans, issues, 'plans');
  const events = z.array(eventSchema).safeParse(raw.events);
  addIssues(events, issues, 'events');
  const filler = eventSchema.safeParse(raw.fillerEvent);
  addIssues(filler, issues, 'fillerEvent');
  const courses = z.array(courseSchema).safeParse(raw.courses);
  addIssues(courses, issues, 'courses');
  const characters = z.array(characterSchema).safeParse(raw.characters);
  addIssues(characters, issues, 'characters');
  const scenes = z.array(sceneSchema).safeParse(raw.scenes);
  addIssues(scenes, issues, 'scenes');
  const semesters = z.array(semesterSchema).safeParse(raw.semesters);
  addIssues(semesters, issues, 'semesters');
  const windows = z.array(windowSchema).safeParse(raw.windows);
  addIssues(windows, issues, 'windows');
  const ledgers = z.array(ledgerSchema).safeParse(raw.ledgers);
  addIssues(ledgers, issues, 'ledgers');
  const endings = z.array(endingSchema).safeParse(raw.endings);
  addIssues(endings, issues, 'endings');
  const holidays = z.array(holidaySchema).safeParse(raw.holidays);
  addIssues(holidays, issues, 'holidays');
  const checkpoints = z.array(checkpointSchema).safeParse(raw.checkpoints);
  addIssues(checkpoints, issues, 'checkpoints');
  const experiences = z.array(experienceSchema).safeParse(raw.experiences);
  addIssues(experiences, issues, 'experiences');
  const relations = relationsSchema.safeParse(raw.relations);
  addIssues(relations, issues, 'relations');
  const items = z.array(itemSchema).safeParse(raw.items);
  addIssues(items, issues, 'items');
  const annualNodes = z.array(annualNodeSchema).safeParse(raw.annualNodes);
  addIssues(annualNodes, issues, 'annualNodes');
  const config = configSchema.safeParse(raw.config);
  addIssues(config, issues, 'config');

  if (
    !plans.success ||
    !events.success ||
    !filler.success ||
    !courses.success ||
    !characters.success ||
    !scenes.success ||
    !semesters.success ||
    !windows.success ||
    !ledgers.success ||
    !endings.success ||
    !holidays.success ||
    !checkpoints.success ||
    !experiences.success ||
    !relations.success ||
    !items.success ||
    !annualNodes.success ||
    !config.success
  ) {
    return { ok: false, issues };
  }

  const planIds = new Set<string>();
  for (const plan of plans.data) {
    if (planIds.has(plan.id)) issues.push({ path: `plans.${plan.id}`, message: '计划 id 重复' });
    planIds.add(plan.id);
  }

  const courseIds = new Set(courses.data.map((c) => c.id));
  const characterIds = new Set(characters.data.map((c) => c.id));
  const sceneIds = new Set(scenes.data.map((s) => s.id));
  const experienceIds = new Set(experiences.data.map((e) => e.id));
  const ledgerIds = new Set(ledgers.data.map((l) => l.id));
  const semesterIds = new Set(semesters.data.map((s) => s.id));
  const semesterById = new Map(semesters.data.map((s) => [s.id, s]));
  const effectCtx = { characterIds, courseIds, experienceIds, ledgerIds };

  const assertUniqueIds = (items: { id: string }[], path: string): void => {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.id)) issues.push({ path, message: `${path} 中 id "${item.id}" 重复` });
      seen.add(item.id);
    }
  };
  assertUniqueIds(courses.data, 'courses');
  assertUniqueIds(characters.data, 'characters');
  assertUniqueIds(scenes.data, 'scenes');
  assertUniqueIds(experiences.data, 'experiences');
  assertUniqueIds(items.data, 'items');
  assertUniqueIds(ledgers.data, 'ledgers');
  assertUniqueIds(semesters.data, 'semesters');
  assertUniqueIds(checkpoints.data, 'checkpoints');
  assertUniqueIds(holidays.data, 'holidays');
  assertUniqueIds(endings.data, 'endings');

  if (semesters.data.length === 0) issues.push({ path: 'semesters', message: '至少需要一个学期' });
  const indexes = new Set<number>();
  for (const semester of semesters.data) {
    if (indexes.has(semester.index)) issues.push({ path: `semesters.${semester.id}.index`, message: '学期 index 重复' });
    indexes.add(semester.index);
    if (semester.courseIds.length > 6) {
      issues.push({ path: `semesters.${semester.id}.courseIds`, message: '每学期课程数不能超过 6' });
    }
    for (const id of semester.courseIds) {
      if (!courseIds.has(id)) issues.push({ path: `semesters.${semester.id}.courseIds`, message: `课程 "${id}" 不存在` });
    }
    if (semester.selection) {
      const optionIds = new Set<string>();
      for (const option of semester.selection.options) {
        if (optionIds.has(option.id)) {
          issues.push({ path: `semesters.${semester.id}.selection.${option.id}`, message: '选课选项 id 重复' });
        }
        optionIds.add(option.id);
        for (const id of option.courseIds) {
          if (!courseIds.has(id)) {
            issues.push({
              path: `semesters.${semester.id}.selection.${option.id}.courseIds`,
              message: `课程 "${id}" 不存在`
            });
          }
        }
        if (option.effects) {
          checkEffects(option.effects, `semesters.${semester.id}.selection.${option.id}.effects`, issues, effectCtx);
        }
      }
    }
    if (semester.finalWeek > semester.weeks) {
      issues.push({ path: `semesters.${semester.id}.finalWeek`, message: '期末考试周超出学期长度' });
    }
  }
  for (let i = 0; i < semesters.data.length; i += 1) {
    if (!indexes.has(i)) issues.push({ path: 'semesters', message: `缺少 index 为 ${i} 的学期，index 必须从 0 连续` });
  }

  for (const id of Object.keys(config.data.initialRelations)) {
    if (!characterIds.has(id)) issues.push({ path: `config.initialRelations.${id}`, message: '初始关系引用了不存在的角色' });
  }


  const eventIds = new Set<string>();
  for (const event of [...events.data, filler.data]) {
    if (eventIds.has(event.id)) issues.push({ path: `events.${event.id}`, message: '事件 id 重复' });
    eventIds.add(event.id);
    const semester = semesterById.get(event.semesterId);
    if (!semester) {
      issues.push({ path: `events.${event.id}.semesterId`, message: `学期 "${event.semesterId}" 不存在` });
    }
    if (!sceneIds.has(event.scene)) {
      issues.push({ path: `events.${event.id}.scene`, message: `场景 "${event.scene}" 不存在` });
    }
    if (event.weeks[0] > event.weeks[1]) {
      issues.push({ path: `events.${event.id}.weeks`, message: 'weeks 起点大于终点' });
    }
    if (event.weeks[0] < 1 || event.weeks[1] > (semester?.weeks ?? 0)) {
      issues.push({ path: `events.${event.id}.weeks`, message: 'weeks 超出学期范围' });
    }
    for (const line of event.lines) {
      if (line.ch && !characterIds.has(line.ch)) {
        issues.push({ path: `events.${event.id}.line`, message: `角色 "${line.ch}" 不存在` });
      }
    }
    for (const [key, value] of Object.entries(event.req?.minRel ?? {})) {
      if (!characterIds.has(key)) {
        issues.push({ path: `events.${event.id}.req.minRel`, message: `关系条件引用了不存在的角色 "${key}"` });
      }
      if (typeof value !== 'number') {
        issues.push({ path: `events.${event.id}.req.minRel`, message: '关系阈值必须是数字' });
      }
    }
    for (const choice of event.choices) {
      checkEffects(choice.effects, `events.${event.id}.choice`, issues, effectCtx);
    }
  }

  for (const semester of semesters.data) {
    const count = events.data.filter((e) => e.semesterId === semester.id).length;
    if (count < 16) {
      issues.push({ path: `events.${semester.id}`, message: `每个学期至少需要 16 个事件，实际 ${count}` });
    }
  }

  const windowIds = new Set<string>();
  for (const w of windows.data) {
    if (windowIds.has(w.id)) issues.push({ path: `windows.${w.id}`, message: '窗口 id 重复' });
    windowIds.add(w.id);
    if (!semesterIds.has(w.semesterId)) issues.push({ path: `windows.${w.id}.semesterId`, message: '窗口学期不存在' });
    const semester = semesterById.get(w.semesterId);
    if (w.startWeek > w.endWeek) issues.push({ path: `windows.${w.id}.weeks`, message: '窗口开始周大于结束周' });
    if (semester && w.endWeek > semester.weeks) issues.push({ path: `windows.${w.id}.weeks`, message: '窗口超出学期周数' });
    if (!(w.group in config.data.windowGroupLimits)) {
      issues.push({ path: `windows.${w.id}.group`, message: `互斥组 "${w.group}" 未在 config 中定义上限` });
    }
    for (const level of ['0', '1', '2', '3']) {
      if (!w.infoText[level]) {
        issues.push({ path: `windows.${w.id}.infoText`, message: `缺少情报等级 ${level} 的文本` });
      }
    }
    if (w.requires) checkCondition(w.requires, `windows.${w.id}.requires`, issues, characterIds);
    checkEffects(w.effects, `windows.${w.id}.effects`, issues, effectCtx);
    checkEffects(w.missEffects, `windows.${w.id}.missEffects`, issues, effectCtx);
  }

  if (ledgers.data.length === 0) issues.push({ path: 'ledgers', message: '至少需要一条账本' });
  for (const ledger of ledgers.data) {
    checkCondition(ledger.recordCondition, `ledgers.${ledger.id}.recordCondition`, issues, characterIds);
    checkEffects(ledger.effects, `ledgers.${ledger.id}.effects`, issues, effectCtx);
  }

  const priorities = new Set<number>();
  for (const ending of endings.data) {
    if (priorities.has(ending.priority)) issues.push({ path: `endings.${ending.id}.priority`, message: '结局优先级重复' });
    priorities.add(ending.priority);
    checkCondition(ending.condition, `endings.${ending.id}.condition`, issues, characterIds);
  }

  if (holidays.data.length !== Math.max(0, semesters.data.length - 1)) {
    issues.push({ path: 'holidays', message: `假期过渡数量应为学期数 - 1，实际 ${holidays.data.length}` });
  }
  for (const semester of semesters.data.slice(0, -1)) {
    if (!holidays.data.some((h) => h.afterSemesterId === semester.id)) {
      issues.push({ path: 'holidays', message: `缺少 ${semester.id} 之后的假期过渡` });
    }
  }
  for (const holiday of holidays.data) {
    if (!semesterIds.has(holiday.afterSemesterId)) issues.push({ path: `holidays.${holiday.id}`, message: '假期学期不存在' });
    for (const option of holiday.options) {
      checkEffects(option.effects, `holidays.${holiday.id}.${option.text}`, issues, effectCtx);
    }
  }

  for (const cp of checkpoints.data) {
    if (!semesterIds.has(cp.semesterId)) issues.push({ path: `checkpoints.${cp.id}`, message: '节点考试学期不存在' });
    const semester = semesterById.get(cp.semesterId);
    if (semester && cp.week > semester.weeks) issues.push({ path: `checkpoints.${cp.id}.week`, message: '节点考试周超出学期' });
    for (const outcome of cp.outcomes) {
      checkEffects(outcome.effects, `checkpoints.${cp.id}.${outcome.minScore}`, issues, effectCtx);
    }
  }

  if (relations.data.types.length !== 6) issues.push({ path: 'relations.types', message: '关系类型必须为 6 类' });
  for (const character of characters.data) {
    if (!relations.data.types.some((t) => t.type === character.type)) {
      issues.push({ path: `characters.${character.id}.type`, message: '角色关系类型未在 relations 中定义' });
    }
  }
  for (const action of relations.data.actions) {
    if (action.requires) checkCondition(action.requires, `relations.actions.${action.id}.requires`, issues, characterIds);
    checkEffects(action.effects, `relations.actions.${action.id}.effects`, issues, effectCtx);
  }

  for (const plan of plans.data) {
    if (plan.requires) checkCondition(plan.requires, `plans.${plan.id}.requires`, issues, characterIds);
    checkEffects(plan.effects, `plans.${plan.id}.effects`, issues, effectCtx);
  }

  assertUniqueIds(annualNodes.data, 'annualNodes');
  for (const node of annualNodes.data) {
    for (const semesterId of node.semesterIds) {
      if (!semesterIds.has(semesterId)) {
        issues.push({ path: `annualNodes.${node.id}.semesterIds`, message: `学期 "${semesterId}" 不存在` });
      }
      const semester = semesterById.get(semesterId);
      if (semester && node.week > semester.weeks) {
        issues.push({ path: `annualNodes.${node.id}.week`, message: `节点周 ${node.week} 超出 ${semesterId} 的学期长度` });
      }
    }
    if (node.effects) checkEffects(node.effects, `annualNodes.${node.id}.effects`, issues, effectCtx);
  }

  const content = config.data.content;
  if (content.semesters !== semesters.data.length) issues.push({ path: 'config.content.semesters', message: '内容计数与学期数据不一致' });
  if (content.windows !== windows.data.length) issues.push({ path: 'config.content.windows', message: '内容计数与窗口数据不一致' });
  if (content.ledgerEntries !== ledgers.data.length) issues.push({ path: 'config.content.ledgerEntries', message: '内容计数与账本数据不一致' });
  if (content.endings !== endings.data.length) issues.push({ path: 'config.content.endings', message: '内容计数与结局数据不一致' });
  if (content.plans !== plans.data.length) issues.push({ path: 'config.content.plans', message: '内容计数与计划数据不一致' });

  return { ok: issues.length === 0, issues };
}

export function assertGameData(data: GameData): void {
  const result = validateGameData({
    plans: data.plans,
    events: data.events,
    fillerEvent: data.fillerEvent,
    courses: data.courses,
    characters: data.characters,
    scenes: data.scenes,
    semesters: data.semesters,
    windows: data.windows,
    ledgers: data.ledgers,
    endings: data.endings,
    holidays: data.holidays,
    checkpoints: data.checkpoints,
    experiences: data.experiences,
    relations: data.relations,
    items: data.items,
    annualNodes: data.annualNodes,
    config: data.config
  });
  if (!result.ok) {
    const message = result.issues.map((i) => `${i.path}: ${i.message}`).join('\n');
    throw new Error(`游戏数据校验失败：\n${message}`);
  }
}

import type {
  CheckpointState,
  ChecklistState,
  DiceRoll,
  ExperienceState,
  GameState,
  ItemRuntime,
  ItemUsage,
  LedgerRecord,
  LoanRecord,
  MemoryRecord,
  MissQueueEntry,
  NodeLog,
  NodeSlotRef,
  Phase,
  PlanLocationState,
  PromiseRecord,
  RelationshipState,
  SaveMeta,
  SemesterRecord,
  SlotId,
  Transcript,
  WindowState,
  Yearbook,
  YearbookEntry
} from './gameTypes';

/**
 * 存档信封版本。
 * 1：最初版本（无确定性随机状态）
 * 2：加入 rngState
 * 3：加入计划计数归一化、结算阶段校验
 * 4：八学期 / 窗口 / 账本 / 经历 / 关系四维 / 22 结局
 * 5：道具 / 背包 / 限次 / 骰子 / 建筑地点层
 * 6：选课 / 校历年度节点 / 学期清单
 * 7：剧情主导周循环 / 关键剧情打断
 * 8：剧情占据行动位 / 计划封锁 / 考试周剧情化
 * 9：节点制配额与事件位（missQueue / yearbook / closedThreads / nodeLog / 节点快照）
 */
export const CURRENT_SAVE_VERSION = 9;
export const GAME_STATE_VERSION = 9;

/** v8 及更早的进度不迁移，只保留图鉴、已解锁内容、设置；提示文案唯一来源。 */
export const SAVE_INCOMPATIBLE_MESSAGE = '存档结构不兼容，进度已重置；图鉴、解锁与设置已保留。';

export const SEMESTER_NAMES = [
  '大一上',
  '大一下',
  '大二上',
  '大二下',
  '大三上',
  '大三下',
  '大四上',
  '大四下'
] as const;

export function semesterNameFromIndex(index: number): string {
  const safe = Math.max(0, Math.round(index));
  return SEMESTER_NAMES[safe] ?? `第 ${safe + 1} 学期`;
}

export interface SaveAncestor {
  revision: number;
  savedAt: number;
  checksum: string;
}

export interface SaveEnvelope {
  saveVersion: number;
  savedAt: number;
  slot: SlotId;
  meta: SaveMeta;
  state: GameState;
  /** 单调递增的存档修订号；每次成功写入 +1。 */
  revision?: number;
  /** 最近几代修订（最新在前），用于冲突排查与回滚参考。 */
  ancestors?: SaveAncestor[];
  /** 状态内容的稳定校验和。 */
  checksum?: string;
}

export type SaveSlotProblem = 'empty' | 'corrupt' | 'unsupported' | 'error';

export interface SaveSlotInfo {
  slot: SlotId;
  exists: boolean;
  corrupt: boolean;
  savedAt: number | null;
  meta: SaveMeta | null;
  /** 读取失败原因，用于区分「损坏」与「版本过新」。 */
  reason?: SaveSlotProblem;
  error?: string;
  revision?: number;
  checksum?: string;
}

export interface SaveList {
  auto: SaveSlotInfo;
  slots: SaveSlotInfo[];
}

export type SaveReadResult =
  | { ok: true; envelope: SaveEnvelope; recoveredFromBackup: boolean }
  | { ok: false; reason: 'empty' | 'corrupt' | 'unsupported' | 'error'; message: string };

export interface WriteResult {
  ok: boolean;
  error?: string;
  /** 磁盘存档比调用方预期更新：需要玩家选择覆盖或保留。 */
  conflict?: boolean;
  current?: SaveSlotInfo;
  revision?: number;
  checksum?: string;
}

export const MANUAL_SLOT_IDS = [1, 2, 3] as const;
export const AUTO_SLOT_ID: SlotId = 'auto';

const PHASES: Phase[] = [
  'plan',
  'courseSelect',
  'event',
  'eventResult',
  'checkpoint',
  'checkpointResult',
  'mid',
  'final',
  'transition',
  'ending'
];
const STRATEGIES = ['steady', 'rush', 'safe'];
const RELATION_TYPES = ['roommate', 'classmate', 'org', 'mentor', 'family', 'lover'];

export function slotLabel(slot: SlotId): string {
  return slot === 'auto' ? '自动存档' : `存档位 ${slot}`;
}

export function isManualSlot(slot: SlotId): slot is 1 | 2 | 3 {
  return slot === 1 || slot === 2 || slot === 3;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 稳定序列化：对象键排序、跳过 undefined，与 JSON 落盘结果保持一致。 */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`)
    .join(',')}}`;
}

/** FNV-1a 32 位校验和，足够发现截断、错位与手工篡改。 */
export function stateChecksum(state: unknown): string {
  const input = stableStringify(state);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 旧档没有随机状态时，用创建时间派生一个稳定的种子。 */
function deriveSeed(createdAt: number): number {
  let x = Math.floor(createdAt) >>> 0 || 0x9e3779b9;
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  x >>>= 0;
  return x || 0x6d2b79f5;
}

function normalizeNumberMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

function normalizeFlagMap(value: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!isRecord(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function normalizeStringMap(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'string' && v) out[k] = v;
  }
  return out;
}

function normalizeChecklist(value: unknown, semesterIndex: number): ChecklistState {
  const raw = isRecord(value) ? value : {};
  const lastWeek: Record<string, number> = {};
  if (isRecord(raw.lastWeek)) {
    for (const [key, week] of Object.entries(raw.lastWeek)) {
      if (typeof week === 'number' && Number.isFinite(week)) lastWeek[key] = Math.max(0, Math.round(week));
    }
  }
  const semesterId = typeof raw.semesterId === 'string' && raw.semesterId ? raw.semesterId : `s${semesterIndex + 1}`;
  return {
    semesterId,
    campusRun: Math.max(0, Math.round(num(raw.campusRun, 0))),
    morningStudy: Math.max(0, Math.round(num(raw.morningStudy, 0))),
    eveningStudy: Math.max(0, Math.round(num(raw.eveningStudy, 0))),
    campusRunRewarded: Boolean(raw.campusRunRewarded),
    lastWeek
  };
}

function defaultRelationType(id: string): string {
  if (['chen', 'zhao', 'lin', 'roommate_01', 'roommate_02', 'roommate_03'].includes(id)) return 'roommate';
  if (['zhou', 'xiaoman', 'org_01', 'org_02'].includes(id)) return 'org';
  if (['family', 'mom', 'dad', 'family_01', 'family_02'].includes(id)) return 'family';
  if (['lover', 'lover_f', 'lover_m'].includes(id)) return 'lover';
  if (['teacher', 'mentor', 'mentor_01', 'wang', 'laok', 'other_01', 'other_02'].includes(id)) return 'mentor';
  return 'classmate';
}

function normalizeRelationshipStates(
  raw: Record<string, unknown>,
  numericRelations: Record<string, number>
): Record<string, RelationshipState> {
  const out: Record<string, RelationshipState> = {};
  if (isRecord(raw.relationshipStates)) {
    for (const [id, value] of Object.entries(raw.relationshipStates)) {
      if (!isRecord(value)) continue;
      const type = RELATION_TYPES.includes(String(value.type)) ? String(value.type) : defaultRelationType(id);
      out[id] = {
        id,
        type: type as RelationshipState['type'],
        affection: clamp(num(value.affection, numericRelations[id] ?? 30), 0, 100),
        trust: clamp(num(value.trust, 40), 0, 100),
        reliance: clamp(num(value.reliance, 30), 0, 100),
        tension: clamp(num(value.tension, 0), 0, 100),
        romance: clamp(num(value.romance, 0), 0, 100),
        lastContactTurn: Math.max(0, Math.round(num(value.lastContactTurn, 0))),
        route: ['friend', 'romance', 'mentor', 'family', 'none'].includes(String(value.route))
          ? (String(value.route) as RelationshipState['route'])
          : 'friend',
        explosions: Math.max(0, Math.round(num(value.explosions, 0)))
      };
    }
  }
  for (const [id, affection] of Object.entries(numericRelations)) {
    if (out[id]) continue;
    out[id] = {
      id,
      type: defaultRelationType(id) as RelationshipState['type'],
      affection: clamp(affection, 0, 100),
      trust: 40,
      reliance: 30,
      tension: 0,
      romance: 0,
      lastContactTurn: 0,
      route: defaultRelationType(id) === 'family' ? 'family' : 'friend',
      explosions: 0
    };
  }
  return out;
}

function normalizeExperiences(value: unknown): ExperienceState[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((e) => ({
      id: String(e.id ?? ''),
      name: String(e.name ?? e.id ?? ''),
      type: (['internship', 'competition', 'research', 'club', 'volunteer', 'language'].includes(String(e.type))
        ? String(e.type)
        : 'club') as ExperienceState['type'],
      weeks: Math.max(1, Math.round(num(e.weeks, 1))),
      level: clamp(Math.round(num(e.level, 0)), 0, 3),
      evidence: clamp(Math.round(num(e.evidence, 0)), 0, 3),
      resumeWeight: clamp(num(e.resumeWeight, 0.2), 0, 1),
      expiresAtSemester: Math.round(num(e.expiresAtSemester, 0)),
      acquiredSemester: Math.round(num(e.acquiredSemester, 0))
    }))
    .filter((e) => e.id.length > 0);
}

function normalizeLedgerRecords(value: unknown): LedgerRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((r) => ({
      id: String(r.id ?? ''),
      recordedSemester: Math.round(num(r.recordedSemester, 0)),
      recordedWeek: Math.round(num(r.recordedWeek, 1)),
      status: (r.status === 'settled' ? 'settled' : 'pending') as LedgerRecord['status'],
      settledAt: ['juniorSpring', 'seniorFall', 'graduation'].includes(String(r.settledAt))
        ? (String(r.settledAt) as LedgerRecord['settledAt'])
        : undefined,
      settleText: typeof r.settleText === 'string' ? r.settleText : undefined
    }))
    .filter((r) => r.id.length > 0);
}

function normalizeLoans(value: unknown): LoanRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((r) => ({
      id: String(r.id ?? ''),
      lenderId: String(r.lenderId ?? ''),
      amount: Math.max(0, Math.round(num(r.amount, 0))),
      borrowedTurn: Math.max(0, Math.round(num(r.borrowedTurn, 0))),
      dueTurn: Math.max(0, Math.round(num(r.dueTurn, 0))),
      status: (r.status === 'repaid' || r.status === 'overdue' ? r.status : 'pending') as LoanRecord['status'],
      repaidTurn: typeof r.repaidTurn === 'number' ? Math.round(r.repaidTurn) : undefined,
      isCrush: Boolean(r.isCrush)
    }))
    .filter((loan) => loan.id.length > 0 && loan.lenderId.length > 0);
}

function normalizePromises(value: unknown): PromiseRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((p) => ({
      id: String(p.id ?? ''),
      who: String(p.who ?? ''),
      text: String(p.text ?? ''),
      madeTurn: Math.max(0, Math.round(num(p.madeTurn, 0))),
      dueTurn: Math.max(0, Math.round(num(p.dueTurn, 0))),
      status: (['open', 'kept', 'missed', 'broken'].includes(String(p.status))
        ? String(p.status)
        : 'open') as PromiseRecord['status'],
      resolvedTurn: typeof p.resolvedTurn === 'number' ? Math.round(p.resolvedTurn) : undefined,
      sourceEventId: typeof p.sourceEventId === 'string' ? p.sourceEventId : undefined
    }))
    .filter((p) => p.id.length > 0 && p.who.length > 0 && p.text.length > 0);
}

function normalizeMemories(value: unknown): MemoryRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((m) => ({
      id: String(m.id ?? ''),
      semesterId: String(m.semesterId ?? ''),
      title: String(m.title ?? ''),
      text: String(m.text ?? ''),
      echo: String(m.echo ?? ''),
      createdAt: Math.max(0, Math.round(num(m.createdAt, 0)))
    }))
    .filter((m) => m.id.length > 0);
}

function normalizeInventory(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(value)) return out;
  for (const [id, count] of Object.entries(value)) {
    const amount = Math.max(0, Math.round(num(count, 0)));
    if (amount > 0) out[id] = amount;
  }
  return out;
}

function normalizeItemUsage(value: unknown): Record<string, ItemUsage> {
  const out: Record<string, ItemUsage> = {};
  if (!isRecord(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    out[key] = {
      count: Math.max(0, Math.round(num(raw.count, 0))),
      turn: Math.max(0, Math.round(num(raw.turn, 0)))
    };
  }
  return out;
}

function normalizeItemRuntime(value: unknown): ItemRuntime {
  const raw = isRecord(value) ? value : {};
  const bonus: Record<string, number> = {};
  if (isRecord(raw.romanceBonus)) {
    for (const [id, amount] of Object.entries(raw.romanceBonus)) {
      if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) bonus[id] = amount;
    }
  }
  return {
    pressureGainReduction: Math.max(0, num(raw.pressureGainReduction, 0)),
    nightPressureRelief: Math.max(0, num(raw.nightPressureRelief, 0)),
    mealCredits: Math.max(0, Math.round(num(raw.mealCredits, 0))),
    romanceBonus: bonus,
    noodleStreak: Math.max(0, Math.round(num(raw.noodleStreak, 0))),
    noodleLastTurn: Math.max(0, Math.round(num(raw.noodleLastTurn, 0))),
    teacherCardVisits: Math.max(0, Math.round(num(raw.teacherCardVisits, 0))),
    ticketTurn: Math.max(0, Math.round(num(raw.ticketTurn, 0))),
    studyBonus: Math.max(0, num(raw.studyBonus, 0)),
    coffeePenalty: Math.max(0, Math.round(num(raw.coffeePenalty, 0)))
  };
}

function normalizePlanLocations(value: unknown): (PlanLocationState | null)[] {
  const out: (PlanLocationState | null)[] = [null, null];
  if (!Array.isArray(value)) return out;
  for (const slot of [0, 1] as const) {
    const raw = value[slot];
    if (!isRecord(raw) || typeof raw.buildingId !== 'string' || typeof raw.actionId !== 'string') continue;
    out[slot] = {
      slot,
      buildingId: raw.buildingId,
      actionId: raw.actionId,
      companions: Math.max(0, Math.round(num(raw.companions, 0))),
      targetId: typeof raw.targetId === 'string' ? raw.targetId : undefined
    };
  }
  return out;
}

function normalizeDice(value: unknown): DiceRoll | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  const dice = Array.isArray(value.dice)
    ? value.dice.filter((n): n is number => typeof n === 'number').map((n) => Math.max(1, Math.min(6, Math.round(n))))
    : [];
  return {
    id: value.id,
    title: typeof value.title === 'string' ? value.title : '',
    dice,
    total: Math.round(num(value.total, dice.reduce((sum, n) => sum + n, 0))),
    outcome: typeof value.outcome === 'string' ? value.outcome : '',
    turn: Math.max(0, Math.round(num(value.turn, 0)))
  };
}

function normalizeWindows(value: unknown): Record<string, WindowState> {
  const out: Record<string, WindowState> = {};
  if (!isRecord(value)) return out;
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    out[id] = {
      info: clamp(Math.round(num(raw.info, 1)), 0, 3),
      status: raw.status === 'done' || raw.status === 'missed' ? raw.status : 'open',
      semesterId: typeof raw.semesterId === 'string' ? raw.semesterId : '',
      resolvedWeek: typeof raw.resolvedWeek === 'number' ? raw.resolvedWeek : undefined
    };
  }
  return out;
}

function normalizeSemesterRecords(value: unknown, transcript: Transcript | null): SemesterRecord[] {
  if (Array.isArray(value)) {
    return value
      .filter(isRecord)
      .map((r) => ({
        semesterId: typeof r.semesterId === 'string' ? r.semesterId : 's1',
        semesterName: typeof r.semesterName === 'string' ? r.semesterName : '大一上',
        gpa: num(r.gpa, 0),
        rawGpa: num(r.rawGpa, num(r.gpa, 0)),
        avg: num(r.avg, 0),
        credits: num(r.credits, 0),
        cumulativeGpa: num(r.cumulativeGpa, num(r.gpa, 0)),
        failed: Math.round(num(r.failed, 0)),
        rank: Math.round(num(r.rank, 1)),
        cap: num(r.cap, 3.3),
        summary: typeof r.summary === 'string' ? r.summary : undefined,
        memoryId: typeof r.memoryId === 'string' ? r.memoryId : undefined
      }));
  }
  if (!transcript) return [];
  return [
    {
      semesterId: transcript.semesterId ?? 's1',
      semesterName: transcript.semesterName ?? '大一上',
      gpa: transcript.gpa,
      rawGpa: transcript.rawGpa,
      avg: transcript.avg,
      credits: transcript.credits ?? 0,
      cumulativeGpa: transcript.cumulativeGpa ?? transcript.gpa,
      failed: transcript.failed?.length ?? 0,
      rank: transcript.rank,
      cap: transcript.cap ?? 3.3
    }
  ];
}

function normalizeTranscript(raw: unknown): Transcript | null {
  if (!isRecord(raw)) return null;
  return {
    semesterId: typeof raw.semesterId === 'string' ? raw.semesterId : 's1',
    semesterName: typeof raw.semesterName === 'string' ? raw.semesterName : '大一上',
    rawGpa: num(raw.rawGpa, 0),
    gpa: num(raw.gpa, 0),
    capped: Boolean(raw.capped),
    cap: num(raw.cap, 3.3),
    avg: num(raw.avg, 0),
    rank: Math.round(num(raw.rank, 1)),
    classRank: Math.round(num(raw.classRank, 1)),
    credits: num(raw.credits, 0),
    totalCredits: num(raw.totalCredits, num(raw.credits, 0)),
    cumulativeGpa: num(raw.cumulativeGpa, num(raw.gpa, 0)),
    failed: Array.isArray(raw.failed) ? raw.failed.filter((x): x is string => typeof x === 'string') : [],
    failedIds: Array.isArray(raw.failedIds) ? raw.failedIds.filter((x): x is string => typeof x === 'string') : []
  };
}

function normalizeCheckpoint(raw: unknown): CheckpointState | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null;
  const result = isRecord(raw.result)
    ? {
        id: String(raw.result.id ?? raw.id),
        title: String(raw.result.title ?? ''),
        score: num(raw.result.score, 0),
        passed: Boolean(raw.result.passed),
        text: String(raw.result.text ?? ''),
        skipped: Boolean(raw.result.skipped)
      }
    : null;
  return { id: raw.id, resolved: Boolean(raw.resolved), result };
}

const DEFAULT_STATS = {
  energy: 74,
  pressure: 28,
  focus: 58,
  selfTrust: 45,
  boundary: 42,
  money: 2000,
  fame: 0,
  sleepDebt: 0
};

/**
 * 把任意版本的状态对象归一化成当前结构。
 * 迁移只做结构补齐，不猜测玩家意图；无法恢复的阶段会退回周计划。
 */
function normalizeStringList(value: unknown, limit = 400): string[] {
  return Array.isArray(value)
    ? value.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, limit)
    : [];
}

function normalizeMissQueue(value: unknown): MissQueueEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((entry) => ({
      threadId: String(entry.threadId ?? ''),
      eventId: String(entry.eventId ?? ''),
      node: String(entry.node ?? ''),
      factMode: entry.factMode === 'witness' ? ('witness' as const) : ('report' as const),
      family: String(entry.family ?? ''),
      replayable: entry.replayable !== false,
      text: String(entry.text ?? ''),
      yearbookText: String(entry.yearbookText ?? entry.text ?? ''),
      queuedAtNode: Math.max(0, Math.round(num(entry.queuedAtNode, 0))),
      ttl: Math.max(0, Math.min(2, Math.round(num(entry.ttl, 2))))
    }))
    .filter((entry) => entry.threadId.length > 0 && entry.eventId.length > 0)
    .slice(0, 3);
}

function normalizeYearbookEntries(value: unknown): YearbookEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((entry) => ({
      recordType:
        entry.recordType === 'missed-summary'
          ? ('missed-summary' as const)
          : entry.recordType === 'choice'
            ? ('choice' as const)
            : ('single' as const),
      threadId: String(entry.threadId ?? ''),
      slotState:
        entry.slotState === 'declined'
          ? ('declined' as const)
          : entry.slotState === 'missed'
            ? ('missed' as const)
            : ('resolved' as const),
      factMode: entry.factMode === 'witness' ? ('witness' as const) : ('report' as const),
      node: String(entry.node ?? ''),
      semesterId: String(entry.semesterId ?? ''),
      text: String(entry.text ?? ''),
      yearbookText: String(entry.yearbookText ?? entry.text ?? ''),
      mergedThreadIds: normalizeStringList(entry.mergedThreadIds, 8)
    }))
    .filter((entry) => entry.threadId.length > 0);
}

function normalizeYearbook(value: unknown): Yearbook {
  const rec = isRecord(value) ? value : {};
  return {
    missed: normalizeYearbookEntries(rec.missed),
    declined: normalizeYearbookEntries(rec.declined)
  };
}

function normalizeNodeLog(value: unknown): NodeLog {
  const rec = isRecord(value) ? value : {};
  const slots: Record<string, NodeSlotRef> = {};
  if (isRecord(rec.slots)) {
    for (const [key, entry] of Object.entries(rec.slots)) {
      if (!isRecord(entry)) continue;
      if (entry.slot !== 'A' && entry.slot !== 'B' && entry.slot !== 'C') continue;
      slots[key] = {
        slot: entry.slot,
        eventId: typeof entry.eventId === 'string' ? entry.eventId : null,
        threadId: typeof entry.threadId === 'string' ? entry.threadId : null,
        characterId: typeof entry.characterId === 'string' ? entry.characterId : null,
        rendered: entry.rendered === true,
        slotState:
          entry.slotState === 'resolved' || entry.slotState === 'declined' || entry.slotState === 'missed'
            ? entry.slotState
            : undefined,
        factMode:
          entry.factMode === 'witness' || entry.factMode === 'report' ? entry.factMode : undefined
      };
    }
  }
  return {
    attended: normalizeStringList(rec.attended),
    slots,
    rolls: normalizeNumberMap(rec.rolls),
    lastNodeIndex: Math.max(0, Math.round(num(rec.lastNodeIndex, 0)))
  };
}

export function normalizeState(raw: unknown, rngFallback: number): GameState {
  if (!isRecord(raw)) throw new Error('存档状态不是对象');
  const createdAt = num(raw.createdAt, Date.now());

  const statsRaw = isRecord(raw.stats) ? raw.stats : {};
  const stats = {
    energy: clamp(num(statsRaw.energy, DEFAULT_STATS.energy), 0, 100),
    pressure: clamp(num(statsRaw.pressure, DEFAULT_STATS.pressure), 0, 100),
    focus: clamp(num(statsRaw.focus, DEFAULT_STATS.focus), 0, 100),
    selfTrust: clamp(num(statsRaw.selfTrust, DEFAULT_STATS.selfTrust), 0, 100),
    boundary: clamp(num(statsRaw.boundary, DEFAULT_STATS.boundary), 0, 100),
    money: Math.max(0, Math.round(num(statsRaw.money, DEFAULT_STATS.money))),
    fame: clamp(num(statsRaw.fame, DEFAULT_STATS.fame), -50, 100),
    sleepDebt: clamp(num(statsRaw.sleepDebt, 0), 0, 8)
  };

  const courses = Array.isArray(raw.courses)
    ? raw.courses
        .filter(isRecord)
        .map((c) => {
          const mastery = num(c.mastery, 60);
          return {
            id: String(c.id ?? ''),
            mastery,
            baseMastery: num(c.baseMastery, mastery),
            recentPractice: num(c.recentPractice, mastery),
            stability: num(c.stability, 50),
            confidence: num(c.confidence, 45),
            attendance: num(c.attendance, 95),
            homework: num(c.homework, 80),
            quiz: num(c.quiz, 70),
            curve: num(c.curve, 0)
          };
        })
        .filter((c) => c.id.length > 0)
    : [];

  const semesterIndex = clamp(Math.round(num(raw.semesterIndex, 0)), 0, 7);
  const week = clamp(Math.round(num(raw.week, 1)), 1, 30);  let phase = PHASES.includes(raw.phase as Phase) ? (raw.phase as Phase) : 'plan';
  const currentEvent = typeof raw.currentEvent === 'string' ? raw.currentEvent : null;
  const midScores = isRecord(raw.midScores) ? normalizeNumberMap(raw.midScores) : null;
  const transcript = normalizeTranscript(raw.transcript);
  const checkpoint = normalizeCheckpoint(raw.checkpoint);
  const currentHolidayId = typeof raw.currentHolidayId === 'string' ? raw.currentHolidayId : null;

  if ((phase === 'event' || phase === 'eventResult') && !currentEvent) phase = 'plan';
  if (phase === 'checkpoint' && !checkpoint) phase = 'plan';
  if (phase === 'checkpointResult' && !checkpoint?.result) phase = 'plan';
  if (phase === 'mid' && !midScores) phase = 'plan';
  if (phase === 'final' && !transcript) phase = 'plan';
  if (phase === 'transition' && !currentHolidayId) phase = 'plan';
  if (phase === 'ending' && !isRecord(raw.ending)) phase = 'plan';

  const selected = Array.isArray(raw.selected)
    ? raw.selected.filter((x): x is string => typeof x === 'string').slice(0, 2)
    : [];

  const numericRelations = normalizeNumberMap(raw.relations);
  const relationshipStates = normalizeRelationshipStates(raw, numericRelations);
  const relations: Record<string, number> = { ...numericRelations };
  for (const [id, rel] of Object.entries(relationshipStates)) {
    if (relations[id] === undefined) relations[id] = rel.affection;
  }

  const weekStartRaw = isRecord(raw.weekStart) ? raw.weekStart : null;
  const weekStart = weekStartRaw && isRecord(weekStartRaw.stats)
    ? {
        stats: {
          energy: num((weekStartRaw.stats as Record<string, unknown>).energy, stats.energy),
          pressure: num((weekStartRaw.stats as Record<string, unknown>).pressure, stats.pressure),
          focus: num((weekStartRaw.stats as Record<string, unknown>).focus, stats.focus),
          selfTrust: num((weekStartRaw.stats as Record<string, unknown>).selfTrust, stats.selfTrust),
          boundary: num((weekStartRaw.stats as Record<string, unknown>).boundary, stats.boundary),
          money: num((weekStartRaw.stats as Record<string, unknown>).money, stats.money),
          fame: num((weekStartRaw.stats as Record<string, unknown>).fame, stats.fame),
          sleepDebt: num((weekStartRaw.stats as Record<string, unknown>).sleepDebt, stats.sleepDebt)
        },
        relations: normalizeNumberMap(weekStartRaw.relations),
        courses: Array.isArray(weekStartRaw.courses)
          ? weekStartRaw.courses.filter(isRecord).map((c) => ({
              id: String(c.id ?? ''),
              mastery: num(c.mastery, 0),
              stability: num(c.stability, 0)
            }))
          : []
      }
    : null;

  const rngState = typeof raw.rngState === 'number' && Number.isFinite(raw.rngState)
    ? raw.rngState >>> 0
    : deriveSeed(createdAt || rngFallback);

  const semesterRecords = normalizeSemesterRecords(raw.semesterRecords, transcript);
  const cumulativeGpa = num(raw.cumulativeGpa, transcript?.cumulativeGpa ?? transcript?.gpa ?? 0);
  const storyRaw = isRecord(raw.story) ? raw.story : null;
  const rawScale = storyRaw?.scale;
  const storyScale: 'key' | 'main' | 'light' =
    rawScale === 'key' || rawScale === 'light' || rawScale === 'main' ? rawScale : 'main';
  const story: GameState['story'] =
    storyRaw && typeof storyRaw.eventId === 'string' && storyRaw.eventId
      ? {
          eventId: storyRaw.eventId,
          rngState: typeof storyRaw.rngState === 'number' && Number.isFinite(storyRaw.rngState)
            ? storyRaw.rngState >>> 0
            : rngState,
          interrupt: Boolean(storyRaw.interrupt),
          scale: storyScale,
          planCapacity:
            typeof storyRaw.planCapacity === 'number'
              ? Math.max(0, Math.min(2, Math.round(storyRaw.planCapacity)))
              : storyScale === 'key'
                ? 0
                : storyScale === 'light'
                  ? 2
                  : 1,
          directiveGroup: typeof storyRaw.directiveGroup === 'string' ? storyRaw.directiveGroup : null,
          directiveLabel: typeof storyRaw.directiveLabel === 'string' ? storyRaw.directiveLabel : '',
          bonus: num(storyRaw.bonus, 0),
          lockedGroups: Array.isArray(storyRaw.lockedGroups)
            ? storyRaw.lockedGroups.filter((g): g is string => typeof g === 'string')
            : [],
          lockedPlanIds: Array.isArray(storyRaw.lockedPlanIds)
            ? storyRaw.lockedPlanIds.filter((id): id is string => typeof id === 'string')
            : [],
          reason: typeof storyRaw.reason === 'string' ? storyRaw.reason : '',
          title: typeof storyRaw.title === 'string' ? storyRaw.title : undefined,
          teaser: typeof storyRaw.teaser === 'string' ? storyRaw.teaser : undefined
        }
      : null;
  const weekEventInterrupt = Boolean(raw.weekEventInterrupt);

  return {
    version: GAME_STATE_VERSION,
    rngState,
    runNo: Math.max(1, Math.round(num(raw.runNo, 1))),
    ngPlus: Math.max(0, Math.round(num(raw.ngPlus, 0))),
    semesterIndex,
    week,
    phase,
    nodeMode: raw.nodeMode === true,
    nodeIndex: Math.max(0, Math.min(5, Math.round(num(raw.nodeIndex, 0)))),
    nodeEventQueue: Array.isArray(raw.nodeEventQueue)
      ? raw.nodeEventQueue.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 3)
      : [],
    selected,
    weekAction: isRecord(raw.weekAction) && (raw.weekAction.type === 'window' || raw.weekAction.type === 'info')
      ? {
          type: raw.weekAction.type,
          id: String(raw.weekAction.id ?? '')
        }
      : null,
    seen: normalizeFlagMap(raw.seen),
    flags: normalizeFlagMap(raw.flags),
    counters: normalizeNumberMap(raw.counters),
    planCounts: normalizeNumberMap(raw.planCounts),
    stats,
    courses,
    semesterMasteryCap: num(raw.semesterMasteryCap, 12),
    courseSelections: normalizeStringMap(raw.courseSelections),
    annualNodes: normalizeFlagMap(raw.annualNodes),
    checklist: normalizeChecklist(raw.checklist, semesterIndex),
    relations,
    relationshipStates,
    bestFriendId: typeof raw.bestFriendId === 'string' ? raw.bestFriendId : null,
    crushTargetId: typeof raw.crushTargetId === 'string' ? raw.crushTargetId : null,
    partnerId: typeof raw.partnerId === 'string' ? raw.partnerId : null,
    loans: normalizeLoans(raw.loans),
    inventory: normalizeInventory(raw.inventory),
    itemUsage: normalizeItemUsage(raw.itemUsage),
    itemRuntime: normalizeItemRuntime(raw.itemRuntime),
    lastDice: normalizeDice(raw.lastDice),
    planLocations: normalizePlanLocations(raw.planLocations),
    mealPlan: raw.mealPlan === 'B' || raw.mealPlan === 'C' ? raw.mealPlan : 'A',
    loverName: typeof raw.loverName === 'string' && raw.loverName ? raw.loverName : '沈知夏',
    weekStart,
    weekPlans: Array.isArray(raw.weekPlans)
      ? raw.weekPlans.filter((x): x is string => typeof x === 'string')
      : [],
    weekStudy: num(raw.weekStudy, 0),
    weekEvidence: Array.isArray(raw.weekEvidence)
      ? raw.weekEvidence.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : [],
    weekPlanTiers: normalizeNumberMap(raw.weekPlanTiers),
    lastPlanTags: Array.isArray(raw.lastPlanTags)
      ? raw.lastPlanTags.filter((x): x is string => typeof x === 'string').slice(0, 6)
      : [],
    promises: normalizePromises(raw.promises),
    memories: normalizeMemories(raw.memories),
    carriedMemories: normalizeMemories(raw.carriedMemories).slice(0, 3),
    weekWindowId: typeof raw.weekWindowId === 'string' ? raw.weekWindowId : null,
    weekInfoId: typeof raw.weekInfoId === 'string' ? raw.weekInfoId : null,
    weekLine: typeof raw.weekLine === 'string' ? raw.weekLine : '',
    story,
    weekEventInterrupt,
    currentEvent,
    eventResult: isRecord(raw.eventResult) ? (raw.eventResult as unknown as GameState['eventResult']) : null,
    checkpoint,
    midScores,
    midAvg: typeof raw.midAvg === 'number' ? raw.midAvg : null,
    midRank: typeof raw.midRank === 'number' ? raw.midRank : null,
    finalScores: isRecord(raw.finalScores) ? (raw.finalScores as unknown as GameState['finalScores']) : null,
    transcript,
    semesterRecords,
    cumulativeGpa,
    gpaAdjustment: num(raw.gpaAdjustment, 0),
    totalCredits: num(raw.totalCredits, transcript?.totalCredits ?? transcript?.credits ?? 0),
    experiences: normalizeExperiences(raw.experiences),
    ledgerRecords: normalizeLedgerRecords(raw.ledgerRecords),
    windows: normalizeWindows(raw.windows),
    currentHolidayId,
    strategy: STRATEGIES.includes(raw.strategy as string) ? (raw.strategy as GameState['strategy']) : 'steady',
    ending: isRecord(raw.ending) ? (raw.ending as unknown as GameState['ending']) : null,
    missQueue: normalizeMissQueue(raw.missQueue),
    yearbook: normalizeYearbook(raw.yearbook),
    closedThreads: normalizeStringList(raw.closedThreads),
    nodeLog: normalizeNodeLog(raw.nodeLog),
    lastNodeByCharacter: typeof raw.lastNodeByCharacter === 'object' && raw.lastNodeByCharacter !== null
      ? normalizeStringMap(raw.lastNodeByCharacter)
      : {},
    nodeSnapshot: isRecord(raw.nodeSnapshot)
      ? (raw.nodeSnapshot as unknown as GameState['nodeSnapshot'])
      : null,
    nodeTransition: isRecord(raw.nodeTransition)
      ? (raw.nodeTransition as unknown as GameState['nodeTransition'])
      : null,
    log: Array.isArray(raw.log) ? raw.log.filter((x): x is string => typeof x === 'string') : [],
    createdAt: createdAt || Date.now()
  };
}

export function buildMeta(state: GameState): SaveMeta {
  return {
    week: state.week,
    phase: state.phase,
    gpa: state.ending ? state.ending.gpa : state.cumulativeGpa || state.transcript?.gpa || null,
    endingId: state.ending ? state.ending.id : null,
    loverName: state.loverName,
    semesterIndex: state.semesterIndex,
    semesterName: semesterNameFromIndex(state.semesterIndex),
    runNo: state.runNo
  };
}

export function makeEnvelope(slot: SlotId, state: GameState, savedAt = Date.now()): SaveEnvelope {
  return {
    saveVersion: CURRENT_SAVE_VERSION,
    savedAt,
    slot,
    meta: buildMeta(state),
    state,
    revision: 1,
    ancestors: [],
    checksum: stateChecksum(state)
  };
}

/**
 * 读取任意历史版本信封并迁移到当前版本。
 * 失败时给出可展示的原因，不抛出到 UI 层。
 */
export function migrateEnvelope(raw: unknown): SaveReadResult {
  if (!isRecord(raw)) return { ok: false, reason: 'corrupt', message: '存档内容不是有效对象' };

  const version = typeof raw.saveVersion === 'number'
    ? raw.saveVersion
    : typeof raw.version === 'number'
      ? 1
      : 0;
  if (version <= 0) return { ok: false, reason: 'corrupt', message: '缺少存档版本号' };
  if (version > CURRENT_SAVE_VERSION) {
    return { ok: false, reason: 'unsupported', message: `存档来自更新版本（v${version}），当前程序无法读取` };
  }
  // v8 及更早：运行态进度作废，只保留图鉴、已解锁内容、设置（它们不在存档文件里）。
  if (version < CURRENT_SAVE_VERSION) {
    return { ok: false, reason: 'unsupported', message: SAVE_INCOMPATIBLE_MESSAGE };
  }

  const stateRaw = raw.state;
  if (!isRecord(stateRaw)) return { ok: false, reason: 'corrupt', message: '存档缺少游戏状态' };

  try {
    const savedAt = num(raw.savedAt, Date.now());
    const state = normalizeState(stateRaw, typeof raw.saveVersion === 'number' ? 0 : savedAt);
    const slotRaw = raw.slot;
    const slot: SlotId = slotRaw === 'auto' || slotRaw === 1 || slotRaw === 2 || slotRaw === 3 ? slotRaw : 'auto';
    const revision = Math.max(0, Math.round(num(raw.revision, 0)));
    const ancestors: SaveAncestor[] = Array.isArray(raw.ancestors)
      ? raw.ancestors
          .filter(isRecord)
          .map((a) => ({
            revision: Math.max(0, Math.round(num(a.revision, 0))),
            savedAt: num(a.savedAt, 0),
            checksum: typeof a.checksum === 'string' ? a.checksum : ''
          }))
          .filter((a) => a.revision > 0)
          .slice(0, 5)
      : [];
    return {
      ok: true,
      envelope: {
        saveVersion: CURRENT_SAVE_VERSION,
        savedAt,
        slot,
        meta: buildMeta(state),
        state,
        revision,
        ancestors,
        checksum: stateChecksum(state)
      },
      recoveredFromBackup: false
    };
  } catch (err) {
    return { ok: false, reason: 'corrupt', message: err instanceof Error ? err.message : '存档结构损坏' };
  }
}

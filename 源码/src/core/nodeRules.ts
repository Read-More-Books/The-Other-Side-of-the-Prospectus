import type {
  EventDef,
  FactMode,
  GameData,
  GameState,
  NodeDef,
  NodeSlotRef,
  SlotKind,
  SlotState,
  YearbookEntry
} from '../shared/gameTypes';

/**
 * 节点制条款的纯函数实现（§25）。
 * 这里只做确定性排序、事件位状态与队列 / 年鉴记账，不掷骰、不读权重。
 */

export const SLOT_ORDER: SlotKind[] = ['A', 'B', 'C'];
export const SLOT_STATES: SlotState[] = ['resolved', 'declined', 'missed'];
export const FACT_MODES: FactMode[] = ['witness', 'report'];

/** 计划标签：未声明按 ["general"]，最多取 2 个。 */
export function planTagsOf(tags: string[] | undefined): string[] {
  const list = Array.isArray(tags) && tags.length > 0 ? tags.slice(0, 2) : ['general'];
  return [...new Set(list)];
}

/** 本周已选计划的 tag 集合。 */
export function planTagsFor(state: GameState, data: GameData): string[] {
  const out: string[] = [];
  for (const id of state.selected ?? []) {
    const plan = data.plans.find((p) => p.id === id);
    if (!plan) continue;
    out.push(...planTagsOf(plan.tags));
  }
  return [...new Set(out)];
}

/** 两张计划同标签时，第二张的 tag 命中降级（系数上限 0.8）。 */
export function tagDowngraded(state: GameState, data: GameData): boolean {
  const counts: Record<string, number> = {};
  for (const id of state.selected ?? []) {
    const plan = data.plans.find((p) => p.id === id);
    if (!plan) continue;
    for (const tag of planTagsOf(plan.tags)) counts[tag] = (counts[tag] ?? 0) + 1;
  }
  return Object.values(counts).some((n) => n >= 2);
}

/** 最近一次被渲染的某事件位的 thread。 */
function latestThread(state: GameState, slot: SlotKind): string | null {
  const slots = state.nodeLog?.slots ?? {};
  let last: string | null = null;
  for (const ref of Object.values(slots)) {
    if (ref.slot !== slot) continue;
    if (!ref.rendered) continue;
    if (ref.threadId) last = ref.threadId;
  }
  return last;
}

/** 角色最近一次出现的节点序号；从未出现返回 -1。 */
function absence(state: GameState, characterId: string | null): number {
  if (!characterId) return -1;
  const attended = state.nodeLog?.attended ?? [];
  const nodeId = state.lastNodeByCharacter?.[characterId];
  if (!nodeId) return attended.length + 1;
  const index = attended.lastIndexOf(nodeId);
  if (index < 0) return attended.length + 1;
  return attended.length - index;
}

export interface NodeSlotPlan {
  A: string | null;
  B: string | null;
  C: string | null;
  candidates: Record<SlotKind, string[]>;
  /** S5–S7：B 兼回声。 */
  echoByB: boolean;
  planTags: string[];
  tagHint: string | null;
  order: string[];
}

function byId(a: EventDef, b: EventDef): number {
  return a.id.localeCompare(b.id);
}

function isThreeSlotSemester(semesterIndex: number): boolean {
  return semesterIndex >= 0 && semesterIndex <= 3;
}

function isTwoSlotSemester(semesterIndex: number): boolean {
  return semesterIndex >= 4 && semesterIndex <= 6;
}

function tagHit(event: EventDef, planTags: string[], downgraded: boolean): boolean {
  if (downgraded) return false;
  return (event.tags ?? []).some((tag) => planTags.includes(tag));
}

/**
 * B 位候选的确定性顺序：thread 链继续 → tag 命中 → 最近未出现 → 稳定 id。
 * 禁止权重与随机抽取。
 */
function orderRelationCandidates(
  state: GameState,
  pool: EventDef[],
  planTags: string[],
  downgraded: boolean,
  excludeId: string | null
): EventDef[] {
  const lastThread = latestThread(state, 'B');
  const source = pool.filter((e) => e.id !== excludeId);
  const scored = source.map((event) => ({
    event,
    chain: event.threadId && event.threadId === lastThread ? 0 : 1,
    hit: tagHit(event, planTags, downgraded) ? 0 : 1,
    absence: absence(state, event.characterId ?? null)
  }));
  scored.sort(
    (a, b) =>
      a.chain - b.chain ||
      a.hit - b.hit ||
      b.absence - a.absence ||
      byId(a.event, b.event)
  );
  return scored.map((s) => s.event);
}

/**
 * C 位纯回声：只做「计划 tag → thread 后续事件」，无命中走世界表。
 * 不读、不写回填队列。
 */
export function pickEchoSlot(
  state: GameState,
  data: GameData,
  node: NodeDef,
  planTags: string[] = planTagsFor(state, data),
  bThreadId: string | null = null,
  downgraded = tagDowngraded(state, data)
): { eventId: string | null; candidates: string[]; mode: 'thread' | 'world' | 'none' } {
  const semester = data.semesters.find((s) => s.id === node.semester) ?? data.semesters[0];
  if (!isThreeSlotSemester(semester.index)) {
    return { eventId: null, candidates: [], mode: 'none' };
  }
  const pool = data.events.filter((e) => e.semesterId === semester.id && (e.slot === 'C' || e.slot === undefined));
  const followUps = pool
    .filter((e) => !downgraded && tagHit(e, planTags, false))
    .filter((e) => e.threadId !== bThreadId)
    .sort(byId);
  if (followUps.length > 0) {
    return { eventId: followUps[0].id, candidates: followUps.map((e) => e.id), mode: 'thread' };
  }
  const world = pool.filter((e) => e.world === true).sort(byId);
  const fallback = node.events?.encounter ?? world[0]?.id ?? null;
  return {
    eventId: fallback,
    candidates: world.length > 0 ? world.map((e) => e.id) : fallback ? [fallback] : [],
    mode: 'world'
  };
}

/**
 * 节点开场的 A/B/C 槽位与候选快照。
 * S1–S4：A+B+C；S5–S7：A+B（B 兼回声，优先 tag 命中的 thread）；S8：仅 A。
 */
export function buildNodeSlots(state: GameState, data: GameData, node: NodeDef): NodeSlotPlan {
  const semester = data.semesters.find((s) => s.id === node.semester) ?? data.semesters[0];
  const planTags = planTagsFor(state, data);
  const downgraded = tagDowngraded(state, data);
  const pool = data.events.filter((e) => e.semesterId === semester.id);
  const A = node.events?.node ?? null;
  const three = isThreeSlotSemester(semester.index);
  const two = isTwoSlotSemester(semester.index);

  let B: string | null = null;
  let C: string | null = null;
  let echoByB = false;
  const candidates: Record<SlotKind, string[]> = { A: A ? [A] : [], B: [], C: [] };

  if (three) {
    const relationPool = pool.filter((e) => e.slot === 'B');
    const ordered = orderRelationCandidates(
      state,
      relationPool.length > 0 ? relationPool : pool,
      planTags,
      downgraded,
      A
    );
    const scheduled = node.events?.relation ?? null;
    const orderedIds = ordered.map((e) => e.id);
    const finalOrder = scheduled && orderedIds.includes(scheduled)
      ? [scheduled, ...orderedIds.filter((id) => id !== scheduled)]
      : orderedIds;
    candidates.B = finalOrder;
    B = finalOrder[0] ?? null;
    const bThreadId = B ? pool.find((e) => e.id === B)?.threadId ?? null : null;
    const echo = pickEchoSlot(state, data, node, planTags, bThreadId, downgraded);
    candidates.C = echo.candidates;
    C = echo.eventId;
  } else if (two) {
    const relationPool = pool.filter((e) => e.slot === 'B');
    const ordered = orderRelationCandidates(
      state,
      relationPool.length > 0 ? relationPool : pool,
      planTags,
      downgraded,
      A
    );
    const scheduled = node.events?.relation ?? null;
    const ids = ordered.map((e) => e.id);
    candidates.B = scheduled && ids.includes(scheduled)
      ? [scheduled, ...ids.filter((id) => id !== scheduled)]
      : ids;
    B = candidates.B[0] ?? scheduled;
    echoByB = true;
  }

  let tagHint: string | null = null;
  if (downgraded) {
    const bEvent = pool.find((e) => e.id === B);
    const hit = bEvent ? tagHit(bEvent, planTags, false) : false;
    tagHint = hit ? null : '本周没有推进关系线';
  }

  return {
    A,
    B,
    C,
    candidates,
    echoByB,
    planTags,
    tagHint,
    order: ['elapsedWeeks', 'schedule', 'decay', 'mergeQueue', 'backfill', 'plan']
  };
}

export interface MissInput {
  threadId: string;
  eventId: string;
  nodeId: string;
  semesterId: string;
  family: string;
  replayable?: boolean;
  text?: string;
  yearbookText?: string;
  slot?: SlotKind;
}

export interface SlotRecordInput {
  nodeId: string;
  slot: SlotKind;
  eventId: string | null;
  threadId: string | null;
  characterId?: string | null;
  rendered: boolean;
  slotState?: SlotState;
  factMode?: FactMode;
}

export function recordSlot(state: GameState, input: SlotRecordInput): void {
  const ref: NodeSlotRef = {
    slot: input.slot,
    eventId: input.eventId,
    threadId: input.threadId,
    characterId: input.characterId ?? null,
    rendered: input.rendered,
    slotState: input.slotState,
    factMode: input.factMode
  };
  state.nodeLog.slots[`${input.nodeId}:${input.slot}`] = ref;
  if (input.rendered && !state.nodeLog.attended.includes(input.nodeId)) {
    state.nodeLog.attended.push(input.nodeId);
  }
  if (input.rendered && ref.threadId) {
    // thread 链继续判定只需要最近一次渲染，不额外存事实。
    state.nodeLog.lastNodeIndex = Math.max(state.nodeLog.lastNodeIndex, 0);
  }
}

export function threadFamily(threadId: string): string {
  const parts = threadId.split('.');
  return parts.length > 1 ? parts[1] : threadId;
}

function pushYearbook(state: GameState, entry: YearbookEntry): void {
  if (entry.slotState === 'declined') state.yearbook.declined.push(entry);
  else state.yearbook.missed.push(entry);
}

/** 事件位层 → 事实层映射：resolved / declined 都是在场（witness），missed 是二手（report）。 */
export function factModeFor(slotState: SlotState): FactMode {
  return slotState === 'missed' ? 'report' : 'witness';
}

/**
 * 错过结算：missed 一律 report；replayable 入队等回填，不可回填直接记年鉴。
 * declined 永不入队、永不合并。
 */
export function settleMiss(
  state: GameState,
  input: MissInput
): { slotState: SlotState; factMode: FactMode; queued: boolean } {
  const factMode: FactMode = 'report';
  const entry: YearbookEntry = {
    recordType: 'single',
    threadId: input.threadId,
    slotState: 'missed',
    factMode,
    node: input.nodeId,
    semesterId: input.semesterId,
    text: input.text ?? '',
    yearbookText: input.yearbookText ?? input.text ?? '',
    mergedThreadIds: []
  };
  if (input.slot) {
    recordSlot(state, {
      nodeId: input.nodeId,
      slot: input.slot,
      eventId: input.eventId,
      threadId: input.threadId,
      rendered: false,
      slotState: 'missed',
      factMode
    });
  }
  if (input.replayable === false) {
    pushYearbook(state, entry);
    return { slotState: 'missed', factMode, queued: false };
  }
  state.missQueue.push({
    threadId: input.threadId,
    eventId: input.eventId,
    node: input.nodeId,
    factMode,
    family: input.family || threadFamily(input.threadId),
    replayable: true,
    text: entry.text,
    yearbookText: entry.yearbookText,
    queuedAtNode: state.nodeLog.attended.length,
    ttl: 2
  });
  return { slotState: 'missed', factMode, queued: true };
}

/** exit / 忽略：declined 记入 yearbook.declined，写 closedThreads，不入队。 */
export function declineSlot(
  state: GameState,
  input: MissInput
): { slotState: SlotState; factMode: FactMode } {
  if (!state.closedThreads.includes(input.threadId)) state.closedThreads.push(input.threadId);
  pushYearbook(state, {
    recordType: 'choice',
    threadId: input.threadId,
    slotState: 'declined',
    factMode: 'witness',
    node: input.nodeId,
    semesterId: input.semesterId,
    text: input.text ?? '',
    yearbookText: input.yearbookText ?? input.text ?? '',
    mergedThreadIds: []
  });
  if (input.slot) {
    recordSlot(state, {
      nodeId: input.nodeId,
      slot: input.slot,
      eventId: input.eventId,
      threadId: input.threadId,
      rendered: true,
      slotState: 'declined',
      factMode: 'witness'
    });
  }
  return { slotState: 'declined', factMode: 'witness' };
}

/**
 * 队列合并：达到 3 条时最早两条合并为一条 missed-summary，保留最新一条；
 * 同时处理 TTL 过期（过期未追记入 yearbook.missed）。
 */
export function mergeQueue(
  state: GameState,
  semesterId: string
): { merged: { threadId: string; mergedThreadIds: string[] }[]; expired: string[] } {
  const merged: { threadId: string; mergedThreadIds: string[] }[] = [];
  const expired: string[] = [];
  const keep: typeof state.missQueue = [];
  for (const entry of state.missQueue) {
    const ttl = entry.ttl - 1;
    if (ttl <= 0) {
      pushYearbook(state, {
        recordType: 'single',
        threadId: entry.threadId,
        slotState: 'missed',
        factMode: 'report',
        node: entry.node,
        semesterId,
        text: entry.text,
        yearbookText: entry.yearbookText,
        mergedThreadIds: []
      });
      expired.push(entry.threadId);
      continue;
    }
    keep.push({ ...entry, ttl });
  }
  state.missQueue = keep;
  while (state.missQueue.length >= 3) {
    const [first, second] = state.missQueue;
    const summary = {
      recordType: 'missed-summary' as const,
      threadId: first.threadId,
      slotState: 'missed' as const,
      factMode: 'report' as const,
      node: first.node,
      semesterId,
      text: `${first.text}；${second.text}`,
      yearbookText: `${first.yearbookText} ${second.yearbookText}`.trim(),
      mergedThreadIds: [first.threadId, second.threadId]
    };
    pushYearbook(state, summary);
    state.missQueue = state.missQueue.slice(2);
    merged.push({ threadId: summary.threadId, mergedThreadIds: summary.mergedThreadIds });
  }
  return { merged, expired };
}

/** 按 thread 展开统计：summary 不把两条错过算成一条。 */
export function familyCounts(
  state: GameState,
  family: string
): { missedFamilyCount: number; declinedFamilyCount: number } {
  const expand = (entries: YearbookEntry[]): string[] =>
    entries.flatMap((entry) =>
      entry.recordType === 'missed-summary' && entry.mergedThreadIds.length > 0
        ? entry.mergedThreadIds
        : [entry.threadId]
    );
  const count = (ids: string[]): number =>
    ids.filter((id) => threadFamily(id) === family).length;
  return {
    missedFamilyCount: count(expand(state.yearbook.missed)),
    declinedFamilyCount: count(expand(state.yearbook.declined))
  };
}

/** 队列不变量：长度 ≤3，TTL 0–2。 */
export function queueInvariant(state: GameState): boolean {
  if (state.missQueue.length > 3) return false;
  return state.missQueue.every((entry) => entry.ttl >= 0 && entry.ttl <= 2);
}

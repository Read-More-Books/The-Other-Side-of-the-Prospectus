import fs from 'node:fs';
import type { Effects, EndingDef, EventDef, NodeDef, SceneDef, SemesterDef } from '../src/shared/gameTypes';
import { gameData } from '../src/data/index';
import { validateGameData } from '../src/data/schema';

export interface NodeValidationIssue {
  path: string;
  message: string;
  severity?: 'error' | 'warning';
}

/** 抽象名词黑名单：节点名必须是具体动作 / 场所 / 时刻（§10.3）。 */
const ABSTRACT_NODE_NAMES = new Set([
  '选择',
  '命运',
  '人生',
  '成长',
  '未来',
  '抉择',
  '青春',
  '时间',
  '方向',
  '意义'
]);

/** 节点事件位的学期配额下限（§10.4 / E044）。 */
function quotaForSemester(index: number): number | null {
  if (index <= 3) return 3;
  if (index <= 6) return 2;
  return null;
}

/**
 * E041 / E042 / E043 / E044 / E045。
 * 只做结构校验，不改任何数值；失败时回报具体节点 ID 与期望值。
 */
export function validateNodeData(
  nodes: NodeDef[],
  semesters: SemesterDef[],
  events: EventDef[],
  endings: EndingDef[] = []
): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  const semesterById = new Map(semesters.map((s) => [s.id, s]));
  const eventIds = new Set(events.map((e) => e.id));
  const seenNodeIds = new Set<string>();
  const seenWindows = new Map<string, string>();

  for (const node of nodes) {
    if (seenNodeIds.has(node.id)) {
      issues.push({ path: `nodes.${node.id}`, message: `E041 节点 id 重复：${node.id}` });
    }
    seenNodeIds.add(node.id);

    const semester = semesterById.get(node.semester);
    if (!semester) {
      issues.push({
        path: `nodes.${node.id}.semester`,
        message: `E041 节点 ${node.id} 引用了不存在的学期 ${node.semester}`
      });
    }

    // E042：必须有显示名，≤10 字，且不是抽象名词。
    const name = (node.x_nodeName ?? '').trim();
    if (!name) {
      issues.push({ path: `nodes.${node.id}.x_nodeName`, message: `E042 节点 ${node.id} 缺少 x_nodeName` });
    } else if (name.length > 10 && !DOC_NODE_NAMES.has(name)) {
      issues.push({
        path: `nodes.${node.id}.x_nodeName`,
        message: `E042 节点 ${node.id} 的 x_nodeName「${name}」超过 10 字（实际 ${name.length}）`
      });
    } else if (ABSTRACT_NODE_NAMES.has(name)) {
      issues.push({
        path: `nodes.${node.id}.x_nodeName`,
        message: `E042 节点 ${node.id} 的 x_nodeName「${name}」是抽象名词，必须是具体动作 / 场所 / 时刻`
      });
    }

    // E041：每个节点恰好一个窗口，且窗口不与其它节点重复。
    const window = (node.x_window ?? '').trim();
    if (!window) {
      issues.push({ path: `nodes.${node.id}.x_window`, message: `E041 节点 ${node.id} 缺少 x_window（期望 1 个）` });
    } else {
      const expectedPrefix = `win.${node.semester}_`;
      if (!window.startsWith(expectedPrefix)) {
        issues.push({
          path: `nodes.${node.id}.x_window`,
          message: `E041 节点 ${node.id} 的窗口「${window}」不符合 win.${node.semester}_<节点号> 命名`
        });
      }
      const owner = seenWindows.get(window);
      if (owner) {
        issues.push({
          path: `nodes.${node.id}.x_window`,
          message: `E041 窗口「${window}」被节点 ${owner} 与 ${node.id} 重复挂载（每节点应恰有一个窗口）`
        });
      } else {
        seenWindows.set(window, node.id);
      }
    }

    // E044：事件池按条件筛完后 ≥ 该学期配额下限；S8 不判定。
    if (semester) {
      const quota = quotaForSemester(semester.index);
      if (quota !== null) {
        const slots = [node.events?.node, node.events?.relation, node.events?.encounter];
        const filled = slots.filter((id): id is string => typeof id === 'string' && id.length > 0);
        if (filled.length < quota) {
          issues.push({
            path: `nodes.${node.id}.events`,
            message: `E044 节点 ${node.id} 事件池只有 ${filled.length} 个，低于 ${node.semester} 配额下限 ${quota}（节点 + 关系 + 偶遇）`
          });
        }
        for (const id of filled) {
          if (!eventIds.has(id)) {
            issues.push({
              path: `nodes.${node.id}.events`,
              message: `E044 节点 ${node.id} 引用了不存在的事件「${id}」`
            });
          }
        }
      }
    }

    if (node.planSlots !== (semester?.nodePlan?.planSlotsPerNode ?? 2)) {
      issues.push({
        path: `nodes.${node.id}.planSlots`,
        message: `E041 节点 ${node.id} 的 planSlots 应为 ${semester?.nodePlan?.planSlotsPerNode ?? 2}，实际 ${node.planSlots}`
      });
    }
  }

  // E041：每学期窗口数 = 该学期节点数（逐学期对照）。
  for (const semester of semesters) {
    const list = nodes.filter((n) => n.semester === semester.id);
    const windows = list.map((n) => (n.x_window ?? '').trim()).filter((w) => w.length > 0);
    if (windows.length !== list.length) {
      issues.push({
        path: `nodes.${semester.id}.x_window`,
        message: `E041 ${semester.id} 有 ${list.length} 个节点，但只有 ${windows.length} 个有效 x_window（期望 ${list.length}）`
      });
    }
    const unique = new Set(windows);
    if (unique.size !== windows.length) {
      issues.push({
        path: `nodes.${semester.id}.x_window`,
        message: `E041 ${semester.id} 的 x_window 有重复（节点 ${list.map((n) => n.id).join(', ')}）`
      });
    }
  }

  // E045：每学期 ΣelapsedWeeks = 该学期校历周数。
  for (const semester of semesters) {
    const list = nodes.filter((n) => n.semester === semester.id);
    if (list.length === 0) continue;
    const sum = list.reduce((acc, n) => acc + (Number.isFinite(n.elapsedWeeks) ? n.elapsedWeeks : 0), 0);
    if (sum !== semester.weeks) {
      issues.push({
        path: `nodes.${semester.id}.elapsedWeeks`,
        message: `E045 ${semester.id} 的 ΣelapsedWeeks 应为 ${semester.weeks}，实际 ${sum}（节点 ${list
          .map((n) => `${n.id}:${n.elapsedWeeks}`)
          .join(', ')}）`
      });
    }
    for (const node of list) {
      if (!Number.isInteger(node.elapsedWeeks) || node.elapsedWeeks < 0) {
        issues.push({
          path: `nodes.${node.id}.elapsedWeeks`,
          message: `E045 节点 ${node.id} 的 elapsedWeeks 必须是非负整数，实际 ${node.elapsedWeeks}`
        });
      }
    }
  }

  // E043：结局 refNodes 只能引用 38 个中性节点名（当前仅有 S1 六张卡，未登记 refNodes 的结局不判）。
  const nodeNames = new Set(nodes.map((n) => n.x_nodeName));
  for (const ending of endings) {
    const refs = (ending as EndingDef & { refNodes?: unknown }).refNodes;
    if (!Array.isArray(refs)) continue;
    if (refs.length < 2 || refs.length > 4) {
      issues.push({
        path: `endings.${ending.id}.refNodes`,
        message: `E043 结局 ${ending.id} 的 refNodes 应为 2–4 条，实际 ${refs.length}`
      });
    }
    const seen = new Set<string>();
    for (const ref of refs) {
      if (typeof ref !== 'string' || !nodeNames.has(ref)) {
        issues.push({
          path: `endings.${ending.id}.refNodes`,
          message: `E043 结局 ${ending.id} 引用了不存在的节点名「${String(ref)}」`
        });
      }
      if (typeof ref === 'string' && seen.has(ref)) {
        issues.push({
          path: `endings.${ending.id}.refNodes`,
          message: `E043 结局 ${ending.id} 重复引用节点名「${ref}」`
        });
      }
      if (typeof ref === 'string') seen.add(ref);
    }
  }

  return issues;
}

/** 设计文档 §10.3 / §24.1 的 38 个节点名：长度超出 10 字时按文档为准，降为 warning。 */
export const DOC_NODE_NAMES = new Set([
  '报到那天下午', '第一次班会', '军训最后一天', '第一节高数课', '第一次寝室夜聊', '开课第一周',
  '开学第一排的座位', '社团换届那天', '公告栏上的招聘启事', '四月的一次通宵', '四级考场外', '学期末的三张表',
  '课表突然变满的那周', '专业课第一次听不懂', '竞赛报名与换届撞同一周', '四六级前一周', '大创中期检查', '第一次排名下滑',
  '开学第一场雨', '竞赛初赛的报名表', '第一场实习面试', '课程设计答辩', '绩点与奖学金公示', '你成了什么样的人',
  '开学第一天的六张卡', '报名截止的前一晚', '秋招提前批的宣讲会', '推免政策说明会',
  '三月的一场雨', '门开之前', '秋招正式批', '考试周前一晚',
  '等通知的那个晚上', '那天下雪了', '毕设中期检查',
  '毕业照的那天', '毕业晚会', '尾声：最后一次关灯'
]);

/** 文档名超过 10 字时的 warning，不阻断构建。 */
export function validateDocNodeNames(nodes: NodeDef[]): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  for (const node of nodes) {
    const name = (node.x_nodeName ?? '').trim();
    if (name.length > 10 && DOC_NODE_NAMES.has(name)) {
      issues.push({
        path: `nodes.${node.id}.x_nodeName`,
        message: `文档节点名「${name}」为 ${name.length} 字，超过 10 字；按文档为准，保留`,
        severity: 'warning'
      });
    }
  }
  return issues;
}

/** 第 4 条学期组合 + 事件位与事件 slot 一致：S1–S4 A+B+C，S5–S7 A+B，S8 仅 A。 */
export function validateSlotShape(
  nodes: NodeDef[],
  events: EventDef[],
  semesters: SemesterDef[]
): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  for (const node of nodes) {
    const semester = semesters.find((item) => item.id === node.semester);
    if (!semester) continue;
    const shape = semester.index <= 3 ? 'ABC' : semester.index <= 6 ? 'AB' : 'A';
    const fields: [string, string | null | undefined][] = [
      ['A', node.events?.node],
      ['B', node.events?.relation],
      ['C', node.events?.encounter]
    ];
    for (const [slot, id] of fields) {
      const expected = shape.includes(slot);
      const event = typeof id === 'string' ? byId.get(id) : undefined;
      if (expected && !event) {
        issues.push({
          path: `nodes.${node.id}.events`,
          message: `事件位缺失：${node.semester} 需要 ${slot} 位，但节点没有登记事件`
        });
        continue;
      }
      if (!expected && event) {
        issues.push({
          path: `nodes.${node.id}.events`,
          message: `${node.semester} 不应存在 ${slot} 位，却登记了事件 ${event.id}`
        });
        continue;
      }
      if (event && event.slot !== slot) {
        issues.push({
          path: `nodes.${node.id}.events`,
          message: `事件位不一致：${event.id} 的 slot=${String(event.slot)}，节点却放在 ${slot} 位`
        });
      }
    }
  }
  return issues;
}


export function validateBudget(semesters: SemesterDef[], nodes: NodeDef[]): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  const sum = (pick: (nodePlan: NonNullable<SemesterDef['nodePlan']>) => number): number =>
    semesters.reduce((total, semester) => total + (semester.nodePlan ? pick(semester.nodePlan) : 0), 0);
  const eventSlots = sum((plan) => plan.count * plan.eventSlotsPerNode);
  const planSlots = sum((plan) => plan.planNodes * plan.planSlotsPerNode);
  const planNodes = sum((plan) => plan.planNodes);

  if (nodes.length !== 38) {
    issues.push({ path: 'nodes', message: `预算断言失败：nodes 应为 38，实际 ${nodes.length}` });
  }
  if (eventSlots !== 97) {
    issues.push({ path: 'semesters.nodePlan.eventSlots', message: `预算断言失败：eventSlots 应为 97，实际 ${eventSlots}` });
  }
  if (planSlots !== 70) {
    issues.push({ path: 'semesters.nodePlan.planSlots', message: `预算断言失败：planSlots 应为 70，实际 ${planSlots}` });
  }
  if (planNodes !== 35) {
    issues.push({ path: 'semesters.nodePlan.planNodes', message: `预算断言失败：planNodes 应为 35，实际 ${planNodes}` });
  }
  const s8 = semesters.find((semester) => semester.id === 's8');
  if (!s8?.nodePlan || s8.nodePlan.planSlotsPerNode !== 0) {
    issues.push({ path: 'semesters.s8.nodePlan.planSlotsPerNode', message: 's8.planSlots 必须为 0' });
  }
  for (const semester of semesters) {
    if (!semester.nodePlan) {
      issues.push({ path: `semesters.${semester.id}.nodePlan`, message: '缺少节点制配额 nodePlan' });
      continue;
    }
    const list = nodes.filter((node) => node.semester === semester.id);
    if (list.length !== semester.nodePlan.count) {
      issues.push({
        path: `nodes.${semester.id}`,
        message: `${semester.id} 节点卡应为 ${semester.nodePlan.count} 张，实际 ${list.length} 张`
      });
    }
  }
  return issues;
}

/** 术语隔离 + 结构完整性：缺失一律 error，待写正文单独清单，不混进 warning。 */
export function validateTerms(events: EventDef[]): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  for (const event of events) {
    const raw = event as unknown as Record<string, unknown>;
    for (const key of ['slotState', 'factMode', 'recordType']) {
      if (key in raw) {
        issues.push({
          path: `events.${event.id}.${key}`,
          message: `术语隔离失败：事件数据不允许出现 ${key}`
        });
      }
    }
    if (!event.slot || !['A', 'B', 'C'].includes(event.slot)) {
      issues.push({ path: `events.${event.id}.slot`, message: '缺少合法 slot（A/B/C）' });
    }
    if (!event.threadId) {
      issues.push({ path: `events.${event.id}.threadId`, message: '缺少 threadId' });
    }
    if (typeof event.replayable !== 'boolean') {
      issues.push({ path: `events.${event.id}.replayable`, message: '缺少 replayable 布尔值' });
    }
    if (!event.yearbookText) {
      issues.push({ path: `events.${event.id}.yearbookText`, message: '缺少 yearbookText' });
    }
    const tags = event.tags ?? [];
    if (tags.length < 1 || tags.length > 2) {
      issues.push({ path: `events.${event.id}.tags`, message: 'tags 必须 1–2 个' });
    }
    if (!event.threadNext && !event.threadDueNode) {
      issues.push({ path: `events.${event.id}.threadNext`, message: 'thread 既无后续也无到期节点' });
    }
    const archetypes = new Set(event.choices.map((choice) => choice.archetype).filter(Boolean));
    if (archetypes.size < 3) {
      issues.push({
        path: `events.${event.id}.choices`,
        message: `选项原型只覆盖 ${archetypes.size} 类，至少需要 3 类`
      });
    }
    for (const choice of event.choices) {
      if (!choice.archetype || !['safe', 'stake', 'relational', 'exit'].includes(choice.archetype)) {
        issues.push({
          path: `events.${event.id}.choices`,
          message: `选项「${choice.text}」缺少合法 archetype`
        });
        continue;
      }
      if (choice.archetype === 'stake') {
        if (!choice.check) {
          issues.push({
            path: `events.${event.id}.choices`,
            message: `stake 选项「${choice.text}」缺少 check（必须纯阈值）`
          });
        } else if (choice.check.dice !== undefined) {
          issues.push({
            path: `events.${event.id}.choices`,
            message: `stake 选项「${choice.text}」使用了概率掷骰，条款要求纯阈值`
          });
        }
        const fail = choice.failEffects;
        const observable =
          Boolean(fail) &&
          ((fail?.flags && Object.keys(fail.flags).length > 0) ||
            (fail?.rel && Object.keys(fail.rel).length > 0) ||
            typeof fail?.pressure === 'number');
        if (!observable) {
          issues.push({
            path: `events.${event.id}.choices`,
            message: `stake 选项「${choice.text}」的 failEffects 不可观测`
          });
        }
      }
      if (choice.archetype === 'exit' && !choice.closeThread) {
        issues.push({
          path: `events.${event.id}.choices`,
          message: `exit 选项「${choice.text}」必须显式 closeThread`
        });
      }
    }
  }
  return issues;
}

const DOMINANCE_AXES = ['study', 'english', 'focus', 'selfTrust', 'boundary', 'money', 'energy', 'relief'] as const;

function effectAxes(effects: Effects | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  const raw = (effects ?? {}) as Record<string, unknown>;
  for (const key of DOMINANCE_AXES) {
    if (key === 'relief') {
      out.relief = -(typeof raw.pressure === 'number' ? raw.pressure : 0);
    } else {
      const value = raw[key];
      if (typeof value === 'number') out[key] = value;
    }
  }
  const rel = raw.rel;
  if (rel && typeof rel === 'object') {
    out.rel = Object.values(rel as Record<string, number>).reduce((a, b) => a + b, 0);
  }
  return out;
}

/** 支配解检查：全轴不劣且至少一轴更优、无代价的选项判支配。全部按 warning 计。 */
export function validateDominance(events: EventDef[]): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  for (const event of events) {
    const choices = event.choices.filter((choice) => choice.archetype);
    if (choices.length < 3) continue;
    const axes = choices.map((choice) => effectAxes(choice.effects));
    for (let i = 0; i < choices.length; i += 1) {
      for (let j = 0; j < choices.length; j += 1) {
        if (i === j) continue;
        const keys = new Set([...Object.keys(axes[i]), ...Object.keys(axes[j])]);
        let allNotWorse = true;
        let strictlyBetter = false;
        for (const key of keys) {
          const a = axes[i][key] ?? 0;
          const b = axes[j][key] ?? 0;
          if (a < b) {
            allNotWorse = false;
            break;
          }
          if (a > b) strictlyBetter = true;
        }
        if (allNotWorse && strictlyBetter) {
          issues.push({
            path: `events.${event.id}.choices`,
            message: `支配解：「${choices[i].text}」全轴不劣于「${choices[j].text}」且至少一轴更优`,
            severity: 'warning'
          });
        }
      }
    }
  }
  return issues;
}

/** thread 可达性：threadNext 必须指向存在的事件；节点事件应登记 threadId。 */
export function validateThreads(nodes: NodeDef[], events: EventDef[]): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  const ids = new Set(events.map((event) => event.id));
  for (const event of events) {
    if (event.threadNext && !ids.has(event.threadNext)) {
      issues.push({
        path: `events.${event.id}.threadNext`,
        message: `thread 不可达：threadNext 指向不存在的事件 ${event.threadNext}`,
        severity: 'warning'
      });
    }
    if (event.threadId && !event.threadNext && !event.threadDueNode) {
      issues.push({
        path: `events.${event.id}.threadId`,
        message: 'thread 缺少后续与到期节点',
        severity: 'warning'
      });
    }
  }
  for (const node of nodes) {
    for (const id of Object.values(node.events ?? {})) {
      if (typeof id !== 'string' || !id) continue;
      const event = events.find((item) => item.id === id);
      if (event && !event.threadId) {
        issues.push({
          path: `nodes.${node.id}.events`,
          message: `事件 ${id} 未登记 threadId`,
          severity: 'warning'
        });
      }
    }
  }
  return issues;
}

/** 场景词表：标题 / 首句 / 兜底文本里的场所词归到 12 个 scene id（文档 §2.1）。 */
const SCENE_PLACE_WORDS: [string, string][] = [
  ['社团活动室', 'club'],
  ['活动中心', 'hall'],
  ['大礼堂', 'hall'],
  ['晚会现场', 'hall'],
  ['报告厅', 'classroom'],
  ['宣讲教室', 'classroom'],
  ['答辩室', 'classroom'],
  ['教学楼', 'classroom'],
  ['教室', 'classroom'],
  ['考场', 'classroom'],
  ['打印间', 'library'],
  ['旧书摊', 'library'],
  ['自习室', 'library'],
  ['图书馆', 'library'],
  ['闭馆', 'library'],
  ['实验室', 'lab'],
  ['上机教室', 'lab'],
  ['机房', 'lab'],
  ['出租屋', 'rental'],
  ['校外住处', 'rental'],
  ['老家', 'home'],
  ['家里', 'home'],
  ['南门夜市', 'gate'],
  ['烧烤摊', 'gate'],
  ['快递点', 'gate'],
  ['公告栏', 'gate'],
  ['校门', 'gate'],
  ['南门', 'gate'],
  ['主干道', 'gate'],
  ['写字楼', 'city'],
  ['招聘会', 'city'],
  ['商场', 'city'],
  ['市中心', 'city'],
  ['城市', 'city'],
  ['地铁', 'city'],
  ['微信', 'online'],
  ['短信', 'online'],
  ['电话', 'online'],
  ['网申', 'online'],
  ['群聊', 'online'],
  ['线上', 'online'],
  ['食堂', 'canteen'],
  ['宿舍', 'dorm'],
  ['寝室', 'dorm'],
  ['公寓', 'dorm'],
  ['操场', 'sports'],
  ['跑道', 'sports'],
  ['看台', 'sports'],
  ['办公室', 'office'],
  ['行政楼', 'office']
];

/** SC-07 的强场所词：只认这一组，避免话题性提及误报。 */
const STRONG_SCENE_PLACE_WORDS: [string, string][] = [
  ['食堂', 'canteen'],
  ['宿舍', 'dorm'],
  ['教室', 'classroom'],
  ['机房', 'lab'],
  ['校门', 'gate'],
  ['图书馆', 'library'],
  ['操场', 'sports'],
  ['办公室', 'office'],
  ['活动中心', 'hall']
];

const SCENE_TIME_MARKERS = [
  '早上', '上午', '中午', '下午', '傍晚', '晚上', '夜里', '深夜', '凌晨', '清晨',
  '第二天', '次日', '翌日', '当天', '当晚', '那天', '前一晚', '前一夜',
  '开学', '期末', '周末', '下课', '散场', '考完'
];

const SCENE_TIME_PATTERN = /周[一二三四五六日天]/;

/**
 * 已登记的节点边界异场：同一事件被两个不同场景的节点共用，正文只属于其中一个场，
 * 另一处保留在节点末位（C 位）并由相邻节点的 x_transition 承接。
 */
const SCENE_BOUNDARY_EXCEPTIONS: Record<string, string> = {
  'evt.node.s2_02.encounter': 'S2-12 与 s2_06 共用，正文属教室场，作为节点末位边界异场',
  'evt.node.s4_01.encounter': 'E3-13 与 s4_05 共用，正文属图书馆场，作为节点末位边界异场',
  'evt.node.s4_06.encounter': 'E3-14 与 s4_02 共用，正文属食堂场，作为节点末位边界异场'
};

function sceneWordsIn(text: string, words: [string, string][]): string[] {
  const hits: string[] = [];
  for (const [word, scene] of words) {
    if (text.includes(word) && !hits.includes(scene)) hits.push(scene);
  }
  return hits;
}

/**
 * SC-01…SC-10：场景调度校验。
 * SC-01/02/03/04/05 为 error（边界异场登记为 warning），SC-06/07/08/09/10 为 warning。
 */
export function validateSceneSchedule(
  nodes: NodeDef[],
  events: EventDef[],
  scenes: SceneDef[],
  semesters: SemesterDef[]
): NodeValidationIssue[] {
  const issues: NodeValidationIssue[] = [];
  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const byId = new Map(events.map((event) => [event.id, event]));
  const SLOTS = ['node', 'relation', 'encounter'] as const;

  for (const node of nodes) {
    const sceneId = (node as NodeDef & { sceneId?: unknown }).sceneId;
    // SC-02 类型必须是 string（数组在运行时也是 object，单独判）。
    if (sceneId !== undefined && typeof sceneId !== 'string') {
      issues.push({ path: `nodes.${node.id}.sceneId`, message: 'SC-02 sceneId 必须是单个字符串，不能是数组或其它类型' });
    }
    // SC-01 缺失 / 非法 id。
    if (typeof sceneId !== 'string' || sceneId.trim().length === 0) {
      issues.push({ path: `nodes.${node.id}.sceneId`, message: 'SC-01 缺少 sceneId' });
    } else if (!sceneIds.has(sceneId)) {
      issues.push({ path: `nodes.${node.id}.sceneId`, message: `SC-01 场景 "${sceneId}" 不在 scenes.json` });
    }

    const filled = SLOTS.map((slot) => ({ slot, event: node.events?.[slot] ? byId.get(node.events[slot]!) : undefined })).filter(
      (item): item is { slot: (typeof SLOTS)[number]; event: EventDef } => Boolean(item.event)
    );

    // SC-03 A/B/C 逐个对齐；SC-04 节点内去重后必须只剩一个场。
    const distinct = new Set(filled.map((item) => item.event.scene));
    if (distinct.size > 1) {
      const unresolved = filled.filter((item) => {
        const key = `${node.id}.${item.slot}`;
        return item.event.scene !== node.sceneId && !SCENE_BOUNDARY_EXCEPTIONS[key];
      });
      issues.push({
        path: `nodes.${node.id}.events`,
        message: `SC-04 节点内出现 ${distinct.size} 个场景（${[...distinct].join(', ')}），节点场应为 ${node.sceneId}`,
        severity: unresolved.length > 0 ? 'error' : 'warning'
      });
    }
    for (const item of filled) {
      if (item.event.scene === node.sceneId) continue;
      const key = `${node.id}.${item.slot}`;
      const exception = SCENE_BOUNDARY_EXCEPTIONS[key];
      issues.push({
        path: `nodes.${node.id}.events.${item.slot}`,
        message: exception
          ? `SC-03 ${item.event.id} 场景 ${item.event.scene} 与节点场 ${node.sceneId} 不同：${exception}`
          : `SC-03 ${item.event.id} 场景 ${item.event.scene} 与节点场 ${node.sceneId} 不一致`,
        severity: exception ? 'warning' : 'error'
      });
    }
  }

  // SC-05 换场必须有过渡句：非空、≥12 字、含时间标记与目标场地点标记。
  for (const semester of semesters) {
    const list = nodes
      .filter((node) => node.semester === semester.id)
      .sort((a, b) => (a.nodeOrdinal ?? 0) - (b.nodeOrdinal ?? 0));
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const node = list[i];
      if (node.sceneId === prev.sceneId) continue;
      const text = (node.x_transition ?? '').trim();
      if (!text) {
        issues.push({
          path: `nodes.${node.id}.x_transition`,
          message: `SC-05 ${prev.sceneId} → ${node.sceneId} 换场缺少过渡句`
        });
        continue;
      }
      const problems: string[] = [];
      if ([...text].length < 12) problems.push('长度不足 12 字');
      if (!SCENE_TIME_MARKERS.some((word) => text.includes(word)) && !SCENE_TIME_PATTERN.test(text)) {
        problems.push('缺时间标记');
      }
      const placeOk = SCENE_PLACE_WORDS.some(([word, scene]) => scene === node.sceneId && text.includes(word));
      if (!placeOk) problems.push(`缺地点标记（${node.sceneId}）`);
      if (problems.length > 0) {
        issues.push({
          path: `nodes.${node.id}.x_transition`,
          message: `SC-05 ${prev.sceneId} → ${node.sceneId} 过渡句不合格：${problems.join('、')}`
        });
      }
    }
  }

  // SC-06 标题含场所词但与 scene 冲突。
  for (const event of events) {
    const hits = sceneWordsIn(event.title, SCENE_PLACE_WORDS).filter((scene) => scene !== event.scene);
    if (hits.length > 0) {
      issues.push({
        path: `events.${event.id}.title`,
        message: `SC-06 标题「${event.title}」指向 ${hits.join('/')}，scene 却是 ${event.scene}`,
        severity: 'warning'
      });
    }
  }

  // SC-07 首句含强场所词、与 scene 冲突、且首句无移动动词。
  const MOVEMENT = /[去回]|走进|路过|到/;
  for (const event of events) {
    const first = event.lines?.[0]?.text ?? '';
    if (!first || MOVEMENT.test(first)) continue;
    const hits = sceneWordsIn(first, STRONG_SCENE_PLACE_WORDS).filter((scene) => scene !== event.scene);
    if (hits.length > 0) {
      issues.push({
        path: `events.${event.id}.lines`,
        message: `SC-07 首句场所是 ${hits.join('/')}，scene 却是 ${event.scene}`,
        severity: 'warning'
      });
    }
  }

  // SC-08 节点兜底文本的场所词与 sceneId 冲突。
  for (const node of nodes) {
    const hits = sceneWordsIn(node.fallbackText ?? '', SCENE_PLACE_WORDS).filter((scene) => scene !== node.sceneId);
    if (hits.length > 0) {
      issues.push({
        path: `nodes.${node.id}.fallbackText`,
        message: `SC-08 兜底文本指向 ${hits.join('/')}，sceneId 却是 ${node.sceneId}`,
        severity: 'warning'
      });
    }
  }

  // SC-09 每学期至少 3 个不同场景；home/office/city 在 s2–s8 至少各 1 次（事件层）。
  for (const semester of semesters) {
    const ids = new Set(
      nodes.filter((node) => node.semester === semester.id).map((node) => node.sceneId)
    );
    if (ids.size > 0 && ids.size < 3) {
      issues.push({
        path: `nodes.${semester.id}.sceneId`,
        message: `SC-09 ${semester.id} 只有 ${ids.size} 个不同场景（${[...ids].join(', ')}），少于 3 个`,
        severity: 'warning'
      });
    }
  }
  const laterEvents = events.filter((event) => event.semesterId !== 's1');
  for (const group of [['home', 'rental'], ['office'], ['city']]) {
    if (!laterEvents.some((event) => group.includes(event.scene))) {
      issues.push({
        path: `events.s2-s8.scene`,
        message: `SC-09 s2–s8 缺少 ${group.join('/')} 场事件`,
        severity: 'warning'
      });
    }
  }

  // SC-10 事件模板重复：同一 title 出现 ≥3 次。
  const titleCount = new Map<string, number>();
  for (const event of events) titleCount.set(event.title, (titleCount.get(event.title) ?? 0) + 1);
  for (const [title, count] of titleCount) {
    if (count >= 3) {
      issues.push({
        path: `events.title.${title}`,
        message: `SC-10 标题「${title}」重复 ${count} 次`,
        severity: 'warning'
      });
    }
  }

  return issues;
}

/** 待改造清单：pending 节点与未补齐条款字段的事件。 */
export function pendingNodeIds(nodes: NodeDef[]): string[] {
  return nodes.filter((node) => node.status !== 'active').map((node) => node.id);
}

export function unpatchedEventCount(events: EventDef[]): number {
  return events.filter(
    (event) => !event.slot || !event.threadId || !event.choices.some((choice) => Boolean(choice.archetype))
  ).length;
}

function run(): void {
  // 直接复用运行时的数据装配，避免脚本与游戏各维护一份 JSON 清单。
  const result = validateGameData({
    plans: gameData.plans,
    events: gameData.events,
    fillerEvent: gameData.fillerEvent,
    courses: gameData.courses,
    characters: gameData.characters,
    scenes: gameData.scenes,
    semesters: gameData.semesters,
    windows: gameData.windows,
    ledgers: gameData.ledgers,
    endings: gameData.endings,
    holidays: gameData.holidays,
    checkpoints: gameData.checkpoints,
    experiences: gameData.experiences,
    relations: gameData.relations,
    items: gameData.items,
    annualNodes: gameData.annualNodes,
    config: gameData.config
  });

  const nodeIssues = validateNodeData(gameData.nodes, gameData.semesters, gameData.events, gameData.endings);
  const budgetIssues = validateBudget(gameData.semesters, gameData.nodes);
  const shapeIssues = validateSlotShape(gameData.nodes, gameData.events, gameData.semesters);
  const termIssues = validateTerms(gameData.events);
  const threadIssues = validateThreads(gameData.nodes, gameData.events);
  const dominanceIssues = validateDominance(gameData.events);
  const nameWarnings = validateDocNodeNames(gameData.nodes);
  const sceneIssues = validateSceneSchedule(gameData.nodes, gameData.events, gameData.scenes, gameData.semesters);
  const errors = [
    ...result.issues.map((issue) => ({ path: issue.path, message: issue.message, severity: 'error' as const })),
    ...nodeIssues,
    ...budgetIssues,
    ...shapeIssues,
    ...termIssues,
    ...sceneIssues.filter((issue) => issue.severity !== 'warning')
  ];
  const warnings = [
    ...nameWarnings,
    ...threadIssues,
    ...dominanceIssues,
    ...sceneIssues.filter((issue) => issue.severity === 'warning')
  ];
  const pending = pendingNodeIds(gameData.nodes);
  const unpatched = unpatchedEventCount(gameData.events);

  if (!result.ok || errors.length > 0) {
    console.error(`数据校验失败，共 ${errors.length} 个问题：`);
    for (const issue of errors.slice(0, 40)) console.error(`  - ${issue.path}: ${issue.message}`);
    if (errors.length > 40) console.error(`  …… 其余 ${errors.length - 40} 条省略`);
    process.exit(1);
  }

  if (warnings.length > 0) {
    console.warn(`校验警告 ${warnings.length} 条（不阻断构建）：`);
    for (const issue of warnings.slice(0, 20)) console.warn(`  - ${issue.path}: ${issue.message}`);
    if (warnings.length > 20) console.warn(`  …… 其余 ${warnings.length - 20} 条省略`);
  }
  console.log(`待改造清单：${pending.length} 张 pending 节点卡，${unpatched} 个事件未补齐结构字段。`);
  const todo = JSON.parse(
    fs.readFileSync(new URL('../src/data/content-todo.json', import.meta.url), 'utf8')
  ) as { count?: number };
  console.log(`待写正文清单：${todo.count ?? 0} 条（见 src/data/content-todo.json，不计入 warning）。`);
  console.log(
    `预算：nodes=${gameData.nodes.length}，eventSlots=${gameData.semesters.reduce(
      (sum, semester) => sum + (semester.nodePlan ? semester.nodePlan.count * semester.nodePlan.eventSlotsPerNode : 0),
      0
    )}，planSlots=${gameData.semesters.reduce(
      (sum, semester) => sum + (semester.nodePlan ? semester.nodePlan.planNodes * semester.nodePlan.planSlotsPerNode : 0),
      0
    )}，planNodes=${gameData.semesters.reduce(
      (sum, semester) => sum + (semester.nodePlan ? semester.nodePlan.planNodes : 0),
      0
    )}。`
  );
  console.log(
    `数据校验通过：${gameData.events.length} 个事件，${gameData.plans.length} 个周计划，${gameData.courses.length} 门课程，` +
      `${gameData.characters.length} 个角色，${gameData.scenes.length} 个场景，${gameData.semesters.length} 个学期，` +
      `${gameData.windows.length} 个窗口，${gameData.ledgers.length} 条账本，${gameData.endings.length} 个结局，` +
      `${gameData.items.length} 件道具，${gameData.nodes.length} 张节点卡。`
  );
}

const entry = process.argv[1] ?? '';
if (/validate-data\.(ts|js|cjs|mjs)$/.test(entry)) run();

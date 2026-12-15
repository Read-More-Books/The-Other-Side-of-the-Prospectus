#!/usr/bin/env node
// 邀约制校验器 · 文档/51_时间选择_邀约制_规格_v1.md §7
// 用法：node tools/validate-invitations.mjs [--semester s1]
// 退出码 1 = 有不变量被违反，CI 必须拦。

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, '源码', 'src', 'data');

const GROUP_BY_KIND = {
  relation: ['人际'],
  study: ['学业'],
  live: ['生计'],
  quiet: ['自我', '生存'],
};

// 断言 4：规格 §4 的七轴是唯一权威，数据不许自造轴。
const AXES = new Set(['time', 'memory', 'money', 'body', 'clue', 'rest', 'solitude']);

// 断言 0：占位符 fail-fast。项目吃过「占位静默进构建」的亏。
const PLACEHOLDER = /^(P?\d*X|TBD|TODO|PLACEHOLDER|\.\.\.)$/i;

const fail = [];
const bad = (msg) => fail.push(msg);

const read = (rel) => JSON.parse(readFileSync(join(DATA, rel), 'utf8'));

function loadNodes() {
  const dir = join(DATA, 'nodes');
  const map = new Map();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const n = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    map.set(n.id, { planSlots: n.planSlots ?? 2, ordinal: n.nodeOrdinal ?? 0 });
  }
  return map;
}

const plans = new Map(read('plans.json').map((p) => [p.id, p]));
const nodes = loadNodes();

const semester = process.argv.includes('--semester')
  ? process.argv[process.argv.indexOf('--semester') + 1]
  : 's1';

const invites = read(join('invitations', `${semester}.json`));

// ---- 断言 0：占位符 ----
for (const inv of invites) {
  if (PLACEHOLDER.test(inv.acceptPlanId ?? '')) {
    bad(`[0] ${inv.id} acceptPlanId 是占位符「${inv.acceptPlanId}」——落地前必须换成真实计划 id`);
  }
}

// ---- 断言 4：axes 不同且在七轴内，weekday / pull 不越界（先做，后面的组合判定要用） ----
for (const inv of invites) {
  const [a, b] = inv.axes ?? [];
  if (!a || !b) bad(`[4] ${inv.id} axes 缺一项`);
  else if (a === b) bad(`[4] ${inv.id} 两条方向词同轴「${a}」`);
  for (const ax of [a, b]) if (ax && !AXES.has(ax)) bad(`[4] ${inv.id} 轴「${ax}」不在七轴之内`);
  if (![1, 2, 3].includes(inv.weekday)) bad(`[4] ${inv.id} weekday=${inv.weekday} 越界（只能是 1–3）`);
  if (![1, 2, 3, 4, 5].includes(inv.pull)) bad(`[4] ${inv.id} pull=${inv.pull} 越界（只能是 1–5）`);
}

// ---- 断言 6：acceptPlanId 存在且 group 相容 ----
for (const inv of invites) {
  if (PLACEHOLDER.test(inv.acceptPlanId ?? '')) continue; // 断言 0 已报，避免重复噪音
  const plan = plans.get(inv.acceptPlanId);
  if (!plan) {
    bad(`[6] ${inv.id} acceptPlanId「${inv.acceptPlanId}」在 plans.json 里不存在`);
    continue;
  }
  const allow = GROUP_BY_KIND[inv.kind] ?? [];
  if (!allow.includes(plan.group)) {
    bad(`[6] ${inv.id} kind=${inv.kind} 与计划 ${plan.id} 的分组「${plan.group}」不相容`);
  }
}

// ---- 按节点分组 ----
const byNode = new Map();
for (const inv of invites) {
  if (!byNode.has(inv.nodeId)) byNode.set(inv.nodeId, []);
  byNode.get(inv.nodeId).push(inv);
}

// 合法组合：取 k 件，required 必含，同一时段（weekday 即 S1/S2/S3 槽位键）最多一件
function countLegalCombos(list, k) {
  const required = list.filter((i) => i.required === true);
  const optional = list.filter((i) => i.required !== true);
  if (required.length > k) return 0;
  let count = 0;
  const need = k - required.length;
  const pick = (start, chosen) => {
    if (chosen.length === need) {
      const combo = [...required, ...chosen];
      const days = combo.map((i) => i.weekday);
      if (new Set(days).size === days.length) count += 1;
      return;
    }
    for (let i = start; i < optional.length; i += 1) pick(i + 1, [...chosen, optional[i]]);
  };
  if (need === 0) {
    const days = required.map((i) => i.weekday);
    return new Set(days).size === days.length ? 1 : 0;
  }
  pick(0, []);
  return count;
}

const nodeIds = [...byNode.keys()].sort(
  (a, b) => (nodes.get(a)?.ordinal ?? 0) - (nodes.get(b)?.ordinal ?? 0),
);

for (const nodeId of nodeIds) {
  const list = byNode.get(nodeId);
  const meta = nodes.get(nodeId);
  if (!meta) {
    bad(`[1] ${nodeId} 不在 nodes/ 里，取不到 planSlots`);
    continue;
  }
  const k = meta.planSlots;
  const n = list.length;
  const tag = `${nodeId} n=${n} k=${k}`;

  // 断言 1：邀约数 ≥ 槽位 + 1
  if (n < k + 1) bad(`[1] ${tag} 邀约数不足（需 ≥ ${k + 1}）`);

  // 断言 2：合法组合 ≥ 2
  const combos = countLegalCombos(list, k);
  if (combos < 2) bad(`[2] ${tag} combos=${combos} 唯一解：加一件或拆时段`);

  // 断言 3：至少一组同时段冲突，且 pull 差 ≤ 1
  const byDay = new Map();
  for (const inv of list) {
    if (!byDay.has(inv.weekday)) byDay.set(inv.weekday, []);
    byDay.get(inv.weekday).push(inv);
  }
  const conflicts = [...byDay.values()].filter((g) => g.length >= 2);
  if (conflicts.length === 0) bad(`[3] ${tag} 没有同时段冲突，取舍无从产生`);
  for (const g of conflicts) {
    for (let i = 0; i < g.length; i += 1) {
      for (let j = i + 1; j < g.length; j += 1) {
        if (Math.abs((g[i].pull ?? 0) - (g[j].pull ?? 0)) > 1) {
          bad(`[3] ${tag} 撞车双方 pull 差 > 1（${g[i].id} ${g[i].pull} vs ${g[j].id} ${g[j].pull}）`);
        }
      }
    }
  }

  // 断言 7：quiet 卡恰好 1 张，optional=false，decline.memory=0
  const qt = list.filter((i) => i.kind === 'quiet');
  if (qt.length !== 1) bad(`[7] ${tag} quiet 卡应有且仅有 1 张，实际 ${qt.length}`);
  for (const q of qt) {
    if (q.optional !== false) bad(`[7] ${tag} quiet 卡必须 optional=false`);
    if ((q.decline?.memory ?? 1) !== 0) bad(`[7] ${tag} quiet 卡 decline.memory 必须为 0`);
  }

  console.log(
    `${nodeId}  n=${n} k=${k} combos=${combos} | conflict ${conflicts.length} | quiet ${qt.length}`,
  );
}

// ---- 断言 5：同一人同学期不得连续两节点同轴 ----
const byPerson = new Map();
for (const inv of invites) {
  if (!inv.person) continue;
  if (!byPerson.has(inv.person)) byPerson.set(inv.person, []);
  byPerson.get(inv.person).push(inv);
}
for (const [person, list] of byPerson) {
  const sorted = list.sort(
    (a, b) => (nodes.get(a.nodeId)?.ordinal ?? 0) - (nodes.get(b.nodeId)?.ordinal ?? 0),
  );
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = (sorted[i - 1].axes ?? []).slice().sort().join('|');
    const cur = (sorted[i].axes ?? []).slice().sort().join('|');
    if (prev === cur) {
      bad(`[5] ${person} 在 ${sorted[i - 1].nodeId} 与 ${sorted[i].nodeId} 用了同一组轴「${cur}」`);
    }
  }
}

if (fail.length) {
  console.error('\nFAIL');
  for (const m of fail) console.error(' - ' + m);
  process.exit(1);
}
console.log(`\nOK  ${invites.length} 张邀约 / ${nodeIds.length} 个节点 / 八条断言全过（semester=${semester}）`);

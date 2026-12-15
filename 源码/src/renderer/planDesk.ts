import type { Effects, GameData, GameState, PlanDef, WindowDef } from '../shared/gameTypes';
import { evalCondition } from '../core/conditions';
import {
  annualNodeDone,
  currentStoryBrief,
  planCapacity,
  planCostEffects,
  planLocationLabel,
  planStoryLock,
  semesterAnnualNodes,
  windowAvailable,
  windowInfo,
  windowStatus
} from '../core/engine';
import { esc, playerText, toast } from './ui';
import sceneBgUrl from './assets/scene2d/scene_autumn_bg.png';
import sceneMidUrl from './assets/scene2d/scene_autumn_mid.png';
import sceneFgUrl from './assets/scene2d/scene_autumn_fg.png';
import sceneLayout from './assets/scene2d/scene_autumn_layout.json';
import badgeMarkUrl from './assets/brand/badge_simple_reverse_64.png';
import { mountPlanParallax, type PlanParallaxHandle } from './planParallax';

/* ============================================================
   桌面周计划：物件 → 计划面板 → 主 / 副 / 窗口三槽
   所有数值都直接读写主游戏的 GameState，不维护第二套排期。
   底图是三层图片（背景 / 中景 / 前景），鼠标驱动分层错速位移；
   热区坐标读自 scene_autumn_layout.json，换成正式美术资产时只换文件。
   ============================================================ */

export type DeskModuleId = 'books' | 'headphones' | 'notebook' | 'coins' | 'notes' | 'lamp';

export interface PlanDeskView {
  openModule: DeskModuleId | null;
}

export interface PlanDeskHandlers {
  onAssignPlan(planId: string, slot: 0 | 1): void;
}

export interface PlanDeskHandle {
  destroy(): void;
}

const WORLD_W = 1280;
const WORLD_H = 720;

type SceneLayer = 'bg' | 'mid' | 'fg';

interface ArtBBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ArtItem {
  layer: SceneLayer;
  bbox: ArtBBox;
  hotspot: { x: number; y: number };
}

interface ArtLayout {
  size: { w: number; h: number };
  items: Record<string, ArtItem>;
}

interface SceneLayoutObject {
  id: DeskModuleId;
  layer: SceneLayer;
  x: number;
  y: number;
  w: number;
  h: number;
}

const LAYOUT = sceneLayout as ArtLayout;
const ART_W = LAYOUT.size.w;
const ART_H = LAYOUT.size.h;
/** 1344×768 左对齐裁到 1280×720：左侧留 4px 视差余量，多出的 60px 从右侧桌面裁掉；上下各 24px。 */
const CROP_X = 4;
const CROP_Y = (ART_H - WORLD_H) / 2;

const LAYER_IMAGES: Record<SceneLayer, string> = {
  bg: sceneBgUrl,
  mid: sceneMidUrl,
  fg: sceneFgUrl
};

/** DOM 顺序决定 Tab 顺序：手账 → 书堆 → 耳机 → 零钱罐 → 台灯 → 便签。 */
const DOM_ORDER: DeskModuleId[] = ['notebook', 'books', 'headphones', 'coins', 'lamp', 'notes'];

const OBJECT_LAYOUTS: SceneLayoutObject[] = DOM_ORDER.map((id) => {
  const item = LAYOUT.items[id];
  return {
    id,
    layer: item.layer,
    x: (item.bbox.x / 100) * ART_W - CROP_X,
    y: (item.bbox.y / 100) * ART_H - CROP_Y,
    w: (item.bbox.w / 100) * ART_W,
    h: (item.bbox.h / 100) * ART_H
  };
});

const OBJECT_LAYOUT = new Map<DeskModuleId, SceneLayoutObject>(OBJECT_LAYOUTS.map((item) => [item.id, item]));

const MODULE_ORDER: Array<{ id: DeskModuleId; group: string; object: string; label: string }> = [
  { id: 'books', group: '学业', object: '书堆', label: '学业' },
  { id: 'notebook', group: '自我', object: '手账', label: '自我' },
  { id: 'coins', group: '生计', object: '零钱罐', label: '生计' },
  { id: 'lamp', group: '生存', object: '台灯', label: '生存' },
  { id: 'headphones', group: '人际', object: '耳机', label: '人际' },
  { id: 'notes', group: '窗口', object: '便签', label: '窗口' }
];

const MODULE_BY_ID = new Map(MODULE_ORDER.map((item) => [item.id, item]));

const STAT_LABEL: Record<string, string> = {
  study: '学业',
  english: '英语',
  energy: '精力',
  pressure: '压力',
  focus: '专注',
  money: '金钱',
  fame: '名声',
  selfTrust: '自信',
  boundary: '边界',
  sleep: '睡眠债'
};

const REL_NAME: Record<string, string> = {
  chen: '艾小同',
  zhao: '张火善',
  lin: '万不可',
  su: '张惠',
  zhou: '陈舒涵',
  family: '家人'
};

function signed(value: number, money = false): string {
  if (money) return `${value > 0 ? '+' : '-'}¥${Math.abs(Math.round(value)).toLocaleString('zh-CN')}`;
  return `${value > 0 ? '+' : ''}${Math.round(value * 10) / 10}`;
}

function relName(data: GameData, id: string): string {
  return REL_NAME[id] ?? data.characters.find((character) => character.id === id)?.name ?? id;
}

function effectChips(effects: Effects, data: GameData): string {
  const out: string[] = [];
  for (const key of ['study', 'english', 'energy', 'pressure', 'focus', 'money', 'fame', 'selfTrust', 'boundary']) {
    const value = effects[key as keyof Effects];
    if (typeof value !== 'number' || value === 0) continue;
    const good = key === 'pressure' ? value < 0 : value > 0;
    out.push(`<em>${STAT_LABEL[key] ?? key} <b class="${good ? 'good' : 'bad'}">${signed(value, key === 'money')}</b></em>`);
  }
  for (const [id, value] of Object.entries(effects.rel ?? {})) {
    if (!value) continue;
    out.push(`<em>${esc(relName(data, id))} <b class="${value > 0 ? 'good' : 'bad'}">${signed(value)}</b></em>`);
  }
  return out.slice(0, 6).join('');
}

function effectSummary(effects: Effects): string {
  const parts: string[] = [];
  for (const key of ['study', 'english', 'energy', 'pressure', 'focus', 'money']) {
    const value = effects[key as keyof Effects];
    if (typeof value !== 'number' || value === 0) continue;
    parts.push(`${STAT_LABEL[key] ?? key}${signed(value, key === 'money')}`);
    if (parts.length >= 3) break;
  }
  return parts.join(' · ') || '无直接数值变化';
}

function plansForModule(data: GameData, id: DeskModuleId): PlanDef[] {
  const module = MODULE_BY_ID.get(id);
  if (!module || id === 'notes') return [];
  return data.plans.filter((plan) => plan.group === module.group);
}

function activeWindows(state: GameState, data: GameData): WindowDef[] {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  return data.windows.filter(
    (window) =>
      window.semesterId === semester.id &&
      state.week >= window.startWeek &&
      state.week <= window.endWeek &&
      windowStatus(state, window) === 'open' &&
      (window.visibleWhenLocked === true || evalCondition(state, window.requires))
  );
}

function planLocked(state: GameState, data: GameData, plan: PlanDef): boolean {
  if (!evalCondition(state, plan.requires)) return true;
  if (planStoryLock(state, data, plan.id)) return true;
  return plan.repeatable === false && (state.planCounts[plan.id] ?? 0) > 0;
}

function moduleLabel(state: GameState, data: GameData, id: DeskModuleId): string {
  const module = MODULE_BY_ID.get(id);
  if (!module) return '';
  const count = id === 'notes' ? activeWindows(state, data).length : plansForModule(data, id).length;
  return `<span class="olabel"><i class="olabel-dot" aria-hidden="true"></i><b>${module.label}</b><span>${module.object} · ${String(
    count
  ).padStart(2, '0')}</span></span>`;
}

function objMarkup(state: GameState, data: GameData, layout: SceneLayoutObject): string {
  const module = MODULE_BY_ID.get(layout.id)!;
  const x = layout.x;
  const y = layout.y;
  const w = layout.w;
  const h = layout.h;
  const style = [
    `--x:${x.toFixed(1)}px`,
    `--y:${y.toFixed(1)}px`,
    `--w:${w.toFixed(1)}px`,
    `--h:${h.toFixed(1)}px`,
    `--focus-img:url('${LAYER_IMAGES[layout.layer]}')`
  ].join(';');
  return `<button class="obj" type="button" data-module="${layout.id}" data-layer="${layout.layer}" style="${style}" aria-label="${
    module.object
  }，${module.label}，${plansForModule(data, layout.id).length} 个计划">
    <span class="obj-focus" aria-hidden="true"></span>
    ${moduleLabel(state, data, layout.id)}
  </button>`;
}

function sceneHTML(state: GameState, data: GameData): string {
  return `<div class="world">
    <div class="parallax-stage" data-parallax-stage style="--art-w:${ART_W}px;--art-h:${ART_H}px;--crop-x:${CROP_X}px;--crop-y:${CROP_Y}px">
      <img class="p-layer p-bg" src="${sceneBgUrl}" alt="" draggable="false">
      <img class="p-layer p-mid" src="${sceneMidUrl}" alt="" draggable="false">
      <img class="p-layer p-fg" src="${sceneFgUrl}" alt="" draggable="false">
      <div class="hotspots">${OBJECT_LAYOUTS.map((layout) => objMarkup(state, data, layout)).join('')}</div>
    </div>
  </div>
  <div class="scene-warm" aria-hidden="true"></div>
  <div class="scene-vignette" aria-hidden="true"></div>
  <div class="scene-grain" aria-hidden="true"></div>`;
}

function planRowHTML(state: GameState, data: GameData, plan: PlanDef, index: number): string {
  const selectedIndex = state.selected.indexOf(plan.id);
  const badge =
    selectedIndex === 0
      ? '<span class="ptag">主</span>'
      : selectedIndex === 1
        ? '<span class="ptag alt">副</span>'
        : '';
  const locked = planLocked(state, data, plan);
  const lockReason = planStoryLock(state, data, plan.id) ?? (locked ? '前置条件未满足' : '');
  const costText = effectChips(planCostEffects(plan.effects), data);
  return `<button class="plan-row${selectedIndex >= 0 ? ' assigned' : ''}${locked ? ' locked' : ''}" type="button"
    data-action="toggle-plan" data-id="${esc(plan.id)}" data-plan-row="1" aria-pressed="${selectedIndex >= 0}"${
      locked ? ' aria-disabled="true"' : ''
    }>
    <span class="pno">${String(index + 1).padStart(2, '0')}</span>
    <span class="pbody">
      <span class="ptop"><span class="pname">${esc(playerText(plan.name))}</span>${badge}</span>
      <span class="pdesc">${esc(playerText(plan.desc))}</span>
      <span class="peff"><em class="opp">机会 · ${esc(plan.group)}</em>${costText}</span>
      ${locked ? `<span class="plock">${esc(lockReason || '本周不可用')}</span>` : ''}
    </span>
  </button>`;
}

function windowRowsHTML(state: GameState, data: GameData, list: WindowDef[]): string {
  if (!list.length) {
    return '<div class="pd-empty">本周没有可参与的窗口，系统会自动补位。选满两个计划即可推进。</div>';
  }
  return list
    .map((window) => {
      const info = windowInfo(state, window);
      const available = windowAvailable(state, data, window);
      const selected = state.weekAction?.type === 'window' && state.weekAction.id === window.id;
      const asking = state.weekAction?.type === 'info' && state.weekAction.id === window.id;
      const title = info >= 1 ? playerText(window.title) : '？？？';
      const desc = playerText(window.infoText[String(info)] ?? window.description);
      return `<div class="win-item${selected ? ' sel' : ''}${asking ? ' ask' : ''}">
        <div class="wi-top"><b>${esc(title)}</b><span>情报等级 ${info}</span></div>
        <div class="wi-desc">${esc(desc)}</div>
        <div class="wi-actions">
          ${
            info < 3
              ? `<button class="wi-btn${asking ? ' on' : ''}" type="button" data-action="ask-info" data-id="${esc(
                  window.id
                )}">${asking ? '已占用窗口位打听' : '打听（占窗口位）'}</button>`
              : ''
          }
          ${
            available
              ? `<button class="wi-btn${selected ? ' on' : ''}" type="button" data-action="select-window" data-id="${esc(
                  window.id
                )}">${selected ? '已安排' : '安排到窗口位'}</button>`
              : `<span class="wi-lock">${info < 1 ? '需情报等级 1' : '条件未满足'}</span>`
          }
        </div>
        <span class="wi-eff">${effectChips(window.effects, data)}</span>
      </div>`;
    })
    .join('');
}

function panelHTML(state: GameState, data: GameData, moduleId: DeskModuleId): string {
  const module = MODULE_BY_ID.get(moduleId)!;
  if (moduleId === 'notes') {
    const list = activeWindows(state, data);
    const nodes = semesterAnnualNodes(state, data);
    const nodeRows = nodes.length
      ? `<div class="annual-list">${nodes
          .map((node) => {
            const done = annualNodeDone(state, data, node);
            const current = node.week === state.week && !done;
            return `<div class="annual-row ${done ? 'done' : ''} ${current ? 'current' : ''}">
              <span class="ar-week">第 ${node.week} 周</span>
              <span class="ar-title">${esc(playerText(node.title))}</span>
              <span class="ar-state">${done ? '已结束' : current ? '本周' : '未开始'}</span>
            </div>`;
          })
          .join('')}</div>`
      : '';
    return `<div class="panel-head">
      <div>
        <span class="panel-kicker">${module.object} / ${module.label}</span>
        <h2>窗口 · ${list.length ? `${list.length} 个窗口` : '系统补位'}</h2>
      </div>
      <button class="panel-close" type="button" data-pd-close="1">Esc</button>
    </div>
    ${nodeRows}
    <div class="plan-list win-list">${windowRowsHTML(state, data, list)}</div>
    <div class="panel-foot">窗口位只有一个。打听会占用窗口位并把情报提升 1 级；安排后会在本周结算里生效。</div>`;
  }
  const plans = plansForModule(data, moduleId);
  return `<div class="panel-head">
    <div>
      <span class="panel-kicker">${module.object} / ${module.label}</span>
      <h2>${String(plans.length).padStart(2, '0')} 个计划</h2>
    </div>
    <button class="panel-close" type="button" data-pd-close="1">Esc</button>
  </div>
  <div class="plan-list">${plans.map((plan, index) => planRowHTML(state, data, plan, index)).join('')}</div>
  <div class="panel-foot">点击一行放入主 / 副槽；按 1 / 2 指定主副。Backspace 从槽位移出。</div>`;
}

function planSlotHTML(state: GameState, data: GameData, slot: 'main' | 'sub'): string {
  const index = slot === 'main' ? 0 : 1;
  const role = slot === 'main' ? '01 / 主计划' : '02 / 副计划';
  const shortcut = slot === 'main' ? '1' : '2';
  const capacity = planCapacity(state);
  const brief = currentStoryBrief(state, data);
  if (brief && capacity < 2 && (capacity === 0 || slot === 'sub')) {
    const mainStory = slot === 'main';
    return `<div class="slot story-occupied" data-pd-story-slot="${slot}" aria-label="剧情占用了${role}">
      <span class="sk">${mainStory ? '剧' : shortcut}</span>
      <div class="srole">${mainStory ? '剧情主行动' : '02 / 剧情位'}</div>
      <div class="sname">${esc(brief.title)}</div>
      <div class="seff">${mainStory ? esc(brief.reason || '这周被剧情占满，不能自由排计划') : '本周剧情占用第二个行动位'}</div>
    </div>`;
  }
  const id = state.selected[index];
  const plan = id ? data.plans.find((p) => p.id === id) : null;
  if (!plan) {
    return `<button class="slot empty" type="button" data-slot="${slot}" data-pd-empty-slot="${slot}" aria-label="${role}，空">
      <span class="sk">${shortcut}</span>
      <div class="srole">${role}</div>
      <div class="sname">${slot === 'main' ? '从物件里选一个计划' : '再选一个计划'}</div>
      <div class="seff">${slot === 'main' ? '点击物件展开计划' : '主计划未满时先填主槽'}</div>
    </button>`;
  }
  const badge = slot === 'main' ? '主' : '副';
  const venue = planLocationLabel(state, index);
  return `<button class="slot" type="button" data-action="toggle-plan" data-id="${esc(plan.id)}" data-slot="${slot}" aria-label="${role}，${
    esc(plan.name)
  }，点击移出" title="点击移出">
    <span class="sk">${shortcut}</span>
    <div class="srole">${role} · ${badge}</div>
    <div class="sname">${esc(playerText(plan.name))}</div>
    ${venue ? `<div class="svenue">${esc(venue)}</div>` : ''}
    <div class="seff">${effectSummary(plan.effects)}</div>
    <span class="sx">×</span>
  </button>`;
}

function windowSlotHTML(state: GameState, data: GameData): string {
  const action = state.weekAction;
  if (!action) {
    return `<button class="slot system" type="button" data-slot="window" data-pd-open-window="1" aria-label="03 / 窗口位，系统补位，点击选择窗口">
      <span class="sk">3</span>
      <div class="srole">03 / 窗口位</div>
      <div class="sname">系统补位</div>
      <div class="seff">未占用窗口位 · 点台历安排</div>
    </button>`;
  }
  const window = data.windows.find((w) => w.id === action.id);
  const title = window ? playerText(window.title) : action.id;
  const role = action.type === 'window' ? '窗口' : '打听';
  return `<button class="slot" type="button" data-action="${action.type === 'window' ? 'select-window' : 'ask-info'}" data-id="${esc(
    action.id
  )}" data-slot="window" aria-label="03 / 窗口位，${role}，${esc(title)}，点击移出" title="点击移出">
    <span class="sk">3</span>
    <div class="srole">03 / 窗口位 · ${role}</div>
    <div class="sname">${esc(title)}</div>
    <div class="seff">${window ? effectSummary(window.effects) : '占用窗口位'}</div>
    <span class="sx">×</span>
  </button>`;
}

function totalsText(state: GameState, data: GameData): string {
  // 计划只展示本周成本；正向收益在周末按事件证据分档结算。
  const effects: Effects[] = state.selected
    .map((id) => {
      const plan = data.plans.find((p) => p.id === id);
      return plan ? planCostEffects(plan.effects) : undefined;
    })
    .filter((value): value is Effects => Boolean(value));
  if (state.weekAction?.type === 'window') {
    const window = data.windows.find((w) => w.id === state.weekAction?.id);
    if (window) effects.push(window.effects);
  }
  if (!effects.length) return '本周合计 · 未安排';
  const total: Record<string, number> = { energy: 0, pressure: 0, focus: 0, study: 0, english: 0, money: 0 };
  for (const effect of effects) {
    for (const key of Object.keys(total)) {
      const value = effect[key as keyof Effects];
      if (typeof value === 'number') total[key] += value;
    }
  }
  const tags = [...new Set(state.selected.map((id) => data.plans.find((p) => p.id === id)?.group))].filter(
    (tag): tag is string => Boolean(tag)
  );
  const parts = [
    `精力 ${signed(total.energy)}`,
    `压力 ${signed(total.pressure)}`,
    `专注 ${signed(total.focus)}`
  ];
  if (total.study !== 0) parts.push(`学业 ${signed(total.study)}`);
  if (total.english !== 0) parts.push(`英语 ${signed(total.english)}`);
  if (total.money !== 0) parts.push(`金钱 ${signed(total.money, true)}`);
  return `${tags.length ? `机会 ${tags.join('/')} · ` : ''}本周成本 · ${parts.join(' · ')}`;
}

function hudHTML(state: GameState, data: GameData): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const stat = (label: string, value: number, warn: boolean): string =>
    `<span class="pd-stat${warn ? ' warn' : ''}"><i>${label}</i><b>${Math.round(value)}</b></span>`;
  return `<header class="pd-top">
    <div class="pd-brand"><span class="pd-mark"><img src="${badgeMarkUrl}" alt="" aria-hidden="true" draggable="false" /></span><b>FLIPSIDE</b><em>/ 周计划</em></div>
    <div class="pd-week"><b>${esc(semester.shortName)}</b><span>第 ${state.week} 周</span><em>/ ${semester.weeks}</em></div>
    <div class="pd-stats">
      ${stat('精力', state.stats.energy, state.stats.energy < 30)}
      ${stat('压力', state.stats.pressure, state.stats.pressure >= 75)}
      ${stat('专注', state.stats.focus, state.stats.focus < 15)}
      ${stat('名声', state.stats.fame, state.stats.fame <= -10)}
      <span class="pd-money"><i>生活费</i><b>¥${Math.round(state.stats.money).toLocaleString('zh-CN')}</b></span>
    </div>
    <div class="pd-actions">
      <button type="button" data-action="open-saves" title="存档 (Ctrl+S)">存档</button>
      <button type="button" data-action="open-items" title="道具">道具</button>
      <button type="button" data-action="open-checklist" title="学期清单">清单</button>
      <button type="button" data-action="open-campus">校园</button>
      <button type="button" data-action="open-relations">关系</button>
      <button type="button" data-action="open-ledger">账本</button>
      <button type="button" data-action="open-settings">设置</button>
    </div>
  </header>`;
}

function trayHTML(state: GameState, data: GameData): string {
  const capacity = planCapacity(state);
  const ready = state.selected.length >= capacity;
  const buttonText = capacity === 0 ? '进入本周剧情 →' : '推进本周 →';
  return `<footer class="dtray">
    <div class="tray-slots">
      ${planSlotHTML(state, data, 'main')}
      ${planSlotHTML(state, data, 'sub')}
      ${windowSlotHTML(state, data)}
    </div>
    <div class="tray-right">
      <div class="tray-sum">${totalsText(state, data)}</div>
      <button class="complete-btn" type="button" data-action="start-week" ${ready ? '' : 'disabled'}>${buttonText}</button>
    </div>
  </footer>`;
}

function storyHTML(state: GameState, data: GameData): string {
  const brief = currentStoryBrief(state, data);
  if (!brief) return '';
  return `<aside class="pd-story" aria-label="本周剧情">
    <span class="pds-kicker">本周剧情</span>
    <b class="pds-title">${esc(brief.title)}</b>
    ${brief.teaser ? `<p class="pds-teaser">${esc(brief.teaser)}</p>` : ''}
    <div class="pds-directive">
      <em>${esc(brief.label)}</em>
      <span>${brief.group ? `${esc(brief.group)}类计划 +${Math.round(brief.bonus * 100)}%` : '剧情主导'}</span>
    </div>
    <div class="pds-capacity">${
      brief.planCapacity === 0
        ? '本周不开放自由计划'
        : brief.planCapacity === 1
          ? '剧情占用一个行动位，只剩一个计划位'
          : '本周可自由安排两个计划'
    }</div>
    ${
      brief.lockedGroups.length
        ? `<div class="pds-lock">${brief.lockedGroups.map((g) => `${esc(g)}计划被封锁`).join(' · ')}${
            brief.reason ? `：${esc(brief.reason)}` : ''
          }</div>`
        : ''
    }
  </aside>`;
}

export function planDeskHTML(state: GameState, data: GameData, view: PlanDeskView): string {
  const module = view.openModule ? MODULE_BY_ID.get(view.openModule) : null;
  const panelRight = view.openModule === 'books' || view.openModule === 'notebook' || view.openModule === 'headphones';
  return `<div class="plan-desk">
    ${sceneHTML(state, data)}
    <div class="dgrade" aria-hidden="true"></div>
    ${hudHTML(state, data)}
    ${storyHTML(state, data)}
    <aside class="panel${panelRight ? ' right' : ''}" data-pd-panel ${module ? '' : 'hidden'}>${
      module && view.openModule ? panelHTML(state, data, view.openModule) : ''
    }</aside>
    <div class="dhint">移动鼠标分层视差 · 悬停物件提亮 · 点击展开计划 · Tab / Enter · 1·2·3 入槽 · Backspace 移出 · Esc 返回</div>
    ${trayHTML(state, data)}
  </div>`;
}

/* ============================================================
   挂载：鼠标视差、悬停推近、展开面板、键盘
   ============================================================ */

export function mountPlanDesk(
  host: HTMLElement,
  state: GameState,
  data: GameData,
  view: PlanDeskView,
  handlers: PlanDeskHandlers
): PlanDeskHandle {
  const world = host.querySelector<HTMLElement>('.world');
  const panel = host.querySelector<HTMLElement>('[data-pd-panel]');
  const objectEls = new Map<DeskModuleId, HTMLElement>();
  host.querySelectorAll<HTMLElement>('[data-module]').forEach((el) => {
    objectEls.set(el.dataset.module as DeskModuleId, el);
  });
  let open = view.openModule;

  const parallax: PlanParallaxHandle | null = (() => {
    const stage = host.querySelector<HTMLElement>('[data-parallax-stage]');
    return stage ? mountPlanParallax(stage) : null;
  })();

  function applyScale(): void {
    if (!world) return;
    const width = host.clientWidth || window.innerWidth;
    const height = host.clientHeight || window.innerHeight;
    const scale = Math.min(width / WORLD_W, height / WORLD_H);
    world.style.setProperty('--world-scale', String(Number(scale.toFixed(4))));
  }

  function syncPanel(): void {
    if (!panel) return;
    if (!open) {
      panel.hidden = true;
      panel.innerHTML = '';
      panel.classList.remove('right');
    } else {
      panel.innerHTML = panelHTML(state, data, open);
      panel.hidden = false;
      panel.classList.toggle('right', open === 'books' || open === 'notebook' || open === 'headphones');
      view.openModule = open;
    }
    for (const [id, el] of objectEls) el.classList.toggle('active', id === open);
  }

  function focusPanelFirst(): void {
    requestAnimationFrame(() => {
      const target =
        panel?.querySelector<HTMLButtonElement>('.plan-row') ??
        panel?.querySelector<HTMLButtonElement>('.wi-btn') ??
        panel?.querySelector<HTMLButtonElement>('.panel-close');
      target?.focus();
    });
  }

  function setOpen(id: DeskModuleId | null, focus: boolean): void {
    open = id;
    view.openModule = id;
    syncPanel();
    if (focus && id) focusPanelFirst();
  }

  function toggleModule(id: DeskModuleId): void {
    setOpen(open === id ? null : id, true);
  }

  function closePanel(restoreFocus: boolean): void {
    const previous = open;
    setOpen(null, false);
    if (restoreFocus && previous) objectEls.get(previous)?.focus();
  }

  /* ---------- 点击 ---------- */

  const onClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement;
    const close = target.closest<HTMLElement>('[data-pd-close]');
    if (close) {
      event.preventDefault();
      closePanel(true);
      return;
    }
    const emptySlot = target.closest<HTMLElement>('[data-pd-empty-slot]');
    if (emptySlot) {
      event.preventDefault();
      toast(emptySlot.dataset.pdEmptySlot === 'main' ? '点一个物件，从里面选主计划' : '先安排主计划，再选副计划');
      return;
    }
    if (target.closest('[data-pd-open-window]')) {
      event.preventDefault();
      setOpen('notes', true);
      return;
    }
    const moduleEl = target.closest<HTMLElement>('[data-module]');
    if (moduleEl) {
      event.preventDefault();
      toggleModule(moduleEl.dataset.module as DeskModuleId);
    }
  };

  /* ---------- 鼠标分层视差 ---------- */

  function updatePointer(event: PointerEvent): void {
    const rect = host.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    parallax?.setPointer(nx, ny);
  }

  const onPointerMove = (event: PointerEvent): void => {
    updatePointer(event);
  };

  const onPointerLeave = (): void => {
    parallax?.setPointer(0, 0);
  };

  /* ---------- 键盘 ---------- */

  const onKeyDown = (event: KeyboardEvent): void => {
    // 存档 / 设置等浮层在最上层：键盘交给主流程，避免面板与场景抢输入。
    if (document.getElementById('overlay')?.childElementCount) return;
    if (event.key === 'Escape') {
      if (!open) return;
      event.preventDefault();
      event.stopPropagation();
      closePanel(true);
      return;
    }

    if (open && ['1', '2', '3'].includes(event.key)) {
      const active = document.activeElement as HTMLElement | null;
      const row = active?.closest<HTMLElement>('[data-plan-row]');
      if (!row) return;
      event.preventDefault();
      const id = row.dataset.id;
      if (!id) return;
      if (event.key === '3') {
        toast('窗口位只放窗口安排，点台历选择');
        return;
      }
      handlers.onAssignPlan(id, event.key === '1' ? 0 : 1);
      return;
    }

    if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End')) {
      const rows = Array.from(panel?.querySelectorAll<HTMLButtonElement>('.plan-row') ?? []);
      if (!rows.length) return;
      const current = rows.indexOf(document.activeElement as HTMLButtonElement);
      let next = current;
      if (event.key === 'ArrowDown') next = current < 0 ? 0 : Math.min(rows.length - 1, current + 1);
      if (event.key === 'ArrowUp') next = current < 0 ? rows.length - 1 : Math.max(0, current - 1);
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = rows.length - 1;
      event.preventDefault();
      rows[next]?.focus();
      return;
    }

    if (event.key === 'Backspace' || event.key === 'Delete') {
      const active = document.activeElement as HTMLElement | null;
      const slot = active?.closest<HTMLElement>('[data-slot]');
      if (!slot) return;
      event.preventDefault();
      if (slot.hasAttribute('data-action')) slot.click();
      else toast(slot.dataset.slot === 'window' ? '窗口位是系统补位，点台历安排' : '这个槽位还是空的');
      return;
    }
  };

  const resizeObserver = new ResizeObserver(applyScale);
  resizeObserver.observe(host);
  window.addEventListener('resize', applyScale);
  document.addEventListener('keydown', onKeyDown, true);
  host.addEventListener('click', onClick);
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('pointerleave', onPointerLeave);

  applyScale();
  syncPanel();

  // 调试接口：静止零渲染断言、分层位移与热区坐标都从这里读。
  window.__planDeskParallax = {
    ready: () => Boolean(parallax),
    state: () => ({
      ...(parallax?.state() ?? {
        pointerX: 0,
        pointerY: 0,
        currentX: 0,
        currentY: 0,
        offsets: { bg: { x: 0, y: 0 }, mid: { x: 0, y: 0 }, fg: { x: 0, y: 0 } },
        frames: 0,
        settled: true
      }),
      open
    }),
    pointer: (x: number, y: number) => parallax?.setPointer(x, y),
    frames: () => parallax?.state().frames ?? 0,
    anchors: () => {
      const out: Partial<Record<DeskModuleId, { x: number; y: number; w: number; h: number }>> = {};
      for (const [id, item] of OBJECT_LAYOUT) {
        out[id] = { x: item.x, y: item.y, w: item.w, h: item.h };
      }
      return out;
    }
  };

  return {
    destroy() {
      parallax?.destroy();
      if (window.__planDeskParallax) delete window.__planDeskParallax;
      resizeObserver.disconnect();
      window.removeEventListener('resize', applyScale);
      document.removeEventListener('keydown', onKeyDown, true);
      host.removeEventListener('click', onClick);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', onPointerLeave);
    }
  };
}

declare global {
  interface Window {
    __planDeskParallax?: import('./planParallax').PlanParallaxDebug;
  }
}

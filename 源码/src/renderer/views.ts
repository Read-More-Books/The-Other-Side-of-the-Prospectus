import { ART } from './art';
import type { AppInfo, EndingRecord } from '../shared/ipc';
import type { EventDef, GameData, GameState, ItemDef } from '../shared/gameTypes';
import type { BuildingActionDef, BuildingDef } from '../core/buildings';
import type { SaveList, SaveSlotInfo } from '../shared/saveFormat';
import { slotLabel } from '../shared/saveFormat';
import type { GameSettings } from '../shared/settings';
import { UPDATE_INTERVAL_OPTIONS } from '../shared/settings';
import type { UpdateCheckResult } from '../shared/update';
import { UPDATE_REPO_URL } from '../shared/update';
import { GAME_VERSION } from '../shared/version';
import {
  bottombarHTML,
  deltaChips,
  esc,
  experienceTypeLabel,
  gradeClass,
  metricLabel,
  nodeModeState,
  phaseLabel,
  playerText,
  relativeMeta,
  renderText,
  rollHTML,
  settleAtLabel,
  strategyName,
  topbarHTML
} from './ui';
import { findEvent } from '../data/index';
import {
  BUILDINGS,
  analyzeChargesLeft,
  buildingActionStatus,
  gradeLetter,
  isGiftableTarget,
  itemActionStatus,
  itemCount,
  itemUsageCount,
  loanLimitFor,
  planCostEffects,
  planLocationStatus,
  pressureLabel,
  rankFromScore,
  relationActionStatus,
  checklistStatus,
  windowAvailable,
  windowInfo,
  windowStatus
} from '../core/engine';
import { evalCondition, turnOf } from '../core/conditions';

const PLAN_EFFECT_LABELS: Record<string, string> = {
  study: '学',
  english: '英',
  energy: '精',
  pressure: '压',
  focus: '专',
  boundary: '边',
  selfTrust: '自',
  money: '钱',
  fame: '名',
  sleep: '睡',
  stability: '稳'
};

const PLAN_EFFECT_NAMES: Record<string, string> = {
  study: '学业',
  english: '英语',
  energy: '精力',
  pressure: '压力',
  focus: '专注',
  boundary: '边界',
  selfTrust: '自信',
  money: '金钱',
  fame: '名声',
  sleep: '睡眠',
  stability: '稳定'
};

interface PlanEffect {
  text: string;
  full: string;
  good: boolean;
}

function planEffectItems(effects: Record<string, number | undefined>): PlanEffect[] {
  const items: PlanEffect[] = [];
  for (const [key, label] of Object.entries(PLAN_EFFECT_LABELS)) {
    const value = effects[key];
    if (typeof value !== 'number' || value === 0) continue;
    const signed = `${value > 0 ? '+' : ''}${value}`;
    // 压力/睡眠债越低越好，其余属性越高越好。
    const inverted = key === 'pressure' || key === 'sleepDebt';
    items.push({
      text: `${label}${signed}`,
      full: `${PLAN_EFFECT_NAMES[key]} ${signed}`,
      good: inverted ? value < 0 : value > 0
    });
  }
  return items;
}

/** 计划卡效果：最多展示 4 条，其余折叠为 +N，完整列表放进 title。 */
function planEffectsHTML(effects: Record<string, number | undefined>): string {
  const items = planEffectItems(effects);
  if (!items.length) return '';
  const shown = items.slice(0, 4);
  const rest = items.slice(4);
  const title = items.map((item) => item.full).join(' · ');
  const chips = shown
    .map((item) => `<em class="${item.good ? 'good' : 'bad'}" title="${esc(item.full)}">${esc(item.text)}</em>`)
    .join('');
  const more = rest.length
    ? `<em class="more" title="${esc(title)}">+${rest.length}</em>`
    : '';
  return `<span class="pc-eff" title="${esc(title)}">${chips}${more}</span>`;
}


function formatTime(timestamp: number | null): string {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function overlayShell(inner: string): string {
  return `<div class="overlay-wrap"><div class="ov-back" data-action="close-overlay"></div>${inner}</div>`;
}

/* ==================== 标题页 ==================== */

export interface TitleInput {
  data: GameData;
  auto: SaveSlotInfo | null;
  endings: Record<string, EndingRecord>;
  info: AppInfo | null;
  status: string;
}

export function titleHTML(input: TitleInput): string {
  const { data, auto, endings, info, status } = input;
  const got = Object.keys(endings).length;
  const totalEndings = data.endings.length;
  const totalWeeks = data.semesters.reduce((sum, semester) => sum + semester.weeks, 0);
  const first = data.semesters[0];
  const weeks = first?.weeks ?? 14;
  const stats = data.config.initialStats;
  const weekPct = Math.max(2, Math.round((1 / Math.max(1, weeks)) * 100));

  // 底部六项：沿用开局数值，标题页就能读出主角的起点。
  const meterStat = (mark: string, label: string, value: number): string =>
    `<div class="ta-stat">
      <span class="ta-cb">${mark}</span>
      <span class="ta-stat-body">
        <span class="ta-stat-top"><i>${label}</i><b>${value}</b></span>
        <span class="ta-meter"><u style="width:${Math.max(0, Math.min(100, value))}%"></u></span>
      </span>
    </div>`;
  const statStrip = [
    meterStat('精', '精力', stats.energy),
    meterStat('压', '压力', stats.pressure),
    meterStat('专', '专注', stats.focus),
    meterStat('自', '自信', stats.selfTrust),
    meterStat('边', '边界', stats.boundary),
    meterStat('名', '名声', stats.fame),
    `<div class="ta-stat ta-money">
      <span class="ta-cb">¥</span>
      <span class="ta-stat-body">
        <span class="ta-stat-top"><i>金钱</i><b>${stats.money.toLocaleString('zh-CN')}</b></span>
        <span class="ta-stat-note">本学期生活费</span>
      </span>
    </div>`
  ].join('');

  const card = (opts: {
    action: string;
    index: string;
    label: string;
    icon: string;
    meta: string[];
    tags: string[];
    quiet?: boolean;
  }): string => `<button type="button" class="ta-card ${opts.quiet ? 'quiet' : 'primary'}" data-action="${
    opts.action
  }" aria-label="${esc(opts.label)}">
      <span class="ta-card-top"><span class="ta-card-idx">${opts.index}</span><span class="ta-card-key" aria-hidden="true">↵</span></span>
      <span class="ta-card-title"><span class="ta-card-ico">${opts.icon}</span>${esc(opts.label)}</span>
      <span class="ta-card-meta">${opts.meta.map((line) => `<span>${esc(line)}</span>`).join('')}</span>
      <span class="ta-card-tags">${opts.tags.map((tag) => `<span>${esc(tag)}</span>`).join('')}</span>
    </button>`;

  const arrowIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><path d="M4 20V4h9v16"/><path d="M8 12h12"/><path d="M17 9l3 3-3 3"/></svg>';
  const loadIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><path d="M3 7h7l2 2h9v10H3z"/><path d="M3 7V5h6l2 2"/><path d="M9 13h6"/></svg>';

  const continueLine = auto?.meta
    ? `<button type="button" class="ta-continue" data-action="continue">
        <span class="ta-continue-ico" aria-hidden="true">▶</span>
        <span class="ta-continue-label">继续上次进度</span>
        <span class="ta-continue-meta">${esc(auto.meta.semesterName ?? '')} · 第 ${auto.meta.week} 周</span>
        <span class="ta-continue-arrow" aria-hidden="true">→</span>
      </button>`
    : '';

  return `<div class="title-wrap ta layer-shell" data-season="autumn">
    <div class="ta-art">${ART.sceneSVG('gate', 'day', 'clear', { eager: true })}</div>
    <div class="ta-grade"></div>
    <div class="ta-frame" aria-hidden="true"></div>

    <header class="ta-head">
      <div class="ta-head-left">
        <div class="ta-head-mark">陇江<br>大学</div>
        <div class="ta-head-word">陇江大学 · 二〇二二招生简章 <em>/ PROSPECTUS</em></div>
      </div>
      <div class="ta-head-right">
        <b>2022.09</b><span>/</span>
        <button type="button" class="ta-link" data-action="open-gallery">图鉴 ${got} / ${totalEndings}</button>
        <span>/</span>
        <button type="button" class="ta-link" data-action="open-settings">设置</button>
        <span>/</span>
        <button type="button" class="ta-link" data-action="quit">退出</button>
      </div>
    </header>

    <main class="ta-main">
      <div class="ta-kicker"><span class="ta-rec"></span>陇江大学 / 四年影像 / 2022-09</div>
      <h1 class="ta-title t-title" aria-label="The Other Side of the Prospectus">
        <span class="ta-line">The Other Side</span>
        <span class="ta-line ta-outline">of the Prospectus</span>
      </h1>
      <p class="ta-sub">你从县城考进陇江大学，分到 C 区 18 号公寓 208 寝室。<br>带着一个不算清楚的理想，和一笔不算宽裕的生活费。</p>

      <div class="ta-week">
        <b>${esc(first?.name ?? '大一上')}</b><span class="sep">|</span><span>第 1 周</span>
        <span class="count">1 / ${weeks}</span>
        <span class="ta-track"><i style="width:${weekPct}%"></i><b style="left:${weekPct}%"></b><span>本学期 ${weeks} 周</span></span>
      </div>

      ${continueLine}

      <div class="ta-cards">
        ${card({
          action: 'start-new',
          index: '01 / NEW GAME',
          label: '开始新游戏',
          icon: arrowIcon,
          meta: [`${esc(first?.name ?? '大一上')} · 第 1 周 / ${weeks} 周`, '从报到第一夜开始。两个计划，一个窗口。'],
          tags: ['学业', '人际', '生计', '生存', '自我']
        })}
        ${card({
          action: 'open-saves',
          index: '02 / LOAD SAVE',
          label: '读取存档',
          icon: loadIcon,
          meta: [
            '3 个手动存档位 + 自动存档',
            auto?.meta ? `自动存档：${esc(auto.meta.semesterName ?? '')} · 第 ${auto.meta.week} 周` : '暂无存档 · 结局收集 ' + got + ' / ' + totalEndings
          ],
          tags: ['存档', '图鉴', '设置'],
          quiet: true
        })}
      </div>

      ${status ? `<div class="ta-notice" role="status">${esc(status)}</div>` : ''}
    </main>

    <div class="ta-seal seal-stamp" aria-hidden="true">陇江大学<br>招生办公室</div>

    <footer class="ta-status">
      ${statStrip}
      <div class="ta-version">${totalWeeks} 周 · ${data.semesters.length} 学期<br>v${esc(info?.version ?? GAME_VERSION)} · 无需联网</div>
    </footer>
  </div>`;
}

/* ==================== 周计划 ==================== */

function weekTip(state: GameState, data: GameData): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const seenCount = Object.keys(state.seen).filter((id) => id !== data.fillerEvent.id).length;
  if (state.week === semester.midtermWeek) {
    return '本周是<b>期中周</b>。选两个计划后推进，会先经历事件，再统一结算课程。';
  }
  if (state.week === semester.finalWeek) {
    return '本周是<b>期末周</b>。结算后进入假期过渡或毕业结局。';
  }
  if (state.week === semester.finalWeek - 1) {
    return '最后一周复习窗口。<b>睡眠债</b>和<b>压力</b>会直接影响考场发挥。';
  }
  if (state.stats.energy < 30) return '精力已经很低。继续硬撑，<b>出勤</b>和考试状态都会下滑。';
  if (state.stats.pressure >= 75) return '压力偏高。运动、早睡或独处，都能把它压下来一点。';
  return `已触发 <b>${seenCount}</b> 个事件。每周最多 1 个，同一周目不重复。`;
}

const METRIC_BRIEF: Record<string, string> = {
  gpa: '绩点',
  semesterGpa: '学期绩点',
  credits: '学分',
  failedCount: '挂科数',
  maxAffection: '好感',
  avgAffection: '平均好感',
  maxTension: '张力',
  maxSilentWeeks: '未联系周数',
  'stat.energy': '精力',
  'stat.pressure': '压力',
  'stat.focus': '专注',
  'stat.selfTrust': '自信',
  'stat.boundary': '边界',
  'stat.money': '金钱',
  'stat.fame': '名声',
  'stat.sleepDebt': '睡眠债'
};

function conditionBrief(condition: import('../shared/gameTypes').Condition | undefined): string {
  if (!condition) return '无';
  if ('all' in condition) return condition.all.map(conditionBrief).join(' · ');
  if ('any' in condition) return condition.any.map(conditionBrief).join(' 或 ');
  if ('not' in condition) return `非（${conditionBrief(condition.not)}）`;
  if ('flag' in condition) return condition.value === false ? `未开启 ${condition.flag}` : `已开启 ${condition.flag}`;
  if ('promise' in condition) {
    return condition.status ? `承诺 ${condition.promise}（${condition.status}）` : `承诺 ${condition.promise}`;
  }
  if ('memory' in condition) return `记忆 ${condition.memory}`;
  if ('route' in condition) return `路线 ${condition.route}`;
  const name = METRIC_BRIEF[condition.metric] ?? condition.metric;
  if (condition.gte != null) return `${name} ≥ ${condition.gte}`;
  if (condition.gt != null) return `${name} > ${condition.gt}`;
  if (condition.lte != null) return `${name} ≤ ${condition.lte}`;
  if (condition.lt != null) return `${name} < ${condition.lt}`;
  if (condition.eq != null) return `${name} = ${String(condition.eq)}`;
  return name;
}

function planCardHTML(state: GameState, plan: GameData['plans'][number], no: number): string {
  const index = state.selected.indexOf(plan.id);
  const locked = !evalCondition(state, plan.requires);
  const badge =
    index === 0
      ? '<span class="pc-badge">主</span>'
      : index === 1
        ? '<span class="pc-badge alt">副</span>'
        : '';
  const hint = locked ? `需要：${conditionBrief(plan.requires)}` : playerText(plan.opportunityText ?? '');
  const tip = [playerText(plan.desc), hint].filter(Boolean).join(' · ');
  return `<button type="button" class="plan-card ${index >= 0 ? 'sel' : ''} ${locked ? 'locked' : ''}" data-action="toggle-plan" data-id="${esc(
    plan.id
  )}" aria-pressed="${index >= 0}" ${tip ? `title="${esc(tip)}"` : ''}>
    <span class="pc-no">${String(no + 1).padStart(2, '0')}</span>
    ${badge}
    <span class="pc-top"><span class="pc-name">${esc(playerText(plan.name))}</span><span class="pc-tag">${esc(
      plan.group
    )}</span></span>
    <span class="pc-desc">${esc(playerText(plan.desc))}</span>
    ${planEffectsHTML(planCostEffects(plan.effects) as Record<string, number | undefined>)}
    ${locked ? `<span class="pc-lock">需要：${esc(conditionBrief(plan.requires))}</span>` : ''}
  </button>`;
}

function miniCourseHTML(state: GameState, data: GameData): string {
  return state.courses
    .map((course) => {
      const def = data.courses.find((c) => c.id === course.id);
      const value = Math.round(course.mastery);
      const max = Math.round(course.baseMastery + state.semesterMasteryCap);
      return `<div class="mini-course">
        <span class="mc-name">${esc(def?.name ?? course.id)}</span><span class="mc-val">${value}/${max}</span>
        <span class="mc-bar"><i style="width:${Math.max(0, Math.min(100, value))}%"></i></span>
      </div>`;
    })
    .join('');
}

function activeWindows(state: GameState, data: GameData): GameData['windows'] {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  return data.windows.filter(
    (w) =>
      w.semesterId === semester.id &&
      state.week >= w.startWeek &&
      state.week <= w.endWeek &&
      windowStatus(state, w) === 'open' &&
      // 条件未满足的窗口默认隐藏；数据可标记 visibleWhenLocked 保留占位。
      (w.visibleWhenLocked === true || evalCondition(state, w.requires))
  );
}

function windowListHTML(state: GameState, data: GameData): string {
  const list = activeWindows(state, data);
  if (!list.length) return '<div class="save-empty">本周没有可参与的窗口，系统会自动补位。</div>';
  return list
    .map((w) => {
      const info = windowInfo(state, w);
      const available = windowAvailable(state, data, w);
      const selected = state.weekAction?.type === 'window' && state.weekAction.id === w.id;
      const asking = state.weekAction?.type === 'info' && state.weekAction.id === w.id;
      const title = info >= 1 ? playerText(w.title) : '？？？';
      const desc = playerText(w.infoText[String(info)] ?? w.description);
      return `<div class="win-item ${selected ? 'sel' : ''} ${asking ? 'ask' : ''}">
        <div class="wi-top"><b>${esc(title)}</b><span class="wi-info">情报等级 ${info}</span></div>
        <div class="wi-desc">${esc(desc)}</div>
        <div class="wi-actions">
          ${info < 3 ? `<button type="button" class="btn tiny ${asking ? 'term' : ''}" data-action="ask-info" data-id="${esc(w.id)}">${
            asking ? '已占用窗口位打听' : '打听（占窗口位）'
          }</button>` : ''}
          ${
            available
              ? `<button type="button" class="btn tiny ${selected ? 'term' : ''}" data-action="select-window" data-id="${esc(w.id)}">${
                  selected ? '已安排' : '安排到窗口位'
                }</button>`
              : `<span class="wi-lock">${info < 1 ? '需情报等级 1' : '条件未满足'}</span>`
          }
        </div>
      </div>`;
    })
    .join('');
}

export function planScreenHTML(state: GameState, data: GameData): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const nodeInfo = nodeModeState(state, data);
  const planTitle = nodeInfo.active
    ? `${semester.name} · 第 ${state.nodeIndex + 1} 个拐点 / ${nodeInfo.nodes.length}${nodeInfo.node ? ` · ${nodeInfo.node.x_nodeName}` : ''}`
    : `${semester.name} · 第 ${state.week} 周`;
  const planSub = nodeInfo.active
    ? '每个拐点选 2 个计划；事件位按 节点 / 关系 / 偶遇 依次发生。'
    : '每周选 2 个计划，第 3 个位置留给窗口或系统安排。同组计划不能同时选。';
  const people = relativeMeta(data)
    .filter((person) => person.id !== 'teacher')
    .map((person) => {
      const value = Math.round(state.relations[person.id] ?? 0);
      return `<span class="person ${value >= 55 ? 'high' : ''}">${esc(person.name)}<b>${value}</b></span>`;
    })
    .join('');
  const lastLog = state.log.length ? state.log[state.log.length - 1] : '还没有周结算。选好计划，推进第一周。';
  const count = state.selected.length;
  const windowTitle = state.weekAction
    ? playerText(data.windows.find((w) => w.id === state.weekAction?.id)?.title ?? '')
    : '';
  const thirdShort = nodeInfo.active
    ? '节点事件'
    : state.weekAction?.type === 'window' ? '窗口' : state.weekAction?.type === 'info' ? '打听' : '系统补位';
  const thirdFull =
    nodeInfo.active
      ? '节点事件自带第三个选项（原窗口 / 打听位下沉到事件里）'
      : state.weekAction?.type === 'window'
      ? `窗口：${windowTitle}`
      : state.weekAction?.type === 'info'
        ? `打听：${windowTitle}`
        : '系统补位';
  const backfillHTML =
    nodeInfo.active && state.nodeTransition?.backfill
      ? `<div class="node-backfill" style="display:flex;gap:8px;align-items:center;padding:6px 10px;margin:6px 0;border:1px solid rgba(0,0,0,.18);border-radius:6px;font-size:12px"><span>回填：${esc(
          state.nodeTransition.backfill.text
        )}</span><button class="btn small" data-action="catch-up-backfill">追一下</button><button class="btn small" data-action="dismiss-backfill">先不管</button></div>`
      : '';
  const tagHintHTML =
    nodeInfo.active && state.nodeTransition?.tagHint
      ? `<div class="node-tag-hint" style="font-size:12px;opacity:.75;margin:4px 0">${esc(state.nodeTransition.tagHint)}</div>`
      : '';
  const requiredSlots = nodeInfo.active ? nodeInfo.node?.planSlots ?? 2 : 2;
  return `<div class="plan-screen layer-op">
    <div class="plan-main">
      <div class="plan-head">
        <div class="ph-titles"><h2>${esc(planTitle)}</h2><span class="ph-sub">${esc(planSub)}</span></div>
        <div class="plan-count"><small>已选</small><b>${count}</b><span>/ ${requiredSlots}</span></div>
      </div>
      <div class="week-slots">
        <span class="ws ${count >= 1 ? 'on' : ''}"><b>1</b>主计划</span>
        <span class="ws ${count >= 2 ? 'on' : ''}"><b>2</b>副计划</span>
        <span class="ws ${state.weekAction ? 'on term' : ''}" title="${esc(thirdFull)}"><b>3</b>${esc(thirdShort)}</span>
      </div>
      ${backfillHTML}${tagHintHTML}
      ${
        requiredSlots === 0
          ? '<div class="plan-section"><span>计划槽</span><i></i><em>S8 固定节点不安排计划</em></div>'
          : `<div class="plan-section"><span>本周排片</span><i></i><em>从 ${data.plans.length} 个计划里选 ${requiredSlots} 个</em></div>
      <div class="plan-grid">${data.plans.map((plan, index) => planCardHTML(state, plan, index)).join('')}</div>`
      }
      <div class="plan-foot">
        <button class="btn term" data-action="start-week" ${count === requiredSlots ? '' : 'disabled'}>${nodeInfo.active ? '进入拐点' : '推进本周'} →</button>
        <span class="hint">${count === requiredSlots ? (nodeInfo.active ? '推进后依次触发本节点的事件位。' : '推进后会触发一个事件；若本周有节点考试，会在事件后进入考试。') : `选满 ${requiredSlots} 个计划后才能推进。`}</span>
        <span class="hint foot-keys" style="margin-left:auto">Ctrl+S 存档 · F11 全屏 · Esc 返回主界面</span>
      </div>
    </div>
    <div class="plan-aside">
      <div class="id-card">
        <div class="id-photo"><span class="id-silhouette" aria-label="未设置照片"><svg viewBox="0 0 48 64" aria-hidden="true"><circle cx="24" cy="21" r="11"/><path d="M6 64c1-16 8-24 18-24s17 8 18 24z"/></svg></span><span class="id-photo-tag">学生证</span></div>
        <div class="id-body">
          <div class="id-school">陇江大学</div>
          <div class="id-name">姓名待填写</div>
          <div class="id-grid"><span>学院<small>计算机学院</small></span><span>年级<small>2022 级</small></span></div>
          <div class="id-row"><span>第 ${state.semesterIndex + 1} 学期</span><span>绩点 ${state.cumulativeGpa.toFixed(
            2
          )}</span><span>C区18号公寓208</span></div>
        </div>
        <span class="id-strip" aria-hidden="true"></span>
      </div>
      <div class="aside-box window-box"><h3>本周窗口 <span>占用窗口位</span></h3>${windowListHTML(state, data)}</div>
      <div class="aside-box"><h3>本周提示</h3><div class="week-tip">${weekTip(state, data)}</div><div class="plan-legend">学业 · 英语 · 精力 · 压力 · 专注 · 金钱 · 名声</div></div>
      <div class="aside-box"><h3>学业 <span>掌握 / 上限</span></h3>${miniCourseHTML(state, data)}</div>
      <div class="aside-box"><h3>人物 <span>关系值</span></h3><div class="people">${people}</div></div>
      <div class="aside-box"><h3>最近结算</h3><div class="week-tip">${esc(lastLog)}</div></div>
      <div class="aside-fill"></div>
    </div>
  </div>`;
}

/* ==================== 事件 ==================== */

const TIME_LABEL: Record<string, string> = { day: '白天', night: '夜晚', morning: '清晨' };
const WEATHER_LABEL: Record<string, string> = { clear: '晴', rain: '雨', snow: '雪' };
const SCENE_LABEL: Record<string, string> = {
  gate: '校门',
  dorm: '18号公寓208',
  classroom: '教室',
  library: '图书馆',
  canteen: '食堂',
  sports: '操场',
  club: '社团',
  lab: '机房',
  office: '办公室',
  city: '校外',
  home: '家',
  online: '线上'
};

export type EventPresentation = 'auto' | 'cinematic' | 'reading' | 'fusion';
export type EventPresentationResolved = 'cinematic' | 'reading' | 'fusion';

/** 重文本自动进入整页阅读；其余事件默认走影游字幕。 */
export function resolveEventPresentation(
  event: EventDef,
  preference: EventPresentation = 'auto'
): EventPresentationResolved {
  if (preference !== 'auto') return preference;
  const chars = event.lines.reduce((sum, line) => sum + [...line.text].length, 0);
  if (chars >= 125 || event.lines.length >= 3) return 'reading';
  return 'cinematic';
}

function eventDrawerHTML(state: GameState, data: GameData, event: EventDef, fusion: boolean): string {
  const drawStat = (mark: string, label: string, value: number): string =>
    `<span class="ea-dstat"><span class="ea-cb">${mark}</span><i>${label}</i><b>${value.toLocaleString(
      'zh-CN'
    )}</b></span>`;
  const planName = (id?: string): string =>
    id ? playerText(data.plans.find((plan) => plan.id === id)?.name ?? id) : '未安排';
  const actionId = state.weekAction && 'id' in state.weekAction ? state.weekAction.id : null;
  const weekWindow =
    (actionId ? data.windows.find((window) => window.id === actionId) : null) ??
    (state.weekWindowId ? data.windows.find((window) => window.id === state.weekWindowId) : null);
  const relations = data.characters
    .filter((character) => typeof state.relations[character.id] === 'number')
    .sort((a, b) => (state.relations[b.id] ?? 0) - (state.relations[a.id] ?? 0))
    .slice(0, 4);
  const logs = state.log.slice(-4).reverse();
  const stats = state.stats;
  return `<aside class="ea-drawer" id="eaDrawer" data-action="noop" aria-label="本周记录" data-open="${
    fusion ? 'true' : 'false'
  }" aria-hidden="${fusion ? 'false' : 'true'}"${fusion ? '' : ' inert'}>
    <div class="ea-drawer-head">
      <span class="ea-drawer-kicker"><i></i>本周记录 / DOSSIER</span>
      <button type="button" class="ea-drawer-close" data-action="toggle-drawer" aria-label="收起本周记录">×</button>
    </div>
    <div class="ea-drawer-body">
      <div class="ea-drawer-title">
        <b>${esc(playerText(renderText(event.title, state.loverName)))}</b>
        <span>${esc(event.id)} · ${event.lines.length} 段 · ${esc(SCENE_LABEL[event.scene || 'dorm'] ?? '校园')}</span>
      </div>
      <section class="ea-drawer-sec">
        <h4>状态</h4>
        <div class="ea-dstats">
          ${drawStat('精', '精力', stats.energy)}
          ${drawStat('压', '压力', stats.pressure)}
          ${drawStat('专', '专注', stats.focus)}
          ${drawStat('自', '自信', stats.selfTrust)}
          ${drawStat('边', '边界', stats.boundary)}
          ${drawStat('名', '名声', stats.fame)}
          ${drawStat('¥', '金钱', stats.money)}
        </div>
      </section>
      <section class="ea-drawer-sec">
        <h4>本周安排</h4>
        <div class="ea-drow"><span>主计划</span><b>${esc(planName(state.selected[0]))}</b></div>
        <div class="ea-drow"><span>副计划</span><b>${esc(planName(state.selected[1]))}</b></div>
        <div class="ea-drow"><span>窗口</span><b>${esc(weekWindow ? playerText(weekWindow.title) : '系统补位')}</b></div>
      </section>
      <section class="ea-drawer-sec">
        <h4>关系</h4>
        <div class="ea-drels">
          ${relations
            .map(
              (character) =>
                `<div class="ea-drel"><span>${esc(character.name)}<i>${esc(character.role)}</i></span><b>${Math.round(
                  state.relations[character.id] ?? 0
                )}</b></div>`
            )
            .join('') || '<div class="ea-dempty">还没有建立关系。</div>'}
        </div>
      </section>
      <section class="ea-drawer-sec">
        <h4>最近记录</h4>
        <ul class="ea-dlog">${logs.map((line) => `<li>${esc(line)}</li>`).join('') || '<li>还没有记录。</li>'}</ul>
      </section>
    </div>
    <div class="ea-dlinks">
      <button type="button" data-action="open-items">道具</button>
      <button type="button" data-action="open-campus">校园</button>
      <button type="button" data-action="open-relations">关系</button>
      <button type="button" data-action="open-ledger">账本</button>
      <button type="button" data-action="open-saves">存档</button>
    </div>
  </aside>`;
}

export function eventScreenHTML(
  state: GameState,
  data: GameData,
  preference: EventPresentation = 'auto'
): string {
  const event = findEvent(data, state.currentEvent);
  if (!event) return planScreenHTML(state, data);
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const time = event.time || 'day';
  const weather = event.weather || 'clear';
  const resolved = resolveEventPresentation(event, preference);
  const modeClass = `ev-mode-${resolved === 'cinematic' ? 'b' : resolved === 'reading' ? 'a' : 'c'}`;
  const fusion = resolved === 'fusion';
  const castIds = Array.from(new Set(event.lines.map((line) => line.ch).filter(Boolean))) as string[];
  const cast = castIds
    .map((id) => data.characters.find((character) => character.id === id))
    .filter((character): character is GameData['characters'][number] => Boolean(character))
    .slice(0, 4)
    .map((character) => `<span><em></em>${esc(character.name)}</span>`)
    .join('');
  const stats = state.stats;
  const stat = (mark: string, label: string, value: number): string =>
    `<span class="ea-stat"><span class="ea-cb">${mark}</span><i>${label}</i><b>${value.toLocaleString('zh-CN')}</b></span>`;
  const modeButton = (mode: EventPresentation, label: string): string => {
    const active = preference === mode || (preference === 'auto' && resolved === mode);
    return `<button type="button" class="ea-mode ${active ? 'on' : ''}" data-action="event-mode" data-mode="${mode}" aria-pressed="${
      active ? 'true' : 'false'
    }">${label}</button>`;
  };
  const analyze = state.bestFriendId
    ? `<button type="button" class="ea-tool" data-action="analyze-event" ${
        analyzeChargesLeft(state, data) > 0 ? '' : 'disabled'
      }>挚友分析 ${state.flags[`analyze_${event.id}`] ? '已看' : `(${analyzeChargesLeft(state, data)})`}</button>`
    : '';
  return `<div class="event-screen ev-a-game ${modeClass} layer-op" data-action="dialogue-click" data-scene="${
    event.scene || 'dorm'
  }" data-event-id="${esc(event.id)}" data-presentation="${resolved}">
    <div class="scene-layer in">${ART.sceneSVG(event.scene || 'dorm', time, weather)}</div>
    <div class="scene-shade"></div>
    <div class="ea-grade" aria-hidden="true"></div>
    <div class="ev-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>

    <header class="ea-top">
      <span class="ea-top-left">剧情事件 / <b>STORY EVENT</b><span>${esc(event.id)}</span></span>
      <span class="ea-top-title">${esc(playerText(renderText(event.title, state.loverName)))}</span>
      <div class="ea-top-right">
        <div class="ea-tools" role="toolbar" aria-label="事件工具">
          <button type="button" class="ea-tool" data-action="backlog">回看</button>
          <button type="button" class="ea-tool" data-action="skip">跳过</button>
          ${analyze}
          <button type="button" class="ea-tool" data-action="open-items">道具</button>
          <button type="button" class="ea-tool" data-action="open-campus">校园</button>
        </div>
        <div class="ea-modes" role="group" aria-label="呈现模式">
          ${modeButton('auto', '自动')}
          ${modeButton('cinematic', '影游')}
          ${modeButton('reading', '阅读')}
          ${modeButton('fusion', '融合')}
        </div>
      </div>
    </header>

    <div class="ea-meta"><i></i><b>${esc(SCENE_LABEL[event.scene || 'dorm'] ?? '校园')}</b><span>/</span><span>${esc(
      TIME_LABEL[time] ?? '白天'
    )}</span><span>/</span><span>${esc(WEATHER_LABEL[weather] ?? '晴')}</span><span>/</span><span>${esc(
      semester.shortName
    )} 第 ${state.week} 周</span></div>
    ${cast ? `<div class="ea-cast">${cast}</div>` : ''}

    <aside class="ea-read" id="eaRead" data-action="dialogue-click" aria-label="事件正文">
      <header class="ea-read-head">
        <div class="ea-read-id">${esc(event.id)} · 整页 ${event.lines.length} 段 · 一次读完</div>
        <h2>${esc(playerText(renderText(event.title, state.loverName)))}</h2>
        <div class="ea-read-sub">${esc(SCENE_LABEL[event.scene || 'dorm'] ?? '校园')} / ${esc(
          TIME_LABEL[time] ?? '白天'
        )} / ${esc(WEATHER_LABEL[weather] ?? '晴')} · 记录编号 ${esc(event.id)}</div>
      </header>
      <div class="ea-read-body" id="eaReadBody"></div>
      <footer class="ea-read-foot">
        <span class="ea-line-no" id="lineProgressRead" data-line-progress></span>
        <span class="ea-read-foot-label">整页阅读</span>
      </footer>
    </aside>

    <div class="portrait right" id="portrait"></div>
    <div class="choice-area" id="choiceArea"></div>

    <div class="ea-drawer-back" data-action="close-drawer" aria-hidden="true"></div>
    ${eventDrawerHTML(state, data, event, fusion)}
    ${fusion ? '' : '<button type="button" class="ea-drawer-tab" data-action="toggle-drawer" aria-controls="eaDrawer" aria-expanded="false"><span>本周记录</span></button>'}

    <div class="textbox" id="textbox" data-action="dialogue-click">
      <div class="ea-sub-head">
        <span class="ea-sub-side" aria-hidden="true"></span>
        <div class="speaker" id="speaker"></div>
      </div>
      <div class="line-txt" id="lineTxt" aria-live="polite" aria-atomic="true"></div>
      <div class="ea-line-no" id="lineProgress" data-line-progress></div>
      <div class="tb-foot">
        <span class="ea-foot-rule" aria-hidden="true"></span>
        <span class="next-hint" id="nextHint">▼ 继续</span>
      </div>
    </div>

    <footer class="ea-status">
      <div class="ea-strip">
        ${stat('精', '精力', stats.energy)}
        ${stat('压', '压力', stats.pressure)}
        ${stat('专', '专注', stats.focus)}
        ${stat('¥', '金钱', stats.money)}
      </div>
      <span class="ea-hint"><b>Space</b> 继续 &nbsp;·&nbsp; <b>1–4</b> 选择 &nbsp;·&nbsp; <b>↑↓</b> 回看 &nbsp;·&nbsp; <b>Tab</b> 记录 &nbsp;·&nbsp; <b>Esc</b> 返回</span>
    </footer>
  </div>`;
}

export function resultModalHTML(state: GameState, data: GameData): string {
  const result = state.eventResult;
  if (!result) return '';
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const cp = data.checkpoints.find((c) => c.semesterId === semester.id && c.week === state.week);
  const note = cp
    ? `接下来是节点考试：${cp.title}。`
    : state.week === semester.midtermWeek
      ? '接下来是期中考试。'
      : state.week === semester.finalWeek
        ? '接下来是期末考试。'
        : '本周结束，进入下一周。';
  return overlayShell(`<div class="modal w620 layer-op result-modal">
    <div class="m-kicker">${esc(semester.shortName)} · 第 ${state.week} 周 · 选择结果</div>
    <h2>${esc(renderText(result.title, state.loverName))}</h2>
    <p class="m-sub">你选择了：${esc(renderText(result.choiceText, state.loverName))}</p>
    <div class="result-body">${esc(renderText(result.result, state.loverName))}</div>
    <div class="deltas">${deltaChips(result.diff, state, data)}</div>
    <div class="m-actions">
      <span class="m-note">${note}</span>
      <button class="btn term" data-action="advance">继续 →</button>
    </div>
  </div>`);
}

/* ==================== 成绩单 ==================== */

export function midReportHTML(state: GameState, data: GameData): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const scores = state.midScores ?? {};
  const rows = state.courses
    .map((course) => {
      const def = data.courses.find((c) => c.id === course.id);
      const value = scores[course.id] ?? 0;
      return `<tr>
        <td>${esc(def?.name ?? course.id)}</td><td>${def?.credits ?? 0}</td>
        <td class="${gradeClass(value)}">${value.toFixed(1)}</td>
        <td class="${gradeClass(value)}">${gradeLetter(value)}</td>
        <td>${def && def.weights.mid > 0 ? `${Math.round(def.weights.mid * 100)}%` : '—'}</td>
      </tr>`;
    })
    .join('');
  const midAvg = state.midAvg ?? 0;
  // 与期末使用同一学期常规分布，避免同一均分在期中/期末显示不同班级排名。
  const classRank = rankFromScore(midAvg, semester.routineMean, semester.routineSd, data.config.classSize);
  const weeksLeft = semester.weeks - semester.midtermWeek;
  const note =
    state.stats.pressure >= 75
      ? `压力偏高。期中之后还有${weeksLeft}周，先把作息拉回来，比多刷一套题更重要。`
      : state.stats.energy < 35
        ? `精力偏低。期中成绩只是一次校准，别把接下来的${weeksLeft}周也透支掉。`
        : `期中成绩只占最终成绩的一部分。真正拉开差距的，是接下来${weeksLeft}周你还能不能坐下来。`;
  return `<div class="report-screen"><div class="report-bg">${ART.sceneSVG('library', 'night', 'clear')}</div>
  <div class="film-rail rail-top" aria-hidden="true"></div>
  <div class="report-inner">
    <div class="rp-kicker"><span class="rp-stamp">成绩单</span>期中 · 第 ${semester.midtermWeek} 周</div>
    <h1 class="rp-title">${esc(semester.name)} · 期中成绩单</h1>
    <div class="rp-sub">${state.courses.length} 门课 · 按学分加权 · 期中成绩计入最终总评的比例见最后一列</div>
    <div class="table-scroll"><table class="exam-table">
      <thead><tr><th>课程</th><th>学分</th><th>期中</th><th>等级</th><th>占最终</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="rp-sum">
      <div class="rp-box"><div class="k">期中均分</div><div class="v">${rollHTML(midAvg, 1)}</div></div>
      <div class="rp-box"><div class="k">年级排名</div><div class="v">${state.midRank ?? '—'}<small>/ ${data.config.cohortSize}</small></div></div>
      <div class="rp-box"><div class="k">班级排名</div><div class="v">${classRank}<small>/ ${data.config.classSize}</small></div></div>
      <div class="rp-box"><div class="k">压力</div><div class="v small-v">${pressureLabel(state.stats.pressure)}</div></div>
      <div class="rp-box"><div class="k">当前策略</div><div class="v small-v">${strategyName(state.strategy)}</div></div>
    </div>
    <div class="rp-note">${note}</div>
    <div class="rp-foot"><button class="btn term" data-action="after-mid">进入第 ${semester.midtermWeek + 1} 周 →</button></div>
  </div></div>`;
}

export function finalReportHTML(state: GameState, data: GameData): string {
  const transcript = state.transcript;
  if (!transcript) return '';
  const rows = state.courses
    .map((course) => {
      const def = data.courses.find((c) => c.id === course.id);
      const row = state.finalScores?.[course.id];
      if (!row) return '';
      return `<tr class="total">
        <td>${esc(def?.name ?? course.id)}</td><td>${def?.credits ?? 0}</td>
        <td>${row.process.toFixed(1)}</td>
        <td>${row.countedMid ? row.mid.toFixed(1) : '—'}</td>
        <td>${row.final.toFixed(1)}</td>
        <td class="${gradeClass(row.total)}">${row.total.toFixed(1)}</td>
        <td class="${gradeClass(row.total)}">${row.letter}</td>
        <td>${row.gp.toFixed(1)}</td>
      </tr>`;
    })
    .join('');
  const capNote = transcript.capped
    ? `你的原始绩点是 ${transcript.rawGpa.toFixed(2)}。按本学期口径，绩点上限为 ${transcript.cap.toFixed(
        2
      )} —— 高绩点会带来更高的期待，也会带来更紧的时间表。`
    : `本学期绩点为 ${transcript.gpa.toFixed(2)}，累计绩点 ${transcript.cumulativeGpa.toFixed(2)}。`;
  const failNote = transcript.failed.length
    ? `<div class="rp-note warn">未通过：${transcript.failed.map(esc).join('、')}。补考安排在下学期第一周。</div>`
    : '';
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const record = state.semesterRecords.find((r) => r.semesterId === semester.id);
  const memory =
    (state.memories ?? []).find((m) => m.id === record?.memoryId) ?? (state.memories ?? []).slice(-1)[0];
  const memoryNote = memory
    ? `<div class="rp-note">【本章记忆】${esc(playerText(memory.text))}<br>${esc(playerText(memory.echo))}</div>`
    : '';
  const last = semester.index >= data.semesters.length - 1;
  return `<div class="report-screen layer-shell"><div class="report-bg">${ART.sceneSVG('library', 'night', 'clear')}</div>
  <div class="film-rail rail-top" aria-hidden="true"></div>
  <div class="report-inner">
    <div class="rp-kicker"><span class="rp-stamp">成绩单</span>期末 · 第 ${semester.finalWeek} 周</div>
    <h1 class="rp-title">${esc(transcript.semesterName)} · 成绩单</h1>
    <div class="rp-sub">平时成绩 = 出勤 30% + 作业 40% + 小测 30% · 总评按课程权重计算</div>
    <div class="table-scroll"><table class="exam-table">
      <thead><tr><th>课程</th><th>学分</th><th>平时</th><th>期中</th><th>期末</th><th>总评</th><th>等级</th><th>绩点</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="rp-sum">
      <div class="rp-box"><div class="k">学期绩点</div><div class="v">${rollHTML(
        transcript.gpa,
        2
      )}<small>上限 ${transcript.cap.toFixed(2)}</small></div></div>
      <div class="rp-box"><div class="k">累计绩点</div><div class="v">${rollHTML(transcript.cumulativeGpa, 2)}</div></div>
      <div class="rp-box"><div class="k">加权均分</div><div class="v">${rollHTML(transcript.avg, 1)}</div></div>
      <div class="rp-box"><div class="k">年级排名</div><div class="v">${transcript.rank}<small>/ ${data.config.cohortSize}</small></div></div>
      <div class="rp-box"><div class="k">学分</div><div class="v">${rollHTML(
        transcript.credits,
        0
      )}<small>累计 ${transcript.totalCredits}</small></div></div>
      <div class="rp-box"><div class="k">挂科</div><div class="v">${transcript.failed.length}<small>门</small></div></div>
    </div>
    <div class="rp-note">${capNote}</div>
    ${failNote}
    ${memoryNote}
    <div class="rp-foot"><button class="btn term" data-action="after-final">${
      last ? '毕业结算 →' : '进入假期 →'
    }</button></div>
  </div></div>`;
}

export function endingHTML(state: GameState, data: GameData): string {
  const ending = state.ending;
  if (!ending) return '';
  const index = data.endings.findIndex((e) => e.id === ending.id);
  const body = ending.body.map((p) => `<p>${esc(renderText(p, state.loverName))}</p>`).join('');
  const giveup = ending.giveup.map((x) => `<li>${esc(renderText(x, state.loverName))}</li>`).join('');
  return `<div class="ending-screen layer-shell">
    <div class="ed-bg">${ART.sceneSVG('gate', 'night', 'clear')}</div>
    <div class="ed-shade"></div>
    <div class="film-rail rail-top" aria-hidden="true"></div>
    <div class="film-rail rail-bottom" aria-hidden="true"></div>
    <div class="ed-index">结局 ${String(index + 1).padStart(2, '0')} <span>/ ${String(data.endings.length).padStart(2, '0')}</span></div>
    <div class="ending-inner">
      <div class="ed-kicker"><span class="t-rec"></span>四年之后 <span>·</span> 最终结局</div>
      <h1 class="ed-title">${esc(playerText(ending.title))}</h1>
      <div class="ed-sub">${ending.semesters.length} 个学期结束 · 陇江大学 · ${new Date().toLocaleDateString(
        'zh-CN'
      )} · 第 ${ending.ngPlus + 1} 周目</div>
      <div class="ed-rule"></div>
      <div class="ed-body">${body}</div>
      <div class="ed-columns">
        <div class="ed-giveup"><h3>这一路你放弃的</h3><ul>${giveup}</ul></div>
        <div class="ed-stats">
          <div><span class="k">累计绩点</span><b>${ending.gpa == null ? '—' : rollHTML(Number(ending.gpa), 2)}</b></div>
          <div><span class="k">均分</span><b>${ending.avg == null ? '—' : rollHTML(Number(ending.avg), 1)}</b></div>
          <div><span class="k">年级排名</span><b>${ending.rank || '—'}</b></div>
          <div><span class="k">学分</span><b>${ending.credits}</b></div>
          <div><span class="k">关系均值</span><b>${ending.avgRel == null ? '—' : rollHTML(Number(ending.avgRel), 1)}</b></div>
          <div><span class="k">精力 / 压力</span><b>${Math.round(state.stats.energy)} / ${Math.round(state.stats.pressure)}</b></div>
        </div>
      </div>
      <div class="ed-actions">
        <button class="btn term" data-action="new-game-plus">新周目 · 继承收集</button>
        <button class="btn ghost" data-action="new-game">重新开始</button>
        <button class="btn ghost" data-action="open-gallery">查看结局图鉴</button>
        <button class="btn ghost" data-action="to-title">回到标题</button>
      </div>
    </div>
    <div class="ed-credits">陇江大学 · 2022 — 2026 · 由你书写</div>
  </div>`;
}

/* ==================== 假期 / 节点考试 ==================== */

export function transitionHTML(state: GameState, data: GameData): string {
  const holiday = data.holidays.find((h) => h.id === state.currentHolidayId);
  if (!holiday) return '';
  const transcript = state.transcript;
  const options = holiday.options
    .map(
      (option, index) => `<button class="holiday-option" data-action="choose-holiday" data-index="${index}">
        <span class="ho-title">${esc(option.text)}</span>
        <span class="ho-desc">${esc(option.desc)}</span>
        <span class="ho-arrow">→</span>
      </button>`
    )
    .join('');
  const winter = holiday.season === 'winter';
  const scene = winter ? 'home' : 'sports';
  return `<div class="report-screen transition-screen layer-shell"><div class="report-bg">${ART.sceneSVG(
    scene,
    winter ? 'night' : 'day',
    winter ? 'snow' : 'clear'
  )}</div>
  <div class="film-rail rail-top" aria-hidden="true"></div>
  <div class="report-inner holiday-inner">
    <div class="rp-kicker"><span class="rp-stamp">假期</span>${esc(holiday.kicker)} · 过渡段</div>
    <h1 class="rp-title">${esc(holiday.title)}</h1>
    <div class="rp-sub">${esc(holiday.intro)}</div>
    <div class="rp-sum">
      <div class="rp-box"><div class="k">上学期绩点</div><div class="v">${
        transcript ? rollHTML(transcript.gpa, 2) : '—'
      }</div></div>
      <div class="rp-box"><div class="k">累计绩点</div><div class="v">${rollHTML(state.cumulativeGpa, 2)}</div></div>
      <div class="rp-box"><div class="k">累计学分</div><div class="v">${rollHTML(state.totalCredits, 0)}</div></div>
      <div class="rp-box"><div class="k">精力 / 压力</div><div class="v small-v">${Math.round(state.stats.energy)} / ${Math.round(
        state.stats.pressure
      )}</div></div>
    </div>
    <div class="holiday-options">${options}</div>
    <div class="rp-note">假期选择会直接改变状态、经历账本和后续窗口的前置条件。</div>
  </div></div>`;
}

export function checkpointHTML(state: GameState, data: GameData): string {
  const cp = data.checkpoints.find((c) => c.id === state.checkpoint?.id);
  if (!cp) return planScreenHTML(state, data);
  const registered = cp.registrationFlag ? Boolean(state.flags[cp.registrationFlag]) : true;
  return `<div class="report-screen layer-shell"><div class="report-bg">${ART.sceneSVG('office', 'day', 'clear')}</div>
  <div class="film-rail rail-top" aria-hidden="true"></div>
  <div class="report-inner checkpoint-inner">
    <div class="rp-kicker"><span class="rp-stamp">考试</span>${esc(playerText(cp.kicker))} · 节点考试</div>
    <h1 class="rp-title">${esc(playerText(cp.title))}</h1>
    <div class="rp-sub">${esc(playerText(cp.description))}</div>
    <div class="cp-box">
      <div class="cp-row"><span>报名状态</span><b class="${registered ? 'ok' : 'warn'}">${registered ? '已报名' : '未报名'}</b></div>
      <div class="cp-row"><span>通过线</span><b>${cp.passScore} / ${cp.maxScore}</b></div>
      <div class="cp-row"><span>本周安排</span><b>已占用</b></div>
      <div class="cp-row"><span>参考指标</span><b>${cp.terms.map((t) => `${metricLabel(t.metric)}×${t.weight}`).join(' · ')}</b></div>
    </div>
    <div class="rp-note">${registered ? '考试结果由平时指标与临场状态共同决定；临场发挥会有起伏。' : '没有报名也可以进入流程，但会按缺考结算。'}</div>
    <div class="rp-foot">
      <button class="btn ghost" data-action="checkpoint-skip">放弃 / 缺考</button>
      <button class="btn term" data-action="checkpoint-take">参加考试 →</button>
    </div>
  </div></div>`;
}

export function checkpointResultHTML(state: GameState, data: GameData): string {
  const result = state.checkpoint?.result;
  const cp = data.checkpoints.find((c) => c.id === state.checkpoint?.id);
  if (!result || !cp) return checkpointHTML(state, data);
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const next = semester.hasMidterm && semester.midtermWeek === state.week
    ? '接下来是期中考试。'
    : semester.finalWeek === state.week
      ? '接下来是期末考试。'
      : '本周结束，进入下一周。';
  return `<div class="report-screen layer-shell"><div class="report-bg">${ART.sceneSVG('office', 'night', 'clear')}</div>
  <div class="film-rail rail-top" aria-hidden="true"></div>
  <div class="report-inner checkpoint-inner">
    <div class="rp-kicker"><span class="rp-stamp">结果</span>${esc(playerText(cp.kicker))}</div>
    <h1 class="rp-title">${esc(playerText(result.title))}</h1>
    <div class="cp-score ${result.passed ? 'pass' : 'fail'}">
      <span class="cps-num">${result.skipped ? '0' : rollHTML(result.score, 0)}</span>
      <span class="cps-label">${result.skipped ? '缺考' : result.passed ? '通过' : '未通过'}</span>
    </div>
    <div class="rp-note">${esc(result.text)}</div>
    <div class="rp-foot"><span class="hint">${next}</span><button class="btn term" data-action="checkpoint-continue">继续 →</button></div>
  </div></div>`;
}

/* ==================== 选课 ==================== */

export function courseSelectHTML(state: GameState, data: GameData): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const selection = semester.selection;
  if (!selection) return planScreenHTML(state, data);
  const options = selection.options
    .map((option) => {
      const courses = option.courseIds
        .map((id) => data.courses.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c));
      const credits = courses.reduce((sum, course) => sum + course.credits, 0);
      return `<button class="course-option" type="button" data-action="select-course" data-id="${esc(option.id)}">
        <div class="co-head"><b>${esc(playerText(option.name))}</b><span>${courses.length} 门 · ${credits} 学分</span></div>
        <div class="co-desc">${esc(playerText(option.desc))}</div>
        <div class="co-courses">${courses.map((course) => `<span>${esc(course.name)}</span>`).join('')}</div>
        ${option.effects ? planEffectsHTML(option.effects as Record<string, number | undefined>) : ''}
      </button>`;
    })
    .join('');
  return `<div class="report-screen layer-shell"><div class="report-bg">${ART.sceneSVG('classroom', 'day', 'clear')}</div>
  <div class="film-rail rail-top" aria-hidden="true"></div>
  <div class="report-inner course-select-inner">
    <div class="rp-kicker"><span class="rp-stamp">选课</span>${esc(semester.name)} · 学期初</div>
    <h1 class="rp-title">${esc(playerText(selection.title))}</h1>
    <div class="rp-sub">${esc(playerText(selection.prompt))}</div>
    <div class="course-options">${options}</div>
    <div class="rp-note">选课结果会决定本学期的课程与考试内容，选定后不能更改。</div>
  </div></div>`;
}

/* ==================== 账本 / 关系 ==================== */

export function ledgerModalHTML(state: GameState, data: GameData): string {
  const experiences = state.experiences.length
    ? state.experiences
        .map(
          (e) => `<div class="ledger-exp">
            <div><b>${esc(playerText(e.name))}</b><span class="le-type">${esc(experienceTypeLabel(e.type))}</span></div>
            <div class="le-meta">投入 ${e.weeks} 周 · 等级 ${e.level}/${data.experiences.find((d) => d.id === e.id)?.maxLevel ?? 3} · 简历加分 ${e.resumeWeight.toFixed(2)}</div>
          </div>`
        )
        .join('')
    : '<div class="save-empty">还没有形成可写入简历的经历。</div>';
  const ledgerRows = state.ledgerRecords.length
    ? state.ledgerRecords
        .map((r) => {
          const def = data.ledgers.find((l) => l.id === r.id);
          if (!def) return '';
          const text =
            def.visibleToPlayer === 'hidden'
              ? '内容未知'
              : r.status === 'settled'
                ? r.settleText ?? def.text
                : def.visibleToPlayer === 'full'
                  ? def.text
                  : '已记录，等待结算。';
          return `<div class="ledger-row ${r.status}">
            <div class="lr-top"><b>${esc(playerText(def.title))}</b><span>${esc(def.source)} · ${
              r.status === 'settled' ? '已结算' : '待结算'
            } · ${esc(settleAtLabel(def.settleAt))}</span></div>
            <div class="lr-text">${esc(playerText(text))}</div>
          </div>`;
        })
        .join('')
    : '<div class="save-empty">还没有触发延迟结算条目。</div>';
  const semesters = state.semesterRecords.length
    ? state.semesterRecords
        .map(
          (r) => `<tr><td>${esc(r.semesterName)}</td><td>${r.gpa.toFixed(2)}</td><td>${r.avg.toFixed(1)}</td><td>${
            r.credits
          }</td><td>${r.failed}</td><td>${r.cumulativeGpa.toFixed(2)}</td></tr>`
        )
        .join('')
    : '<tr><td colspan="6">还没有完成的学期。</td></tr>';
  const counter = (key: string): number => state.counters[key] ?? 0;
  const turn = turnOf(state);
  const promiseLabels: Record<string, string> = { open: '进行中', kept: '已兑现', missed: '已错过', broken: '已食言' };
  const promises = (state.promises ?? []).length
    ? (state.promises ?? [])
        .map((p) => {
          const remain = Math.max(0, p.dueTurn - turn);
          const meta = p.status === 'open' ? `${promiseLabels[p.status]} · 剩 ${remain} 周` : promiseLabels[p.status] ?? p.status;
          return `<div class="ledger-row ${p.status}">
            <div class="lr-top"><b>${esc(p.who)}</b><span>${esc(meta)}</span></div>
            <div class="lr-text">${esc(playerText(p.text))}</div>
          </div>`;
        })
        .join('')
    : '<div class="save-empty">还没有许下承诺。</div>';
  const memories = (state.memories ?? []).length
    ? (state.memories ?? [])
        .map(
          (m) => `<div class="ledger-row settled">
            <div class="lr-top"><b>${esc(playerText(m.title))}</b><span>章末记忆</span></div>
            <div class="lr-text">${esc(playerText(m.text))}</div>
            <div class="lr-text">回响：${esc(playerText(m.echo))}</div>
          </div>`
        )
        .join('')
    : '<div class="save-empty">还没有完成一个学期，记忆册是空的。</div>';
  const carried = (state.carriedMemories ?? []).length
    ? `<h3 class="ledger-h">二周目携带</h3><div class="ledger-list">${(state.carriedMemories ?? [])
        .map(
          (m) => `<div class="ledger-row settled">
            <div class="lr-top"><b>${esc(playerText(m.title))}</b><span>来自上一周目</span></div>
            <div class="lr-text">${esc(playerText(m.echo))}</div>
          </div>`
        )
        .join('')}</div>`
    : '';
  return overlayShell(`<div class="modal w880 ledger-modal layer-shell">
    <button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button>
    <div class="m-kicker">学业与经历</div>
    <h2>学业 / 经历账本</h2>
    <div class="ledger-summary">
      <span>累计绩点 <b>${state.cumulativeGpa.toFixed(2)}</b></span>
      <span>学分 <b>${state.totalCredits}</b></span>
      <span>四级 <b>${counter('cet4') || '—'}</b></span>
      <span>六级 <b>${counter('cet6') || '—'}</b></span>
      <span>考研准备 <b>${counter('kaoyanProgress')}</b></span>
      <span>科研 <b>${counter('research')}</b></span>
      <span>竞赛 <b>${counter('competition')}</b></span>
      <span>实习 <b>${counter('internshipCount')}</b></span>
      <span>录用通知 <b>${counter('offers')}</b></span>
    </div>
    <h3 class="ledger-h">经历条目</h3>
    <div class="ledger-exps">${experiences}</div>
    <h3 class="ledger-h">延迟结算账本</h3>
    <div class="ledger-list">${ledgerRows}</div>
    <h3 class="ledger-h">承诺账本</h3>
    <div class="ledger-list">${promises}</div>
    <h3 class="ledger-h">记忆册</h3>
    <div class="ledger-list">${memories}</div>
    ${carried}
    <h3 class="ledger-h">学期记录</h3>
    <div class="table-scroll"><table class="exam-table ledger-table">
      <thead><tr><th>学期</th><th>绩点</th><th>均分</th><th>学分</th><th>挂科</th><th>累计绩点</th></tr></thead>
      <tbody>${semesters}</tbody>
    </table></div>
    <div class="m-actions"><button class="btn" data-action="close-overlay">返回</button></div>
  </div>`);
}

const FRIEND_TIER_LABELS: [number, string][] = [
  [20, '请教学业'],
  [30, '外出游玩 / 组队'],
  [50, '代答'],
  [80, '代签 / 借钱'],
  [100, '结为挚友']
];
const LOVE_TIER_LABELS: [number, string][] = [
  [20, '邀请吃饭'],
  [30, '逛街'],
  [50, '赠送礼物'],
  [80, '约会 / 借钱'],
  [100, '表白成情侣']
];

function tierChips(value: number, tiers: [number, string][]): string {
  return tiers
    .map(
      ([need, label]) =>
        `<span class="rel-tier${value >= need ? ' on' : ''}" title="${esc(`${need}%：${label}`)}">${need}</span>`
    )
    .join('');
}

export function relationsModalHTML(state: GameState, data: GameData): string {
  const turn = turnOf(state);
  const inPlan = state.phase === 'plan';
  const typeLabel = (type: string): string => data.relations.types.find((t) => t.type === type)?.label ?? type;
  const loanCfg = data.config.relationships.loan;
  const specialActions = new Set(['become-best', 'dismiss-best', 'set-crush', 'confess', 'couple-time']);
  const cards = data.characters
    .filter((c) => c.relatable)
    .map((character) => {
      const rel = state.relationshipStates[character.id];
      if (!rel) return '';
      const romance = rel.romance ?? 0;
      const typeName = typeLabel(character.type);
      const roleText = character.role && character.role !== typeName ? `${typeName} · ${character.role}` : typeName;
      const silent = Math.max(0, turn - rel.lastContactTurn);
      const tags = [
        state.bestFriendId === character.id ? '挚友' : '',
        state.crushTargetId === character.id ? '暗恋目标' : '',
        state.partnerId === character.id ? '情侣' : ''
      ]
        .filter(Boolean)
        .map((tag) => `<span class="rel-tag">${tag}</span>`)
        .join('');
      const nextFriendTier = FRIEND_TIER_LABELS.find(([need]) => rel.affection < need)?.[0] ?? Infinity;
      const nextLoveTier = LOVE_TIER_LABELS.find(([need]) => romance < need)?.[0] ?? Infinity;
      const actions = data.relations.actions
        .filter((action) => {
          if (action.id === 'dismiss-best') return state.bestFriendId === character.id;
          if (action.id === 'confess') return state.crushTargetId === character.id;
          if (action.id === 'set-crush') return state.crushTargetId === character.id || romance >= data.config.relationships.loveTiers.date;
          if (action.id === 'become-best') return state.bestFriendId === character.id || rel.affection >= data.config.relationships.friendTiers.best;
          if (action.id === 'couple-time') return state.partnerId === character.id;
          if (specialActions.has(action.id)) return false;
          // 阈值动作只显示已解锁的与下一档未解锁的，避免卡片堆满按钮。
          if (action.kind === 'friend' && action.minFriend !== undefined) {
            return rel.affection >= action.minFriend || action.minFriend === nextFriendTier;
          }
          if (action.kind === 'love' && action.minLove !== undefined) {
            return romance >= action.minLove || action.minLove === nextLoveTier;
          }
          return true;
        })
        .map((action) => {
          const status = relationActionStatus(state, data, character.id, action.id);
          return `<button class="btn tiny" data-action="relation-act" data-char="${esc(character.id)}" data-id="${esc(action.id)}" ${
            status.allowed ? '' : 'disabled'
          } title="${esc(status.reason)}">${esc(action.name)}</button>`;
        })
        .join('');
      const limit = loanLimitFor(state, data, character.id);
      const pending = state.loans.find((loan) => loan.lenderId === character.id && loan.status === 'pending');
      let loanHTML = '';
      if (pending) {
        const dueSemester = data.semesters[Math.floor(pending.dueTurn / 16)];
        const dueWeek = pending.dueTurn % 16;
        const canRepay = inPlan && state.stats.money >= pending.amount;
        loanHTML = `<div class="rel-loan due"><span>欠 ${pending.amount} 元 · ${
          dueSemester ? esc(dueSemester.shortName) : ''
        }第 ${dueWeek} 周到还</span><button class="btn tiny" data-action="relation-repay" data-loan="${esc(
          pending.id
        )}" ${canRepay ? '' : 'disabled'} title="${canRepay ? '归还这笔借款' : '钱不够，暂不能还款'}">还款</button></div>`;
      } else if (limit > 0) {
        const amounts = [100, 300, 500].filter((amount) => amount <= limit);
        loanHTML = `<div class="rel-loan"><span>可借 ${limit} 元</span>${amounts
          .map(
            (amount) =>
              `<button class="btn tiny" data-action="relation-borrow" data-char="${esc(character.id)}" data-amount="${amount}">借 ${amount}</button>`
          )
          .join('')}</div>`;
      } else if (
        state.stats.fame <= loanCfg.minFame &&
        (rel.affection >= data.config.relationships.friendTiers.proxy ||
          (state.crushTargetId === character.id && romance >= data.config.relationships.loveTiers.date))
      ) {
        loanHTML = '<div class="rel-loan warn">名声过低，无法借钱</div>';
      }
      return `<div class="rel-card">
        <div class="rel-head">
          <span class="rel-avatar"><img src="${ART.portraitSrc(
            character.id
          )}" alt="" draggable="false" loading="eager" decoding="async" /></span>
          <b>${esc(character.id === 'lover' ? state.loverName : character.name)}</b><span>${esc(
            roleText
          )}</span>
        </div>
        ${tags ? `<div class="rel-tags">${tags}</div>` : ''}
        <div class="rel-bars four">
          <span>友情 <i><b style="width:${rel.affection}%"></b></i>${Math.round(rel.affection)}</span>
          <span>爱情 <i class="romance"><b style="width:${romance}%"></b></i>${Math.round(romance)}</span>
          <span>信任 <i><b style="width:${rel.trust}%"></b></i>${Math.round(rel.trust)}</span>
          <span>张力 <i class="tension"><b style="width:${rel.tension}%"></b></i>${Math.round(rel.tension)}</span>
        </div>
        <div class="rel-tiers">
          <div class="rel-tier-row"><em>友</em>${tierChips(rel.affection, FRIEND_TIER_LABELS)}</div>
          <div class="rel-tier-row"><em>爱</em>${tierChips(romance, LOVE_TIER_LABELS)}</div>
        </div>
        <div class="rel-meta">距上次联系 ${silent} 周 · ${rel.lastContactTurn >= turn ? '本周已联系' : '本周可联系'}</div>
        <div class="rel-actions">${actions}</div>
        ${loanHTML}
      </div>`;
    })
    .join('');
  return overlayShell(`<div class="modal w880 rel-modal layer-life">
    <button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button>
    <h2>关系网络</h2>
    <div class="rp-note">友情 20/30/50/80/100 解锁请教学业、外出、代答、代签与挚友；爱情 20/30/50/80/100 解锁吃饭、逛街、赠礼、约会与表白。暗恋目标与情侣都只能有一位。${
      inPlan ? '' : '当前阶段不能联系他人，回到每周计划后可操作。'
    }</div>
    <div class="rel-grid">${cards}</div>
    <div class="m-actions"><button class="btn" data-action="close-overlay">返回</button></div>
  </div>`);
}

/* ==================== 道具 / 商店 / 校园 ==================== */

export type ItemsTab = 'shop' | 'bag' | 'campus' | 'checklist';

function itemLimitText(state: GameState, item: ItemDef): string {
  const parts: string[] = [];
  if (item.dailyLimit) {
    const left = Math.max(0, item.dailyLimit - itemUsageCount(state, item.id));
    parts.push(`本周可用 ${left}/${item.dailyLimit}`);
  }
  if (item.targetWeeklyLimit) parts.push(`同一对象每周 ${item.targetWeeklyLimit} 次`);
  return parts.join(' · ');
}

function itemShopCard(state: GameState, item: ItemDef): string {
  const owned = itemCount(state, item.id);
  const uniqueBlocked = Boolean((item.unique || item.permanent) && owned > 0);
  const poor = state.stats.money < item.price;
  const disabled = uniqueBlocked || poor;
  return `<div class="item-card">
    <div class="item-head"><b>${esc(item.name)}</b><span>¥${item.price}</span></div>
    <div class="item-desc">${esc(item.desc)}</div>
    <div class="item-foot">
      <span>持有 ${owned}</span>
      <button class="btn tiny" data-action="buy-item" data-id="${esc(item.id)}" ${
        disabled ? 'disabled' : ''
      } title="${uniqueBlocked ? '已经持有一个了' : poor ? '小钱钱不够' : '购买后进入背包'}">购买</button>
    </div>
  </div>`;
}

function itemBagCard(state: GameState, data: GameData, item: ItemDef): string {
  const count = itemCount(state, item.id);
  const usable = ['drink', 'food', 'gift'].includes(item.kind);
  const limit = itemLimitText(state, item);
  let actions = '';
  if (usable && item.giftTarget) {
    const targets = data.characters.filter((character) => isGiftableTarget(data, character.id, item.giftTarget!));
    actions = targets
      .map((character) => {
        const status = itemActionStatus(state, data, item.id, character.id);
        return `<button class="btn tiny" data-action="use-item" data-id="${esc(item.id)}" data-char="${esc(
          character.id
        )}" ${status.allowed ? '' : 'disabled'} title="${esc(status.reason)}">送 ${esc(character.name)}</button>`;
      })
      .join('');
    if (!actions) actions = '<span class="item-hint">暂时没有合适的赠送对象</span>';
  } else if (usable) {
    const status = itemActionStatus(state, data, item.id);
    actions = `<button class="btn tiny" data-action="use-item" data-id="${esc(item.id)}" ${
      status.allowed ? '' : 'disabled'
    } title="${esc(status.reason)}">使用</button>`;
  } else {
    const hints: Record<string, string> = {
      equipment: item.id === 'earphone' ? '四六级自动检查，永久携带' : '前往丽泽楼上机时自动消耗',
      card: '在校园页的教师窗口使用',
      key: '在校园页探索老教学楼时使用',
      ticket: '在校园页约人看演唱会，或送给男性朋友',
      confession: '选定暗恋目标后，表白时自动使用'
    };
    actions = `<span class="item-hint">${esc(hints[item.kind] ?? '需要在对应场景使用')}</span>`;
  }
  return `<div class="item-card">
    <div class="item-head"><b>${esc(item.name)}</b><span>×${count}</span></div>
    <div class="item-desc">${esc(item.desc)}</div>
    ${limit ? `<div class="item-limit">${esc(limit)}</div>` : ''}
    <div class="item-targets">${actions}</div>
  </div>`;
}

function buildingTargets(data: GameData, action: BuildingActionDef): GameData['characters'] {
  if (!action.target) return [];
  return data.characters.filter((character) => {
    if (!character.relatable) return false;
    if (character.type === 'family' || character.type === 'mentor' || character.type === 'lover') return false;
    if (action.target === 'femaleFriend') return character.gender === 'female';
    if (action.target === 'maleFriend') return character.gender === 'male';
    return true;
  });
}

function buildingTargetSelect(data: GameData, action: BuildingActionDef, current?: string): string {
  const targets = buildingTargets(data, action);
  if (!targets.length) return '';
  return `<select class="bld-select" data-role="loc-target" aria-label="选择对象">${targets
    .map(
      (character) =>
        `<option value="${esc(character.id)}" ${character.id === current ? 'selected' : ''}>${esc(
          character.name
        )}</option>`
    )
    .join('')}</select>`;
}

function buildingCompanionSelect(action: BuildingActionDef, current = 0): string {
  if (!action.companions) return '';
  const values: number[] = [];
  for (let n = action.companions.min; n <= action.companions.max; n += 1) values.push(n);
  return `<select class="bld-select" data-role="loc-companions" aria-label="选择结伴人数">${values
    .map((n) => `<option value="${n}" ${n === current ? 'selected' : ''}>${n} 人</option>`)
    .join('')}</select>`;
}

function buildingPlanActionHTML(
  state: GameState,
  data: GameData,
  building: BuildingDef,
  action: BuildingActionDef
): string {
  const targets = buildingTargets(data, action);
  const targetSelect = buildingTargetSelect(data, action, targets[0]?.id);
  const companionSelect = buildingCompanionSelect(action);
  const controls = ([0, 1] as const)
    .map((slot) => {
      const current = state.planLocations[slot];
      const isCurrent = current?.buildingId === building.id && current.actionId === action.id;
      if (isCurrent) {
        return `<button class="btn tiny on" data-action="clear-location" data-slot="${slot}" title="移除这个地点的安排">已安排${
          slot === 0 ? '主' : '副'
        }计划 · 移除</button>`;
      }
      const companions = action.companions?.min ?? 0;
      const status = planLocationStatus(
        state,
        data,
        slot,
        building.id,
        action.id,
        companions,
        targets[0]?.id
      );
      return `<button class="btn tiny" data-action="assign-location" data-building="${esc(
        building.id
      )}" data-loc-action="${esc(action.id)}" data-slot="${slot}" ${
        status.allowed ? '' : 'disabled'
      } title="${esc(status.reason)}">${slot === 0 ? '主计划' : '副计划'}</button>`;
    })
    .join('');
  const hint = state.selected.length
    ? `当前计划：${state.selected
        .map((id, index) => `${index === 0 ? '主' : '副'} ${data.plans.find((p) => p.id === id)?.name ?? id}`)
        .join(' · ')}`
    : '先在周计划里放入主 / 副计划，再回来选地点。';
  return `<div class="bld-action">
    <div class="bld-action-head"><b>${esc(action.name)}</b><span>${esc(
      action.efficiency ? `${Math.round(action.efficiency * 100)}%` : action.pressureEfficiency ? '85–100%' : ''
    )}</span></div>
    <div class="bld-action-desc">${esc(action.desc)}</div>
    <div class="bld-controls">${companionSelect}${targetSelect}${controls}</div>
    <div class="bld-hint">${esc(hint)}</div>
  </div>`;
}

function buildingActionHTML(
  state: GameState,
  data: GameData,
  building: BuildingDef,
  action: BuildingActionDef
): string {
  if (action.kind === 'plan') return buildingPlanActionHTML(state, data, building, action);
  if (action.kind === 'unsupported') {
    return `<div class="bld-action locked">
      <div class="bld-action-head"><b>${esc(action.name)}</b><span>未开放</span></div>
      <div class="bld-action-desc">${esc(action.unavailableReason ?? action.desc)}</div>
    </div>`;
  }
  if (action.kind === 'link') {
    const label = action.link === 'shop' ? '打开超市' : '打开关系网络';
    return `<div class="bld-action">
      <div class="bld-action-head"><b>${esc(action.name)}</b><span>入口</span></div>
      <div class="bld-action-desc">${esc(action.desc)}</div>
      <div class="bld-controls"><button class="btn tiny" data-action="building-link" data-link="${esc(
        action.link ?? ''
      )}">${label}</button></div>
    </div>`;
  }
  const targets = buildingTargets(data, action);
  const targetSelect = buildingTargetSelect(data, action, targets[0]?.id);
  const status = buildingActionStatus(state, data, building.id, action.id, targets[0]?.id);
  return `<div class="bld-action">
    <div class="bld-action-head"><b>${esc(action.name)}</b><span>${
      action.weeklyLimit ? `每周 ${action.weeklyLimit} 次` : ''
    }</span></div>
    <div class="bld-action-desc">${esc(action.desc)}</div>
    <div class="bld-controls">${targetSelect}<button class="btn tiny" data-action="building-act" data-building="${esc(
      building.id
    )}" data-loc-action="${esc(action.id)}" ${
      status.allowed ? '' : 'disabled'
    } title="${esc(status.reason)}">执行</button></div>
    ${status.allowed ? '' : `<div class="bld-hint">${esc(status.reason)}</div>`}
  </div>`;
}

/** 13 个可交互建筑的入口；同一份数据同时供校园标签与地图入口使用。 */
export function buildingsGridHTML(state: GameState, data: GameData): string {
  return `<div class="bld-grid">${BUILDINGS.map(
    (building) => `<section class="bld-card campus-card">
      <div class="bld-head"><b>${esc(building.name)}</b><span>${esc(building.area)}</span></div>
      <div class="bld-desc">${esc(building.desc)}</div>
      <div class="bld-actions">${building.actions
        .map((action) => buildingActionHTML(state, data, building, action))
        .join('')}</div>
    </section>`
  ).join('')}</div>`;
}

export function itemsModalHTML(state: GameState, data: GameData, tab: ItemsTab): string {
  const tabButton = (id: ItemsTab, label: string): string =>
    `<button class="btn tiny${tab === id ? ' on' : ''}" data-action="item-tab" data-value="${id}" ${
      tab === id ? 'aria-pressed="true"' : ''
    }>${label}</button>`;
  let body = '';
  if (tab === 'shop') {
    const shop = data.items.filter((item) => item.purchasable !== false && !item.hidden);
    body = `<div class="item-grid">${shop.map((item) => itemShopCard(state, item)).join('')}</div>
      <div class="rp-note">购买后自动进入背包，不会立刻消耗。小钱钱：¥${Math.round(
        state.stats.money
      ).toLocaleString('zh-CN')}。</div>`;
  } else if (tab === 'bag') {
    const owned = data.items.filter((item) => itemCount(state, item.id) > 0);
    body = owned.length
      ? `<div class="item-grid">${owned.map((item) => itemBagCard(state, data, item)).join('')}</div>`
      : '<div class="pd-empty">背包是空的。先去超市看看。</div>';
  } else if (tab === 'checklist') {
    body = `<div class="checklist-intro">清单项不占用计划卡。校园跑每周一次，累计 7 次有奖励；早晚自习在军训结束后至第 12 周开放。</div>
      <div class="checklist-grid">${checklistStatus(state, data)
        .map(
          (item) => `<div class="checklist-card ${item.allowed ? '' : 'locked'}">
            <div class="ch-head"><b>${esc(item.name)}</b><span>${esc(item.progress)}</span></div>
            <div class="ch-desc">${esc(item.desc)}</div>
            <div class="ch-foot">
              <span class="ch-progress">${item.allowed ? '本周可完成' : esc(item.reason)}</span>
              <button class="btn tiny" data-action="checklist-item" data-id="${item.id}" ${
                item.allowed ? '' : 'disabled'
              } title="${esc(item.reason || item.desc)}">完成</button>
            </div>
          </div>`
        )
        .join('')}</div>`;
  } else {
    const last = state.lastDice;
    body = `${buildingsGridHTML(state, data)}
      ${
        last
          ? `<div class="dice-note">最近一次骰子：${esc(last.title)} · ${last.dice.join(' + ')} = ${
              last.total
            } · ${esc(last.outcome)}</div>`
          : '<div class="rp-note">建筑是周计划的地点层：先选主 / 副计划，再回来把计划安排到具体建筑。骰子使用真实随机，结果会写入周志。</div>'
      }`;
  }
  return overlayShell(`<div class="modal w1100 items-modal layer-life">
    <button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button>
    <h2>道具与校园</h2>
    <div class="item-tabs">
      ${tabButton('shop', '超市')}
      ${tabButton('bag', `背包 ${Object.values(state.inventory).filter((n) => n > 0).length}`)}
      ${tabButton('campus', '校园地图')}
      ${tabButton('checklist', '学期清单')}
    </div>
    ${body}
    <div class="m-actions"><button class="btn" data-action="close-overlay">返回</button></div>
  </div>`);
}

/* ==================== 浮层 ==================== */

function metaLine(info: SaveSlotInfo): string {
  if (!info.exists) return '<span class="save-empty">空存档位</span>';
  if (info.corrupt) {
    const label =
      info.reason === 'unsupported'
        ? '存档版本比当前程序更新，请升级后再读取'
        : info.error ?? '存档损坏';
    return `<span class="save-empty">${esc(label)}</span>`;
  }
  if (!info.meta) return '<span class="save-empty">无可读内容</span>';
  const gpa = info.meta.gpa == null ? '' : ` · 绩点 ${info.meta.gpa.toFixed(2)}`;
  return `${esc(info.meta.semesterName ?? '')} · 第 ${info.meta.week} 周 · ${phaseLabel(info.meta.phase)}${gpa} · ${formatTime(
    info.savedAt
  )}`;
}

export function savesModalHTML(
  saves: SaveList | null,
  hasGame: boolean,
  feedback: string
): string {
  const rows: string[] = [];
  const auto = saves?.auto;
  if (auto) {
    rows.push(`<div class="save-slot auto">
      <div class="ss-main">
        <div class="ss-title">自动存档 <span class="badge auto-badge">自动</span></div>
        <div class="ss-meta">${metaLine(auto)}</div>
      </div>
      <div class="ss-actions">
        ${auto.exists && !auto.corrupt ? '<button class="btn small" data-action="load-save" data-slot="auto">读取</button>' : ''}
        ${auto.corrupt ? '<button class="btn small ghost" data-action="delete-save" data-slot="auto">删除</button>' : ''}
      </div>
    </div>`);
  }
  for (const slot of [1, 2, 3] as const) {
    const info = saves?.slots.find((s) => s.slot === slot);
    rows.push(`<div class="save-slot ${info?.corrupt ? 'corrupt' : ''}">
      <div class="ss-main">
        <div class="ss-title">${slotLabel(slot)} <span class="badge">0${slot}</span>${
          info?.corrupt
            ? `<span class="badge warn-badge">${info.reason === 'unsupported' ? '版本过新' : '损坏'}</span>`
            : ''
        }</div>
        <div class="ss-meta">${info ? metaLine(info) : '空存档位'}</div>
      </div>
      <div class="ss-actions">
        ${hasGame ? `<button class="btn small" data-action="save-slot" data-slot="${slot}">${
          info?.exists ? '覆盖' : '保存'
        }</button>` : ''}
        ${info?.exists && !info.corrupt ? `<button class="btn small ghost" data-action="load-save" data-slot="${slot}">读取</button>` : ''}
        ${info?.exists ? `<button class="btn small plain" data-action="delete-save" data-slot="${slot}">删除</button>` : ''}
      </div>
    </div>`);
  }
  return overlayShell(`<div class="modal w620 layer-shell saves-modal">
    <button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button>
    <h2>存档与读取</h2>
    <p class="m-sub">自动存档只保留最近一份；想保留节点，请存到手动档位。</p>
    <div class="feedback">${esc(feedback)}</div>
    ${rows.join('')}
    <div class="save-note">存档会自动写入本机；读取时会校验版本并兼容旧档。损坏的存档不会导致游戏崩溃。</div>
  </div>`);
}

export interface UpdatePanelState {
  currentVersion: string;
  lastCheckAt: number;
  checking: boolean;
  result: UpdateCheckResult | null;
}

function updateSectionHTML(settings: GameSettings, info: AppInfo | null, update: UpdatePanelState | null): string {
  const current = update?.currentVersion || info?.version || '—';
  const result = update?.result ?? null;
  const interval = settings.updateCheckIntervalDays;
  const intervals: number[] = (UPDATE_INTERVAL_OPTIONS as readonly number[]).includes(interval)
    ? [...UPDATE_INTERVAL_OPTIONS]
    : [...UPDATE_INTERVAL_OPTIONS, interval].sort((a, b) => a - b);
  const lastCheck = update?.lastCheckAt ? formatTime(update.lastCheckAt) : '尚未检查';
  const release = result?.status === 'update' ? result.release : null;

  let status = '';
  if (update?.checking) {
    status = '<div class="update-status checking">正在向 GitHub 查询最新版本…</div>';
  } else if (release) {
    status = `<div class="update-card">
      <div class="uc-line"><span>当前版本</span><b>v${esc(current)}</b></div>
      <div class="uc-line"><span>最新版本</span><b class="uc-new">v${esc(release.version)}</b></div>
      <div class="uc-notes">${esc(release.notes || '该版本没有提供更新说明。')}</div>
      <div class="uc-actions">
        <button class="btn small" data-action="open-update-download" data-url="${esc(release.downloadUrl)}">打开下载页</button>
        <button class="btn small ghost" data-action="open-update-page" data-url="${esc(release.url)}">查看更新说明</button>
      </div>
    </div>`;
  } else if (result?.status === 'current') {
    status = `<div class="update-status ok">已是最新版本${result.release ? `（v${esc(result.release.version)}）` : ''}。</div>`;
  } else if (result?.status === 'error') {
    status = '<div class="update-status muted">检查失败，已静默处理，不影响游戏。可以之后再试。</div>';
  } else if (result?.status === 'skipped') {
    status = `<div class="update-status muted">距上次检查不足 ${interval} 天，已跳过自动检查。</div>`;
  }

  return `<div class="m-section update-section">
    <h3>更新</h3>
    <div class="set-row">
      <div class="set-label">自动检查更新<span class="set-hint">启动后在后台检查，不打断游戏</span></div>
      <div class="set-ctrl">
        <button type="button" class="switch ${settings.autoCheckUpdates ? 'on' : ''}" role="switch" aria-checked="${
          settings.autoCheckUpdates ? 'true' : 'false'
        }" aria-label="自动检查更新" data-action="set-auto-update" data-value="${
          settings.autoCheckUpdates ? 'off' : 'on'
        }">
          <span class="switch-track" aria-hidden="true"><span class="switch-knob"></span></span>
          <span class="switch-state">${settings.autoCheckUpdates ? '已开启' : '已关闭'}</span>
        </button>
      </div>
    </div>
    <div class="set-row">
      <div class="set-label">检查间隔</div>
      <div class="set-ctrl">
        <select class="set-select" data-setting="updateCheckIntervalDays" aria-label="自动检查间隔">
          ${intervals
            .map(
              (days) =>
                `<option value="${days}" ${days === interval ? 'selected' : ''}>每 ${days} 天</option>`
            )
            .join('')}
        </select>
      </div>
    </div>
    <div class="update-meta">当前版本 v${esc(current)} · 上次检查：${esc(lastCheck)}</div>
    ${status}
    <div class="set-actions">
      <button class="btn small ghost" data-action="check-updates" ${update?.checking ? 'disabled' : ''}>${
        update?.checking ? '检查中…' : '立即检查更新'
      }</button>
      <button class="btn small ghost" data-action="open-update-page" data-url="${esc(UPDATE_REPO_URL)}">打开项目页</button>
    </div>
  </div>`;
}

export function settingsModalHTML(
  settings: GameSettings,
  info: AppInfo | null,
  zoom = 1,
  update: UpdatePanelState | null = null
): string {
  const slider = (key: keyof GameSettings, label: string, min: number, max: number, value: number, hint = ''): string =>
    `<div class="set-row">
      <label class="set-label" for="set-${key}">${label}</label>
      <div class="set-ctrl">
        <input id="set-${key}" type="range" data-setting="${key}" aria-label="${label}" min="${min}" max="${max}" value="${value}" />
        <span class="set-val" data-setting-value="${key}">${value}</span>
        ${hint ? `<span class="set-hint">${hint}</span>` : ''}
      </div>
    </div>`;
  return overlayShell(`<div class="modal w620 layer-shell settings-modal">
    <button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button>
    <h2>设置</h2>
    <p class="m-sub">修改立即生效，并单独保存在本机。</p>
    <div class="m-section">
      <h3>声音</h3>
      ${slider('master', '总音量', 0, 100, settings.master)}
      ${slider('bgm', '背景音乐', 0, 100, settings.bgm)}
      ${slider('sfx', '操作与音效', 0, 100, settings.sfx)}
    </div>
    <div class="m-section">
      <h3>阅读</h3>
      ${slider('textSpeed', '文字速度', 20, 60, settings.textSpeed, '字/秒')}
      <div class="set-row">
        <div class="set-label">动态效果</div>
        <div class="set-ctrl">
          <div class="seg" role="group" aria-label="动态效果">
            <button data-action="set-motion" data-value="on" aria-pressed="${settings.reducedMotion ? 'false' : 'true'}" class="${settings.reducedMotion ? '' : 'on'}">正常</button>
            <button data-action="set-motion" data-value="off" aria-pressed="${settings.reducedMotion ? 'true' : 'false'}" class="${settings.reducedMotion ? 'on' : ''}">减少动态</button>
          </div>
        </div>
      </div>
    </div>
    <div class="m-section">
      <h3>界面缩放</h3>
      <div class="set-row">
        <div class="set-label">缩放比例<span class="set-hint">组合键：Ctrl + / Ctrl − / Ctrl 0</span></div>
        <div class="set-ctrl">
          <div class="seg" role="group" aria-label="界面缩放">
            <button data-action="zoom-out" aria-label="缩小界面">−</button>
            <button data-action="zoom-reset" aria-label="恢复 100% 缩放" class="${Math.abs(zoom - 1) < 0.05 ? 'on' : ''}">${Math.round(
              zoom * 100
            )}%</button>
            <button data-action="zoom-in" aria-label="放大界面">+</button>
          </div>
        </div>
      </div>
    </div>
    ${updateSectionHTML(settings, info, update)}
    <div class="m-section sys-section">
      <h3>系统</h3>
      <div class="sys-info">
        <div class="sys-row">
          <span class="sys-k">存档目录</span>
          <code class="sys-path" title="${esc(info?.userDataPath ?? '(未知)')}">${esc(info?.userDataPath ?? '(未知)')}</code>
        </div>
      </div>
      <div class="set-actions">
        <button class="btn small ghost" data-action="open-save-folder">打开存档目录</button>
        <button class="btn small ghost" data-action="toggle-fullscreen">切换全屏 (F11)</button>
      </div>
    </div>
    <div class="m-actions"><button class="btn" data-action="close-overlay">返回</button></div>
  </div>`);
}

/**
 * 结局没有单独的 CG/角色字段，按路线标签选一位代表人物做档案缩略图。
 * 解锁卡显示该路线的角色，未解锁卡保持封存态，不伪造人物信息。
 */
const ENDING_PORTRAIT_TAGS: Array<[string[], string]> = [
  [['lover'], 'lover'],
  [['relation', 'home'], 'mom'],
  [['org', 'job'], 'zhou'],
  [['transfer'], 'su'],
  [['baoyan', 'kaoyan', 'research', 'abroad', 'civil'], 'teacher'],
  [['delay', 'dropout', 'health', 'alone', 'gap', 'ordinary'], 'chen']
];

function endingPortrait(tags: string[]): string {
  for (const [keys, portrait] of ENDING_PORTRAIT_TAGS) {
    if (tags.some((tag) => keys.includes(tag))) return portrait;
  }
  return 'chen';
}

export function galleryModalHTML(endings: Record<string, EndingRecord>, data: GameData): string {
  const got = Object.keys(endings).length;
  const cards = data.endings
    .map((ending, index) => {
      const record = endings[ending.id];
      const shot = record
        ? `<div class="gc-shot"><img src="${ART.portraitSrc(
            endingPortrait(ending.tags)
          )}" alt="" draggable="false" loading="eager" decoding="async" /></div>`
        : '<div class="gc-shot is-locked"><span class="gc-redact">封存</span></div>';
      return `<div class="gal-card ${record ? '' : 'locked'}">
        ${shot}
        <span class="gc-bar" style="${record ? '' : 'background:var(--line)'}"></span>
        <span class="gc-num">结局 ${String(index + 1).padStart(2, '0')}</span>
        <div class="gc-title">${record ? esc(playerText(ending.title)) : '未解锁'}</div>
        <div class="gc-desc">${esc(playerText(ending.hint))}</div>
        <div class="gc-date">${record ? esc(record.date) : '—'}</div>
      </div>`;
    })
    .join('');
  return overlayShell(`<div class="modal w880 layer-shell gallery-modal">
    <button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button>
    <h2>结局图鉴</h2>
    <div class="gal-progress"><span>已收集 ${got} / ${data.endings.length}</span><span class="gbar"><i style="width:${
      (got / data.endings.length) * 100
    }%"></i></span></div>
    <div class="gal-grid">${cards}</div>
  </div>`);
}

export function backlogModalHTML(lines: { who: string; text: string }[]): string {
  const items = lines.length
    ? lines
        .map((line) => `<div class="bl-item"><span class="bl-who">${esc(line.who)}</span><span class="bl-txt">${esc(line.text)}</span></div>`)
        .join('')
    : '<div class="save-empty">还没有可以回看的对白。</div>';
  return overlayShell(`<div class="modal w620 layer-life backlog-modal">
    <button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button>
    <div class="m-kicker">对话记录</div>
    <h2>回看</h2>
    <div class="backlog-list">${items}</div>
    <div class="m-actions"><button class="btn" data-action="close-overlay">返回</button></div>
  </div>`);
}

export function confirmModalHTML(title: string, body: string, confirmText: string): string {
  return overlayShell(`<div class="modal w520 layer-shell confirm-modal">
    <div class="m-kicker">确认</div>
    <h2>${esc(title)}</h2>
    <div class="result-body">${esc(body)}</div>
    <div class="m-actions">
      <button class="btn ghost" data-action="confirm-no">取消</button>
      <button class="btn term" data-action="confirm-yes">${esc(confirmText)}</button>
    </div>
  </div>`);
}

/** 返回主界面的三选项确认：保存并返回 / 不保存返回 / 取消。 */
export function returnConfirmModalHTML(dirty: boolean, position: string, error = ''): string {
  const where = position ? `当前进度：${esc(position)}。` : '';
  return overlayShell(`<div class="modal w520 layer-shell confirm-modal return-confirm-modal">
    <div class="m-kicker">返回主界面</div>
    <h2>返回主界面？</h2>
    <div class="result-body">${where}<br />${
      dirty ? '有尚未写入自动存档的进度。' : '当前进度已写入自动存档。'
    }返回后可从主界面「继续上次进度」回到这里。</div>
    ${error ? `<div class="feedback warn">${esc(error)}</div>` : ''}
    <div class="m-actions m-actions-three">
      <button class="btn ghost" data-action="return-cancel">取消</button>
      <button class="btn ghost" data-action="return-discard">不保存返回</button>
      <button class="btn term" data-action="return-save">保存并返回</button>
    </div>
  </div>`);
}

/** 发现新版本时的非阻断提示：只读展示版本与说明摘要，并给出下载入口。 */
export function updateModalHTML(result: UpdateCheckResult, repoUrl: string): string {
  const release = result.release;
  if (!release) return '';
  return overlayShell(`<div class="modal w620 layer-shell update-modal">
    <button class="modal-close" data-action="close-overlay" aria-label="稍后再说">×</button>
    <div class="m-kicker">发现新版本</div>
    <h2>v${esc(release.version)} 已发布</h2>
    <p class="m-sub">当前版本 v${esc(result.currentVersion)} · 最新版本 v${esc(release.version)}</p>
    <div class="update-notes">${esc(release.notes || '该版本没有提供更新说明。')}</div>
    <div class="m-actions">
      <button class="btn ghost" data-action="close-overlay">稍后</button>
      <button class="btn ghost" data-action="open-update-page" data-url="${esc(release.url)}">查看更新说明</button>
      <button class="btn term" data-action="open-update-download" data-url="${esc(release.downloadUrl)}">打开下载页</button>
    </div>
    <div class="update-repo">项目页：<button class="link-btn" data-action="open-update-page" data-url="${esc(
      repoUrl
    )}">${esc(repoUrl.replace('https://', ''))}</button></div>
  </div>`);
}

export function gameShell(state: GameState, data: GameData, inner: string): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const season = semester.season === 'spring' ? 'spring' : 'autumn';
  return `<div class="game-shell layer-op season-${season} year-${semester.academicYear}" data-season="${season}" data-year="${
    semester.academicYear
  }" data-phase="${state.phase}" style="position:absolute;inset:0">
    <div id="topbar">${topbarHTML(state, data)}</div>
    ${inner}
    <div id="bottombar">${bottombarHTML(state, data)}</div>
  </div>`;
}

import { ART } from './art';
import badgeMarkUrl from './assets/brand/badge_simple_reverse_64.png';
import type { GameData, GameState, Phase, StatDiff } from '../shared/gameTypes';
import { gradeLetter, pressureLabel } from '../core/engine';

export const esc = (value: unknown): string =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export const fmtSigned = (value: number): string => {
  if (Math.abs(value) < 0.05) return '0';
  const rounded = Math.round(value * 10) / 10;
  return (rounded > 0 ? '+' : '') + rounded;
};

export const moneyText = (value: number): string => {
  const rounded = Math.round(value);
  return (rounded < 0 ? '-¥' : '¥') + Math.abs(rounded);
};

export const renderText = (text: string, loverName: string): string =>
  String(text ?? '').split('{{lover}}').join(loverName);

/** 把数据里残留的英文缩写换成玩家能直接读懂的中文。 */
const PLAYER_TERMS: [RegExp, string][] = [
  [/CET-4/gi, '四级'],
  [/CET-6/gi, '六级'],
  [/\boffers?\b/gi, '录用通知'],
  [/\bGPA\b/gi, '绩点'],
  [/\bMOCK\b/gi, '模拟'],
  [/\bKAOYAN\b/gi, '考研'],
  [/\bAUTUMN\b/gi, '秋季'],
  [/\bSPRING\b/gi, '春季'],
  [/\bSUMMER\b/gi, '夏季'],
  [/\bWINTER\b/gi, '冬季'],
  [/\bgap\b/gi, '空档年']
];

export const playerText = (text: string): string =>
  PLAYER_TERMS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), String(text ?? ''));

/** 颜色档位与字母等级共用同一套阈值，避免「显示 B 却用 A 色」。 */
export const gradeClass = (score: number): string => {
  const letter = gradeLetter(score);
  if (letter.startsWith('A')) return 'g-A';
  if (letter.startsWith('B')) return 'g-B';
  if (letter.startsWith('C') || letter === 'D') return 'g-C';
  return 'g-F';
};

export const experienceTypeLabel = (type: string): string =>
  ({
    internship: '实习',
    competition: '竞赛',
    research: '科研',
    club: '社团',
    volunteer: '志愿',
    language: '语言'
  } as Record<string, string>)[type] ?? type;

export const settleAtLabel = (point: string): string =>
  ({
    juniorSpring: '大三下结算',
    seniorFall: '大四上结算',
    graduation: '毕业结算'
  } as Record<string, string>)[point] ?? point;

export const metricLabel = (metric: string): string =>
  ({
    gpa: '绩点',
    'stat.focus': '专注',
    'stat.energy': '精力',
    'stat.pressure': '压力',
    'counter.english': '英语',
    'counter.kaoyanProgress': '考研进度',
    'counter.internshipCount': '实习次数',
    'counter.offers': '录用通知',
    'counter.competition': '竞赛',
    'counter.research': '科研',
    'stat.fame': '名声'
  } as Record<string, string>)[metric] ?? metric;

export const strategyName = (strategy: string): string =>
  ({ steady: '稳妥', rush: '冲刺', safe: '保底' } as Record<string, string>)[strategy] ?? '稳妥';

export function phaseLabel(phase: Phase): string {
  if (phase === 'plan') return '周计划';
  if (phase === 'courseSelect') return '选课';
  if (phase === 'event') return '事件中';
  if (phase === 'eventResult') return '事件结算';
  if (phase === 'checkpoint') return '节点考试';
  if (phase === 'checkpointResult') return '考试结果';
  if (phase === 'mid') return '期中';
  if (phase === 'final') return '期末';
  if (phase === 'transition') return '假期过渡';
  if (phase === 'ending') return '结局';
  return '';
}

export function relativeMeta(data: GameData): { id: string; name: string; role: string }[] {
  return data.characters.filter((c) => c.relatable).map((c) => ({ id: c.id, name: c.name, role: c.role }));
}

export function nodeModeState(state: GameState, data: GameData): { active: boolean; nodes: GameData['nodes']; node: GameData['nodes'][number] | null } {
  const nodes = data.nodes.filter((n) => n.semester === (data.semesters[state.semesterIndex]?.id ?? 's1'));
  const active = Boolean(state.nodeMode) && nodes.length > 0;
  return { active, nodes, node: active ? nodes[state.nodeIndex] ?? null : null };
}

export function topbarHTML(state: GameState, data: GameData): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const nodeInfo = nodeModeState(state, data);
  const pct = nodeInfo.active
    ? Math.max(0, Math.min(100, ((state.nodeIndex + 1) / nodeInfo.nodes.length) * 100))
    : Math.max(0, Math.min(100, (state.week / semester.weeks) * 100));
  const progressHTML = nodeInfo.active
    ? `<span class="tb-week"><b>${esc(semester.shortName)}</b><span>第 ${state.nodeIndex + 1} 个拐点</span><em>/ ${
        nodeInfo.nodes.length
      }</em></span>`
    : `<span class="tb-week"><b>${esc(semester.shortName)}</b><span>第 ${state.week} 周</span><em>/ ${semester.weeks}</em></span>`;
  const moneyWarn = state.stats.money < 300;
  const fame = Math.round(state.stats.fame);
  const fameWarn = fame <= -10;
  const fameTier = fame >= 100 ? '校园风云' : fame >= 70 ? '有名' : fame >= 20 ? '小有名气' : fame <= -50 ? '人品预警' : fame <= -10 ? '风评受损' : '普通';
  return `<div class="tb-left">
    <span class="tb-brand"><span class="tb-logo"><img src="${badgeMarkUrl}" alt="" aria-hidden="true" draggable="false" /></span><span class="tb-brandtext">Flipside<small>陇江大学</small></span></span>
    <span class="tb-sep"></span>
    ${progressHTML}
    <span class="tb-money ${moneyWarn ? 'warn' : ''}" title="生活费余额">${ART.iconSVG('money')}<b>${moneyText(
      state.stats.money
    )}</b></span>
    <span class="tb-fame ${fameWarn ? 'warn' : ''}" title="名声值（${fameTier}）">名声 <b>${fame}</b></span>
  </div>
  <div class="tb-actions">
    <button class="tb-btn" data-action="open-saves" title="存档 (Ctrl+S)">${ART.iconSVG('save')}<span>存档</span></button>
    <details class="tb-menu-wrap">
      <summary class="tb-btn tb-menu-btn" title="更多功能">${ART.iconSVG('menu')}<span>菜单</span></summary>
      <div class="tb-menu" role="menu">
        <button class="tb-menu-item" data-action="open-ledger">${ART.iconSVG('ledger')}<span>学业账本</span></button>
        <button class="tb-menu-item" data-action="open-relations">${ART.iconSVG('relation')}<span>关系网络</span></button>
        <button class="tb-menu-item" data-action="open-gallery">${ART.iconSVG('gallery')}<span>结局图鉴</span></button>
        <button class="tb-menu-item" data-action="open-settings">${ART.iconSVG('settings')}<span>设置</span></button>
        <button class="tb-menu-item" data-action="toggle-fullscreen">${ART.iconSVG('fullscreen')}<span>切换全屏</span></button>
      </div>
    </details>
  </div>
  <div class="term-line"><i style="width:${pct}%"></i></div>`;
}

interface StatMeta {
  id: 'energy' | 'pressure' | 'focus' | 'fame';
  name: string;
  cls: string;
  icon: string;
}

const STAT_META: StatMeta[] = [
  { id: 'energy', name: '精力', cls: 'c-energy', icon: 'energy' },
  { id: 'pressure', name: '压力', cls: 'c-pressure', icon: 'pressure' },
  { id: 'focus', name: '专注', cls: 'c-focus', icon: 'focus' },
  { id: 'fame', name: '名声', cls: 'c-fame', icon: 'relation' }
];

function statPillHTML(state: GameState, meta: StatMeta): string {
  const value = state.stats[meta.id];
  const width = meta.id === 'fame'
    ? Math.max(0, Math.min(100, ((value + 50) / 150) * 100))
    : Math.max(0, Math.min(100, value));
  let sub = '平稳';
  if (meta.id === 'energy') sub = state.stats.sleepDebt > 0 ? `睡眠债 ${state.stats.sleepDebt}` : '可用';
  if (meta.id === 'pressure') sub = pressureLabel(value);
  if (meta.id === 'focus') sub = value < 15 ? '散乱' : value >= 70 ? '专注' : '平稳';
  if (meta.id === 'fame') {
    sub = value >= 100 ? '校园风云' : value >= 70 ? '有名' : value >= 20 ? '小有名气' : value <= -50 ? '人品预警' : value <= -10 ? '风评受损' : '普通';
  }
  const warn =
    (meta.id === 'energy' && value < 30) ||
    (meta.id === 'focus' && value < 15) ||
    (meta.id === 'pressure' && value >= 75) ||
    (meta.id === 'fame' && value <= -10);
  return `<div class="stat-pill ${meta.cls} ${warn ? 'warn' : ''}"${warn ? ' data-warn="true"' : ''}>
    <span class="sp-ico">${ART.iconSVG(meta.icon)}</span>
    <span class="sp-body">
      <span class="sp-top"><span class="sp-name">${meta.name}</span><span class="sp-val">${Math.round(value)}</span></span>
      <span class="sp-bar"><i style="width:${width}%"></i></span>
      <span class="sp-sub">${esc(sub)}</span>
    </span>
  </div>`;
}

export function bottombarHTML(state: GameState, data: GameData): string {
  const semester = data.semesters.find((s) => s.index === state.semesterIndex) ?? data.semesters[0];
  const planName = (id: string | undefined): string =>
    id ? playerText(data.plans.find((p) => p.id === id)?.name ?? id) : '未安排';
  const primary = planName(state.selected[0]);
  const secondary = planName(state.selected[1]);
  const event = state.currentEvent
    ? data.events.find((e) => e.id === state.currentEvent) ?? (state.currentEvent === data.fillerEvent.id ? data.fillerEvent : null)
    : null;
  const windowDef = state.weekAction?.type === 'window'
    ? data.windows.find((w) => w.id === state.weekAction?.id)
    : null;
  const infoDef = state.weekAction?.type === 'info'
    ? data.windows.find((w) => w.id === state.weekAction?.id)
    : null;
  const third =
    state.phase === 'mid'
      ? '期中考试'
      : state.phase === 'final'
        ? '期末考试'
        : windowDef
          ? `窗口：${playerText(windowDef.title)}`
          : infoDef
            ? `打听：${playerText(infoDef.title)}`
            : state.week === semester.midtermWeek
              ? '期中考试'
              : state.week === semester.finalWeek
                ? '期末考试'
                : event
                  ? playerText(event.title)
                  : '系统补位';
  const slot = (key: string, label: string, text: string, filled: boolean, mandatory = false): string =>
    `<div class="slot ${filled ? 'filled' : ''} ${mandatory ? 'mand' : ''}">
      <div class="sk"><span>${key}</span><span>${label}</span></div>
      <div class="sv">${esc(text)}</div>
    </div>`;
  return `<div class="stats">${STAT_META.map((meta) => statPillHTML(state, meta)).join('')}</div>
  <div class="slots">
    ${slot('1', '主计划', primary, !!state.selected[0])}
    ${slot('2', '副计划', secondary, !!state.selected[1])}
    ${slot('3', '窗口 / 系统', third, true, true)}
  </div>`;
}

const STAT_LABELS: Record<string, string> = {
  energy: '精力',
  pressure: '压力',
  focus: '专注',
  selfTrust: '自信',
  boundary: '边界',
  money: '金钱',
  fame: '名声',
  sleepDebt: '睡眠债'
};

export function deltaChips(diff: StatDiff, state: GameState, data: GameData): string {
  const out: string[] = [];
  for (const [key, label] of Object.entries(STAT_LABELS)) {
    const value = diff.stats[key as keyof StatDiff['stats']];
    if (value == null || Math.abs(value) < 0.05) continue;
    const good = key === 'pressure' || key === 'sleepDebt' ? value < 0 : value > 0;
    const text = key === 'money' ? `金钱 ${value > 0 ? '+' : ''}${Math.round(value)}` : `${label} ${fmtSigned(value)}`;
    out.push(`<span class="delta ${good ? 'up' : 'down'}">${text}</span>`);
  }
  for (const [id, value] of Object.entries(diff.rel)) {
    if (Math.abs(value) < 0.05) continue;
    const name = id === 'lover' ? state.loverName : data.characters.find((c) => c.id === id)?.name ?? '关系';
    out.push(`<span class="delta ${value > 0 ? 'up' : 'down'}">${esc(name)} ${fmtSigned(value)}</span>`);
  }
  for (const [id, value] of Object.entries(diff.mastery)) {
    if (Math.abs(value) < 0.05) continue;
    const name = data.courses.find((c) => c.id === id)?.name ?? id;
    out.push(`<span class="delta up">${esc(name)}掌握 ${fmtSigned(value)}</span>`);
  }
  for (const [id, value] of Object.entries(diff.stability ?? {})) {
    if (Math.abs(value) < 0.05) continue;
    const name = data.courses.find((c) => c.id === id)?.name ?? id;
    out.push(`<span class="delta ${value > 0 ? 'up' : 'down'}">${esc(name)}稳定 ${fmtSigned(value)}</span>`);
  }
  return out.length ? out.join('') : '<span class="delta">状态没有明显变化</span>';
}

/** 结算数字滚动。 */
export function rollHTML(value: number, decimals = 0, className = ''): string {
  const target = Number.isFinite(value) ? value : 0;
  return `<span class="num-roll ${className}" data-roll="${target}" data-decimals="${decimals}">${target.toFixed(decimals)}</span>`;
}

export function animateRollNumbers(root: ParentNode = document): void {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('.num-roll'));
  if (!nodes.length) return;
  const settle = (): void => {
    for (const el of nodes) {
      el.textContent = Number(el.dataset.roll ?? 0).toFixed(Number(el.dataset.decimals ?? 0));
    }
  };
  if (document.body.classList.contains('reduce-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    settle();
    return;
  }
  const start = performance.now();
  const tick = (now: number): void => {
    const p = Math.min(1, (now - start) / 820);
    const eased = 1 - Math.pow(1 - p, 3);
    for (const el of nodes) {
      const target = Number(el.dataset.roll ?? 0);
      const decimals = Number(el.dataset.decimals ?? 0);
      el.textContent = (target * eased).toFixed(decimals);
    }
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function toast(message: string, duration = 2200): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('on');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('on'), duration);
}

let toastTimer = 0;

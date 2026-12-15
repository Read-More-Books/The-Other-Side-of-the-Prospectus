import planData from '../data/plans.json';
import roomPlateUrl from './assets/desk360/room-plate.jpg';
import postcardUrl from './assets/desk360/postcard.jpg';
import booksUrl from './assets/desk360/books.png';
import headphonesUrl from './assets/desk360/headphones.png';
import noodlesUrl from './assets/desk360/noodles.png';
import calendarUrl from './assets/desk360/calendar.png';
import alarmUrl from './assets/desk360/alarm.png';
import lampUrl from './assets/desk360/lamp.png';
import notebookUrl from './assets/desk360/notebook.png';
import './desk3d.css';

/* ============================================================
   数据
   ============================================================ */

interface EffectSet {
  study?: number;
  english?: number;
  energy?: number;
  pressure?: number;
  focus?: number;
  money?: number;
  selfTrust?: number;
  boundary?: number;
  sleep?: number;
  rel?: Record<string, number>;
  [key: string]: number | Record<string, number> | undefined;
}

interface PlanDef {
  id: string;
  group: string;
  name: string;
  desc: string;
  effects: EffectSet;
}

type ModuleId = 'books' | 'cork' | 'noodles' | 'shoes' | 'headphones' | 'calendar';
type SlotKey = 'main' | 'sub' | 'window';

interface ModuleDef {
  id: ModuleId;
  object: string;
  label: string;
  planIds: string[];
  window?: boolean;
}

interface PlanCard {
  key: string;
  id: string;
  name: string;
  desc: string;
  effects: EffectSet;
  module: ModuleId;
}

const plans = planData as unknown as PlanDef[];
const planById = new Map(plans.map((plan) => [plan.id, plan]));

const MODULES: ModuleDef[] = [
  { id: 'books', object: '书堆', label: '学业', planIds: ['P01', 'P02', 'P03', 'P04', 'P12', 'P15'] },
  { id: 'cork', object: '软木板', label: '人际', planIds: ['P05', 'P06', 'P07', 'P11'] },
  { id: 'noodles', object: '泡面与零钱', label: '生计', planIds: ['P08', 'P14'] },
  { id: 'shoes', object: '闹钟', label: '生存', planIds: ['P09', 'P10'] },
  { id: 'headphones', object: '耳机', label: '自我', planIds: ['P13', 'P16'] },
  { id: 'calendar', object: '台历', label: '窗口', planIds: [], window: true }
];

const WINDOW_CARDS: PlanCard[] = [
  {
    key: 'W1-01-join',
    id: 'W1-01',
    name: '参加：军训方阵 / 通讯员',
    desc: '军训期间的一次分工选择。',
    effects: { energy: -5, pressure: 3, rel: { zhao: 2 } },
    module: 'calendar'
  },
  {
    key: 'W1-01-skip',
    id: 'W1-01-skip',
    name: '不参加：把时间留给自己',
    desc: '军训照常结束，你和大多数人一样没有留下名字。',
    effects: { pressure: 2, selfTrust: -1 },
    module: 'calendar'
  }
];

const cardsByModule = {} as Record<ModuleId, PlanCard[]>;
for (const module of MODULES) {
  cardsByModule[module.id] = module.window
    ? WINDOW_CARDS
    : module.planIds
        .map((id) => planById.get(id))
        .filter((plan): plan is PlanDef => Boolean(plan))
        .map((plan) => ({
          key: plan.id,
          id: plan.id,
          name: plan.name,
          desc: plan.desc,
          effects: plan.effects,
          module: module.id
        }));
}

const STAT_LABEL: Record<string, string> = {
  study: '学业',
  english: '英语',
  energy: '精力',
  pressure: '压力',
  focus: '专注',
  money: '金钱',
  fame: '名声',
  selfTrust: '自信',
  boundary: '边界'
};

const REL_NAME: Record<string, string> = {
  chen: '艾小同',
  zhao: '张火善',
  lin: '万不可',
  su: '张惠',
  zhou: '陈舒涵',
  family: '家人'
};

const SLOT_META: Array<{ key: SlotKey; role: string; shortcut: string }> = [
  { key: 'main', role: '01 / 主计划', shortcut: '1' },
  { key: 'sub', role: '02 / 副计划', shortcut: '2' },
  { key: 'window', role: '03 / 窗口位', shortcut: '3' }
];

const SLOT_LABEL: Record<SlotKey, string> = { main: '主', sub: '副', window: '窗' };

/* ============================================================
   DOM
   ============================================================ */

const stageEl = document.getElementById('stage') as HTMLDivElement;
const panelEl = document.getElementById('panel') as HTMLElement;
const panelKicker = document.getElementById('panelKicker') as HTMLElement;
const panelTitle = document.getElementById('panelTitle') as HTMLElement;
const planList = document.getElementById('planList') as HTMLDivElement;
const panelFoot = document.getElementById('panelFoot') as HTMLElement;
const panelClose = document.getElementById('panelClose') as HTMLButtonElement;
const slotsEl = document.getElementById('slots') as HTMLDivElement;
const sumEl = document.getElementById('sum') as HTMLElement;
const completeBtn = document.getElementById('completeBtn') as HTMLButtonElement;
const completeEl = document.getElementById('complete') as HTMLElement;
const completeSummary = document.getElementById('completeSummary') as HTMLElement;
const continueBtn = document.getElementById('continueBtn') as HTMLButtonElement;
const resetAllBtn = document.getElementById('resetAllBtn') as HTMLButtonElement;
const resetCamBtn = document.getElementById('resetCam') as HTMLButtonElement;
const fpsEl = document.getElementById('fps') as HTMLElement;
const angleEl = document.getElementById('angle') as HTMLElement;
const yawEl = document.getElementById('yaw') as HTMLElement;
const toastEl = document.getElementById('toast') as HTMLElement;

/* ============================================================
   状态
   ============================================================ */

const slots: Record<SlotKey, PlanCard | null> = { main: null, sub: null, window: null };
let openModule: ModuleId | null = null;
let completed = false;
let toastTimer = 0;
let objectEls = new Map<ModuleId, HTMLElement>();
let currentFps = 0;

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function signed(value: number, money = false): string {
  if (money) return `${value > 0 ? '+' : '-'}¥${Math.abs(value).toLocaleString('zh-CN')}`;
  return `${value > 0 ? '+' : ''}${value}`;
}

function effectChips(effects: EffectSet): string {
  const out: string[] = [];
  const order = ['study', 'english', 'energy', 'pressure', 'focus', 'money', 'fame', 'selfTrust', 'boundary'];
  for (const key of order) {
    const value = effects[key];
    if (typeof value !== 'number' || value === 0) continue;
    const good = key === 'pressure' ? value < 0 : value > 0;
    const text = key === 'money' ? signed(value, true) : signed(value);
    out.push(`<em>${STAT_LABEL[key] ?? key} <b class="${good ? 'good' : 'bad'}">${text}</b></em>`);
  }
  if (effects.rel) {
    for (const [id, value] of Object.entries(effects.rel)) {
      if (!value) continue;
      out.push(`<em>${REL_NAME[id] ?? id} <b class="${value > 0 ? 'good' : 'bad'}">${signed(value)}</b></em>`);
    }
  }
  return out.slice(0, 6).join('');
}

function effectSummary(card: PlanCard): string {
  const parts: string[] = [];
  for (const key of ['study', 'english', 'energy', 'pressure', 'focus', 'money', 'fame']) {
    const value = card.effects[key];
    if (typeof value !== 'number' || value === 0) continue;
    parts.push(`${STAT_LABEL[key] ?? key}${signed(value, key === 'money')}`);
    if (parts.length >= 3) break;
  }
  return parts.join(' · ') || '无直接数值变化';
}

function slotOf(key: string): SlotKey | null {
  for (const { key: slot } of SLOT_META) {
    if (slots[slot]?.key === key) return slot;
  }
  return null;
}

const ALL_CARDS: PlanCard[] = Object.values(cardsByModule).flat();

function cardByKey(key: string): PlanCard | null {
  return ALL_CARDS.find((card) => card.key === key) ?? null;
}

function cardOf(row: Element | null): PlanCard | null {
  if (!row || !openModule) return null;
  const index = Number((row as HTMLElement).dataset.planIndex);
  const cards = cardsByModule[openModule];
  return Number.isInteger(index) ? cards[index] ?? null : null;
}

/* ============================================================
   多层视差场景（1280×720 设计坐标系）
   ============================================================ */

const WORLD_W = 1280;
const WORLD_H = 720;

interface DeskObjectArt {
  id: ModuleId;
  url: string;
  aspect: number;
  height: number;
  centerX: number;
  baseline: number;
  shift: number;
  near?: boolean;
  labelAlign?: 'center' | 'right';
}

const DESK_OBJECTS: DeskObjectArt[] = [
  { id: 'books', url: booksUrl, aspect: 393 / 341, height: 180, centerX: 192, baseline: 566, shift: 39 },
  { id: 'headphones', url: headphonesUrl, aspect: 283 / 340, height: 104, centerX: 298, baseline: 566, shift: 41 },
  { id: 'noodles', url: noodlesUrl, aspect: 334 / 294, height: 104, centerX: 724, baseline: 590, shift: 43, near: true },
  { id: 'shoes', url: alarmUrl, aspect: 257 / 338, height: 80, centerX: 866, baseline: 548, shift: 44, near: true },
  { id: 'calendar', url: calendarUrl, aspect: 297 / 327, height: 86, centerX: 972, baseline: 530, shift: 45, near: true, labelAlign: 'right' }
];

function moduleLabel(module: ModuleDef): string {
  const count = module.window ? '01' : String(cardsByModule[module.id].length).padStart(2, '0');
  return `<span class="olabel"><b>${module.object}</b><span>${module.label} ${count}</span></span>`;
}

function objMarkup(art: DeskObjectArt): string {
  const module = MODULES.find((item) => item.id === art.id)!;
  const width = art.height * art.aspect;
  const classes = ['obj'];
  if (art.near) classes.push('near');
  if (art.labelAlign === 'right') classes.push('align-right');
  const style = [
    `--x:${(art.centerX - width / 2).toFixed(1)}px`,
    `--y:${(art.baseline - art.height).toFixed(1)}px`,
    `--w:${width.toFixed(1)}px`,
    `--h:${art.height}px`,
    `--shift:${art.shift}`
  ].join(';');
  return `<button class="${classes.join(' ')}" type="button" data-module="${art.id}" style="${style}" aria-label="${module.object}，${module.label}，${module.window ? '1' : cardsByModule[art.id].length} 个计划">
    <span class="obj-shadow" aria-hidden="true"></span>
    <img class="obj-img" src="${art.url}" alt="" draggable="false">
    ${moduleLabel(module)}
  </button>`;
}

function buildScene() {
  const corkModule = MODULES.find((item) => item.id === 'cork')!;
  const lampWidth = 248 * (390 / 530);
  const lampLeft = 1112 - lampWidth / 2;
  const notebookHeight = 76;
  const notebookWidth = notebookHeight * (421 / 218);
  const notebookLeft = 552 - notebookWidth / 2;

  stageEl.innerHTML = `
    <div class="world" id="world">
      <div class="layer layer-room">
        <div class="pano room-pano">
          <img class="plate" src="${roomPlateUrl}" alt="" draggable="false">
          <span class="board-postcard" aria-hidden="true"><img src="${postcardUrl}" alt="" draggable="false"></span>
          <div class="memos" aria-hidden="true">
            <span class="memo memo-c">社团招新</span>
            <span class="memo memo-d">买牙膏</span>
            <span class="memo memo-e">六级报名</span>
          </div>
          <button class="hotspot" type="button" data-module="cork" aria-label="软木板，人际，4 个计划">
            <span class="hotspot-ring" aria-hidden="true"></span>
            ${moduleLabel(corkModule)}
          </button>
        </div>
      </div>
      <div class="layer layer-desk">
        <div class="pano desk-pano">
          <img class="plate" src="${roomPlateUrl}" alt="" draggable="false">
        </div>
      </div>
      <div class="lamp-pool" aria-hidden="true"></div>
      <div class="lamp" aria-hidden="true" style="--x:${lampLeft.toFixed(1)}px;--y:308px;--w:${lampWidth.toFixed(1)}px;--h:248px">
        <span class="lamp-halo"></span>
        <img src="${lampUrl}" alt="" draggable="false">
      </div>
      <div class="prop notebook" aria-hidden="true" style="--x:${notebookLeft.toFixed(1)}px;--y:${(600 - notebookHeight).toFixed(1)}px;--w:${notebookWidth.toFixed(1)}px;--h:${notebookHeight}px">
        <img src="${notebookUrl}" alt="" draggable="false">
      </div>
      ${DESK_OBJECTS.map(objMarkup).join('')}
    </div>
    <div class="scene-warm" aria-hidden="true"></div>
    <div class="scene-vignette" aria-hidden="true"></div>
    <div class="scene-grain" aria-hidden="true"></div>
  `;

  const world = stageEl.querySelector<HTMLElement>('.world');
  if (world) world.style.setProperty('--pan', '0');

  objectEls = new Map();
  stageEl.querySelectorAll<HTMLElement>('[data-module]').forEach((el) => {
    const id = el.dataset.module as ModuleId;
    objectEls.set(id, el);
  });
}

/* ---------- 相机平移 ---------- */

let pan = 0;
let panTarget = 0;
const PAN_MIN = -1;
const PAN_MAX = 1;
let benchPan = false;
let worldEl: HTMLElement | null = null;

function clampPan(value: number): number {
  return Math.min(PAN_MAX, Math.max(PAN_MIN, value));
}

function applyPan() {
  if (worldEl) worldEl.style.setProperty('--pan', pan.toFixed(4));
}

function resetCamera() {
  pan = 0;
  panTarget = 0;
  applyPan();
}

function nudgePan(delta: number) {
  panTarget = clampPan(panTarget + delta);
}

/* ============================================================
   界面
   ============================================================ */

function toast(message: string) {
  toastEl.textContent = message;
  toastEl.classList.add('on');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('on'), 1800);
}

function renderSlots() {
  slotsEl.innerHTML = SLOT_META.map((meta) => {
    const card = slots[meta.key];
    if (!card) {
      const emptyName = meta.key === 'window' ? '军训方阵 / 通讯员' : '从物件里选一个计划';
      const emptyEffects = meta.key === 'window' ? 'W1-01 · 第 1–3 周 · 待安排' : '点击左侧物件展开';
      return `<button class="slot empty" type="button" data-slot="${meta.key}" aria-label="${meta.role}，空">
        <span class="sk">${meta.shortcut}</span>
        <div class="srole">${meta.role}</div>
        <div class="sname">${emptyName}</div>
        <div class="seff">${emptyEffects}</div>
      </button>`;
    }
    const slotLabel = SLOT_LABEL[meta.key];
    return `<button class="slot" type="button" data-slot="${meta.key}" aria-label="${meta.role}，${card.name}，点击移出" title="点击移出">
      <span class="sk">${meta.shortcut}</span>
      <div class="srole">${meta.role} · ${slotLabel}</div>
      <div class="sname">${esc(card.name)}</div>
      <div class="seff">${effectSummary(card)}</div>
      <span class="sx">×</span>
    </button>`;
  }).join('');
}

function totalsText(): string {
  const selected = [slots.main, slots.sub, slots.window].filter((card): card is PlanCard => Boolean(card));
  if (!selected.length) return '本周合计 · 未安排';
  const total: Record<string, number> = { energy: 0, pressure: 0, focus: 0, study: 0, money: 0 };
  for (const card of selected) {
    for (const key of Object.keys(total)) {
      const value = card.effects[key];
      if (typeof value === 'number') total[key] += value;
    }
  }
  const parts = [
    `精力 ${signed(total.energy)}`,
    `压力 ${signed(total.pressure)}`,
    `专注 ${signed(total.focus)}`,
    `学业 ${signed(total.study)}`
  ];
  if (total.money !== 0) parts.push(`金钱 ${signed(total.money, true)}`);
  return `本周合计 · ${parts.join(' · ')}`;
}

function updateChrome() {
  renderSlots();
  sumEl.textContent = totalsText();
  const ready = Boolean(slots.main && slots.sub);
  completeBtn.disabled = !ready || completed;
  for (const [id, el] of objectEls) el.classList.toggle('active', id === openModule);
}

function renderPanel(focusFirst = false) {
  if (!openModule) {
    panelEl.hidden = true;
    return;
  }
  const module = MODULES.find((item) => item.id === openModule);
  if (!module) return;
  const cards = cardsByModule[module.id];
  panelKicker.textContent = `${module.object} / ${module.label}`;
  panelTitle.textContent = module.window ? '窗口 · 2 个选项' : `${String(cards.length).padStart(2, '0')} 个计划`;
  panelFoot.textContent = module.window
    ? '窗口位只有一个。参加与不参加都会写进本周结算，点击一行放入窗口位。'
    : '点击一行放入下一个空槽位；也可以按 1 / 2 / 3 指定槽位。Backspace 从槽位移除。';
  planList.innerHTML = cards
    .map((card, index) => {
      const slot = slotOf(card.key);
      return `<button class="plan-row${slot ? ' assigned' : ''}" type="button" data-plan-index="${index}" data-key="${card.key}" aria-label="${esc(card.name)}${slot ? `，已在${SLOT_LABEL[slot]}计划` : ''}">
        <span class="pno">${String(index + 1).padStart(2, '0')}</span>
        <span class="pbody">
          <span class="ptop"><span class="pname">${esc(card.name)}</span>${slot ? `<span class="ptag">${SLOT_LABEL[slot]}</span>` : ''}</span>
          <span class="pdesc">${esc(card.desc)}</span>
          <span class="peff">${effectChips(card.effects)}</span>
        </span>
      </button>`;
    })
    .join('');
  panelEl.hidden = false;
  panelEl.classList.toggle('right', openModule === 'books' || openModule === 'cork' || openModule === 'headphones');

  if (focusFirst) {
    requestAnimationFrame(() => {
      planList.querySelector<HTMLButtonElement>('.plan-row')?.focus();
    });
  }
}

function refreshPanelPreservingFocus(index: number | null) {
  renderPanel(false);
  if (index !== null) {
    requestAnimationFrame(() => {
      planList.querySelector<HTMLButtonElement>(`.plan-row[data-plan-index="${index}"]`)?.focus();
    });
  }
}

function toggleModule(id: ModuleId) {
  if (openModule === id) {
    closePanel(true);
    return;
  }
  openModule = id;
  renderPanel(true);
  updateChrome();
}

function closePanel(returnFocus = true) {
  const previous = openModule;
  openModule = null;
  panelEl.hidden = true;
  panelEl.classList.remove('right');
  updateChrome();
  if (returnFocus && previous) objectEls.get(previous)?.focus();
}

function assignCard(card: PlanCard, target?: SlotKey) {
  let slot = target;
  if (!slot) {
    if (card.module === 'calendar') slot = 'window';
    else if (!slots.main) slot = 'main';
    else if (!slots.sub) slot = 'sub';
    else slot = 'main';
  }

  if (card.module === 'calendar' && slot !== 'window') {
    toast('窗口只能放进窗口位');
    return;
  }
  if (card.module !== 'calendar' && slot === 'window') {
    toast('窗口位只放窗口安排；计划请放主 / 副');
    return;
  }
  if (card.module !== 'calendar' && target === undefined && slots.main && slots.sub) {
    toast('主 / 副计划已满，点击托盘槽位移出一个');
    return;
  }

  const previousSlot = slotOf(card.key);
  if (previousSlot) slots[previousSlot] = null;
  if (card.module !== 'calendar') {
    for (const other of ['main', 'sub'] as SlotKey[]) {
      if (slots[other]?.key === card.key) slots[other] = null;
    }
  }
  slots[slot] = card;

  const focusedIndex = document.activeElement instanceof HTMLElement ? Number(document.activeElement.dataset.planIndex) : null;
  updateChrome();
  if (openModule) refreshPanelPreservingFocus(Number.isNaN(focusedIndex) ? null : focusedIndex);
  const slotName = SLOT_META.find((meta) => meta.key === slot)?.role ?? slot;
  toast(`${card.name} → ${slotName}`);
}

function removeSlot(slot: SlotKey) {
  const card = slots[slot];
  if (!card) {
    toast(slot === 'window' ? '窗口位还是空的' : '这个槽位还是空的');
    return;
  }
  slots[slot] = null;
  if (completed) {
    completed = false;
    completeEl.hidden = true;
  }
  updateChrome();
  const focusedIndex = document.activeElement instanceof HTMLElement ? Number(document.activeElement.dataset.planIndex) : null;
  if (openModule) refreshPanelPreservingFocus(Number.isNaN(focusedIndex) ? null : focusedIndex);
  toast(`已移出：${card.name}`);
}

function completeWeek() {
  if (!slots.main || !slots.sub) {
    toast('先把主计划和副计划放满');
    return;
  }
  completed = true;
  const lines = [
    `主计划   ${slots.main.name}`,
    `副计划   ${slots.sub.name}`,
    `窗口位   ${slots.window?.name ?? '未安排（系统补位）'}`,
    '',
    totalsText().replace('本周合计 · ', '本周合计：')
  ];
  completeSummary.textContent = lines.join('\n');
  completeEl.hidden = false;
  completeBtn.disabled = true;
  updateChrome();
}

function resetAll() {
  slots.main = null;
  slots.sub = null;
  slots.window = null;
  completed = false;
  completeEl.hidden = true;
  closePanel(false);
  updateChrome();
  resetCamera();
  toast('已清空本周排期');
}

/* ---------- 面板 / 托盘事件 ---------- */

planList.addEventListener('click', (event) => {
  const row = (event.target as HTMLElement).closest('.plan-row');
  const card = cardOf(row);
  if (card) assignCard(card);
});

planList.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const rows = Array.from(planList.querySelectorAll<HTMLButtonElement>('.plan-row'));
  const current = document.activeElement as HTMLElement;
  const index = rows.indexOf(current as HTMLButtonElement);
  let next = index;
  if (event.key === 'ArrowDown') next = Math.min(rows.length - 1, index + 1);
  if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = rows.length - 1;
  rows[next]?.focus();
});

slotsEl.addEventListener('click', (event) => {
  const slotButton = (event.target as HTMLElement).closest('[data-slot]') as HTMLElement | null;
  if (!slotButton) return;
  const slot = slotButton.dataset.slot as SlotKey;
  if (!slots[slot]) {
    toast(slot === 'window' ? '点台历，选择本周窗口安排' : '点一个物件，从里面选计划');
    return;
  }
  removeSlot(slot);
});

panelClose.addEventListener('click', () => closePanel(true));
completeBtn.addEventListener('click', completeWeek);
completeBtn.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    completeWeek();
  }
});
continueBtn.addEventListener('click', () => {
  completeEl.hidden = true;
  updateChrome();
});
resetAllBtn.addEventListener('click', resetAll);
resetCamBtn.addEventListener('click', resetCamera);

/* ---------- 键盘 ---------- */

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!completeEl.hidden) {
      completeEl.hidden = true;
      updateChrome();
      return;
    }
    if (openModule) {
      closePanel(true);
      event.preventDefault();
    }
    return;
  }

  if (!completeEl.hidden) return;

  if (openModule && ['1', '2', '3'].includes(event.key)) {
    const active = document.activeElement;
    const row = active instanceof HTMLElement ? active.closest('.plan-row') : null;
    const card = cardOf(row);
    if (!card) return;
    event.preventDefault();
    assignCard(card, event.key === '1' ? 'main' : event.key === '2' ? 'sub' : 'window');
    return;
  }

  if (event.key === 'Backspace' || event.key === 'Delete') {
    const active = document.activeElement as HTMLElement | null;
    const slot = active?.dataset.slot as SlotKey | undefined;
    if (slot) {
      event.preventDefault();
      removeSlot(slot);
    }
    return;
  }

  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    nudgePan(event.key === 'ArrowLeft' ? -0.18 : 0.18);
    event.preventDefault();
    return;
  }

  if ((event.key === 'r' || event.key === 'R') && !event.ctrlKey && !event.metaKey) {
    resetCamera();
    toast('视角已复位');
  }
});

/* ---------- 拖拽平移 ---------- */

let dragging = false;
let dragStartX = 0;
let lastPointerX = 0;
let dragMoved = 0;
let pressModule: ModuleId | null = null;

stageEl.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  dragging = true;
  dragMoved = 0;
  dragStartX = event.clientX;
  lastPointerX = event.clientX;
  const hit = (event.target as HTMLElement).closest<HTMLElement>('[data-module]');
  pressModule = (hit?.dataset.module as ModuleId | undefined) ?? null;
  stageEl.setPointerCapture(event.pointerId);
  stageEl.classList.add('dragging');
});

stageEl.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  const dx = event.clientX - lastPointerX;
  lastPointerX = event.clientX;
  dragMoved = Math.max(dragMoved, Math.abs(event.clientX - dragStartX));
  if (dragMoved > 3) {
    panTarget = clampPan(panTarget - dx * 0.0024);
  }
});

stageEl.addEventListener('pointerup', (event) => {
  if (!dragging) return;
  dragging = false;
  stageEl.classList.remove('dragging');
  if (stageEl.hasPointerCapture(event.pointerId)) stageEl.releasePointerCapture(event.pointerId);
  if (dragMoved <= 6) {
    if (pressModule) toggleModule(pressModule);
    else if (openModule) closePanel(true);
  }
  pressModule = null;
});

stageEl.addEventListener('pointercancel', (event) => {
  dragging = false;
  pressModule = null;
  stageEl.classList.remove('dragging');
  if (stageEl.hasPointerCapture(event.pointerId)) stageEl.releasePointerCapture(event.pointerId);
});

stageEl.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const target = (event.target as HTMLElement).closest('[data-module]') as HTMLElement | null;
  if (!target) return;
  event.preventDefault();
  toggleModule(target.dataset.module as ModuleId);
});

/* ---------- 性能 ---------- */

let fpsFrames = 0;
let fpsStart = performance.now();
let measureBuffer: number[] | null = null;
let measureStart = 0;
let measureDuration = 0;
let measureResolve: ((value: Record<string, unknown>) => void) | null = null;

function beginMeasure(ms: number): Promise<Record<string, unknown>> {
  benchPan = true;
  measureBuffer = [];
  measureStart = performance.now();
  measureDuration = ms;
  return new Promise((resolve) => {
    measureResolve = resolve;
  });
}

function finishMeasure() {
  if (!measureBuffer || !measureResolve) return;
  const buffer = measureBuffer;
  const duration = performance.now() - measureStart;
  const sorted = buffer.slice().sort((a, b) => a - b);
  const sum = buffer.reduce((total, value) => total + value, 0);
  const avgFrame = sum / Math.max(1, buffer.length);
  const worst = sorted[sorted.length - 1] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? worst;
  const result = {
    frames: buffer.length,
    durationMs: Math.round(duration),
    avgFps: Number((1000 / avgFrame).toFixed(1)),
    minFps: Number((1000 / Math.max(worst, 0.001)).toFixed(1)),
    p95Fps: Number((1000 / Math.max(p95, 0.001)).toFixed(1)),
    avgFrameMs: Number(avgFrame.toFixed(2)),
    worstFrameMs: Number(worst.toFixed(2)),
    layers: 4,
    objects: 6,
    pixelRatio: window.devicePixelRatio,
    width: window.innerWidth,
    height: window.innerHeight
  };
  const resolve = measureResolve;
  measureBuffer = null;
  measureResolve = null;
  benchPan = false;
  resolve(result);
}

/* ---------- 主循环 ---------- */

let lastFrame = performance.now();

function animate(now: number) {
  const delta = Math.min(0.08, (now - lastFrame) / 1000);
  lastFrame = now;

  if (benchPan) panTarget = Math.sin(now * 0.0012);
  pan += (panTarget - pan) * Math.min(1, delta * 10);
  if (Math.abs(panTarget - pan) < 0.0002) pan = panTarget;
  applyPan();

  fpsFrames += 1;
  if (now - fpsStart >= 450) {
    currentFps = Math.round((fpsFrames * 1000) / (now - fpsStart));
    fpsEl.textContent = `${currentFps} FPS`;
    angleEl.textContent = `平移 ${Math.round(pan * 100)}%`;
    yawEl.textContent = '视差 4 层';
    fpsStart = now;
    fpsFrames = 0;
  }

  if (measureBuffer) {
    measureBuffer.push(delta * 1000);
    if (now - measureStart >= measureDuration) finishMeasure();
  }

  requestAnimationFrame(animate);
}

/* ---------- resize ---------- */

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const scale = Math.max(width / WORLD_W, height / WORLD_H);
  if (worldEl) worldEl.style.setProperty('--world-scale', String(Number(scale.toFixed(4))));
}

window.addEventListener('resize', onResize);

/* ---------- 启动 ---------- */

buildScene();
worldEl = stageEl.querySelector<HTMLElement>('.world');
onResize();
updateChrome();
resetCamera();
requestAnimationFrame(animate);

/* ---------- 调试 / 自动化接口 ---------- */

declare global {
  interface Window {
    __desk3d: {
      ready: boolean;
      state: () => Record<string, unknown>;
      measure: (ms?: number) => Promise<Record<string, unknown>>;
      reset: () => void;
      view: () => void;
      pano: (deg: number) => void;
      demo: () => void;
      open: (id: ModuleId) => void;
      close: () => void;
    };
  }
}

window.__desk3d = {
  ready: false,
  state: () => ({
    openModule,
    completed,
    slots: {
      main: slots.main ? { id: slots.main.id, name: slots.main.name } : null,
      sub: slots.sub ? { id: slots.sub.id, name: slots.sub.name } : null,
      window: slots.window ? { id: slots.window.id, name: slots.window.name } : null
    },
    fps: currentFps,
    camera: {
      pan: Number(pan.toFixed(3)),
      panPct: Math.round(pan * 100),
      fov: 0,
      distance: 0,
      layers: 4
    },
    render: {
      layers: 4,
      objects: 6,
      calls: 0,
      triangles: 0
    }
  }),
  measure: (ms = 5000) => beginMeasure(ms),
  reset: resetAll,
  view: resetCamera,
  pano: (deg: number) => {
    panTarget = clampPan(deg / 90);
    benchPan = false;
  },
  demo: () => {
    slots.main = cardByKey('P01');
    slots.sub = cardByKey('P07');
    slots.window = cardByKey('W1-01-join');
    completed = false;
    updateChrome();
  },
  open: (id: ModuleId) => {
    openModule = id;
    renderPanel(false);
    updateChrome();
  },
  close: () => closePanel(false)
};

const preloadUrls = [roomPlateUrl, booksUrl, headphonesUrl, noodlesUrl, calendarUrl, alarmUrl, lampUrl, notebookUrl];
Promise.all(
  preloadUrls.map((url) => {
    const image = new Image();
    image.src = url;
    return image.decode().catch(() => undefined);
  })
).then(() => {
  if (window.__desk3d) window.__desk3d.ready = true;
});

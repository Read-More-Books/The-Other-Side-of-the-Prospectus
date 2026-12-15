import { gameData, findEvent } from '../data/index';
import * as Engine from '../core/engine';
import type { GameState, SlotId } from '../shared/gameTypes';
import type { AppInfo, EndingRecord } from '../shared/ipc';
import type { SaveEnvelope, SaveList, SaveSlotInfo, WriteResult } from '../shared/saveFormat';
import type { GameSettings } from '../shared/settings';
import { DEFAULT_SETTINGS } from '../shared/settings';
import type { UpdateCheckResult, UpdateState } from '../shared/update';
import { UPDATE_REPO_URL } from '../shared/update';
import { createPlatform, envelopeFor } from './platform/adapter';
import { SoundEngine } from './audio';
import { Dialogue } from './dialogue';
import {
  backlogModalHTML,
  checkpointHTML,
  checkpointResultHTML,
  confirmModalHTML,
  courseSelectHTML,
  endingHTML,
  eventScreenHTML,
  resolveEventPresentation,
  finalReportHTML,
  galleryModalHTML,
  gameShell,
  itemsModalHTML,
  ledgerModalHTML,
  midReportHTML,
  relationsModalHTML,
  resultModalHTML,
  returnConfirmModalHTML,
  savesModalHTML,
  settingsModalHTML,
  titleHTML,
  transitionHTML,
  updateModalHTML,
  type EventPresentation,
  type ItemsTab
} from './views';
import { animateRollNumbers, esc, phaseLabel, toast } from './ui';
import {
  mountPlanDesk,
  planDeskHTML,
  type PlanDeskHandle,
  type PlanDeskView
} from './planDesk';

type OverlayState =
  | { kind: 'saves'; feedback: string }
  | { kind: 'settings' }
  | { kind: 'gallery' }
  | { kind: 'backlog' }
  | { kind: 'ledger' }
  | { kind: 'relations' }
  | { kind: 'items'; tab: ItemsTab }
  | { kind: 'update' }
  | { kind: 'return-confirm'; dirty: boolean; error?: string }
  | { kind: 'confirm'; title: string; body: string; confirmText: string; action: () => void | Promise<void> }
  | null;

export class GameApp {
  private readonly data = gameData;
  private readonly platform = createPlatform();
  private readonly audio = new SoundEngine(() => this.settings);
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private info: AppInfo | null = null;
  private saves: SaveList | null = null;
  private endings: Record<string, EndingRecord> = {};
  private state: GameState | null = null;
  private screen: 'title' | 'game' = 'title';
  private overlay: OverlayState = null;
  private dialogue: Dialogue | null = null;
  private planDesk: PlanDeskHandle | null = null;
  private planView: PlanDeskView = { openModule: null };
  private backlog: { who: string; text: string }[] = [];
  private status = '';
  private saveQueue: Promise<unknown> = Promise.resolve();
  private recordedEndings = new Set<string>();
  private endingSoundPlayed = false;
  private lastAutosaveErrorAt = 0;
  private overlayOpen = false;
  private lastFocusBeforeOverlay: HTMLElement | null = null;
  private fatal = false;
  private zoom = 1;
  private systemReducedMotion = false;
  /** 状态版本：自动存档成功后记录已落盘的版本，用于判断是否有未保存进度。 */
  private revision = 0;
  private savedRevision = 0;
  /** 各存档位最近一次读取/写入的磁盘修订号，用于冲突检测。 */
  private readonly slotRevisions = new Map<SlotId, number>();
  private updateState: UpdateState | null = null;
  private updateUi: { phase: 'idle' | 'checking' | 'done'; result: UpdateCheckResult | null } = {
    phase: 'idle',
    result: null
  };
  /** 小钱钱归零警戒：保留最近一份余额为正的状态，触发强制读档时回退到它。 */
  private lastSafeState: GameState | null = null;
  /** 事件呈现偏好：auto 重文本切阅读，其余影游；也可手动切到融合。 */
  private eventPresentation: EventPresentation = 'auto';
  private eventResume: { index: number; choices: boolean } | null = null;

  async boot(): Promise<void> {
    this.bindEvents();
    window.addEventListener('pointerdown', () => this.audio.unlock(), { once: true });

    this.platform.app.onBeforeClose(() => {
      if (this.fatal) {
        this.platform.app.confirmClose();
        return;
      }
      void this.flushAndClose();
    });

    try {
      // 分存储降级：设置/图鉴/存档任一失败都不应阻止进入标题页。
      const [settings, info, saves, endings] = await Promise.allSettled([
        this.platform.settings.get(),
        this.platform.app.getInfo(),
        this.platform.saves.list(),
        this.platform.collection.list()
      ]);
      const notices: string[] = [];
      if (settings.status === 'fulfilled') this.settings = settings.value;
      else notices.push('设置读取失败，已使用默认设置');
      if (info.status === 'fulfilled') this.info = info.value;
      if (saves.status === 'fulfilled') this.saves = saves.value;
      else notices.push('存档列表读取失败，可在存档面板重试');
      if (endings.status === 'fulfilled') {
        this.endings = Object.fromEntries(
          Object.entries(endings.value).filter(([id]) => this.data.endings.some((ending) => ending.id === id))
        );
      } else {
        notices.push('结局图鉴读取失败');
      }
      this.applySettings();
      this.status = notices.join('；');
      // 系统「减少动态」与游戏内设置取并集。
      const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.systemReducedMotion = motionQuery.matches;
      motionQuery.addEventListener('change', (event) => {
        this.systemReducedMotion = event.matches;
        this.applySettings();
      });
      void this.platform.app
        .getZoom()
        .then((zoom) => {
          this.zoom = zoom;
        })
        .catch(() => undefined);
      this.render();
      // 更新检查在首帧之后异步执行：离线、超时、404 都不会影响进入游戏。
      void this.autoCheckUpdates();
    } catch (err) {
      this.renderFatal(err instanceof Error ? err.message : '无法读取本机设置');
    }
  }

  private applySettings(): void {
    this.audio.apply();
    document.body.classList.toggle('reduce-motion', this.settings.reducedMotion);
  }

  private bindEvents(): void {
    document.addEventListener('click', (event) => {
      const origin = event.target as HTMLElement | null;
      const target = origin?.closest<HTMLElement>('[data-action]');
      const inMenu = !!origin?.closest('.tb-menu-wrap');
      if (!target) {
        if (!inMenu) this.closeTopMenu();
        return;
      }
      const action = target.dataset.action;
      if (!action) return;
      event.preventDefault();
      this.handleAction(action, target)
        .catch((err) => {
          toast(err instanceof Error ? err.message : '操作失败');
        })
        .finally(() => this.closeTopMenu());
    });

    document.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target?.dataset.setting) return;
      const key = target.dataset.setting as keyof GameSettings;
      const value = Number(target.value);
      if (!Number.isFinite(value)) return;
      (this.settings as unknown as Record<string, unknown>)[key] = value;
      const label = document.querySelector<HTMLElement>(`[data-setting-value="${key}"]`);
      if (label) label.textContent = String(value);
      this.applySettings();
      void this.platform.settings.set(this.settings);
    });

    document.addEventListener('keydown', (event) => {
      this.handleKey(event).catch(() => undefined);
    });
  }

  private async handleKey(event: KeyboardEvent): Promise<void> {
    if (event.key === 'F11') {
      event.preventDefault();
      await this.platform.app.toggleFullscreen();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        await this.openSaves();
        return;
      }
      if (event.key === '=' || event.key === '+') {
        event.preventDefault();
        await this.changeZoom(0.1);
        return;
      }
      if (event.key === '-') {
        event.preventDefault();
        await this.changeZoom(-0.1);
        return;
      }
      if (event.key === '0') {
        event.preventDefault();
        await this.changeZoom(1 - this.zoom);
        return;
      }
    }
    if (event.key === 'Tab' && this.overlay) {
      this.trapOverlayFocus(event);
      return;
    }
    if (
      event.key === 'Tab' &&
      !this.overlay &&
      this.screen === 'game' &&
      this.state?.phase === 'event' &&
      document.getElementById('eaDrawer')
    ) {
      event.preventDefault();
      if (this.isEventDrawerOpen()) this.cycleEventDrawerFocus(event.shiftKey);
      else this.toggleEventDrawer(true);
      return;
    }
    if (event.key === 'Escape') {
      const menu = document.querySelector<HTMLDetailsElement>('details.tb-menu-wrap[open]');
      if (menu) {
        menu.open = false;
        return;
      }
      if (this.overlay) {
        this.closeOverlay();
        return;
      }
      if (this.isEventDrawerOpen()) {
        event.preventDefault();
        this.toggleEventDrawer(false);
        return;
      }
      // 游戏内任意界面：Esc 打开「返回主界面」确认（与左上角按钮同一入口）。
      if (this.screen === 'game' && this.state) {
        event.preventDefault();
        await this.requestReturnToTitle();
      }
      return;
    }
    if (this.overlay || this.screen !== 'game' || !this.state) {
      // 标题页：方向键在「继续 / 开始新游戏 / 读取存档」之间移动焦点，Enter 仍由按钮原生触发。
      if (this.screen === 'title' && !this.overlay) {
        const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
        if (arrows.includes(event.key)) {
          const items = Array.from(
            document.querySelectorAll<HTMLElement>('.ta-continue[data-action], .ta-card[data-action]')
          );
          if (items.length) {
            event.preventDefault();
            const current = items.indexOf(document.activeElement as HTMLElement);
            const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
            let next = current;
            if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = items.length - 1;
            else if (current < 0) next = back ? items.length - 1 : 0;
            else next = (current + (back ? -1 : 1) + items.length) % items.length;
            items[next].focus();
          }
        }
      }
      return;
    }

    // 焦点在按钮/输入框等交互元素上时，把 Enter/Space 交还给原生激活，
    // 避免「按空格推进本周」抢掉按钮点击。
    const target = event.target instanceof HTMLElement ? event.target : null;
    const interactive = !!target?.closest(
      'button, a, input, select, textarea, [contenteditable="true"], [role="button"]'
    );
    if (interactive && (event.key === ' ' || event.key === 'Enter')) return;

    if (this.state.phase === 'event' && this.dialogue) {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const currentEvent = findEvent(this.data, this.state.currentEvent);
        const resolved = currentEvent
          ? resolveEventPresentation(currentEvent, this.eventPresentation)
          : 'cinematic';
        if (resolved === 'reading') {
          const body = document.getElementById('eaReadBody');
          if (body) body.scrollTop += event.key === 'ArrowDown' ? 80 : -80;
        } else {
          this.overlay = { kind: 'backlog' };
          this.renderOverlay();
        }
        return;
      }
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        this.dialogue.click();
        return;
      }
      if (this.dialogue.isChoicesShown && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        await this.choose(Number(event.key) - 1);
        return;
      }
    }
    if (this.state.phase === 'eventResult' && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      await this.advance();
      return;
    }
    if (this.state.phase === 'plan' && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      if (this.state.selected.length === 2) await this.startWeek();
    }
  }

  private async changeZoom(delta: number): Promise<void> {
    const limit = (value: number): number => Math.round(Math.min(2, Math.max(0.8, value)) * 10) / 10;
    this.zoom = limit(await this.platform.app.setZoom(limit(this.zoom + delta)));
    if (this.overlay?.kind === 'settings') this.renderOverlay();
  }

  /** 弹层内的 Tab 只在弹层里循环，避免焦点跑到背景页。 */
  private trapOverlayFocus(event: KeyboardEvent): void {
    const overlay = document.getElementById('overlay');
    if (!overlay) return;
    const focusables = Array.from(
      overlay.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')
    ).filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    }
  }

  /** 切换呈现方式时不丢当前对白进度。 */
  private switchEventPresentation(mode: EventPresentation): void {
    if (this.eventPresentation === mode) return;
    const state = this.state;
    if (!state || state.phase !== 'event' || !this.dialogue) {
      this.eventPresentation = mode;
      return;
    }
    this.eventResume = {
      index: this.dialogue.currentIndex,
      choices: this.dialogue.isChoicesShown
    };
    this.eventPresentation = mode;
    this.renderGame();
  }

  private isEventDrawerOpen(): boolean {
    if (document.querySelector('.event-screen')?.getAttribute('data-presentation') === 'fusion') return false;
    return document.getElementById('eaDrawer')?.dataset.open === 'true';
  }

  private toggleEventDrawer(force?: boolean): void {
    const drawer = document.getElementById('eaDrawer');
    if (!drawer || document.querySelector('.event-screen')?.getAttribute('data-presentation') === 'fusion') return;
    const open = force ?? drawer.dataset.open !== 'true';
    drawer.dataset.open = open ? 'true' : 'false';
    drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
    drawer.toggleAttribute('inert', !open);
    document.querySelector('.event-screen')?.classList.toggle('drawer-open', open);
    document.querySelector<HTMLElement>('.ea-drawer-tab')?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      const first = drawer.querySelector<HTMLElement>('button:not(:disabled)');
      first?.focus({ preventScroll: true });
    } else {
      document.querySelector<HTMLElement>('.ea-drawer-tab')?.focus({ preventScroll: true });
    }
  }

  private cycleEventDrawerFocus(back: boolean): void {
    const drawer = document.getElementById('eaDrawer');
    if (!drawer) return;
    const focusables = Array.from(
      drawer.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const active = document.activeElement as HTMLElement | null;
    let index = focusables.indexOf(active as HTMLElement);
    if (index < 0) index = back ? focusables.length - 1 : 0;
    else index = (index + (back ? -1 : 1) + focusables.length) % focusables.length;
    focusables[index].focus({ preventScroll: true });
  }

  private async handleAction(action: string, target: HTMLElement): Promise<void> {
    switch (action) {
      case 'start-new':
        await this.startNew();
        return;
      case 'new-game':
        await this.startNew();
        return;
      case 'continue':
        await this.continueGame();
        return;
      case 'quit':
        await this.quit();
        return;
      case 'to-title':
        await this.requestReturnToTitle();
        return;
      case 'return-save':
        await this.saveAndReturnToTitle();
        return;
      case 'return-discard':
        await this.leaveToTitle();
        return;
      case 'return-cancel':
        this.closeOverlay();
        return;
      case 'toggle-plan':
        await this.togglePlan(target.dataset.id ?? '');
        return;
      case 'select-window':
        this.selectWindow(target.dataset.id ?? '');
        return;
      case 'ask-info':
        this.askInfo(target.dataset.id ?? '');
        return;
      case 'start-week':
        await this.startWeek();
        return;
      case 'catch-up-backfill':
        this.catchUpBackfill();
        return;
      case 'dismiss-backfill':
        this.dismissBackfill();
        return;
      case 'checkpoint-take':
        await this.resolveCheckpoint(true);
        return;
      case 'checkpoint-skip':
        await this.resolveCheckpoint(false);
        return;
      case 'checkpoint-continue':
        await this.advanceAfterCheckpoint();
        return;
      case 'select-course':
        this.selectCourse(target.dataset.id ?? '');
        return;
      case 'open-checklist':
        this.overlay = { kind: 'items', tab: 'checklist' };
        this.renderOverlay();
        return;
      case 'checklist-item':
        this.doChecklist(target.dataset.id ?? '');
        return;
      case 'choose-holiday':
        await this.chooseHoliday(Number(target.dataset.index));
        return;
      case 'relation-act':
        this.doRelationAction(target.dataset.char ?? '', target.dataset.id ?? '');
        return;
      case 'relation-borrow':
        this.borrowMoney(target.dataset.char ?? '', Number(target.dataset.amount ?? 0));
        return;
      case 'relation-repay':
        this.repayLoan(target.dataset.loan ?? '');
        return;
      case 'analyze-event':
        this.analyzeEvent();
        return;
      case 'open-ledger':
        this.overlay = { kind: 'ledger' };
        this.renderOverlay();
        return;
      case 'open-relations':
        this.overlay = { kind: 'relations' };
        this.renderOverlay();
        return;
      case 'open-items':
        this.overlay = { kind: 'items', tab: 'shop' };
        this.renderOverlay();
        return;
      case 'open-campus':
        this.overlay = { kind: 'items', tab: 'campus' };
        this.renderOverlay();
        return;
      case 'assign-location':
        this.assignLocation(
          target.dataset.building ?? '',
          target.dataset.locAction ?? '',
          Number(target.dataset.slot) === 1 ? 1 : 0,
          target
        );
        return;
      case 'clear-location':
        this.clearLocation(Number(target.dataset.slot) === 1 ? 1 : 0);
        return;
      case 'building-act':
        this.buildingAction(
          target.dataset.building ?? '',
          target.dataset.locAction ?? '',
          target
        );
        return;
      case 'building-link':
        this.overlay =
          target.dataset.link === 'relations'
            ? { kind: 'relations' }
            : { kind: 'items', tab: 'shop' };
        this.renderOverlay();
        return;
      case 'item-tab':
        this.overlay = { kind: 'items', tab: (target.dataset.value as ItemsTab) ?? 'shop' };
        this.renderOverlay();
        return;
      case 'buy-item':
        this.buyItem(target.dataset.id ?? '');
        return;
      case 'use-item':
        this.useItem(target.dataset.id ?? '', target.dataset.char);
        return;
      case 'campus-act':
        this.campusAction(target.dataset.id ?? '', target.dataset.char);
        return;
      case 'new-game-plus':
        this.startNewPlus();
        return;
      case 'dialogue-click':
        this.audio.sfx.click();
        this.dialogue?.click();
        return;
      case 'skip':
        this.audio.sfx.page();
        this.dialogue?.skip();
        return;
      case 'backlog':
        this.overlay = { kind: 'backlog' };
        this.renderOverlay();
        return;
      case 'event-mode':
        this.switchEventPresentation((target.dataset.mode as EventPresentation) ?? 'auto');
        return;
      case 'toggle-drawer':
        this.toggleEventDrawer();
        return;
      case 'close-drawer':
        this.toggleEventDrawer(false);
        return;
      case 'choose':
        await this.choose(Number(target.dataset.index));
        return;
      case 'advance':
        await this.advance();
        return;
      case 'after-mid':
        await this.afterMid();
        return;
      case 'after-final':
        await this.afterFinal();
        return;
      case 'open-saves':
        await this.openSaves();
        return;
      case 'open-settings':
        await this.openSettings();
        return;
      case 'open-gallery':
        await this.openGallery();
        return;
      case 'close-overlay':
        this.closeOverlay();
        return;
      case 'save-slot':
        await this.saveToSlot(Number(target.dataset.slot));
        return;
      case 'load-save':
        await this.loadSlot(target.dataset.slot === 'auto' ? 'auto' : (Number(target.dataset.slot) as SlotId));
        return;
      case 'delete-save':
        await this.askDelete(target.dataset.slot === 'auto' ? 'auto' : (Number(target.dataset.slot) as SlotId));
        return;
      case 'set-motion':
        this.settings.reducedMotion = target.dataset.value === 'off';
        this.applySettings();
        void this.platform.settings.set(this.settings);
        this.renderOverlay();
        return;
      case 'set-auto-update':
        this.settings.autoCheckUpdates = target.dataset.value === 'on';
        void this.platform.settings.set(this.settings);
        this.renderOverlay();
        return;
      case 'check-updates':
        await this.checkUpdatesNow();
        return;
      case 'open-update-download':
      case 'open-update-page':
        await this.openExternal(target.dataset.url);
        return;
      case 'open-save-folder':
        await this.platform.app.openSaveFolder();
        return;
      case 'toggle-fullscreen':
        await this.platform.app.toggleFullscreen();
        return;
      case 'zoom-in':
        await this.changeZoom(0.1);
        return;
      case 'zoom-out':
        await this.changeZoom(-0.1);
        return;
      case 'zoom-reset':
        await this.changeZoom(1 - this.zoom);
        return;
      case 'confirm-yes':
      case 'confirm-no':
        await this.resolveConfirm(action === 'confirm-yes');
        return;
      case 'reload':
        window.location.reload();
        return;
      default:
        return;
    }
  }

  private async togglePlan(planId: string): Promise<void> {
    if (!this.state) return;
    const before = this.state;
    const blocker = Engine.planBlocker(before, this.data, planId);
    this.state = Engine.togglePlan(before, this.data, planId);
    const changed = this.state.selected.join('|') !== before.selected.join('|');
    if (!changed) {
      if (blocker) toast(blocker);
      return;
    }
    this.audio.sfx.click();
    if (blocker) {
      const name = this.data.plans.find((p) => p.id === planId)?.name ?? planId;
      toast(`计划已替换为「${name}」`);
    }
    this.render();
    void this.autosave();
  }

  /** 桌面周计划的 1 / 2 键：按指定槽位放置，校验仍由 Engine 负责。 */
  private async assignPlan(planId: string, slot: 0 | 1): Promise<void> {
    if (!this.state) return;
    const before = this.state;
    const blocker = Engine.planSlotBlocker(before, this.data, planId, slot);
    this.state = Engine.assignPlanSlot(before, this.data, planId, slot);
    const changed = this.state.selected.join('|') !== before.selected.join('|');
    if (!changed) {
      if (blocker) toast(blocker);
      return;
    }
    this.audio.sfx.click();
    this.render();
    void this.autosave();
  }

  private selectWindow(id: string): void {
    if (!this.state) return;
    this.audio.sfx.click();
    this.state = Engine.selectWindow(this.state, this.data, id);
    this.render();
    void this.autosave();
  }

  private askInfo(id: string): void {
    if (!this.state) return;
    this.audio.sfx.click();
    this.state = Engine.selectInfo(this.state, this.data, id);
    this.render();
    void this.autosave();
  }

  private doRelationAction(charId: string, actionId: string): void {
    if (!this.state) return;
    const status = Engine.relationActionStatus(this.state, this.data, charId, actionId);
    if (!status.allowed) {
      toast(status.reason);
      return;
    }
    const before = this.state;
    this.state = Engine.doRelationAction(this.state, this.data, charId, actionId);
    if (this.state === before) return;
    this.audio.sfx.click();
    this.overlay = { kind: 'relations' };
    this.renderOverlay();
    void this.autosave();
  }

  private borrowMoney(charId: string, amount: number): void {
    if (!this.state) return;
    const next = Engine.borrowMoney(this.state, this.data, charId, amount);
    if (next === this.state) {
      toast('当前名声、额度或未还借款不允许再借');
      return;
    }
    this.state = next;
    this.audio.sfx.click();
    this.overlay = { kind: 'relations' };
    this.renderOverlay();
    void this.autosave();
  }

  private repayLoan(loanId: string): void {
    if (!this.state) return;
    const next = Engine.repayLoan(this.state, this.data, loanId);
    if (next === this.state) {
      toast('钱不够，暂时还不上这笔借款');
      return;
    }
    this.state = next;
    this.audio.sfx.click();
    this.overlay = { kind: 'relations' };
    this.renderOverlay();
    void this.autosave();
  }

  private analyzeEvent(): void {
    if (!this.state) return;
    const next = Engine.analyzeEvent(this.state, this.data);
    if (next === this.state) {
      toast('本周挚友分析次数已用完');
      return;
    }
    this.state = next;
    this.dialogue?.setAnalysis(true);
    const button = document.querySelector<HTMLButtonElement>('[data-action="analyze-event"]');
    if (button) {
      button.textContent = '挚友分析 已看';
      button.disabled = true;
    }
    toast('挚友帮你把选项的利弊拆开了');
    this.audio.sfx.page();
    void this.autosave();
  }

  private buyItem(itemId: string): void {
    if (!this.state) return;
    const next = Engine.buyItem(this.state, this.data, itemId);
    if (next === this.state) {
      toast('买不了：小钱钱不够，或这件道具已经持有');
      return;
    }
    this.state = next;
    this.audio.sfx.click();
    this.overlay = { kind: 'items', tab: 'shop' };
    this.renderOverlay();
    void this.autosave();
  }

  private useItem(itemId: string, targetId?: string): void {
    if (!this.state) return;
    const status = Engine.itemActionStatus(this.state, this.data, itemId, targetId);
    if (!status.allowed) {
      toast(status.reason);
      return;
    }
    const before = this.state;
    const next = Engine.useItem(this.state, this.data, itemId, targetId);
    if (next === before) {
      toast('现在用不了这件道具');
      return;
    }
    this.state = next;
    this.audio.sfx.click();
    if (next.lastDice) toast(`掷骰：${next.lastDice.dice.join(' + ')} = ${next.lastDice.total}`);
    this.overlay = { kind: 'items', tab: 'bag' };
    this.renderOverlay();
    void this.autosave();
  }

  private assignLocation(
    buildingId: string,
    actionId: string,
    slot: 0 | 1,
    source: HTMLElement
  ): void {
    if (!this.state) return;
    const card = source.closest<HTMLElement>('.bld-action');
    const companions = Number(
      card?.querySelector<HTMLSelectElement>('[data-role="loc-companions"]')?.value ?? 0
    );
    const targetId =
      card?.querySelector<HTMLSelectElement>('[data-role="loc-target"]')?.value || undefined;
    const status = Engine.planLocationStatus(
      this.state,
      this.data,
      slot,
      buildingId,
      actionId,
      companions,
      targetId
    );
    if (!status.allowed) {
      toast(status.reason);
      return;
    }
    const next = Engine.assignPlanLocation(
      this.state,
      this.data,
      slot,
      buildingId,
      actionId,
      companions,
      targetId
    );
    if (next === this.state) {
      toast('这次地点安排没有生效');
      return;
    }
    this.state = next;
    this.audio.sfx.click();
    this.overlay = { kind: 'items', tab: 'campus' };
    this.renderOverlay();
    void this.autosave();
  }

  private clearLocation(slot: 0 | 1): void {
    if (!this.state) return;
    this.state = Engine.clearPlanLocation(this.state, slot);
    this.audio.sfx.click();
    this.overlay = { kind: 'items', tab: 'campus' };
    this.renderOverlay();
    void this.autosave();
  }

  private buildingAction(buildingId: string, actionId: string, source: HTMLElement): void {
    if (!this.state) return;
    const card = source.closest<HTMLElement>('.bld-action');
    const targetId =
      card?.querySelector<HTMLSelectElement>('[data-role="loc-target"]')?.value || undefined;
    const status = Engine.buildingActionStatus(this.state, this.data, buildingId, actionId, targetId);
    if (!status.allowed) {
      toast(status.reason);
      return;
    }
    const before = this.state;
    const next = Engine.doBuildingAction(this.state, this.data, buildingId, actionId, targetId);
    if (next === before) {
      toast('这次行动没有生效');
      return;
    }
    this.state = next;
    this.audio.sfx.click();
    if (next.lastDice) toast(next.lastDice.outcome);
    this.overlay = { kind: 'items', tab: 'campus' };
    this.renderOverlay();
    void this.autosave();
  }

  private campusAction(actionId: string, targetId?: string): void {
    if (!this.state) return;
    const status = Engine.campusActionStatus(this.state, this.data, actionId, targetId);
    if (!status.allowed) {
      toast(status.reason);
      return;
    }
    const before = this.state;
    const next = Engine.doCampusAction(this.state, this.data, actionId, targetId);
    if (next === before) {
      toast('这次行动没有生效');
      return;
    }
    this.state = next;
    this.audio.sfx.click();
    if (next.lastDice) toast(next.lastDice.outcome);
    this.overlay = { kind: 'items', tab: 'campus' };
    this.renderOverlay();
    void this.autosave();
  }

  private async resolveCheckpoint(participate: boolean): Promise<void> {
    if (!this.state || this.state.phase !== 'checkpoint') return;
    this.audio.sfx.exam();
    this.state = Engine.resolveCheckpoint(this.state, this.data, participate);
    this.render();
    void this.autosave();
  }

  private async advanceAfterCheckpoint(): Promise<void> {
    if (!this.state || this.state.phase !== 'checkpointResult') return;
    this.audio.sfx.page();
    this.state = Engine.advanceAfterCheckpoint(this.state, this.data);
    this.render();
    void this.autosave();
  }

  private async chooseHoliday(index: number): Promise<void> {
    if (!this.state || this.state.phase !== 'transition') return;
    this.audio.sfx.page();
    this.state = Engine.chooseHoliday(this.state, this.data, index);
    this.render();
    void this.autosave();
  }

  private selectCourse(optionId: string): void {
    if (!this.state || this.state.phase !== 'courseSelect') return;
    const before = this.state;
    this.state = Engine.selectCourses(this.state, this.data, optionId);
    if (this.state === before) return;
    this.audio.sfx.page();
    this.render();
    void this.autosave();
  }

  private doChecklist(itemId: string): void {
    if (!this.state || this.state.phase !== 'plan') return;
    this.state = Engine.doChecklistItem(this.state, this.data, itemId as Engine.ChecklistItemStatus['id']);
    this.render();
    void this.autosave();
  }

  private async startWeek(): Promise<void> {
    if (!this.state) return;
    const before = this.state;
    this.state = Engine.startWeek(before, this.data);
    const progressed = this.state.phase !== 'plan' || this.state.week !== before.week;
    if (!progressed) {
      this.render();
      if (this.state.selected.length !== 2) {
        toast('本周计划已失效，已自动清理，请重新选择两个计划');
      }
      return;
    }
    this.audio.sfx.page();
    this.backlog = [];
    this.render();
    void this.autosave();
  }

  /** 回填只做短结算，不占事件位与计划槽，也不打开事件界面。 */
  private catchUpBackfill(): void {
    if (!this.state) return;
    const before = this.state;
    this.state = Engine.catchUpBackfill(this.state, this.data);
    if (this.state === before) return;
    this.audio.sfx.click();
    this.render();
    void this.autosave();
  }

  private dismissBackfill(): void {
    if (!this.state) return;
    const before = this.state;
    this.state = Engine.dismissBackfill(this.state);
    if (this.state === before) return;
    this.audio.sfx.click();
    this.render();
    void this.autosave();
  }

  private async choose(index: number): Promise<void> {
    if (!this.state || this.state.phase !== 'event') return;
    const event = findEvent(this.data, this.state.currentEvent);
    if (!event || !event.choices[index]) return;
    this.dialogue?.destroy();
    this.dialogue = null;
    this.state = Engine.resolveChoice(this.state, this.data, index);
    this.audio.sfx.result();
    this.render();
    void this.autosave();
  }

  private async advance(): Promise<void> {
    if (!this.state || this.state.phase !== 'eventResult') return;
    this.audio.sfx.page();
    this.state = Engine.commitEventResult(this.state, this.data);
    this.render();
    void this.autosave();
  }

  private async afterMid(): Promise<void> {
    if (!this.state || this.state.phase !== 'mid') return;
    this.audio.sfx.page();
    this.state = Engine.advanceAfterMidterm(this.state, this.data);
    this.render();
    void this.autosave();
  }

  private async afterFinal(): Promise<void> {
    if (!this.state || this.state.phase !== 'final') return;
    this.audio.sfx.exam();
    this.state = Engine.advanceAfterFinal(this.state, this.data);
    this.render();
    void this.autosave();
  }

  private timeModeOverride(): 'weeks' | 'nodes' | undefined {
    const value = new URLSearchParams(window.location.search).get('timeMode');
    return value === 'weeks' || value === 'nodes' ? value : undefined;
  }

  private async startNew(): Promise<void> {
    const run = (): void => {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? Date.now() >>> 0;
      this.state = Engine.createGame(this.data, seed, Date.now(), {
        ngPlus: this.state?.ngPlus ?? 0,
        collectionCount: Object.keys(this.endings).length,
        runNo: (this.state?.runNo ?? 0) + 1,
        timeMode: this.timeModeOverride()
      });
      this.screen = 'game';
      this.overlay = null;
      this.backlog = [];
      this.endingSoundPlayed = false;
      this.render();
      void this.autosave();
    };
    // 标题页也可能存在自动档：新游戏会立即覆盖它，因此同样需要确认。
    if (this.state || this.saves?.auto?.exists) {
      this.overlay = {
        kind: 'confirm',
        title: '开始新游戏',
        body: '自动存档中的进度将被覆盖，手动存档不受影响。确定从大一上重新开始吗？',
        confirmText: '重新开始',
        action: run
      };
      this.renderOverlay();
    } else {
      run();
    }
  }

  private startNewPlus(): void {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? Date.now() >>> 0;
    this.state = Engine.createGame(this.data, seed, Date.now(), {
      ngPlus: (this.state?.ngPlus ?? 0) + 1,
      collectionCount: Object.keys(this.endings).length,
      runNo: (this.state?.runNo ?? 1) + 1,
      timeMode: this.timeModeOverride(),
      // 二周目携带上一周目最后 3 条章末记忆（接口已预留）。
      memories: (this.state?.memories ?? []).slice(-3)
    });
    this.screen = 'game';
    this.overlay = null;
    this.backlog = [];
    this.endingSoundPlayed = false;
    this.render();
    void this.autosave();
    toast(`第 ${this.state.ngPlus + 1} 周目开始，已继承结局收集加成`);
  }

  private async continueGame(): Promise<void> {
    const result = await this.platform.saves.read('auto');
    if (!result.ok) {
      this.status = result.message;
      await this.refreshSaves();
      this.render();
      return;
    }
    this.applyEnvelope(result.envelope, result.recoveredFromBackup);
  }

  private applyEnvelope(envelope: SaveEnvelope, recovered: boolean): void {
    this.state = Engine.hydrateState(envelope.state, this.data);
    this.slotRevisions.set(envelope.slot, envelope.revision ?? 0);
    this.screen = 'game';
    this.overlay = null;
    this.backlog = [];
    this.endingSoundPlayed = false;
    this.render();
    if (recovered) toast('主存档不可读，已从备份恢复');
  }

  private async quit(): Promise<void> {
    const run = async (): Promise<void> => {
      const result = await this.flush();
      if (!result.ok) {
        toast(`存档失败，已取消退出：${result.error ?? '未知错误'}`);
        return;
      }
      await this.platform.app.quit();
    };
    if (this.state) {
      this.overlay = {
        kind: 'confirm',
        title: '退出游戏',
        body: '退出前会自动保存当前进度。',
        confirmText: '退出',
        action: run
      };
      this.renderOverlay();
    } else {
      await run();
    }
  }

  /** 游戏内任意界面点击返回 / 按 Esc：先确认，再决定保存还是丢弃未落盘的改动。 */
  private async requestReturnToTitle(): Promise<void> {
    if (this.screen !== 'game' || !this.state) return;
    this.overlay = { kind: 'return-confirm', dirty: this.hasUnsavedProgress() };
    this.renderOverlay();
  }

  /** 保存并返回：写盘失败时留在当前界面并提示，不丢失内存中的进度。 */
  private async saveAndReturnToTitle(): Promise<void> {
    if (!this.state) {
      await this.leaveToTitle();
      return;
    }
    const result = await this.flush();
    if (!result.ok) {
      this.overlay = {
        kind: 'return-confirm',
        dirty: true,
        error: `保存失败：${result.error ?? '未知错误'}。可以重试，或不保存返回。`
      };
      this.renderOverlay();
      return;
    }
    await this.leaveToTitle();
    toast('已保存，可从主界面「继续上次进度」回到本周');
  }

  /** 只离开界面，不写盘：磁盘上的自动存档保持原样。 */
  private async leaveToTitle(): Promise<void> {
    this.dialogue?.destroy();
    this.dialogue = null;
    this.state = null;
    this.screen = 'title';
    this.overlay = null;
    this.backlog = [];
    this.endingSoundPlayed = false;
    await this.refreshSaves();
    this.render();
  }

  private hasUnsavedProgress(): boolean {
    return !!this.state && this.savedRevision < this.revision;
  }

  private async autoCheckUpdates(): Promise<void> {
    if (!this.settings.autoCheckUpdates) return;
    let result: UpdateCheckResult | null = null;
    try {
      result = await this.platform.updates.check(false);
    } catch {
      return; // 检查能力不可用时完全静默
    }
    if (!result) return;
    this.updateState = { lastCheckAt: result.checkedAt, lastResult: result };
    this.updateUi = { phase: 'done', result };
    if (this.overlay?.kind === 'settings') {
      this.renderOverlay();
      return;
    }
    if (result.status !== 'update' || !result.release) return;
    if (this.screen === 'title' && !this.overlay) {
      this.overlay = { kind: 'update' };
      this.renderOverlay();
    } else {
      toast(`发现新版本 v${result.release.version}，可在设置中查看`);
    }
  }

  private async checkUpdatesNow(): Promise<void> {
    this.updateUi = { phase: 'checking', result: this.updateUi.result };
    if (this.overlay?.kind === 'settings') this.renderOverlay();
    let result: UpdateCheckResult | null = null;
    try {
      result = await this.platform.updates.check(true);
    } catch {
      result = null;
    }
    this.updateUi = { phase: 'done', result };
    if (result) this.updateState = { lastCheckAt: result.checkedAt, lastResult: result };
    if (this.overlay?.kind === 'settings') {
      this.renderOverlay();
      return;
    }
    if (result?.status === 'update') {
      this.overlay = { kind: 'update' };
      this.renderOverlay();
    } else if (result?.status === 'current') {
      toast('已是最新版本');
    } else if (result?.status === 'error') {
      toast('检查失败，不影响游戏');
    }
  }

  private async openExternal(url: string | undefined): Promise<void> {
    if (!url) return;
    try {
      await this.platform.app.openExternal(url);
    } catch {
      toast('无法打开外部地址');
    }
  }

  /* ==================== 浮层 ==================== */

  private async openSaves(): Promise<void> {
    this.overlay = { kind: 'saves', feedback: '' };
    this.renderOverlay();
    try {
      this.saves = await this.platform.saves.list();
    } catch {
      if (this.overlay?.kind === 'saves') this.overlay = { kind: 'saves', feedback: '无法读取存档列表' };
    }
    this.renderOverlay();
  }

  private async openSettings(): Promise<void> {
    this.overlay = { kind: 'settings' };
    this.renderOverlay();
    try {
      this.updateState = await this.platform.updates.getState();
    } catch {
      // 更新状态读取失败不影响设置页
    }
    if (this.overlay?.kind === 'settings') this.renderOverlay();
  }

  private async openGallery(): Promise<void> {
    try {
      this.endings = await this.platform.collection.list();
    } catch {
      // 收集品读取失败不阻塞图鉴
    }
    this.overlay = { kind: 'gallery' };
    this.renderOverlay();
  }

  private closeOverlay(): void {
    this.overlay = null;
    // 浮层里的购买、地点安排等会改动计划/属性，关闭时重绘一次计划桌面。
    if (this.state?.phase === 'plan' && this.screen === 'game') this.renderGame();
    this.renderOverlay();
  }

  /** 顶栏「菜单」是原生 details，点击外部或执行操作后收起。 */
  private closeTopMenu(): void {
    document.querySelectorAll<HTMLDetailsElement>('details.tb-menu-wrap[open]').forEach((el) => {
      el.open = false;
    });
  }

  private async saveToSlot(slot: number): Promise<void> {
    if (!this.state) return;
    if (!this.overlay || this.overlay.kind !== 'saves') this.overlay = { kind: 'saves', feedback: '' };
    this.setSaveFeedback('正在写入…');
    try {
      const result = await this.queueSave(slot as SlotId);
      if (!result.ok && result.conflict) {
        // 不静默覆盖：把磁盘上的新版本交给玩家决定。
        this.overlay = {
          kind: 'confirm',
          title: '存档冲突',
          body: `${result.error ?? '磁盘存档已更新'}。要用当前进度覆盖磁盘上的存档吗？`,
          confirmText: '覆盖',
          action: async () => {
            const forced = await this.queueSave(slot as SlotId, true);
            this.overlay = {
              kind: 'saves',
              feedback: forced.ok ? `已覆盖存档位 ${slot}` : `保存失败：${forced.error ?? '未知错误'}`
            };
            await this.refreshSaves();
            this.renderOverlay();
          }
        };
        this.renderOverlay();
        return;
      }
      this.setSaveFeedback(result.ok ? `已保存至存档位 ${slot}` : `保存失败：${result.error ?? '未知错误'}`);
    } catch (err) {
      this.setSaveFeedback(`保存失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
    await this.refreshSaves();
    this.renderOverlay();
  }

  private async loadSlot(slot: SlotId): Promise<void> {
    const result = await this.platform.saves.read(slot);
    if (!result.ok) {
      this.setSaveFeedback(result.message);
      await this.refreshSaves();
      this.renderOverlay();
      return;
    }
    this.applyEnvelope(result.envelope, result.recoveredFromBackup);
    toast(`已读取${slot === 'auto' ? '自动存档' : `存档位 ${slot}`}`);
  }

  private async askDelete(slot: SlotId): Promise<void> {
    this.overlay = {
      kind: 'confirm',
      title: '删除存档',
      body: `${slot === 'auto' ? '自动存档' : `存档位 ${slot}`}将被删除，其他存档不受影响。此操作不可撤销。`,
      confirmText: '删除',
      action: async () => {
        const result = await this.platform.saves.remove(slot);
        await this.refreshSaves();
        this.overlay = { kind: 'saves', feedback: result.ok ? '已删除' : `删除失败：${result.error ?? ''}` };
        this.renderOverlay();
      }
    };
    this.renderOverlay();
  }

  private async resolveConfirm(yes: boolean): Promise<void> {
    if (!this.overlay || this.overlay.kind !== 'confirm') return;
    const action = this.overlay.action;
    this.overlay = null;
    this.renderOverlay();
    if (yes) await action();
  }

  private setSaveFeedback(message: string): void {
    if (this.overlay?.kind === 'saves') this.overlay = { kind: 'saves', feedback: message };
  }

  /* ==================== 存档 ==================== */

  private expectedRevisionFor(slot: SlotId): number {
    const known = this.slotRevisions.get(slot);
    if (known !== undefined) return known;
    const info = slot === 'auto' ? this.saves?.auto : this.saves?.slots.find((s) => s.slot === slot);
    return info?.revision ?? 0;
  }

  private queueSave(slot: SlotId, force = false): Promise<WriteResult> {
    if (!this.state) return Promise.resolve({ ok: false, error: '没有进行中的游戏' });
    const snapshot = JSON.parse(JSON.stringify(this.state)) as GameState;
    const envelope = envelopeFor(snapshot, slot);
    const expected = force ? undefined : this.expectedRevisionFor(slot);
    const task = this.saveQueue.then(async () => {
      const result = await this.platform.saves.write(slot, envelope, expected);
      if (result.ok && typeof result.revision === 'number') {
        this.slotRevisions.set(slot, result.revision);
      }
      return result;
    });
    this.saveQueue = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  /** 金钱警戒触发：回到最近一份余额为正的状态。 */
  private async forceReloadMoney(): Promise<void> {
    const fallback = this.lastSafeState
      ? (JSON.parse(JSON.stringify(this.lastSafeState)) as GameState)
      : Engine.createGame(this.data, crypto.getRandomValues(new Uint32Array(1))[0] ?? Date.now(), Date.now());
    fallback.flags.forceReload = false;
    fallback.flags.moneyWarning = false;
    this.state = Engine.hydrateState(fallback, this.data);
    this.overlay = null;
    this.dialogue?.destroy();
    this.dialogue = null;
    this.backlog = [];
    this.render();
    toast('小钱钱归零后再次扣款，已强制读档到上一份安全进度');
    void this.autosave();
  }

  private async autosave(): Promise<void> {
    if (!this.state) return;
    // 每次尝试写盘都推进版本；成功后才把该版本记为已保存。
    const revision = ++this.revision;
    try {
      const result = await this.queueSave('auto');
      if (result.ok) {
        this.savedRevision = Math.max(this.savedRevision, revision);
        this.saves = await this.platform.saves.list();
      } else {
        this.notifyAutosaveFailure(
          result.conflict ? '存档已被其他窗口更新，已跳过自动覆盖' : result.error
        );
      }
    } catch (err) {
      this.notifyAutosaveFailure(err instanceof Error ? err.message : undefined);
    }
  }

  /** 自动存档失败不打断游戏，但必须让玩家知道，且做节流避免刷屏。 */
  private notifyAutosaveFailure(error?: string): void {
    const now = Date.now();
    if (now - this.lastAutosaveErrorAt < 8000) return;
    this.lastAutosaveErrorAt = now;
    toast(`自动存档失败，请检查磁盘空间或权限${error ? `：${error}` : ''}`);
  }

  private async refreshSaves(): Promise<void> {
    try {
      this.saves = await this.platform.saves.list();
    } catch {
      // 保留旧列表
    }
  }

  private async flush(): Promise<WriteResult> {
    if (!this.state) return { ok: true };
    const revision = ++this.revision;
    try {
      const result = await this.queueSave('auto');
      if (result.ok) this.savedRevision = Math.max(this.savedRevision, revision);
      return result;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '写入失败' };
    }
  }

  private async flushAndClose(): Promise<void> {
    if (!this.state) {
      this.platform.app.confirmClose();
      return;
    }
    const result = await this.flush();
    if (result.ok) {
      this.platform.app.confirmClose();
      return;
    }
    // 写盘失败时先阻止关闭，让玩家明确选择是否承担丢失进度的风险。
    this.platform.app.closeAborted();
    this.overlay = {
      kind: 'confirm',
      title: '自动存档失败',
      body: `无法写入自动存档：${result.error ?? '未知错误'}。直接退出会丢失本周进度，建议先检查磁盘空间或文件权限。`,
      confirmText: '仍然退出',
      action: async () => {
        this.platform.app.confirmClose();
      }
    };
    this.renderOverlay();
  }

  /* ==================== 渲染 ==================== */

  private render(): void {
    if (this.state?.flags.forceReload) {
      void this.forceReloadMoney();
      return;
    }
    if (this.state && this.state.stats.money > 0 && this.screen === 'game') {
      this.lastSafeState = JSON.parse(JSON.stringify(this.state)) as GameState;
    }
    this.planDesk?.destroy();
    this.planDesk = null;
    if (this.screen !== 'game' || !this.state || this.state.phase !== 'plan') {
      this.planView.openModule = null;
    }
    const view = this.captureViewState();
    if (this.screen === 'title' || !this.state) {
      this.dialogue?.destroy();
      this.dialogue = null;
      this.renderTitle();
      this.renderOverlay();
      this.restoreViewState(view);
      this.afterRender();
      this.announce();
      return;
    }
    this.renderGame();
    this.renderOverlay();
    this.restoreViewState(view);
    this.afterRender();
    this.announce();
  }

  /** 整屏切换时给读屏一个简短播报。 */
  private announce(): void {
    const live = document.getElementById('sr-live');
    if (!live) return;
    live.textContent =
      this.screen === 'title' || !this.state
        ? '标题页'
        : `${this.state.semesterIndex + 1} 学期，第 ${this.state.week} 周，${phaseLabel(this.state.phase)}`;
  }

  /** 整屏 innerHTML 重建前记录滚动位置与焦点，避免每次点击都跳回顶部。 */
  private captureViewState(): {
    scrolls: Array<[string, number]>;
    focusAction: string;
    focusId: string;
  } {
    const scrolls: Array<[string, number]> = [];
    for (const selector of ['.plan-grid', '.plan-aside', '.plan-desk .plan-list', '.rel-grid', '.table-scroll']) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) scrolls.push([selector, el.scrollTop]);
    }
    const active = document.activeElement as HTMLElement | null;
    return {
      scrolls,
      focusAction: active?.dataset.action ?? '',
      focusId: active?.dataset.id ?? ''
    };
  }

  private restoreViewState(view: {
    scrolls: Array<[string, number]>;
    focusAction: string;
    focusId: string;
  }): void {
    for (const [selector, top] of view.scrolls) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) el.scrollTop = top;
    }
    if (!view.focusAction || this.overlay) return;
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>(`[data-action="${view.focusAction.replace(/"/g, '\\"')}"]`)
    );
    const target = view.focusId ? nodes.find((n) => n.dataset.id === view.focusId) ?? nodes[0] : nodes[0];
    target?.focus({ preventScroll: true });
  }

  /** 渲染后的动效挂载：数字滚动 + 场景视差。 */
  private afterRender(): void {
    requestAnimationFrame(() => {
      animateRollNumbers(document.getElementById('screen') ?? document);
      this.bindSceneMotion();
    });
  }

  private bindSceneMotion(): void {
    const host = document.querySelector<HTMLElement>('.event-screen, .title-wrap, .ending-screen');
    const scene = host?.querySelector<HTMLElement>('.scene-photo-wrap');
    if (!host || !scene) return;
    host.addEventListener(
      'pointermove',
      (event) => {
        const rect = host.getBoundingClientRect();
        const x = (event.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        const y = (event.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        scene.style.setProperty('--px', `${(x * 16).toFixed(2)}px`);
        scene.style.setProperty('--py', `${(y * 10).toFixed(2)}px`);
      },
      { passive: true }
    );
    host.addEventListener('pointerleave', () => {
      scene.style.setProperty('--px', '0px');
      scene.style.setProperty('--py', '0px');
    });
  }

  private renderTitle(): void {
    const screen = document.getElementById('screen');
    if (!screen) return;
    const auto: SaveSlotInfo | null = this.saves?.auto ?? null;
    screen.innerHTML = titleHTML({
      data: this.data,
      auto,
      endings: this.endings,
      info: this.info,
      status: this.status
    });
    this.audio.ambience('off');
    this.audio.startBgm('calm');
  }

  private renderGame(): void {
    const screen = document.getElementById('screen');
    const state = this.state;
    if (!screen || !state) return;
    this.dialogue?.destroy();
    this.dialogue = null;

    if (state.phase === 'plan') {
      screen.innerHTML = gameShell(state, this.data, planDeskHTML(state, this.data, this.planView));
      const host = screen.querySelector<HTMLElement>('.plan-desk');
      if (host) {
        this.planDesk = mountPlanDesk(host, state, this.data, this.planView, {
          onAssignPlan: (planId, slot) => {
            void this.assignPlan(planId, slot);
          }
        });
      }
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      return;
    }
    if (state.phase === 'courseSelect') {
      screen.innerHTML = courseSelectHTML(state, this.data);
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      return;
    }
    if (state.phase === 'event') {
      const event = findEvent(this.data, state.currentEvent);
      screen.innerHTML = gameShell(state, this.data, eventScreenHTML(state, this.data, this.eventPresentation));
      if (event) {
        this.mountDialogue(event);
      }
      return;
    }
    if (state.phase === 'eventResult') {
      screen.innerHTML = gameShell(state, this.data, eventScreenHTML(state, this.data, this.eventPresentation));
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      return;
    }
    if (state.phase === 'checkpoint') {
      screen.innerHTML = checkpointHTML(state, this.data);
      this.audio.ambience('off');
      this.audio.startBgm('tense');
      return;
    }
    if (state.phase === 'checkpointResult') {
      screen.innerHTML = checkpointResultHTML(state, this.data);
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      return;
    }
    if (state.phase === 'mid') {
      screen.innerHTML = midReportHTML(state, this.data);
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      return;
    }
    if (state.phase === 'final') {
      screen.innerHTML = finalReportHTML(state, this.data);
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      return;
    }
    if (state.phase === 'transition') {
      screen.innerHTML = transitionHTML(state, this.data);
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      return;
    }
    if (state.phase === 'ending') {
      screen.innerHTML = endingHTML(state, this.data);
      this.audio.ambience('off');
      this.audio.startBgm('calm');
      if (!this.endingSoundPlayed) {
        this.audio.sfx.ending();
        this.endingSoundPlayed = true;
      }
      this.recordEnding();
    }
  }

  private mountDialogue(event: NonNullable<ReturnType<typeof findEvent>>): void {
    const resume = this.eventResume;
    this.eventResume = null;
    const reading = resolveEventPresentation(event, this.eventPresentation) === 'reading';
    this.dialogue = new Dialogue(
      event,
      this.state?.loverName ?? '沈知夏',
      () => (this.settings.reducedMotion || this.systemReducedMotion ? 9999 : this.settings.textSpeed),
      (who, text) => {
        this.backlog.push({ who, text });
      },
      Object.fromEntries(this.data.characters.map((character) => [character.id, character.name])),
      Boolean(this.state?.flags[`analyze_${event.id}`]),
      reading,
      resume?.index ?? 0,
      resume?.choices ?? false
    );
    this.backlog = [];
    this.dialogue.start();
    this.audio.ambience(event.weather === 'rain' ? 'rain' : 'off');
    const pressure = this.state?.stats.pressure ?? 0;
    this.audio.startBgm(pressure >= 75 || event.forced ? 'tense' : 'calm');
    if (event.sfx === 'phone') window.setTimeout(() => this.audio.sfx.phone(), 260);
    if (event.sfx === 'door') window.setTimeout(() => this.audio.sfx.door(), 380);
  }

  private renderOverlay(): void {
    this.updateHomeEntry();
    const overlay = document.getElementById('overlay');
    if (!overlay) return;
    const current = this.overlay;
    const screen = document.getElementById('screen');
    // 必须在设置 inert 之前记录焦点：设置 inert 会立刻把焦点移回 body。
    const activeBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (current) {
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      screen?.setAttribute('inert', '');
    } else {
      overlay.removeAttribute('role');
      overlay.removeAttribute('aria-modal');
      overlay.removeAttribute('aria-label');
      screen?.removeAttribute('inert');
    }
    if (!current) {
      if (this.state?.phase === 'eventResult') {
        overlay.className = 'on';
        overlay.innerHTML = resultModalHTML(this.state, this.data);
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', '事件结算');
        return;
      }
      overlay.className = '';
      overlay.innerHTML = '';
      if (this.overlayOpen) {
        this.overlayOpen = false;
        const previous = this.lastFocusBeforeOverlay;
        this.lastFocusBeforeOverlay = null;
        if (previous?.isConnected) previous.focus({ preventScroll: true });
      }
      return;
    }
    if (!this.overlayOpen) {
      this.overlayOpen = true;
      this.lastFocusBeforeOverlay = activeBefore;
    }
    let html = '';
    if (current.kind === 'saves') {
      html = savesModalHTML(this.saves, !!this.state, current.feedback);
    } else if (current.kind === 'settings') {
      html = settingsModalHTML(this.settings, this.info, this.zoom, {
        currentVersion: this.info?.version ?? '',
        lastCheckAt: this.updateState?.lastCheckAt ?? 0,
        checking: this.updateUi.phase === 'checking',
        result: this.updateUi.result
      });
    } else if (current.kind === 'update' && this.updateUi.result?.release) {
      html = updateModalHTML(this.updateUi.result, UPDATE_REPO_URL);
    } else if (current.kind === 'return-confirm') {
      html = returnConfirmModalHTML(current.dirty, this.currentPositionLabel(), current.error);
    } else if (current.kind === 'gallery') {
      html = galleryModalHTML(this.endings, this.data);
    } else if (current.kind === 'backlog') {
      html = backlogModalHTML(this.backlog);
    } else if (current.kind === 'ledger' && this.state) {
      html = ledgerModalHTML(this.state, this.data);
    } else if (current.kind === 'relations' && this.state) {
      html = relationsModalHTML(this.state, this.data);
    } else if (current.kind === 'items' && this.state) {
      html = itemsModalHTML(this.state, this.data, current.tab);
    } else if (current.kind === 'confirm') {
      html = confirmModalHTML(current.title, current.body, current.confirmText);
    }
    const activeEl =
      document.activeElement instanceof HTMLElement && overlay.contains(document.activeElement)
        ? document.activeElement
        : null;
    const focusAction = activeEl?.dataset.action;
    const focusValue = activeEl?.dataset.value;
    overlay.className = 'on';
    overlay.innerHTML = html;
    overlay.setAttribute('aria-label', overlay.querySelector('h2')?.textContent?.trim() || '对话框');
    // 重绘后把焦点还给同一个控件（例如开关切换后不要跳回关闭按钮）
    let target: HTMLElement | null = null;
    if (focusAction) {
      // 只找真正可聚焦的控件：弹层背景 div 也带 data-action，focus() 会失败并把焦点丢回 body。
      const compounds = ['button', 'input', 'select', 'textarea', '[href]', '[tabindex]:not([tabindex="-1"])'];
      const byAction = (value?: string): string => {
        const attr = `[data-action="${focusAction}"]` + (value !== undefined ? `[data-value="${value}"]` : '');
        return compounds.map((s) => s + attr).join(', ');
      };
      target = overlay.querySelector<HTMLElement>(byAction(focusValue));
      // 开关/分段切换后 data-value 会翻转，找不到旧值就退回同动作控件。
      if (!target && focusValue) target = overlay.querySelector<HTMLElement>(byAction());
    }
    if (target) {
      target.focus({ preventScroll: true });
    } else if (!overlay.contains(document.activeElement)) {
      overlay
        .querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')
        ?.focus({ preventScroll: true });
    }
  }

  /** 返回入口常驻窗口标题栏；浏览器预览时退化为悬浮按钮。 */
  private updateHomeEntry(): void {
    const inGame = this.screen === 'game' && !!this.state && !this.fatal;
    const desktopBtn = document.getElementById('wb-home') as HTMLButtonElement | null;
    if (desktopBtn) {
      desktopBtn.hidden = !inGame;
      desktopBtn.disabled = !inGame || !!this.overlay;
      return;
    }
    let fab = document.getElementById('home-fab') as HTMLButtonElement | null;
    if (!inGame) {
      fab?.remove();
      return;
    }
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'home-fab';
      fab.className = 'home-fab';
      fab.type = 'button';
      fab.dataset.action = 'to-title';
      fab.title = '返回主界面（Esc）';
      fab.innerHTML = '<span aria-hidden="true">↩</span> 主界面 <kbd>Esc</kbd>';
      document.getElementById('stage')?.appendChild(fab);
    }
    fab.disabled = !!this.overlay;
  }

  private currentPositionLabel(): string {
    if (!this.state) return '';
    const semester = this.data.semesters.find((s) => s.index === this.state?.semesterIndex);
    return `${semester?.name ?? `第 ${this.state.semesterIndex + 1} 学期`} · 第 ${this.state.week} 周`;
  }

  private renderFatal(message: string): void {
    this.fatal = true;
    const screen = document.getElementById('screen');
    if (!screen) return;
    screen.innerHTML = `<div class="boot-screen">
      <div class="boot-kicker">启动异常</div>
      <div class="boot-title">暂时没有打开</div>
      <div class="boot-body">${esc(message)}<br /><br />你的存档仍然保存在本机，重新打开程序可以继续。</div>
      <div class="boot-actions"><button class="btn" data-action="reload">重新载入</button></div>
    </div>`;
  }

  private recordEnding(): void {
    const ending = this.state?.ending;
    if (!ending || !this.state) return;
    const key = `${ending.id}|${this.state.createdAt}`;
    if (this.recordedEndings.has(key)) return;
    this.recordedEndings.add(key);
    const record: EndingRecord = {
      id: ending.id,
      title: ending.title,
      date: new Date().toISOString().slice(0, 10),
      gpa: ending.gpa
    };
    this.endings = { ...this.endings, [record.id]: record };
    void this.platform.collection.record(record);
  }

  /** 调试与无头验证用：当前 phase 文本。 */
  get phaseText(): string {
    return this.state ? `${this.state.week}/${phaseLabel(this.state.phase)}` : 'title';
  }
}

import { ART } from './art';
import type { EventDef } from '../shared/gameTypes';
import { esc, renderText } from './ui';

const PORTRAIT_LEFT: Record<string, boolean> = { chen: true, ke: true, mom: true, dad: true, teacher: true };
/** 电话/旁白类角色不出立绘。 */
const NO_PORTRAIT = new Set(['family']);
const ROLE_TAG: Record<string, string> = {
  chen: '班长 · 室友',
  zhao: '室友',
  lin: '室友',
  su: '学习委员',
  ke: '文艺委员',
  he: '团支书 · 科协会长',
  zhou: '街舞社社长',
  xiaoman: '宣传部主席',
  mentor: '学业班主任',
  lover: '偶遇',
  mom: '家人',
  dad: '家人',
  teacher: '辅导员'
};

const EFFECT_LABELS: Record<string, string> = {
  study: '学业',
  english: '英语',
  energy: '精力',
  pressure: '压力',
  focus: '专注',
  selfTrust: '自信',
  boundary: '边界',
  money: '金钱',
  sleep: '睡眠',
  stability: '稳定'
};

/** 选项代价：把数值和关系增量直接写在按钮上，避免选完才知道代价。 */
function choiceEffectsHTML(
  effects: EventDef['choices'][number]['effects'],
  names: Record<string, string>,
  analysis = false
): string {
  const items: { text: string; good: boolean }[] = [];
  for (const [key, label] of Object.entries(EFFECT_LABELS)) {
    const value = (effects as Record<string, number | undefined>)[key];
    if (typeof value !== 'number' || value === 0) continue;
    const inverted = key === 'pressure' || key === 'sleep';
    items.push({ text: `${label} ${value > 0 ? '+' : ''}${value}`, good: inverted ? value < 0 : value > 0 });
  }
  for (const [id, value] of Object.entries(effects.rel ?? {})) {
    if (!value) continue;
    items.push({ text: `${names[id] ?? id} ${value > 0 ? '+' : ''}${value}`, good: value > 0 });
  }
  if (!items.length) return '';
  return `<span class="choice-eff">${analysis ? '<em class="analysis-tag">挚友分析</em>' : ''}${items
    .slice(0, 6)
    .map(
      (item) =>
        `<em class="${item.good ? 'good' : 'bad'}">${analysis ? `${item.good ? '利' : '弊'}·` : ''}${esc(item.text)}</em>`
    )
    .join('')}</span>`;
}

/** 事件对白的打字机与选项展开。只操作 DOM，不修改游戏状态。 */
export class Dialogue {
  private idx = 0;
  private full = '';
  private shown = 0;
  private typing = false;
  private raf = 0;
  private lastTs = 0;
  private choicesShown = false;
  private portraitKey = '';
  private portraitSide: 'left' | 'right' | null = null;
  private analysis = false;
  private readonly reading: boolean;
  private readonly initialIndex: number;
  private readonly initialChoices: boolean;

  constructor(
    private readonly event: EventDef,
    private readonly loverName: string,
    private readonly speed: () => number,
    private readonly onLine: (who: string, text: string) => void,
    private readonly characterNames: Record<string, string> = {},
    analysis = false,
    reading = false,
    initialIndex = 0,
    initialChoices = false
  ) {
    this.analysis = analysis;
    this.reading = reading;
    this.initialIndex = initialIndex;
    this.initialChoices = initialChoices;
  }

  get currentIndex(): number {
    return this.idx;
  }

  /** 挚友分析：不重置对白进度，只给已展开的选项补上利弊标注。 */
  setAnalysis(on: boolean): void {
    this.analysis = on;
    if (this.choicesShown) this.showChoices();
  }

  get isChoicesShown(): boolean {
    return this.choicesShown;
  }

  start(): void {
    this.idx = Math.max(0, Math.min(this.initialIndex, this.event.lines.length - 1));
    this.choicesShown = false;
    this.portraitKey = '';
    this.portraitSide = null;
    document.querySelector('.event-screen')?.classList.remove('choices-open');
    const area = document.getElementById('choiceArea');
    if (area) {
      area.innerHTML = '';
      area.className = 'choice-area';
    }
    const portrait = document.getElementById('portrait');
    if (portrait) {
      portrait.innerHTML = '';
      portrait.className = 'portrait right';
    }
    if (this.reading) {
      this.renderReading();
      if (this.initialChoices) this.showChoices();
      return;
    }
    this.showLine();
    if (this.initialChoices) {
      this.finish();
      this.showChoices();
    }
  }

  /** 阅读版：一次铺开整条事件的正文，点击一次进入选择。 */
  private renderReading(): void {
    const last = this.event.lines[this.idx];
    this.full = last ? renderText(last.text, this.loverName) : '';
    this.shown = this.full.length;
    this.typing = false;
    const body = document.getElementById('eaReadBody');
    if (body) {
      body.innerHTML = this.event.lines
        .map((line, index) => {
          const who = renderText(line.who || '旁白', this.loverName);
          return `<div class="ea-para${index === this.idx ? ' current' : ''}" data-i="${index}">
            <span class="who">${esc(who)}</span>
            <p class="txt">${esc(renderText(line.text, this.loverName))}</p>
          </div>`;
        })
        .join('');
      body.scrollTop = body.scrollHeight;
    }
    this.setProgressText(this.progressText(this.event.lines.length - 1));
    const speaker = document.getElementById('speaker');
    if (speaker) speaker.innerHTML = '';
    const text = document.getElementById('lineTxt');
    if (text) text.innerHTML = '';
    this.updatePortrait();
    this.setNextHint(true);
    const hint = document.getElementById('nextHint');
    if (hint) hint.textContent = '▼ 选择';
    for (const line of this.event.lines) {
      this.onLine(renderText(line.who || '旁白', this.loverName), renderText(line.text, this.loverName));
    }
  }

  private line(): EventDef['lines'][number] | undefined {
    return this.event.lines[this.idx];
  }

  private setSpeaker(): void {
    const line = this.line();
    const el = document.getElementById('speaker');
    if (!line || !el) return;
    const role = line.ch && ROLE_TAG[line.ch] ? `<small>${ROLE_TAG[line.ch]}</small>` : '';
    el.innerHTML = esc(renderText(line.who || '旁白', this.loverName)) + role;
  }

  private progressText(index = this.idx): string {
    const total = this.event.lines.length;
    return `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  }

  private setProgressText(text: string): void {
    document.querySelectorAll<HTMLElement>('[data-line-progress]').forEach((el) => {
      el.textContent = text;
    });
  }

  private setProgress(): void {
    this.setProgressText(this.progressText());
  }

  private updatePortrait(): void {
    const line = this.line();
    const el = document.getElementById('portrait');
    if (!el) return;
    // 阅读版不出立绘；旁白/电话行淡出但保留节点，避免下一句人物重新挂载时闪白。
    if (this.reading || !line?.ch || NO_PORTRAIT.has(line.ch)) {
      this.portraitSide = null;
      el.classList.add('is-hidden');
      return;
    }
    const side = PORTRAIT_LEFT[line.ch] ? 'left' : 'right';
    this.portraitSide = side;
    el.className = `portrait ${side}`;
    const key = `${line.ch}|${line.expr ?? 'neutral'}`;
    const expr = line.expr ?? 'neutral';
    let frame = el.querySelector<HTMLElement>('.portrait-frame');
    if (!frame) {
      frame = document.createElement('span');
      frame.className = 'portrait-frame';
      const img = document.createElement('img');
      img.className = 'portrait-img';
      img.alt = '';
      img.draggable = false;
      frame.appendChild(img);
      el.appendChild(frame);
    }
    const img = frame.querySelector<HTMLImageElement>('.portrait-img');
    if (!img) return;
    if (key !== this.portraitKey) {
      this.portraitKey = key;
      el.classList.add('is-hidden');
      img.dataset.expr = expr;
      img.alt = line.who;
      const show = (): void => {
        if (this.portraitKey === key) el.classList.remove('is-hidden');
      };
      img.onload = show;
      img.src = ART.portraitSrc(line.ch);
      if (img.complete && img.naturalWidth > 0) show();
      return;
    }
    el.classList.remove('is-hidden');
  }

  private showLine(): void {
    const line = this.line();
    if (!line) return;
    this.full = renderText(line.text, this.loverName);
    this.shown = 0;
    this.typing = true;
    this.lastTs = 0;
    this.setSpeaker();
    this.updatePortrait();
    this.setProgress();
    const text = document.getElementById('lineTxt');
    if (text) text.innerHTML = '<span id="typeBody"></span><span class="cursor"></span>';
    this.setNextHint(false);
    this.onLine(renderText(line.who || '旁白', this.loverName), this.full);
    this.paint();
    this.schedule();
  }

  private paint(): void {
    const body = document.getElementById('typeBody');
    if (body) body.textContent = this.full.slice(0, Math.floor(this.shown));
    if (!this.typing && !this.choicesShown) {
      this.setNextHint(true);
      const hint = document.getElementById('nextHint');
      if (hint) hint.textContent = this.idx >= this.event.lines.length - 1 ? '▼ 选择' : '▼ 继续';
    }
  }

  private setNextHint(on: boolean): void {
    const hint = document.getElementById('nextHint');
    if (hint) hint.classList.toggle('on', on);
  }

  private schedule(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((ts) => this.tick(ts));
  }

  private tick(ts: number): void {
    if (!this.typing) return;
    if (!this.lastTs) this.lastTs = ts;
    const dt = Math.min(80, ts - this.lastTs);
    this.lastTs = ts;
    this.shown += (dt / 1000) * this.speed();
    if (this.shown >= this.full.length) {
      this.shown = this.full.length;
      this.typing = false;
      this.paint();
    } else {
      this.paint();
      this.raf = requestAnimationFrame((next) => this.tick(next));
    }
  }

  click(): void {
    if (this.choicesShown) return;
    if (this.reading) {
      this.showChoices();
      return;
    }
    if (this.typing) {
      this.finish();
      return;
    }
    if (this.idx < this.event.lines.length - 1) {
      this.idx += 1;
      this.showLine();
    } else {
      this.showChoices();
    }
  }

  finish(): void {
    this.shown = this.full.length;
    this.typing = false;
    this.paint();
  }

  skip(): void {
    if (this.choicesShown) return;
    if (this.reading) {
      this.showChoices();
      return;
    }
    while (this.idx < this.event.lines.length - 1) {
      this.idx += 1;
      const line = this.line();
      if (line) this.onLine(renderText(line.who || '旁白', this.loverName), renderText(line.text, this.loverName));
    }
    const last = this.line();
    if (!last) return;
    this.full = renderText(last.text, this.loverName);
    this.shown = this.full.length;
    this.typing = false;
    this.setSpeaker();
    this.updatePortrait();
    this.setProgress();
    this.paint();
    this.showChoices();
  }

  private showChoices(): void {
    this.choicesShown = true;
    this.typing = false;
    this.setNextHint(false);
    document.querySelector('.event-screen')?.classList.add('choices-open');
    const area = document.getElementById('choiceArea');
    if (!area) return;
    area.className = `choice-area${this.event.choices.length > 3 ? ' two' : ''}${
      this.portraitSide ? ` avoid-${this.portraitSide}` : ''
    }`;
    const head = this.reading
      ? `<div class="ea-choice-head">
          <span class="ea-line-no" data-line-progress>${this.progressText(this.event.lines.length - 1)}</span>
          <span class="ea-choice-label">选择 · CHOICE</span>
        </div>`
      : '';
    area.innerHTML =
      head +
      this.event.choices
        .map(
          (choice, index) => `<button type="button" class="choice-btn" data-action="choose" data-index="${index}">
          <span class="ci">${String.fromCharCode(65 + index)}</span>
          <span class="choice-main">
            <span class="choice-text">${esc(renderText(choice.text, this.loverName))}</span>
            ${choiceEffectsHTML(choice.effects, this.characterNames, this.analysis)}
          </span>
        </button>`
        )
        .join('');
  }

  destroy(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

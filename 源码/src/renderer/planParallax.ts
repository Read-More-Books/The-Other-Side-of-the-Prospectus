import type { DeskModuleId } from './planDesk';

/* ============================================================
   周计划 · 2.5D 分层视差
   三层图片由鼠标位置驱动错速位移：
   背景 1.0px / 中景 2.2px / 前景 3.6px（1280×720 设计尺寸下）。
   阻尼 + 惯性；收敛后停止 requestAnimationFrame，静止时不产生任何帧。
   ============================================================ */

export type ParallaxLayer = 'bg' | 'mid' | 'fg';

export const PARALLAX_FACTORS: Record<ParallaxLayer, number> = {
  bg: 1.0,
  mid: 2.2,
  fg: 3.6
};

const LAYERS: ParallaxLayer[] = ['bg', 'mid', 'fg'];
const EPSILON = 0.006;
/** 弹簧按 60fps 的固定步长积分；放下/被遮挡导致低帧率时按真实时间补步，手感一致。 */
const STEP_MS = 1000 / 60;
const MAX_STEP_MS = 250;

export interface ParallaxOffset {
  x: number;
  y: number;
}

export interface PlanParallaxState {
  pointerX: number;
  pointerY: number;
  currentX: number;
  currentY: number;
  offsets: Record<ParallaxLayer, ParallaxOffset>;
  frames: number;
  settled: boolean;
}

export interface PlanParallaxHandle {
  /** 归一化指针坐标，[-1, 1]。 */
  setPointer(x: number, y: number): void;
  state(): PlanParallaxState;
  destroy(): void;
}

export function mountPlanParallax(stage: HTMLElement): PlanParallaxHandle {
  let targetX = 0;
  let targetY = 0;
  let currentX = 0;
  let currentY = 0;
  let velocityX = 0;
  let velocityY = 0;
  let frames = 0;
  let lastTime = 0;
  let raf = 0;
  let running = false;
  let destroyed = false;

  function apply(): void {
    for (const layer of LAYERS) {
      const factor = PARALLAX_FACTORS[layer];
      stage.style.setProperty(`--${layer}-x`, `${(currentX * factor).toFixed(2)}px`);
      stage.style.setProperty(`--${layer}-y`, `${(currentY * factor).toFixed(2)}px`);
    }
  }

  function tick(now: number): void {
    if (destroyed) return;
    frames += 1;
    const delta = lastTime ? Math.min(now - lastTime, MAX_STEP_MS) : STEP_MS;
    lastTime = now;
    const steps = Math.max(1, Math.round(delta / STEP_MS));
    for (let i = 0; i < steps; i += 1) {
      const dx = targetX - currentX;
      const dy = targetY - currentY;
      // 阻尼弹簧：速度保留大部分惯性，再向目标缓慢收敛。
      velocityX = velocityX * 0.76 + dx * 0.2;
      velocityY = velocityY * 0.76 + dy * 0.2;
      currentX += velocityX;
      currentY += velocityY;
    }
    apply();

    const dx = targetX - currentX;
    const dy = targetY - currentY;
    if (
      Math.abs(dx) < EPSILON &&
      Math.abs(dy) < EPSILON &&
      Math.abs(velocityX) < EPSILON &&
      Math.abs(velocityY) < EPSILON
    ) {
      currentX = targetX;
      currentY = targetY;
      velocityX = 0;
      velocityY = 0;
      apply();
      running = false;
      lastTime = 0;
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  function ensure(): void {
    if (destroyed || running) return;
    running = true;
    lastTime = 0;
    raf = requestAnimationFrame(tick);
  }

  function setPointer(x: number, y: number): void {
    if (destroyed) return;
    const nx = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    const ny = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
    if (Math.abs(nx - targetX) < 0.0001 && Math.abs(ny - targetY) < 0.0001) return;
    targetX = nx;
    targetY = ny;
    ensure();
  }

  apply();

  return {
    setPointer,
    state() {
      const offsets = {} as Record<ParallaxLayer, ParallaxOffset>;
      for (const layer of LAYERS) {
        const factor = PARALLAX_FACTORS[layer];
        offsets[layer] = {
          x: Number((currentX * factor).toFixed(2)),
          y: Number((currentY * factor).toFixed(2))
        };
      }
      return {
        pointerX: Number(targetX.toFixed(3)),
        pointerY: Number(targetY.toFixed(3)),
        currentX: Number(currentX.toFixed(3)),
        currentY: Number(currentY.toFixed(3)),
        offsets,
        frames,
        settled: !running
      };
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      running = false;
    }
  };
}

export interface PlanParallaxDebugState extends PlanParallaxState {
  open: DeskModuleId | null;
}

export interface PlanParallaxDebug {
  ready(): boolean;
  state(): PlanParallaxDebugState;
  pointer(x: number, y: number): void;
  frames(): number;
  anchors(): Partial<Record<DeskModuleId, { x: number; y: number; w: number; h: number }>>;
}

export interface GameSettings {
  master: number;
  bgm: number;
  sfx: number;
  /** 打字机速度：每秒字符数 */
  textSpeed: number;
  reducedMotion: boolean;
  /** 启动时自动检查更新。关闭后只能手动检查。 */
  autoCheckUpdates: boolean;
  /** 自动检查的最小间隔（天）。手动检查不受此限制。 */
  updateCheckIntervalDays: number;
}

/** 设置页可选的检查间隔，避免出现 0 天等会反复请求的值。 */
export const UPDATE_INTERVAL_OPTIONS = [1, 3, 7, 14, 30] as const;

export const DEFAULT_SETTINGS: GameSettings = {
  master: 80,
  bgm: 55,
  sfx: 80,
  textSpeed: 38,
  reducedMotion: false,
  autoCheckUpdates: true,
  updateCheckIntervalDays: 7
};

export function normalizeSettings(raw: unknown): GameSettings {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof GameSettings, unknown>>;
  const num = (v: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  return {
    master: num(src.master, DEFAULT_SETTINGS.master, 0, 100),
    bgm: num(src.bgm, DEFAULT_SETTINGS.bgm, 0, 100),
    sfx: num(src.sfx, DEFAULT_SETTINGS.sfx, 0, 100),
    textSpeed: num(src.textSpeed, DEFAULT_SETTINGS.textSpeed, 20, 60),
    reducedMotion: src.reducedMotion === true,
    autoCheckUpdates: src.autoCheckUpdates !== false,
    updateCheckIntervalDays: num(
      src.updateCheckIntervalDays,
      DEFAULT_SETTINGS.updateCheckIntervalDays,
      1,
      90
    )
  };
}

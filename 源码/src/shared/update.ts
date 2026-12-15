import type { GameSettings } from './settings';

/** 更新来源：公开仓库的 Releases。仓库不可达时整体静默降级。 */
export const UPDATE_REPO = 'Read-More-Books/The-Other-Side-of-the-Prospectus';
export const UPDATE_REPO_URL = `https://github.com/${UPDATE_REPO}`;
export const UPDATE_RELEASES_URL = `${UPDATE_REPO_URL}/releases`;
export const UPDATE_LATEST_API = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;

export type UpdateCheckStatus = 'update' | 'current' | 'error' | 'skipped';

export interface UpdateRelease {
  /** 去掉 v 前缀的语义化版本号，例如 0.2.0。 */
  version: string;
  tag: string;
  /** 更新说明页面（Release 页）。 */
  url: string;
  /** 优先指向 .exe 安装包，没有资产时退回 Release 页。 */
  downloadUrl: string;
  /** 更新说明摘要，最多几行，纯文本。 */
  notes: string;
  publishedAt: string | null;
}

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  currentVersion: string;
  checkedAt: number;
  release?: UpdateRelease;
  /** 仅供设置页诊断展示，不弹窗、不打断游戏。 */
  detail?: string;
  /** 自动检查因间隔被跳过时，返回最近一次检查时间。 */
  lastCheckAt?: number;
}

export interface UpdateState {
  lastCheckAt: number;
  lastResult: UpdateCheckResult | null;
}

export const DEFAULT_UPDATE_STATE: UpdateState = { lastCheckAt: 0, lastResult: null };

interface ParsedVersion {
  core: number[];
  pre: Array<string | number>;
}

/**
 * 宽松解析语义化版本：接受 v1.2.3 / 1.2 / 1 / 1.2.3-beta.1 / 1.2.3+build。
 * 非法输入返回 null。
 */
export function parseVersion(input: unknown): ParsedVersion | null {
  if (typeof input !== 'string') return null;
  const text = input.trim().replace(/^[vV]/, '');
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text);
  if (!match) return null;
  const core = [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
  const pre = match[4]
    ? match[4]
        .split('.')
        .filter(Boolean)
        .map((part) => (/^\d+$/.test(part) ? Number(part) : part.toLowerCase()))
    : [];
  return { core, pre };
}

/** 语义化版本比较；无法解析时返回 0，避免把坏版本号误判成新版本。 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) return left.core[i] > right.core[i] ? 1 : -1;
  }
  return comparePrerelease(left.pre, right.pre);
}

function comparePrerelease(a: Array<string | number>, b: Array<string | number>): number {
  // 正式版高于同号预发布版：1.0.0 > 1.0.0-beta。
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  const size = Math.max(a.length, b.length);
  for (let i = 0; i < size; i += 1) {
    const x = a[i];
    const y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xn = typeof x === 'number';
    const yn = typeof y === 'number';
    if (xn && yn) return (x as number) > (y as number) ? 1 : -1;
    // 数字标识符优先级低于字母标识符。
    if (xn !== yn) return xn ? -1 : 1;
    return String(x) > String(y) ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 只允许打开 GitHub 的 https 链接，避免被篡改的 Release 数据把玩家带到任意站点。 */
export function isAllowedExternalUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'www.github.com' ||
      host.endsWith('.github.com') ||
      host === 'githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

function githubUrl(value: unknown): string | null {
  return isAllowedExternalUrl(value) ? new URL(value).toString() : null;
}

/** 更新说明只保留前三行要点，去掉 Markdown 结构，限制长度。 */
export function summarizeNotes(body: unknown, max = 240): string {
  if (typeof body !== 'string') return '';
  const lines = body
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#{1,6}\s*/, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_`>]/g, '')
        .trim()
    )
    .filter((line) => line.length > 0 && !/^-{3,}$/.test(line));
  const text = lines.slice(0, 3).join(' · ');
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/**
 * 解析 GitHub Releases latest 接口的返回体。
 * 任何字段缺失或版本号非法都返回 null，由调用方静默降级。
 */
export function parseReleasePayload(raw: unknown): UpdateRelease | null {
  if (!isRecord(raw)) return null;
  const tagRaw = typeof raw.tag_name === 'string' ? raw.tag_name : typeof raw.name === 'string' ? raw.name : '';
  const tag = tagRaw.trim();
  const version = tag.replace(/^[vV]/, '').trim();
  if (!parseVersion(version)) return null;

  const url = githubUrl(raw.html_url) ?? UPDATE_RELEASES_URL;
  let downloadUrl = url;
  if (Array.isArray(raw.assets)) {
    for (const asset of raw.assets) {
      if (!isRecord(asset)) continue;
      const name = typeof asset.name === 'string' ? asset.name.toLowerCase() : '';
      if (!name.endsWith('.exe')) continue;
      const assetUrl = githubUrl(asset.browser_download_url);
      if (assetUrl) {
        downloadUrl = assetUrl;
        break;
      }
    }
  }

  return {
    version,
    tag,
    url,
    downloadUrl,
    notes: summarizeNotes(raw.body),
    publishedAt: typeof raw.published_at === 'string' ? raw.published_at : null
  };
}

export function checkIntervalMs(days: number): number {
  const safe = Number.isFinite(days) ? Math.max(1, Math.round(days)) : 7;
  return safe * 24 * 60 * 60 * 1000;
}

/** 自动检查是否到点：关闭开关或未到间隔时跳过；手动检查不调用此函数。 */
export function shouldAutoCheck(
  settings: Pick<GameSettings, 'autoCheckUpdates' | 'updateCheckIntervalDays'>,
  lastCheckAt: number,
  now: number
): boolean {
  if (!settings.autoCheckUpdates) return false;
  if (!Number.isFinite(lastCheckAt) || lastCheckAt <= 0) return true;
  // 系统时间被回拨时按「已到点」处理，避免永远不再检查。
  if (!Number.isFinite(now) || now < lastCheckAt) return true;
  return now - lastCheckAt >= checkIntervalMs(settings.updateCheckIntervalDays);
}

export function normalizeUpdateState(raw: unknown): UpdateState {
  if (!isRecord(raw)) return { ...DEFAULT_UPDATE_STATE };
  return {
    lastCheckAt: typeof raw.lastCheckAt === 'number' && Number.isFinite(raw.lastCheckAt) ? raw.lastCheckAt : 0,
    lastResult: isRecord(raw.lastResult) ? (raw.lastResult as unknown as UpdateCheckResult) : null
  };
}

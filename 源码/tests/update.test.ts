import { describe, expect, it } from 'vitest';
import { normalizeSettings, UPDATE_INTERVAL_OPTIONS } from '../src/shared/settings';
import {
  checkIntervalMs,
  compareVersions,
  isAllowedExternalUrl,
  isNewerVersion,
  normalizeUpdateState,
  parseReleasePayload,
  parseVersion,
  shouldAutoCheck,
  summarizeNotes
} from '../src/shared/update';

const DAY = 24 * 60 * 60 * 1000;

describe('语义化版本比较', () => {
  it('按数字段比较，而不是字符串比较', () => {
    expect(compareVersions('0.1.0', '0.10.0')).toBe(-1);
    expect(compareVersions('0.10.0', '0.1.0')).toBe(1);
    expect(compareVersions('0.10.0', '0.10.0')).toBe(0);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('2', '1.99.99')).toBe(1);
  });

  it('兼容 v 前缀、预发布与构建元数据', () => {
    expect(compareVersions('v0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('1.0.0-beta', '1.0.0')).toBe(-1);
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1);
    expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBe(-1);
    expect(compareVersions('1.0.0+build.9', '1.0.0')).toBe(0);
  });

  it('非法版本号不会被误判为新版本', () => {
    expect(parseVersion('latest')).toBeNull();
    expect(parseVersion('')).toBeNull();
    expect(compareVersions('nightly', '0.1.0')).toBe(0);
    expect(isNewerVersion('nightly', '0.1.0')).toBe(false);
  });

  it('isNewerVersion 只在新版本更高时为真', () => {
    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.1.0', '0.2.0')).toBe(false);
  });
});

describe('GitHub Release 解析', () => {
  const payload = {
    tag_name: 'v0.3.0',
    html_url: 'https://github.com/Read-More-Books/The-Other-Side-of-the-Prospectus/releases/tag/v0.3.0',
    published_at: '2026-12-01T00:00:00Z',
    body: '# 更新\n- 新增返回主界面\n- 修复 [问题](https://example.com)\n- 自动检查更新\n- 第四条不应进入摘要',
    assets: [
      { name: 'notes.txt', browser_download_url: 'https://github.com/x/y/releases/download/v0.3.0/notes.txt' },
      { name: 'Flipside-0.3.0.exe', browser_download_url: 'https://github.com/x/y/releases/download/v0.3.0/Flipside-0.3.0.exe' }
    ]
  };

  it('提取版本、下载页与说明摘要', () => {
    const release = parseReleasePayload(payload);
    expect(release).not.toBeNull();
    if (!release) return;
    expect(release.version).toBe('0.3.0');
    expect(release.tag).toBe('v0.3.0');
    expect(release.downloadUrl).toContain('Flipside-0.3.0.exe');
    expect(release.notes).toContain('新增返回主界面');
    expect(release.notes).toContain('修复 问题');
    expect(release.notes).not.toContain('第四条');
    expect(release.notes).not.toContain('#');
  });

  it('缺少可用版本号时返回 null', () => {
    expect(parseReleasePayload({ tag_name: 'nightly' })).toBeNull();
    expect(parseReleasePayload(null)).toBeNull();
    expect(parseReleasePayload({})).toBeNull();
  });

  it('非 GitHub 的 html_url 不会成为外链', () => {
    const release = parseReleasePayload({ tag_name: 'v1.2.3', html_url: 'https://evil.example.com/x' });
    expect(release?.url).toBe('https://github.com/Read-More-Books/The-Other-Side-of-the-Prospectus/releases');
  });

  it('说明摘要去 Markdown 并限长', () => {
    const long = '一'.repeat(400);
    const text = summarizeNotes(long, 50);
    expect(text.length).toBe(50);
    expect(text.endsWith('…')).toBe(true);
  });
});

describe('自动检查间隔', () => {
  const settings = { autoCheckUpdates: true, updateCheckIntervalDays: 7 };

  it('关闭开关后永不自动检查', () => {
    expect(shouldAutoCheck({ ...settings, autoCheckUpdates: false }, 0, Date.now())).toBe(false);
  });

  it('从未检查过时立即检查', () => {
    expect(shouldAutoCheck(settings, 0, 1_000)).toBe(true);
  });

  it('间隔内跳过，超过间隔后再次检查', () => {
    const now = 100 * DAY;
    expect(shouldAutoCheck(settings, now - 6 * DAY, now)).toBe(false);
    expect(shouldAutoCheck(settings, now - 7 * DAY, now)).toBe(true);
    expect(shouldAutoCheck(settings, now - 8 * DAY, now)).toBe(true);
  });

  it('系统时间回拨时重新检查，避免永远不再检查', () => {
    expect(shouldAutoCheck(settings, 200 * DAY, 100 * DAY)).toBe(true);
  });

  it('间隔换算成毫秒且至少一天', () => {
    expect(checkIntervalMs(1)).toBe(DAY);
    expect(checkIntervalMs(0)).toBe(DAY);
    expect(checkIntervalMs(3)).toBe(3 * DAY);
  });
});

describe('更新设置与状态归一化', () => {
  it('默认开启自动检查，间隔 7 天', () => {
    const settings = normalizeSettings({});
    expect(settings.autoCheckUpdates).toBe(true);
    expect(settings.updateCheckIntervalDays).toBe(7);
    expect(UPDATE_INTERVAL_OPTIONS).toContain(settings.updateCheckIntervalDays);
  });

  it('保留关闭状态并夹取间隔范围', () => {
    expect(normalizeSettings({ autoCheckUpdates: false }).autoCheckUpdates).toBe(false);
    expect(normalizeSettings({ updateCheckIntervalDays: 0 }).updateCheckIntervalDays).toBe(1);
    expect(normalizeSettings({ updateCheckIntervalDays: 999 }).updateCheckIntervalDays).toBe(90);
    expect(normalizeSettings({ updateCheckIntervalDays: '14' }).updateCheckIntervalDays).toBe(14);
  });

  it('损坏的更新时间文件退化为未检查', () => {
    expect(normalizeUpdateState(null)).toEqual({ lastCheckAt: 0, lastResult: null });
    expect(normalizeUpdateState({ lastCheckAt: 'x' }).lastCheckAt).toBe(0);
    expect(normalizeUpdateState({ lastCheckAt: 123 }).lastCheckAt).toBe(123);
  });

  it('只允许 GitHub 的 https 外链', () => {
    expect(isAllowedExternalUrl('https://github.com/Read-More-Books/x')).toBe(true);
    expect(isAllowedExternalUrl('https://api.github.com/repos/x')).toBe(true);
    expect(isAllowedExternalUrl('http://github.com/x')).toBe(false);
    expect(isAllowedExternalUrl('https://github.com.evil.com/x')).toBe(false);
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedExternalUrl(123)).toBe(false);
  });
});

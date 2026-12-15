import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SaveStore } from '../src/main/saveStore';
import { createGame, startWeek, togglePlan } from '../src/core/engine';
import { gameData } from '../src/data/index';
import {
  CURRENT_SAVE_VERSION,
  makeEnvelope,
  migrateEnvelope,
  SAVE_INCOMPATIBLE_MESSAGE
} from '../src/shared/saveFormat';

const FIXED = 1_760_000_000_000;
const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u5-migrate-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('第 7 条 存档与迁移（v8 → v9）', () => {
  it('v8 旧档拒绝迁移，提示文案固定，运行态进度不保留', () => {
    const state = createGame(gameData, 8, FIXED);
    const v8 = { ...makeEnvelope(1, state, FIXED), saveVersion: 8 };
    const result = migrateEnvelope(JSON.parse(JSON.stringify(v8)) as unknown);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('unsupported');
      expect(result.message).toBe(SAVE_INCOMPATIBLE_MESSAGE);
    }
    expect(CURRENT_SAVE_VERSION).toBe(9);
    expect(SAVE_INCOMPATIBLE_MESSAGE).toBe('存档结构不兼容，进度已重置；图鉴、解锁与设置已保留。');
  });

  it('图鉴与设置文件在旧档被拒后原样保留', () => {
    const dir = tempDir();
    const endings = JSON.stringify({ seen: ['ending_ordinary'] });
    const settings = JSON.stringify({ motion: true, autoUpdate: false });
    fs.writeFileSync(path.join(dir, 'endings.json'), endings, 'utf8');
    fs.writeFileSync(path.join(dir, 'settings.json'), settings, 'utf8');
    const store = new SaveStore(dir);
    const state = createGame(gameData, 9, FIXED);
    const v8 = { ...makeEnvelope(1, state, FIXED), saveVersion: 8 };
    fs.writeFileSync(path.join(dir, 'slot-1.json'), JSON.stringify(v8), 'utf8');

    const read = store.read(1);
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.message).toBe(SAVE_INCOMPATIBLE_MESSAGE);
    expect(store.inspect(1).reason).toBe('unsupported');
    expect(fs.readFileSync(path.join(dir, 'endings.json'), 'utf8')).toBe(endings);
    expect(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).toBe(settings);
  });

  it('新周目从 S1 第一个节点开始，missQueue / yearbook 不携带旧数据', () => {
    let state = createGame(gameData, 10, FIXED, { timeMode: 'nodes' });
    state = togglePlan(state, gameData, 'P01');
    state = togglePlan(state, gameData, 'P09');
    state = startWeek(state, gameData);
    expect(state.version).toBe(9);
    expect(state.semesterIndex).toBe(0);
    expect(state.nodeIndex).toBe(0);
    expect(state.missQueue).toEqual([]);
    expect(state.yearbook).toEqual({ missed: [], declined: [] });
    expect(state.closedThreads).toEqual([]);
    expect(state.nodeLog.attended).toContain('evt.node.s1_01');
    expect(state.nodeSnapshot?.nodeOrdinal).toBe(0);
    expect(state.yearbook).not.toHaveProperty('legacy');
  });

  it('v9 存档可正常读取并保留节点快照', () => {
    const dir = tempDir();
    const store = new SaveStore(dir);
    let state = createGame(gameData, 12, FIXED, { timeMode: 'nodes' });
    state = togglePlan(state, gameData, 'P01');
    state = togglePlan(state, gameData, 'P09');
    state = startWeek(state, gameData);
    expect(store.write(1, makeEnvelope(1, state, FIXED)).ok).toBe(true);
    const read = store.read(1);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.envelope.saveVersion).toBe(9);
      expect(read.envelope.state.nodeLog.attended.length).toBeGreaterThan(0);
      expect(read.envelope.state.nodeSnapshot?.slots.length).toBeGreaterThan(0);
    }
  });
});

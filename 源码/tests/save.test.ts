import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SaveStore } from '../src/main/saveStore';
import { migrateUserDataIfNeeded } from '../src/main/migrateUserData';
import { createGame, hydrateState, startWeek } from '../src/core/engine';
import { gameData } from '../src/data/index';
import {
  CURRENT_SAVE_VERSION,
  makeEnvelope,
  migrateEnvelope
} from '../src/shared/saveFormat';
import { FIXED_NOW } from './helpers';

const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u4-save-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('存档服务', () => {
  it('写入、读取、列表与删除', () => {
    const dir = tempDir();
    const store = new SaveStore(dir);
    const state = createGame(gameData, 42, FIXED_NOW);
    const envelope = makeEnvelope(1, state, FIXED_NOW);

    expect(store.write(1, envelope)).toEqual({ ok: true });
    const read = store.read(1);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.envelope.state.week).toBe(1);
      expect(read.envelope.saveVersion).toBe(CURRENT_SAVE_VERSION);
      expect(read.envelope.meta.week).toBe(1);
      expect(read.envelope.state.rngState).toBe(state.rngState);
    }

    const list = store.list();
    expect(list.slots.find((s) => s.slot === 1)?.exists).toBe(true);
    expect(list.slots.find((s) => s.slot === 2)?.exists).toBe(false);

    expect(store.remove(1)).toEqual({ ok: true });
    expect(store.read(1).ok).toBe(false);
  });

  it('主文件损坏时从 .bak 恢复', () => {
    const dir = tempDir();
    const store = new SaveStore(dir);
    const first = createGame(gameData, 7, FIXED_NOW);
    const second = { ...first, week: 2 };

    expect(store.write(1, makeEnvelope(1, first)).ok).toBe(true);
    expect(store.write(1, makeEnvelope(1, second)).ok).toBe(true);
    fs.writeFileSync(path.join(dir, 'slot-1.json'), '{ 这不是 JSON', 'utf8');

    const read = store.read(1);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.recoveredFromBackup).toBe(true);
      expect(read.envelope.state.week).toBe(1);
    }
  });

  it('主文件与备份都损坏时标记损坏而不是抛异常', () => {
    const dir = tempDir();
    const store = new SaveStore(dir);
    fs.writeFileSync(path.join(dir, 'slot-2.json'), '{坏档', 'utf8');
    fs.writeFileSync(path.join(dir, 'slot-2.json.bak'), '{也坏', 'utf8');

    const read = store.read(2);
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.reason).toBe('corrupt');

    const info = store.inspect(2);
    expect(info.exists).toBe(true);
    expect(info.corrupt).toBe(true);
    expect(info.error).toBeTruthy();
  });

  it('未来版本存档拒绝读取但保留文件', () => {
    const dir = tempDir();
    const store = new SaveStore(dir);
    fs.writeFileSync(
      path.join(dir, 'slot-3.json'),
      JSON.stringify({ saveVersion: 99, savedAt: 1, state: {} }),
      'utf8'
    );
    const read = store.read(3);
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.reason).toBe('unsupported');
    expect(fs.existsSync(path.join(dir, 'slot-3.json'))).toBe(true);
  });

  it('写入非法信封会被拒绝', () => {
    const dir = tempDir();
    const store = new SaveStore(dir);
    const bad = { saveVersion: 99, savedAt: 1, slot: 1, meta: {}, state: {} } as never;
    const result = store.write(1, bad);
    expect(result.ok).toBe(false);
    expect(fs.existsSync(path.join(dir, 'slot-1.json'))).toBe(false);
  });
});

describe('读档自愈与关闭安全', () => {
  it('载入时清理不存在与重复的计划选择', () => {
    const base = createGame(gameData, 5, FIXED_NOW);
    const dirty = { ...base, selected: ['P99', 'P99', 'P01', 'P02'] };
    const hydrated = hydrateState(dirty, gameData);
    expect(hydrated.selected).toEqual(['P01', 'P02']);
  });

  it('失效选择不会让推进周永久卡死，而是自愈并留在计划阶段', () => {
    const base = createGame(gameData, 6, FIXED_NOW);
    const dirty = { ...base, selected: ['P99', 'P98'] };
    const next = startWeek(dirty, gameData);
    expect(next.phase).toBe('plan');
    expect(next.week).toBe(base.week);
    expect(next.selected).toEqual([]);
  });

  it('启动时清理崩溃遗留的临时写入文件', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'auto.json.tmp-123-456'), '残留', 'utf8');
    fs.writeFileSync(path.join(dir, 'slot-1.json.bak'), '保留', 'utf8');
    new SaveStore(dir);
    expect(fs.existsSync(path.join(dir, 'auto.json.tmp-123-456'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'slot-1.json.bak'))).toBe(true);
  });
});

describe('旧目录迁移', () => {
  it('迁移成功后写入标记，后续启动不重复复制', async () => {
    const root = tempDir();
    const legacy = path.join(root, 'legacy');
    const user = path.join(root, 'user');
    fs.mkdirSync(path.join(legacy, 'saves'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'saves', 'auto.json'), '{}', 'utf8');

    const first = await migrateUserDataIfNeeded(user, legacy);
    expect(first.outcome).toBe('copied');
    expect(fs.existsSync(path.join(user, 'saves', 'auto.json'))).toBe(true);
    expect(fs.existsSync(path.join(user, '.migrated-from-legacy'))).toBe(true);

    const second = await migrateUserDataIfNeeded(user, legacy);
    expect(second.outcome).toBe('already');
  });

  it('失败时不写标记，下次启动重试可成功', async () => {
    const root = tempDir();
    const legacy = path.join(root, 'legacy');
    const user = path.join(root, 'user');
    fs.mkdirSync(legacy, { recursive: true });
    fs.writeFileSync(path.join(legacy, 'x.txt'), 'x', 'utf8');
    // 用同名文件占住用户目录，制造可复现的失败。
    fs.writeFileSync(user, 'blocked', 'utf8');

    const failed = await migrateUserDataIfNeeded(user, legacy);
    expect(failed.outcome).toBe('failed');

    fs.rmSync(user);
    const retried = await migrateUserDataIfNeeded(user, legacy);
    expect(retried.outcome).toBe('copied');
    expect(fs.existsSync(path.join(user, 'x.txt'))).toBe(true);
    expect(fs.existsSync(path.join(user, '.migrated-from-legacy'))).toBe(true);
  });
});

describe('存档迁移', () => {
  it('旧版（v8 及更早）存档拒绝迁移，运行态进度作废', () => {
    const state = createGame(gameData, 123, FIXED_NOW);
    const legacyState: Record<string, unknown> = { ...state, version: 2 };
    delete legacyState.rngState;
    const raw = { saveVersion: 8, savedAt: FIXED_NOW, state: legacyState };

    const migrated = migrateEnvelope(raw);
    expect(migrated.ok).toBe(false);
    if (!migrated.ok) {
      expect(migrated.reason).toBe('unsupported');
      expect(migrated.message).toContain('存档结构不兼容');
      expect(migrated.message).toContain('图鉴、解锁与设置已保留');
    }
  });

  it('缺少状态或版本号的存档被视为损坏', () => {
    expect(migrateEnvelope(null).ok).toBe(false);
    expect(migrateEnvelope({}).ok).toBe(false);
    const noState = migrateEnvelope({ saveVersion: 3 });
    expect(noState.ok).toBe(false);
    if (!noState.ok) expect(noState.reason).toBe('unsupported');
  });

  it('当前版本信封经过 JSON 往返后随机状态不变', () => {
    const state = createGame(gameData, 999, FIXED_NOW);
    const envelope = makeEnvelope('auto', state, FIXED_NOW);
    const parsed = JSON.parse(JSON.stringify(envelope)) as unknown;
    const migrated = migrateEnvelope(parsed);
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.envelope.state.rngState).toBe(state.rngState);
      expect(migrated.envelope.state.week).toBe(state.week);
      expect(migrated.envelope.state.phase).toBe('plan');
    }
  });

  it('v3 单学期存档同样拒绝迁移，不再伪装成可迁移旧档', () => {
    const state = createGame(gameData, 314, FIXED_NOW);
    const legacyState: Record<string, unknown> = { ...state, version: 3 };
    const migrated = migrateEnvelope({ saveVersion: 3, savedAt: FIXED_NOW, slot: 2, state: legacyState });
    expect(migrated.ok).toBe(false);
    if (!migrated.ok) expect(migrated.reason).toBe('unsupported');
  });
});


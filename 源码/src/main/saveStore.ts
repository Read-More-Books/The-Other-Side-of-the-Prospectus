import fs from 'node:fs';
import path from 'node:path';
import type { SlotId } from '../shared/gameTypes';
import {
  AUTO_SLOT_ID,
  MANUAL_SLOT_IDS,
  migrateEnvelope,
  stateChecksum,
  type SaveAncestor,
  type SaveEnvelope,
  type SaveList,
  type SaveReadResult,
  type SaveSlotInfo,
  type WriteResult
} from '../shared/saveFormat';

/**
 * 存档落盘服务。不依赖 Electron，可在单元测试里直接传入临时目录。
 *
 * 约定：
 * - saves/auto.json、saves/slot-1.json…slot-3.json
 * - 写入采用「临时文件 → fsync → rename」，覆盖前保留 .bak
 * - 同时维护 .mirror 镜像；主文件损坏时依次尝试镜像与 .bak
 * - 每次写入带 revision / ancestors / checksum，写后读回校验
 */
export class SaveStore {
  constructor(private readonly baseDir: string) {
    fs.mkdirSync(this.baseDir, { recursive: true });
    this.cleanupTemps();
  }

  /** 清理上次崩溃遗留的写入临时文件；临时文件永远不是有效存档。 */
  private cleanupTemps(): void {
    try {
      for (const name of fs.readdirSync(this.baseDir)) {
        if (!/\.tmp-/.test(name)) continue;
        try {
          fs.unlinkSync(path.join(this.baseDir, name));
        } catch {
          // 单个文件被占用时跳过，不影响启动
        }
      }
    } catch {
      // 目录不可读时交给后续读写路径处理
    }
  }

  private fileFor(slot: SlotId): string {
    return path.join(this.baseDir, slot === 'auto' ? 'auto.json' : `slot-${slot}.json`);
  }

  private readFile(file: string): unknown {
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) throw new Error('文件为空');
    return JSON.parse(raw);
  }

  private readOne(slot: SlotId): SaveReadResult {
    const file = this.fileFor(slot);
    if (!fs.existsSync(file) && !fs.existsSync(`${file}.mirror`) && !fs.existsSync(`${file}.bak`)) {
      return { ok: false, reason: 'empty', message: '存档位为空' };
    }

    let primaryError = '';
    try {
      const result = migrateEnvelope(this.readFile(file));
      if (result.ok) return result;
      if (result.reason === 'unsupported') return result;
      primaryError = result.message;
    } catch (err) {
      primaryError = err instanceof Error ? err.message : '读取失败';
    }

    // 主文件不可读时，依次尝试上一份备份与同代镜像。
    for (const fallback of [`${file}.bak`, `${file}.mirror`]) {
      if (!fs.existsSync(fallback)) continue;
      try {
        const result = migrateEnvelope(this.readFile(fallback));
        if (result.ok) return { ...result, recoveredFromBackup: true };
      } catch {
        // 继续尝试下一种副本
      }
    }

    return { ok: false, reason: 'corrupt', message: `存档损坏：${primaryError}` };
  }

  inspect(slot: SlotId): SaveSlotInfo {
    const result = this.readOne(slot);
    if (!result.ok) {
      return {
        slot,
        exists: result.reason !== 'empty',
        corrupt: result.reason !== 'empty',
        savedAt: null,
        meta: null,
        reason: result.reason,
        error: result.message
      };
    }
    return {
      slot,
      exists: true,
      corrupt: false,
      savedAt: result.envelope.savedAt,
      meta: result.envelope.meta,
      revision: result.envelope.revision,
      checksum: result.envelope.checksum
    };
  }

  list(): SaveList {
    const auto = this.inspect(AUTO_SLOT_ID);
    const slots = MANUAL_SLOT_IDS.map((slot) => this.inspect(slot));
    return { auto, slots };
  }

  read(slot: SlotId): SaveReadResult {
    return this.readOne(slot);
  }

  write(slot: SlotId, envelope: SaveEnvelope, expectedRevision?: number): WriteResult {
    const migrated = migrateEnvelope(envelope);
    if (!migrated.ok) return { ok: false, error: migrated.message };
    const base: SaveEnvelope = { ...migrated.envelope, slot };
    const existing = this.readOne(slot);
    const existingEnvelope = existing.ok ? existing.envelope : null;
    const diskRevision = existingEnvelope?.revision ?? 0;
    // 调用方拿的是旧版本时，不静默覆盖，交给玩家决定。
    if (expectedRevision !== undefined && existingEnvelope && diskRevision > expectedRevision) {
      return {
        ok: false,
        conflict: true,
        error: `磁盘存档已更新到 r${diskRevision}，当前界面基于 r${expectedRevision}`,
        current: this.inspect(slot)
      };
    }

    const revision = Math.max(expectedRevision ?? 0, diskRevision) + 1;
    const chain: SaveAncestor[] = [];
    if (existingEnvelope) {
      chain.push({
        revision: diskRevision,
        savedAt: existingEnvelope.savedAt,
        checksum: existingEnvelope.checksum ?? stateChecksum(existingEnvelope.state)
      });
    }
    for (const ancestor of base.ancestors ?? []) chain.push(ancestor);
    const ancestors = chain
      .filter((a, i) => a.revision > 0 && chain.findIndex((b) => b.revision === a.revision) === i)
      .slice(0, 5);
    const checksum = stateChecksum(base.state);
    const normalized: SaveEnvelope = { ...base, revision, ancestors, checksum };
    const file = this.fileFor(slot);
    try {
      fs.mkdirSync(this.baseDir, { recursive: true });
      if (fs.existsSync(file)) {
        try {
          fs.copyFileSync(file, `${file}.bak`);
        } catch {
          // 备份失败不阻塞本次写入
        }
      }
      const data = JSON.stringify(normalized, null, 2);
      this.atomicWrite(file, data);
      // 写后读回校验，确认落盘内容与内存一致。
      const written = this.readFile(file) as Record<string, unknown>;
      if (written.checksum !== checksum || stateChecksum(written.state) !== checksum) {
        throw new Error('写入后校验不一致');
      }
      // 镜像与主文件同内容；失败时主文件仍然有效。
      try {
        this.atomicWrite(`${file}.mirror`, data);
      } catch {
        // 镜像失败不阻塞主文件
      }
      return expectedRevision === undefined ? { ok: true } : { ok: true, revision, checksum };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '写入失败' };
    }
  }

  /** 临时文件 → fsync → rename；失败时清理临时文件。 */
  private atomicWrite(file: string, data: string): void {
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeFileSync(fd, data, 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, file);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // 清理失败忽略
      }
      throw err;
    }
  }

  remove(slot: SlotId): WriteResult {
    const file = this.fileFor(slot);
    try {
      for (const target of [file, `${file}.mirror`, `${file}.bak`]) {
        if (fs.existsSync(target)) fs.unlinkSync(target);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '删除失败' };
    }
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { normalizeSettings, type GameSettings } from '../shared/settings';
import type { WriteResult } from '../shared/saveFormat';
import type { EndingRecord } from '../shared/ipc';

/** 设置与结局收集的轻量 JSON 存储，同样使用原子写。 */
export class JsonFileStore<T> {
  constructor(
    private readonly filePath: string,
    private readonly normalize: (raw: unknown) => T,
    private readonly fallback: () => T
  ) {}

  read(): T {
    try {
      if (!fs.existsSync(this.filePath)) return this.fallback();
      const raw = fs.readFileSync(this.filePath, 'utf8');
      return this.normalize(JSON.parse(raw));
    } catch {
      return this.fallback();
    }
  }

  write(value: T): WriteResult {
    const tmp = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeFileSync(fd, JSON.stringify(value, null, 2), 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, this.filePath);
      return { ok: true };
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // ignore
      }
      return { ok: false, error: err instanceof Error ? err.message : '写入失败' };
    }
  }
}

export function createSettingsStore(baseDir: string): JsonFileStore<GameSettings> {
  return new JsonFileStore<GameSettings>(
    path.join(baseDir, 'settings.json'),
    normalizeSettings,
    () => normalizeSettings({})
  );
}

export function createEndingCollectionStore(baseDir: string): JsonFileStore<Record<string, EndingRecord>> {
  const normalize = (raw: unknown): Record<string, EndingRecord> => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    const out: Record<string, EndingRecord> = {};
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue;
      const item = value as Record<string, unknown>;
      if (typeof item.id !== 'string' || typeof item.title !== 'string') continue;
      out[id] = {
        id: item.id,
        title: item.title,
        date: typeof item.date === 'string' ? item.date : '',
        gpa: typeof item.gpa === 'number' ? item.gpa : null
      };
    }
    return out;
  };
  return new JsonFileStore<Record<string, EndingRecord>>(
    path.join(baseDir, 'endings.json'),
    normalize,
    () => ({})
  );
}

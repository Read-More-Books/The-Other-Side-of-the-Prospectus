import fs from 'node:fs';
import path from 'node:path';

export const MIGRATION_MARKER = '.migrated-from-legacy';

export type MigrationOutcome = 'already' | 'no-legacy' | 'copied' | 'failed';

export interface MigrationResult {
  migrated: boolean;
  outcome: MigrationOutcome;
  error?: string;
}

/**
 * 把旧产品名的用户数据目录迁移到新目录。
 *
 * 设计要点：
 * - 以标记文件记录「已成功迁移」；失败时不写标记，下次启动重试。
 * - `force: false` 让上次部分迁移已复制的文件跳过，不会覆盖新目录里的新数据。
 * - 迁移失败不阻塞启动，由调用方决定是否提示。
 */
export async function migrateUserDataIfNeeded(
  userDataDir: string,
  legacyDir: string,
  markerName = MIGRATION_MARKER
): Promise<MigrationResult> {
  const marker = path.join(userDataDir, markerName);
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
  } catch (err) {
    return { migrated: false, outcome: 'failed', error: err instanceof Error ? err.message : '无法创建用户目录' };
  }

  if (fs.existsSync(marker)) return { migrated: false, outcome: 'already' };

  if (!fs.existsSync(legacyDir)) {
    try {
      fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
    } catch {
      // 标记写不进去不影响当前启动
    }
    return { migrated: false, outcome: 'no-legacy' };
  }

  try {
    await fs.promises.cp(legacyDir, userDataDir, { recursive: true, force: false, errorOnExist: false });
    fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
    return { migrated: true, outcome: 'copied' };
  } catch (err) {
    return { migrated: false, outcome: 'failed', error: err instanceof Error ? err.message : '迁移失败' };
  }
}

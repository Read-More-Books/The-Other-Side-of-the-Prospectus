import type { GameHostApi, EndingRecord } from '../../shared/ipc';
import type { GameSettings } from '../../shared/settings';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../shared/settings';
import type { SaveEnvelope, SaveList, SaveReadResult, SaveSlotInfo, WriteResult } from '../../shared/saveFormat';
import { AUTO_SLOT_ID, MANUAL_SLOT_IDS, makeEnvelope, migrateEnvelope, stateChecksum } from '../../shared/saveFormat';
import type { SaveAncestor } from '../../shared/saveFormat';
import type { GameState, SlotId } from '../../shared/gameTypes';
import type { UpdateCheckResult, UpdateState } from '../../shared/update';

const emptyInfo = (slot: SlotId): SaveSlotInfo => ({
  slot,
  exists: false,
  corrupt: false,
  savedAt: null,
  meta: null
});

/**
 * 浏览器兜底实现：用于在无 preload 的环境里启动渲染层（例如 Vite 预览）。
 * 正式桌面程序始终使用 preload 暴露的 gameHost。
 */
class MemoryHost {
  private readonly saveMap = new Map<SlotId, SaveEnvelope>();
  private settingsValue: GameSettings = { ...DEFAULT_SETTINGS };
  private readonly endingMap: Record<string, EndingRecord> = {};

  app = {
    getInfo: async () => ({
      version: '0.1.0',
      platform: 'browser',
      userDataPath: '(memory)',
      electron: '(none)'
    }),
    quit: async () => undefined,
    toggleFullscreen: async () => false,
    openSaveFolder: async () => undefined,
    setZoom: async (factor: number) => factor,
    getZoom: async () => 1,
    openExternal: async () => undefined,
    onBeforeClose: () => () => undefined,
    confirmClose: () => undefined,
    closeAborted: () => undefined,
    minimize: () => undefined,
    maximizeToggle: () => undefined,
    close: () => undefined,
    showSystemMenu: () => undefined,
    onMaximizedChange: () => () => undefined
  };

  savesApi = {
    list: async (): Promise<SaveList> => {
      const auto = this.saveMap.get(AUTO_SLOT_ID);
      return {
        auto: auto
          ? {
              slot: AUTO_SLOT_ID,
              exists: true,
              corrupt: false,
              savedAt: auto.savedAt,
              meta: auto.meta,
              revision: auto.revision,
              checksum: auto.checksum
            }
          : emptyInfo(AUTO_SLOT_ID),
        slots: MANUAL_SLOT_IDS.map((slot) => {
          const item = this.saveMap.get(slot);
          return item
            ? {
                slot,
                exists: true,
                corrupt: false,
                savedAt: item.savedAt,
                meta: item.meta,
                revision: item.revision,
                checksum: item.checksum
              }
            : emptyInfo(slot);
        })
      };
    },
    read: async (slot: SlotId): Promise<SaveReadResult> => {
      const item = this.saveMap.get(slot);
      if (!item) return { ok: false, reason: 'empty', message: '存档位为空' };
      return migrateEnvelope(item);
    },
    write: async (slot: SlotId, envelope: SaveEnvelope, expectedRevision?: number): Promise<WriteResult> => {
      const existing = this.saveMap.get(slot);
      const diskRevision = existing?.revision ?? 0;
      if (expectedRevision !== undefined && existing && diskRevision > expectedRevision) {
        return {
          ok: false,
          conflict: true,
          error: `磁盘存档已更新到 r${diskRevision}`,
          current: {
            slot,
            exists: true,
            corrupt: false,
            savedAt: existing.savedAt,
            meta: existing.meta,
            revision: existing.revision,
            checksum: existing.checksum
          }
        };
      }
      const revision = Math.max(expectedRevision ?? 0, diskRevision) + 1;
      const ancestors: SaveAncestor[] = [
        ...(existing
          ? [
              {
                revision: diskRevision,
                savedAt: existing.savedAt,
                checksum: existing.checksum ?? stateChecksum(existing.state)
              }
            ]
          : []),
        ...(envelope.ancestors ?? [])
      ]
        .filter((a, i, arr) => a.revision > 0 && arr.findIndex((b) => b.revision === a.revision) === i)
        .slice(0, 5);
      const checksum = stateChecksum(envelope.state);
      this.saveMap.set(slot, { ...envelope, slot, revision, ancestors, checksum });
      return { ok: true, revision, checksum };
    },
    remove: async (slot: SlotId): Promise<WriteResult> => {
      this.saveMap.delete(slot);
      return { ok: true };
    }
  };

  settingsApi = {
    get: async () => this.settingsValue,
    set: async (settings: GameSettings) => {
      this.settingsValue = normalizeSettings(settings);
      return { ok: true };
    }
  };

  collectionApi = {
    list: async () => this.endingMap,
    record: async (record: EndingRecord) => {
      if (!this.endingMap[record.id]) this.endingMap[record.id] = record;
      return { ok: true };
    }
  };

  updatesApi = {
    // 浏览器预览不访问网络：返回静默失败，不弹任何提示。
    check: async (): Promise<UpdateCheckResult> => ({
      status: 'error',
      currentVersion: '0.2.0',
      checkedAt: Date.now(),
      detail: '浏览器预览不检查更新'
    }),
    getState: async (): Promise<UpdateState> => ({ lastCheckAt: 0, lastResult: null })
  };
}

export function createPlatform(): GameHostApi {
  if (window.gameHost) return window.gameHost;
  const memory = new MemoryHost();
  // GameHostApi 的 saves/settings/collection 分组命名与内存实现保持一致
  return {
    app: memory.app,
    saves: memory.savesApi,
    settings: memory.settingsApi,
    collection: memory.collectionApi,
    updates: memory.updatesApi
  };
}

export function isDesktop(): boolean {
  return !!window.gameHost;
}

/** 供渲染层构造存档信封（统一带版本号与摘要）。 */
export function envelopeFor(state: GameState, slot: SlotId): SaveEnvelope {
  return makeEnvelope(slot, state);
}

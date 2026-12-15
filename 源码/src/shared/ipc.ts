import type { SlotId } from './gameTypes';
import type { SaveEnvelope, SaveList, SaveReadResult, WriteResult } from './saveFormat';
import type { GameSettings } from './settings';
import type { UpdateCheckResult, UpdateState } from './update';

export interface EndingRecord {
  id: string;
  title: string;
  date: string;
  gpa: number | null;
}

export interface AppInfo {
  version: string;
  platform: string;
  userDataPath: string;
  electron: string;
}

/** preload 通过 contextBridge 暴露给渲染进程的完整能力面。 */
export interface GameHostApi {
  app: {
    getInfo(): Promise<AppInfo>;
    quit(): Promise<void>;
    toggleFullscreen(): Promise<boolean>;
    openSaveFolder(): Promise<void>;
    /** 界面缩放，0.8–2.0，1 为原始比例。 */
    setZoom(factor: number): Promise<number>;
    getZoom(): Promise<number>;
    /** 只允许打开 GitHub 的白名单 https 链接（更新说明 / 下载页 / 仓库）。 */
    openExternal(url: string): Promise<void>;
    /** 主进程请求关闭前，渲染层先刷盘；处理完调用 confirmClose。 */
    onBeforeClose(callback: () => void): () => void;
    confirmClose(): void;
    /** 取消本次关闭（例如存档写入失败），窗口保持打开。 */
    closeAborted(): void;
    /** 自绘标题栏的窗口控制（无边框窗口）。 */
    minimize(): void;
    maximizeToggle(): void;
    close(): void;
    showSystemMenu(): void;
    onMaximizedChange(callback: (maximized: boolean) => void): () => void;
  };
  saves: {
    list(): Promise<SaveList>;
    read(slot: SlotId): Promise<SaveReadResult>;
    write(slot: SlotId, envelope: SaveEnvelope, expectedRevision?: number): Promise<WriteResult>;
    remove(slot: SlotId): Promise<WriteResult>;
  };
  settings: {
    get(): Promise<GameSettings>;
    set(settings: GameSettings): Promise<WriteResult>;
  };
  collection: {
    list(): Promise<Record<string, EndingRecord>>;
    record(record: EndingRecord): Promise<WriteResult>;
  };
  updates: {
    /** manual 为 true 时忽略「多少天内不再检查」的间隔。永不 reject。 */
    check(manual: boolean): Promise<UpdateCheckResult>;
    getState(): Promise<UpdateState>;
  };
}

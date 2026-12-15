import { contextBridge, ipcRenderer } from 'electron';
import type { GameHostApi } from '../shared/ipc';
import type { GameSettings } from '../shared/settings';
import type { SaveEnvelope } from '../shared/saveFormat';
import type { SlotId } from '../shared/gameTypes';

/**
 * 唯一的平台桥。渲染进程只能通过这里访问存档、设置、窗口与收集品，
 * 业务层（src/core）完全不感知 Electron。
 */
const api: GameHostApi = {
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
    quit: () => ipcRenderer.invoke('app:quit'),
    toggleFullscreen: () => ipcRenderer.invoke('app:toggle-fullscreen'),
    openSaveFolder: () => ipcRenderer.invoke('app:open-save-folder'),
    setZoom: (factor: number) => ipcRenderer.invoke('app:set-zoom', factor),
    getZoom: () => ipcRenderer.invoke('app:get-zoom'),
    openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
    onBeforeClose: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('app:before-close', listener);
      return () => {
        ipcRenderer.removeListener('app:before-close', listener);
      };
    },
    confirmClose: () => ipcRenderer.send('app:confirm-close'),
    closeAborted: () => ipcRenderer.send('app:close-aborted'),
    minimize: () => ipcRenderer.send('window:minimize'),
    maximizeToggle: () => ipcRenderer.send('window:maximize-toggle'),
    close: () => ipcRenderer.send('window:close'),
    showSystemMenu: () => ipcRenderer.send('window:system-menu'),
    onMaximizedChange: (callback: (maximized: boolean) => void) => {
      const listener = (_event: unknown, maximized: boolean) => callback(maximized === true);
      ipcRenderer.on('window:maximized', listener);
      return () => {
        ipcRenderer.removeListener('window:maximized', listener);
      };
    }
  },
  saves: {
    list: () => ipcRenderer.invoke('save:list'),
    read: (slot: SlotId) => ipcRenderer.invoke('save:read', slot),
    write: (slot: SlotId, envelope: SaveEnvelope, expectedRevision?: number) =>
      ipcRenderer.invoke('save:write', slot, envelope, expectedRevision),
    remove: (slot: SlotId) => ipcRenderer.invoke('save:remove', slot)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (settings: GameSettings) => ipcRenderer.invoke('settings:set', settings)
  },
  collection: {
    list: () => ipcRenderer.invoke('collection:list'),
    record: (record) => ipcRenderer.invoke('collection:record', record)
  },
  updates: {
    check: (manual: boolean) => ipcRenderer.invoke('update:check', manual === true),
    getState: () => ipcRenderer.invoke('update:state')
  }
};

contextBridge.exposeInMainWorld('gameHost', api);

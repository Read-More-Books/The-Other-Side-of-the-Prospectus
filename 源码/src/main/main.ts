import { app, BrowserWindow, dialog, ipcMain, Menu, screen, shell } from 'electron';
import path from 'node:path';
import { SaveStore } from './saveStore';
import { migrateUserDataIfNeeded } from './migrateUserData';
import { createEndingCollectionStore, createSettingsStore } from './jsonStore';
import { createUpdateStateStore, UpdateService } from './updateChecker';
import type { AppInfo, EndingRecord } from '../shared/ipc';
import { normalizeSettings } from '../shared/settings';
import { isAllowedExternalUrl } from '../shared/update';
import type { SaveEnvelope } from '../shared/saveFormat';
import type { SlotId } from '../shared/gameTypes';

const isDev = !!process.env.VITE_DEV_SERVER_URL;
let mainWindow: BrowserWindow | null = null;
let allowClose = false;
let closeTimer: NodeJS.Timeout | null = null;
/** 关闭兜底：仅在渲染层长时间无响应时强制退出；正常 flush 会提前取消计时器。 */
const CLOSE_TIMEOUT_MS = 10_000;

// 产品更名：用户数据目录从旧名迁移到 Flipside，避免已有存档/设置丢失。
// 迁移在后台异步执行，首帧不等待文件复制；存档类 IPC 在读取前 await dataReady。
const appDataDir = app.getPath('appData');
const userDataDir = path.join(appDataDir, 'Flipside');
const legacyDir = path.join(appDataDir, '大学四年');
app.setPath('userData', userDataDir);
app.setAppUserModelId('com.dmgame.flipside');

const dataReady = migrateUserDataIfNeeded(userDataDir, legacyDir).catch(() => undefined);

/** 致命加载/渲染故障：给玩家「重新载入 / 退出」两个明确选择。 */
function offerRecovery(title: string, detail: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  void dialog
    .showMessageBox(mainWindow, {
      type: 'error',
      title,
      message: title,
      detail,
      buttons: ['重新载入', '退出'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    .then(({ response }) => {
      if (response === 0 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.reload();
      } else {
        allowClose = true;
        app.quit();
      }
    })
    .catch(() => undefined);
}

function createWindow(): void {
  // 高 DPI 下工作区可能小于 1280×720（如 1920×1080 @200% → 960×540 DIP），
  // 初始窗口必须钳制到工作区，否则启动即溢出屏幕。
  const work = screen.getPrimaryDisplay().workAreaSize;
  const initWidth = Math.max(960, Math.min(1280, work.width));
  const initHeight = Math.max(540, Math.min(720, work.height));
  mainWindow = new BrowserWindow({
    width: initWidth,
    height: initHeight,
    minWidth: 960,
    minHeight: 540,
    center: true,
    frame: false,
    backgroundColor: '#24221d',
    show: false,
    autoHideMenuBar: true,
    title: 'The Other Side of the Prospectus',
    icon: path.join(__dirname, '../../build/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  mainWindow.removeMenu();
  let recoveryShown = false;
  const readyTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    mainWindow.show();
    offerRecovery('窗口加载超时', '页面在 5 秒内没有完成加载。你可以重新载入，或先退出程序。');
  }, 5000);
  mainWindow.once('ready-to-show', () => {
    clearTimeout(readyTimer);
    mainWindow?.show();
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 是主动取消，不算失败
    if (recoveryShown) return;
    recoveryShown = true;
    offerRecovery('页面加载失败', `${errorDescription || '未知错误'}\n${validatedURL}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    offerRecovery('渲染进程已退出', `原因：${details.reason}。你的存档仍在磁盘上，可以重新载入继续。`);
  });

  mainWindow.on('unresponsive', () => {
    offerRecovery('窗口无响应', '界面暂时没有响应。可以等待，或重新载入恢复。');
  });

  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false));

  // 无边框窗口下补回 Alt+Space 系统菜单
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.alt && (input.key === ' ' || input.code === 'Space')) {
      event.preventDefault();
      showSystemMenu();
    }
  });

  mainWindow.on('close', (event) => {
    if (allowClose) return;
    event.preventDefault();
    if (mainWindow?.webContents && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('app:before-close');
    }
    // 渲染层无响应时兜底退出，避免窗口关不掉；成功写入后由渲染层取消。
    clearCloseTimer();
    closeTimer = setTimeout(() => {
      allowClose = true;
      mainWindow?.close();
    }, CLOSE_TIMEOUT_MS);
  });

  mainWindow.on('closed', () => {
    clearCloseTimer();
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  if (isDev) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL as string);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/renderer/index.html'));
  }
}

function clearCloseTimer(): void {
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function showSystemMenu(): void {
  if (!mainWindow) return;
  const menu = Menu.buildFromTemplate([
    {
      label: mainWindow.isMaximized() ? '还原' : '最大化',
      click: () => {
        if (!mainWindow) return;
        if (mainWindow.isMaximized()) mainWindow.unmaximize();
        else mainWindow.maximize();
      }
    },
    { label: '最小化', click: () => mainWindow?.minimize() },
    { type: 'separator' },
    { label: '关闭', click: () => mainWindow?.close() }
  ]);
  menu.popup({ window: mainWindow });
}

function registerIpc(): void {
  const userData = app.getPath('userData');
  const saveStore = new SaveStore(path.join(userData, 'saves'));
  const settingsStore = createSettingsStore(userData);
  const collectionStore = createEndingCollectionStore(userData);
  const updateService = new UpdateService({
    currentVersion: app.getVersion(),
    store: createUpdateStateStore(userData),
    getSettings: () => settingsStore.read()
  });

  ipcMain.handle('app:get-info', (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: userData,
    electron: process.versions.electron
  }));

  ipcMain.handle('app:quit', () => {
    // 渲染层在调用 quit 前已完成 flush，直接放行，避免重复写盘。
    clearCloseTimer();
    allowClose = true;
    mainWindow?.close();
  });

  ipcMain.handle('app:toggle-fullscreen', () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle('app:set-zoom', (_event, factor: number) => {
    const next = Math.min(2, Math.max(0.8, Number.isFinite(factor) ? factor : 1));
    mainWindow?.webContents.setZoomFactor(next);
    return next;
  });

  ipcMain.handle('app:get-zoom', () => mainWindow?.webContents.getZoomFactor() ?? 1);

  ipcMain.handle('app:open-save-folder', async () => {
    const target = path.join(userData, 'saves');
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
  });

  // 更新说明 / 下载页只在 GitHub 域名的 https 链接上放行。
  ipcMain.handle('app:open-external', async (_event, url: unknown) => {
    if (!isAllowedExternalUrl(url)) return;
    await shell.openExternal(url).catch(() => undefined);
  });

  ipcMain.handle('update:check', async (_event, manual: unknown) => {
    await dataReady;
    return updateService.check(manual === true);
  });
  ipcMain.handle('update:state', async () => {
    await dataReady;
    return updateService.getState();
  });

  ipcMain.on('app:confirm-close', () => {
    clearCloseTimer();
    allowClose = true;
    mainWindow?.close();
  });

  // 写盘失败时渲染层会取消本次关闭，窗口保持打开以便玩家处理。
  ipcMain.on('app:close-aborted', () => {
    clearCloseTimer();
  });

  ipcMain.handle('save:list', async () => {
    await dataReady;
    return saveStore.list();
  });
  ipcMain.handle('save:read', async (_event, slot: SlotId) => {
    await dataReady;
    return saveStore.read(slot);
  });
  ipcMain.handle('save:write', async (_event, slot: SlotId, envelope: SaveEnvelope, expectedRevision?: number) => {
    await dataReady;
    return saveStore.write(slot, envelope, expectedRevision);
  });
  ipcMain.handle('save:remove', async (_event, slot: SlotId) => {
    await dataReady;
    return saveStore.remove(slot);
  });

  ipcMain.handle('settings:get', async () => {
    await dataReady;
    return settingsStore.read();
  });
  ipcMain.handle('settings:set', async (_event, settings: unknown) => {
    await dataReady;
    return settingsStore.write(normalizeSettings(settings));
  });

  ipcMain.handle('collection:list', async () => {
    await dataReady;
    return collectionStore.read();
  });
  ipcMain.handle('collection:record', async (_event, record: EndingRecord) => {
    await dataReady;
    const all = collectionStore.read();
    if (!all[record.id]) all[record.id] = record;
    return collectionStore.write(all);
  });

  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:maximize-toggle', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.on('window:system-menu', () => showSystemMenu());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(() => {
      Menu.setApplicationMenu(null);
      registerIpc();
      createWindow();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
      });
    })
    .catch((err) => {
      dialog.showErrorBox('启动失败', err instanceof Error ? err.message : '程序初始化失败，请重新安装或查看日志。');
      app.quit();
    });
}

app.on('window-all-closed', () => {
  app.quit();
});

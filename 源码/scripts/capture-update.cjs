/**
 * 捕获「更新提示」弹窗（不联网，mock update:check）。
 * 用法：electron scripts/capture-update.cjs --size=1280x720 --out=v3-1280
 */
const electron = require('electron');
const { app, BrowserWindow, ipcMain } = electron;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};
const [W, H] = arg('size', '1280x720').split('x').map(Number);
const outName = arg('out', 'v3-1280');
const outDir = path.join(projectRoot, '..', '_workspace', 'screenshots', outName);
fs.mkdirSync(outDir, { recursive: true });

app.commandLine.appendSwitch('disable-gpu');
app.disableHardwareAcceleration();
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'u4-update-')));

const { createEndingCollectionStore, createSettingsStore } = require('../dist-electron/main/jsonStore.js');
const { SaveStore } = require('../dist-electron/main/saveStore.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UPDATE_RESULT = {
  status: 'update',
  currentVersion: '0.2.0',
  checkedAt: Date.now(),
  release: {
    version: '0.3.0',
    tag: 'v0.3.0',
    url: 'https://github.com/Read-More-Books/The-Other-Side-of-the-Prospectus/releases/tag/v0.3.0',
    downloadUrl:
      'https://github.com/Read-More-Books/The-Other-Side-of-the-Prospectus/releases/download/v0.3.0/Flipside-0.3.0.exe',
    notes: '· 重做设置页与档案页的排版\n· 修复高 DPI 下文字发虚\n· 新增结局图鉴筛选',
    publishedAt: '2026-12-01T10:00:00Z'
  }
};

function registerIpc() {
  const userData = app.getPath('userData');
  const saveStore = new SaveStore(path.join(userData, 'saves'));
  const settingsStore = createSettingsStore(userData);
  const collectionStore = createEndingCollectionStore(userData);
  ipcMain.handle('app:get-info', () => ({
    version: '0.2.0',
    platform: process.platform,
    userDataPath: 'D:\\DMGAME\\The Other Side of the Prospectus\\_workspace\\saves',
    electron: process.versions.electron
  }));
  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('app:toggle-fullscreen', () => false);
  ipcMain.handle('app:open-save-folder', () => undefined);
  ipcMain.handle('app:set-zoom', () => 1);
  ipcMain.handle('app:get-zoom', () => 1);
  ipcMain.on('app:close-aborted', () => undefined);
  ipcMain.on('app:confirm-close', () => app.quit());
  ipcMain.handle('save:list', () => saveStore.list());
  ipcMain.handle('save:read', (_e, slot) => saveStore.read(slot));
  ipcMain.handle('save:write', (_e, slot, data) => saveStore.write(slot, data));
  ipcMain.handle('save:remove', (_e, slot) => saveStore.remove(slot));
  ipcMain.handle('settings:get', () => ({ ...settingsStore.read(), autoCheckUpdates: true }));
  ipcMain.handle('settings:set', (_e, s) => settingsStore.write(s));
  ipcMain.handle('collection:list', () => collectionStore.read());
  ipcMain.handle('collection:record', (_e, r) => r);
  ipcMain.handle('update:check', () => UPDATE_RESULT);
  ipcMain.handle('update:state', () => ({ lastCheckAt: 0, result: null }));
  ipcMain.handle('app:open-external', () => undefined);
}

async function run() {
  registerIpc();
  const win = new BrowserWindow({
    width: W,
    height: H,
    show: false,
    backgroundColor: '#f4f0e4',
    webPreferences: {
      preload: path.join(projectRoot, 'dist-electron', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      offscreen: true,
      backgroundThrottling: false
    }
  });
  win.webContents.setFrameRate(30);
  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'index.html'));

  const js = (code) => win.webContents.executeJavaScript(code, true);
  for (let i = 0; i < 200; i += 1) {
    if (await js('!!document.querySelector(".t-title")')) break;
    await sleep(50);
  }
  await js('document.fonts.ready.then(() => true)');

  // 启动时的自动检查会直接弹出独立更新提示
  for (let i = 0; i < 200; i += 1) {
    if (await js('!!document.querySelector(".update-modal")')) break;
    await sleep(50);
  }
  await sleep(350);
  const png = await win.webContents.capturePage();
  fs.writeFileSync(path.join(outDir, `${W}x${H}-update.png`), png.toPNG());
  console.log(`CAPTURE update ${W}x${H}`);
  app.exit(0);
}

app.whenReady().then(() =>
  run().catch((err) => {
    console.error('CAPTURE UPDATE FAIL', err);
    app.exit(1);
  })
);

/**
 * 清晰度运行时审计：离屏渲染，不依赖真实显示器。
 * 输出：release/clarity/<dsf>x-*.png + release/clarity/report.json
 * 运行：npx electron scripts/audit-clarity.cjs
 */
const electron = require('electron');
const { app, BrowserWindow, ipcMain } = electron;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const workspace = path.join(projectRoot, '..', '_workspace');
const outDir = path.join(workspace, 'screenshots', 'clarity');
const logDir = path.join(workspace, 'logs');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(logDir, { recursive: true });

const W = 1280;
const H = 720;
const SCALES = [1, 1.25, 1.5, 2];

app.commandLine.appendSwitch('disable-gpu');
app.disableHardwareAcceleration();

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'u4-clarity-'));
app.setPath('userData', userData);

const { createEndingCollectionStore, createSettingsStore } = require('../dist-electron/main/jsonStore.js');
const { SaveStore } = require('../dist-electron/main/saveStore.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let win;
let seq = 0;
// 注意：screen 模块只能在 app ready 之后访问，这里先留空，进入 run() 再取。
const report = { osScaleFactor: null, window: {}, scales: [] };

function registerIpc() {
  const saveStore = new SaveStore(path.join(userData, 'saves'));
  const settingsStore = createSettingsStore(userData);
  const collectionStore = createEndingCollectionStore(userData);
  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: userData,
    electron: process.versions.electron
  }));
  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('app:toggle-fullscreen', () => false);
  ipcMain.handle('app:open-save-folder', () => undefined);
  ipcMain.handle('app:set-zoom', (_e, f) => f);
  ipcMain.handle('app:get-zoom', () => 1);
  ipcMain.on('app:close-aborted', () => undefined);
  ipcMain.on('app:confirm-close', () => app.quit());
  ipcMain.handle('save:list', () => []);
  ipcMain.handle('save:read', () => null);
  ipcMain.handle('save:write', (_e, _s, e) => e);
  ipcMain.handle('save:remove', () => true);
  ipcMain.handle('settings:get', () => settingsStore.read());
  ipcMain.handle('settings:set', (_e, s) => settingsStore.write(s));
  ipcMain.handle('collection:list', () => collectionStore.read());
  ipcMain.handle('collection:record', (_e, r) => r);
  ipcMain.handle('update:check', () => ({ status: 'skipped' }));
  ipcMain.handle('update:state', () => ({ lastCheckAt: 0, result: null }));
  ipcMain.handle('app:open-external', () => undefined);
}

async function js(code) {
  return win.webContents.executeJavaScript(code, true);
}

async function waitFor(selector, timeout = 12000) {
  const max = Math.ceil(timeout / 50);
  for (let i = 0; i < max; i += 1) {
    if (await js(`!!document.querySelector(${JSON.stringify(selector)})`)) return true;
    await sleep(50);
  }
  throw new Error(`wait timeout: ${selector}`);
}

async function click(selector) {
  const ok = await js(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`
  );
  if (!ok) throw new Error(`click failed: ${selector}`);
}

async function shot(name, clip) {
  const params = { format: 'png', fromSurface: true, captureBeyondViewport: false };
  if (clip) params.clip = { ...clip, scale: clip.scale || 1 };
  const res = await win.webContents.debugger.sendCommand('Page.captureScreenshot', params);
  const file = path.join(outDir, name);
  fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
  return file;
}

const MEASURE_JS = `(() => {
  const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return {
    selector: sel, x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2),
    font: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing,
    smoothing: cs.webkitFontSmoothing, textRendering: cs.textRendering, stroke: cs.webkitTextStrokeWidth + ' ' + cs.webkitTextStrokeColor,
    shadow: cs.textShadow, color: cs.color, bg: cs.backgroundColor, transform: cs.transform, zoom: cs.zoom, filter: cs.filter
  }; };
  const odd = [];
  const all = document.querySelectorAll('body *');
  for (const el of all) {
    const cs = getComputedStyle(el);
    const tag = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0,2).join('.') : '');
    if (cs.zoom !== '1' && cs.zoom !== 'normal') odd.push({ tag, prop: 'zoom', value: cs.zoom });
    if (cs.transform && cs.transform !== 'none' && !/^matrix\\(1, 0, 0, 1/.test(cs.transform)) odd.push({ tag, prop: 'transform', value: cs.transform });
    if (cs.filter && cs.filter !== 'none') odd.push({ tag, prop: 'filter', value: cs.filter });
    if (cs.backdropFilter && cs.backdropFilter !== 'none') odd.push({ tag, prop: 'backdropFilter', value: cs.backdropFilter });
    if (cs.mixBlendMode && cs.mixBlendMode !== 'normal') odd.push({ tag, prop: 'mix-blend-mode', value: cs.mixBlendMode });
    if (parseFloat(cs.fontSize) % 1 !== 0) odd.push({ tag, prop: 'fractional-font-size', value: cs.fontSize });
  }
  const images = Array.from(document.images).map((img) => ({
    src: (img.currentSrc || img.src).split('/').pop(), natural: img.naturalWidth + 'x' + img.naturalHeight,
    rendered: Math.round(img.getBoundingClientRect().width) + 'x' + Math.round(img.getBoundingClientRect().height),
    upscaled: img.getBoundingClientRect().width > img.naturalWidth + 0.5
  })).filter((i) => i.upscaled);
  const fonts = [];
  document.fonts.forEach((f) => fonts.push({ family: f.family, weight: f.weight, status: f.status }));
  return {
    dpr: window.devicePixelRatio, inner: [innerWidth, innerHeight], outer: [outerWidth, outerHeight],
    screen: [screen.width, screen.height, screen.availWidth, screen.availHeight],
    bodyZoom: getComputedStyle(document.body).zoom, bodySmoothing: getComputedStyle(document.body).webkitFontSmoothing,
    bodyTextRendering: getComputedStyle(document.body).textRendering,
    has8: document.fonts.check('800 54px "Flipside Text SC"', '招生简章'),
    has6: document.fonts.check('600 54px "Flipside Text SC"', '招生简章'),
    fontFaces: fonts,
    odd: odd.slice(0, 80), oddCount: odd.length,
    upscaledImages: images,
    nodes: {
      title: rect('.t-title'), titleLine2: rect('.t-line-2'), kicker: rect('.t-kicker'), note: rect('.t-note'),
      settings: rect('.settings-modal'), setLabel: rect('.settings-modal .set-label'), setHint: rect('.settings-modal .set-hint'),
      help: rect('.settings-modal .m-help'), close: rect('.modal-close')
    },
    settingsScroll: (() => {
      const el = document.querySelector('.settings-modal');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), client: el.clientHeight, scroll: el.scrollHeight };
    })()
  };
})()`;

async function run() {
  report.osScaleFactor = electron.screen.getPrimaryDisplay().scaleFactor;
  win = new BrowserWindow({
    width: W,
    height: H,
    show: false,
    backgroundColor: '#f5f3ed',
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
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) console.error('[console]', message);
  });

  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'index.html'));
  await waitFor('.t-title');
  await js('document.fonts.ready.then(() => true)');
  if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');

  report.window.contentBounds = win.getContentBounds();
  report.window.windowBounds = win.getBounds();
  report.window.zoomFactor = win.webContents.getZoomFactor();

  for (const s of SCALES) {
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: W, height: H, deviceScaleFactor: s, mobile: false, screenWidth: W, screenHeight: H
    });
    await sleep(600);
    await js('document.fonts.ready.then(() => true)');
    const m = await js(MEASURE_JS);
    const titleRect = m.nodes.title;
    const crop = { x: Math.max(0, titleRect.x - 8), y: Math.max(0, titleRect.y - 8), width: Math.min(W, titleRect.w + 16), height: Math.min(H, titleRect.h + 16), scale: 4 };
    const titleFull = await shot(`${s}x-title.png`);
    const titleCrop = await shot(`${s}x-title-crop4.png`, crop);

    await click('[data-action="open-settings"]');
    await waitFor('.modal');
    await sleep(350);
    const sm = await js(MEASURE_JS);
    const helpRect = sm.nodes.help;
    const helpCrop = helpRect ? { x: Math.max(0, helpRect.x - 6), y: Math.max(0, helpRect.y - 6), width: Math.min(W, helpRect.w + 12), height: Math.min(H, helpRect.h + 12), scale: 4 } : null;
    const settingsFull = await shot(`${s}x-settings.png`);
    const helpCropFile = helpCrop ? await shot(`${s}x-help-crop4.png`, helpCrop) : null;
    const segState = await js(`(() => Array.from(document.querySelectorAll('.seg')).map(g => ({
      label: g.getAttribute('aria-label'),
      buttons: Array.from(g.querySelectorAll('button')).map(b => ({ text: b.textContent.trim(), on: b.classList.contains('on'), pressed: b.getAttribute('aria-pressed') }))
    })))()`);
    await click('[data-action="close-overlay"]');
    await sleep(200);

    report.scales.push({
      dsf: s, zoomFactor: win.webContents.getZoomFactor(), titleFull, titleCrop, settingsFull, helpCrop: helpCropFile,
      title: m, settings: sm, segState
    });
    console.log(`MEASURED ${s}x dpr=${m.dpr} titleFont=${m.nodes.title.font} ${m.nodes.title.size}/${m.nodes.title.weight} smoothing=${m.bodySmoothing} odd=${m.oddCount}`);
  }

  // 键盘可达性抽查：真实 Tab、可聚焦元素、焦点环、Esc 关闭弹层
  win.webContents.focus();
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9
  });
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9
  });
  await sleep(150);
  report.keyboard = await js(`(async () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const items = Array.from(document.querySelectorAll('button, [href], input, select, [tabindex]:not([tabindex="-1"])')).filter(vis);
    const first = document.activeElement;
    const cs = first ? getComputedStyle(first) : null;
    const focusRing = cs ? { tag: first.tagName.toLowerCase(), cls: first.className, focusVisible: first.matches(':focus-visible'), outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor } : null;
    const gear = document.querySelector('[data-action="open-settings"]');
    gear.focus();
    gear.click();
    await new Promise((r) => setTimeout(r, 250));
    const opened = !!document.querySelector('.settings-modal');
    const activeOnOpen = document.activeElement ? (document.activeElement.getAttribute('data-action') || document.activeElement.className || document.activeElement.tagName) : null;
    const sw = document.querySelector('[data-action="set-auto-update"]');
    if (sw) { sw.focus(); sw.click(); }
    await new Promise((r) => setTimeout(r, 200));
    const focusAfterToggle = document.activeElement ? (document.activeElement.getAttribute('data-action') || '') : null;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    const closedByEsc = !document.querySelector('.settings-modal');
    return { focusableCount: items.length, focusRing, opened, activeOnOpen, focusAfterToggle, closedByEsc };
  })()`);

  fs.writeFileSync(path.join(logDir, 'clarity-report.json'), JSON.stringify(report, null, 2));
  console.log('CLARITY REPORT OK');
  app.exit(0);
}

app.whenReady().then(async () => {
  registerIpc();
  try {
    await run();
  } catch (err) {
    console.error('CLARITY FAIL:', err);
    app.exit(1);
  }
});

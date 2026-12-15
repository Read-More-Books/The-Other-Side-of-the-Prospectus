/**
 * 周计划 2.5D 分层视差验收：
 *   npx electron scripts/planParallax.cjs --capture
 *   npx electron scripts/planParallax.cjs --capture --size=1024x640
 */
const { app, BrowserWindow, ipcMain, powerSaveBlocker } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const captureMode = process.argv.includes('--capture');
const sizeArg = process.argv.find((arg) => arg.startsWith('--size='));
const [viewWidth, viewHeight] = (sizeArg ? sizeArg.split('=')[1] : '1280x720')
  .split('x')
  .map((value) => Number(value));

app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flipside-plan-parallax-'));
app.setPath('userData', userData);

const { SaveStore } = require('../dist-electron/main/saveStore.js');
const { createEndingCollectionStore, createSettingsStore } = require('../dist-electron/main/jsonStore.js');
const pkg = require('../package.json');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const outDir = path.join(projectRoot, '..', '_workspace', 'screenshots', 'after-parallax');
const perfDir = path.join(projectRoot, '..', '_workspace', 'perf');

let win;
const errors = [];

function registerIpc() {
  const saveStore = new SaveStore(path.join(userData, 'saves'));
  const settingsStore = createSettingsStore(userData);
  const collectionStore = createEndingCollectionStore(userData);
  ipcMain.handle('app:get-info', () => ({
    version: pkg.version,
    platform: process.platform,
    userDataPath: userData,
    electron: process.versions.electron
  }));
  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('app:toggle-fullscreen', () => false);
  ipcMain.handle('app:open-save-folder', () => undefined);
  ipcMain.handle('app:open-external', () => undefined);
  ipcMain.handle('update:check', () => ({ status: 'error', currentVersion: pkg.version, checkedAt: Date.now(), detail: 'offline' }));
  ipcMain.handle('update:state', () => ({ lastCheckAt: 0, lastResult: null }));
  ipcMain.handle('app:set-zoom', (_e, factor) => factor);
  ipcMain.handle('app:get-zoom', () => 1);
  ipcMain.on('app:close-aborted', () => undefined);
  ipcMain.on('app:confirm-close', () => app.quit());
  ipcMain.handle('save:list', () => saveStore.list());
  ipcMain.handle('save:read', (_e, slot) => saveStore.read(slot));
  ipcMain.handle('save:write', (_e, slot, envelope) => saveStore.write(slot, envelope));
  ipcMain.handle('save:remove', (_e, slot) => saveStore.remove(slot));
  ipcMain.handle('settings:get', () => settingsStore.read());
  ipcMain.handle('settings:set', (_e, settings) => settingsStore.write(settings));
  ipcMain.handle('collection:list', () => collectionStore.read());
  ipcMain.handle('collection:record', (_e, record) => {
    const all = collectionStore.read();
    if (!all[record.id]) all[record.id] = record;
    return collectionStore.write(all);
  });
}

async function js(code) {
  return win.webContents.executeJavaScript(code, true);
}

async function waitFor(check, label, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      if (await js(`(() => { try { return ${check}; } catch { return false; } })()`)) return true;
    } catch {
      /* renderer 尚未就绪 */
    }
    await sleep(60);
  }
  throw new Error(`等待超时：${label}`);
}

async function clickSelector(selector) {
  const ok = await js(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`
  );
  if (!ok) throw new Error(`无法点击：${selector}`);
  await sleep(200);
}

async function mouseMove(x, y) {
  win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
  await sleep(360);
}

async function press(key) {
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key });
  if (key.length === 1) win.webContents.sendInputEvent({ type: 'char', keyCode: key });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key });
  await sleep(220);
}

async function shot(name) {
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, name);
  const image = await win.webContents.capturePage();
  const buffer = image.toPNG();
  fs.writeFileSync(file, buffer);
  const size = image.getSize();
  console.log(`CAPTURE ${file} ${size.width}x${size.height}`);
  return { file, width: size.width, height: size.height };
}

async function state() {
  return js('window.__planDeskParallax ? window.__planDeskParallax.state() : null');
}

async function movePointer(x, y) {
  await js(`window.__planDeskParallax.pointer(${Number(x)}, ${Number(y)})`);
}

/** 调试接口驱动时屏蔽真实鼠标，避免系统光标抖动把视差重新唤醒。 */
async function withMouseIgnored(fn) {
  if (!win || win.isDestroyed()) return fn();
  win.setIgnoreMouseEvents(true, { forward: false });
  await sleep(120);
  try {
    return await fn();
  } finally {
    if (!win.isDestroyed()) win.setIgnoreMouseEvents(false);
  }
}

async function settle(timeout = 8000) {
  try {
    return await js(`new Promise((resolve, reject) => {
      const startedAt = performance.now();
      const check = () => {
        const current = window.__planDeskParallax?.state();
        if (!current) return reject(new Error('no parallax'));
        if (current.settled) return resolve(current);
        if (performance.now() - startedAt > ${timeout}) {
          return reject(new Error('settle timeout ' + JSON.stringify(current)));
        }
        setTimeout(check, 50);
      };
      check();
    })`);
  } catch (error) {
    throw new Error(`视差没有收敛：${error?.message ?? error}`);
  }
}

async function measureStaticZero() {
  let last = null;
  // 真实鼠标可能在测量窗口内抖动；只要输入真的变了就重测，输入不变时必须零帧。
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await movePointer(0, 0);
    await settle();
    await js(`(() => {
      const host = document.querySelector('.plan-desk');
      window.__pdMoveCount = 0;
      window.__pdMoveHandler = () => { window.__pdMoveCount += 1; };
      host.addEventListener('pointermove', window.__pdMoveHandler, true);
      return true;
    })()`);
    await sleep(400);
    const before = await state();
    await sleep(1000);
    const after = await state();
    const moves = await js('window.__pdMoveCount ?? 0');
    await js(`(() => {
      const host = document.querySelector('.plan-desk');
      if (window.__pdMoveHandler) host.removeEventListener('pointermove', window.__pdMoveHandler, true);
      window.__pdMoveHandler = null;
      return true;
    })()`);
    const result = {
      before: before.frames,
      after: after.frames,
      delta: after.frames - before.frames,
      settled: after.settled,
      moves
    };
    if (result.delta === 0 && after.settled) return result;
    last = result;
    const inputChanged =
      moves > 0 ||
      Math.abs(after.pointerX - before.pointerX) > 0.0001 ||
      Math.abs(after.pointerY - before.pointerY) > 0.0001;
    if (inputChanged) {
      console.log(
        `STATIC retry ${attempt + 1}: moves ${moves}, pointer ${before.pointerX},${before.pointerY} -> ${after.pointerX},${after.pointerY}, frames +${result.delta}`
      );
      continue;
    }
    throw new Error(`静止 1 秒仍有渲染帧：${JSON.stringify(result)}`);
  }
  throw new Error(`静止 1 秒仍有渲染帧（重测后）：${JSON.stringify(last)}`);
}

async function driveTo(x, y) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await movePointer(x, y);
    await settle();
    const current = await state();
    if (Math.abs(current.pointerX - x) < 0.01 && Math.abs(current.currentX - x) < 0.03) return current;
  }
  const last = await state();
  throw new Error(`视差没有停在 ${x}：${JSON.stringify(last)}`);
}

async function measureParallax() {
  const left = await driveTo(-1, 0);

  // 热区必须和所属层用同一个位移，标签才不会从物体上滑走（此时停在 -1，位移最大）。
  const follows = await js(`(() => {
    const out = {};
    for (const el of document.querySelectorAll('.plan-desk .obj[data-layer]')) {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      out[el.dataset.module] = { layer: el.dataset.layer, x: Number(matrix.e.toFixed(2)), y: Number(matrix.f.toFixed(2)) };
    }
    return out;
  })()`);
  for (const [id, item] of Object.entries(follows)) {
    const expected = left.offsets[item.layer]?.x ?? 0;
    if (Math.abs(item.x - expected) > 0.5) {
      throw new Error(`热区 ${id} 没有跟随 ${item.layer} 层：${JSON.stringify({ item, expected })}`);
    }
  }

  const right = await driveTo(1, 0);
  await movePointer(0, 0);
  await settle();

  const layers = ['bg', 'mid', 'fg'];
  const ratios = {};
  for (const layer of layers) {
    const value = Math.abs(left.offsets[layer].x - right.offsets[layer].x) / 2;
    ratios[layer] = Number(value.toFixed(2));
  }
  if (!(ratios.bg > 0.8 && ratios.bg < 1.2)) throw new Error(`背景位移不是 1px：${JSON.stringify(ratios)}`);
  if (!(ratios.mid > ratios.bg * 1.7 && ratios.mid < ratios.bg * 2.7)) {
    throw new Error(`中景位移不是背景的 2.2 倍：${JSON.stringify(ratios)}`);
  }
  if (!(ratios.fg > ratios.mid * 1.3 && ratios.fg < ratios.mid * 2.0)) {
    throw new Error(`前景位移不是背景的 3.6 倍：${JSON.stringify(ratios)}`);
  }
  return { left: left.offsets, right: right.offsets, ratios, follows };
}

async function objectCenter(moduleId) {
  const point = await js(`(() => {
    const anchor = window.__planDeskParallax.anchors()[${JSON.stringify(moduleId)}];
    if (!anchor) return null;
    const rect = document.querySelector('.plan-desk .world').getBoundingClientRect();
    const sx = rect.width / 1280;
    const sy = rect.height / 720;
    return { x: rect.left + (anchor.x + anchor.w / 2) * sx, y: rect.top + (anchor.y + anchor.h * 0.58) * sy };
  })()`);
  if (!point) throw new Error(`拿不到物件坐标：${moduleId}`);
  return point;
}

async function measureHover() {
  win.setIgnoreMouseEvents(false);
  win.focus();
  win.webContents.focus();
  await sleep(300);
  const books = await objectCenter('books');
  await win.webContents.sendInputEvent({ type: 'mouseMove', x: 20, y: Math.round(books.y) });
  await sleep(120);
  let hovered = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await mouseMove(books.x, books.y);
    hovered = await js(`(() => {
      const el = document.querySelector('.obj[data-module="books"]');
      const focus = el.querySelector('.obj-focus');
      const cs = getComputedStyle(focus);
      const matrix = new DOMMatrixReadOnly(cs.transform);
      return {
        hover: el.matches(':hover'),
        opacity: Number(cs.opacity),
        scale: Number(matrix.a.toFixed(3)),
        layer: el.dataset.layer
      };
    })()`);
    if (hovered.hover && hovered.opacity > 0.5) break;
    await sleep(180);
  }
  if (!hovered.hover) throw new Error(`鼠标没有悬停到书堆：${JSON.stringify(hovered)}`);
  if (!(hovered.opacity > 0.5)) throw new Error(`悬停提亮没有生效：${JSON.stringify(hovered)}`);
  if (!(hovered.scale > 1.01 && hovered.scale < 1.03)) {
    throw new Error(`悬停微放大不是 1.02：${JSON.stringify(hovered)}`);
  }
  return hovered;
}

async function measureNotebookClick() {
  const point = await objectCenter('notebook');
  await mouseMove(point.x, point.y);
  const x = Math.round(point.x);
  const y = Math.round(point.y);
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  await sleep(320);
  const opened = await js(
    `!document.querySelector('[data-pd-panel]').hidden && !!document.querySelector('[data-module="notebook"].active')`
  );
  if (!opened) throw new Error(`真实鼠标点不到手账热区：${JSON.stringify(point)}`);
  await press('Escape');
  return { opened, point: { x, y } };
}

async function clearSlots() {  for (let i = 0; i < 4; i += 1) {
    const filled = await js(
      `!!document.querySelector('.plan-desk .slot[data-slot="main"]:not(.empty), .plan-desk .slot[data-slot="sub"]:not(.empty), .plan-desk .slot[data-slot="window"]:not(.empty):not(.system)')`
    );
    if (!filled) break;
    await clickSelector(
      '.plan-desk .slot[data-slot="main"]:not(.empty), .plan-desk .slot[data-slot="sub"]:not(.empty), .plan-desk .slot[data-slot="window"]:not(.empty):not(.system)'
    );
  }
  await sleep(160);
}

async function runMouseFlow() {
  const result = {};
  await clickSelector('[data-module="books"]');
  await waitFor(`!document.querySelector('[data-pd-panel]').hidden`, '书堆面板');
  result.booksPanel = await js(`document.querySelector('.panel-kicker')?.textContent ?? ''`);
  await clickSelector('[data-plan-row][data-id="P01"]');
  result.main = await js(`document.querySelector('.slot[data-slot="main"] .sname')?.textContent ?? ''`);
  if (!result.main) throw new Error('点击计划行没有写入主槽');

  await press('Escape');
  await clickSelector('[data-module="coins"]');
  await waitFor(`!document.querySelector('[data-pd-panel]').hidden`, '泡面面板');
  await clickSelector('[data-plan-row][data-id="P08"]');
  result.sub = await js(`document.querySelector('.slot[data-slot="sub"] .sname')?.textContent ?? ''`);
  if (!result.sub) throw new Error('点击计划行没有写入副槽');

  await press('Escape');
  await clickSelector('[data-module="notes"]');
  await waitFor(`!document.querySelector('[data-pd-panel]').hidden`, '窗口面板');
  const windowButton = await js(
    `document.querySelector('.plan-list [data-action="select-window"]')?.getAttribute('data-id') ?? null`
  );
  if (windowButton) {
    await clickSelector(`.plan-list [data-action="select-window"][data-id="${windowButton}"]`);
    result.window = await js(`document.querySelector('.slot[data-slot="window"] .sname')?.textContent ?? ''`);
  } else {
    result.window = await js(`document.querySelector('.win-list .wi-top b')?.textContent ?? ''`);
    result.windowNote = '本周窗口条件未满足，仅验证面板与情报入口';
  }
  await press('Escape');
  result.panelClosedAfterEscape = await js(`document.querySelector('[data-pd-panel]').hidden`);
  return result;
}

async function runKeyboardFlow() {
  const result = {};
  await clearSlots();
  await js(`document.querySelector('[data-module="notebook"]').focus()`);
  await press('Tab');
  result.tabTo = await js('document.activeElement?.dataset?.module ?? null');
  if (result.tabTo !== 'books') throw new Error(`Tab 未到书堆：${result.tabTo}`);

  await js(`document.activeElement?.click?.()`);
  await waitFor(`!document.querySelector('[data-pd-panel]').hidden`, '键盘书堆面板');
  await waitFor(`document.activeElement?.classList?.contains('plan-row')`, '面板首行聚焦');
  result.rowFocused = true;
  const rowBefore = await js('document.activeElement?.dataset?.id ?? null');
  await press('Down');
  const rowAfter = await js('document.activeElement?.dataset?.id ?? null');
  result.arrowMoved = Boolean(rowBefore && rowAfter && rowBefore !== rowAfter);
  if (!result.arrowMoved) throw new Error('面板内方向键没有移动焦点');

  await press('Up');
  await press('1');
  result.main = await js(`document.querySelector('.slot[data-slot="main"] .sname')?.textContent ?? ''`);
  if (!result.main) throw new Error('键盘 1 未写入主计划');

  await press('Escape');
  await press('Tab');
  result.tabToHeadphones = await js('document.activeElement?.dataset?.module ?? null');
  if (result.tabToHeadphones !== 'headphones') throw new Error(`Tab 未到耳机：${result.tabToHeadphones}`);
  await js(`document.activeElement?.click?.()`);
  await waitFor(`!document.querySelector('[data-pd-panel]').hidden`, '键盘耳机面板');
  await press('2');
  result.sub = await js(`document.querySelector('.slot[data-slot="sub"] .sname')?.textContent ?? ''`);
  if (!result.sub) throw new Error('键盘 2 未写入副计划');

  await press('Escape');
  result.escapeClosed = await js(`document.querySelector('[data-pd-panel]').hidden`);
  if (!result.escapeClosed) throw new Error('Esc 没有关闭面板');
  return result;
}

async function measurePerf() {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.moveTop();
  await sleep(400);
  const windowState = await js(
    `({ visibility: document.visibilityState, hidden: document.hidden, width: innerWidth, height: innerHeight })`
  );
  console.log(
    'PERF window',
    JSON.stringify({
      ...windowState,
      visible: win.isVisible(),
      minimized: win.isMinimized(),
      focused: win.isFocused(),
      bounds: win.getBounds()
    })
  );
  const result = await js(`new Promise((resolve) => {
    const api = window.__planDeskParallax;
    const startFrames = api.state().frames;
    const startedAt = performance.now();
    let tick = 0;
    const id = setInterval(() => {
      tick += 1;
      api.pointer(Math.sin(tick / 6), Math.cos(tick / 9));
      if (performance.now() - startedAt > 1200) {
        clearInterval(id);
        const endedAt = performance.now();
        const frames = api.state().frames - startFrames;
        const durationMs = endedAt - startedAt;
        resolve({ frames, durationMs, avgFps: Number((frames / (durationMs / 1000)).toFixed(1)) });
      }
    }, 16);
  })`);
  if (result.frames < 30) throw new Error(`鼠标移动期间帧数过低：${JSON.stringify(result)}`);
  return result;
}

async function annotateHotspots() {
  await js(`(() => {
    if (document.getElementById('pd-hotspot-debug')) return true;
    const style = document.createElement('style');
    style.id = 'pd-hotspot-debug';
    style.textContent = '.plan-desk .obj{outline:2px solid #ffd166 !important;outline-offset:0 !important;background:rgba(255,209,102,.10) !important}.plan-desk .obj::before{content:attr(data-module);position:absolute;left:2px;top:2px;z-index:30;padding:1px 4px;border-radius:3px;background:#ffd166;color:#14100a;font:11px/1.4 monospace}';
    document.head.appendChild(style);
    return true;
  })()`);
}

async function clearAnnotation() {
  await js(`document.getElementById('pd-hotspot-debug')?.remove()`);
}

async function runCapture() {
  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'index.html'));
  if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await win.webContents.debugger.sendCommand('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
  await win.webContents.debugger
    .sendCommand('Emulation.setIdleOverride', { isUserActive: true, isScreenUnlocked: true })
    .catch(() => {});
  console.log('STEP loaded');
  await waitFor(`!!document.querySelector('.t-title')`, '标题页');
  console.log('STEP title');
  await clickSelector('[data-action="start-new"]');
  await waitFor(`!!document.querySelector('.plan-desk')`, '周计划');
  console.log('STEP plan');
  await waitFor(`!!(window.__planDeskParallax && window.__planDeskParallax.ready())`, '视差控制器');
  console.log('STEP parallax');
  await waitFor(
    `Array.from(document.querySelectorAll('.p-layer')).every((img) => img.complete && img.naturalWidth > 0)`,
    '三层图片加载'
  );
  console.log('STEP images');
  await movePointer(0, 0);
  await sleep(1200);

  const shots = {};
  shots.plan = await shot(`plan-parallax-${viewWidth}x${viewHeight}-plan.png`);
  await annotateHotspots();
  await sleep(200);
  shots.hotspots = await shot(`plan-parallax-${viewWidth}x${viewHeight}-hotspots.png`);
  await clearAnnotation();

  const staticZero = await withMouseIgnored(() => measureStaticZero());
  const parallax = await withMouseIgnored(() => measureParallax());
  const hover = await measureHover();
  shots.hover = await shot(`plan-parallax-${viewWidth}x${viewHeight}-hover.png`);
  const notebookClick = await measureNotebookClick();

  await mouseMove(2, 2);
  const mouse = await runMouseFlow();
  shots.arranged = await shot(`plan-parallax-${viewWidth}x${viewHeight}-arranged.png`);

  const keyboard = await runKeyboardFlow();
  await clearSlots();
  await movePointer(0, 0);
  await settle();

  const staticZeroAfter = await measureStaticZero();
  const perf = await measurePerf();
  await movePointer(0, 0);
  await settle();
  shots.final = await shot(`plan-parallax-${viewWidth}x${viewHeight}-final.png`);

  fs.mkdirSync(perfDir, { recursive: true });
  const reportPath = path.join(perfDir, `plan-parallax-${viewWidth}x${viewHeight}.json`);
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        size: `${viewWidth}x${viewHeight}`,
        generatedAt: new Date().toISOString(),
        electron: process.versions.electron,
        staticZero,
        staticZeroAfter,
        parallax,
        hover,
        notebookClick,
        mouse,
        keyboard,
        perf,
        shots
      },
      null,
      2
    ),
    'utf8'
  );
  console.log(`REPORT ${reportPath}`);
  if (errors.length) throw new Error(`控制台错误：${errors.slice(0, 5).join(' | ')}`);
  console.log(
    'RESULT',
    JSON.stringify({
      size: `${viewWidth}x${viewHeight}`,
      staticFrames: staticZero.delta,
      staticFramesAfter: staticZeroAfter.delta,
      ratios: parallax.ratios,
      hoverScale: hover.scale,
      notebookClick: notebookClick.opened,
      mouseOk: Boolean(mouse.main && mouse.sub && mouse.window),
      keyboardOk: Boolean(keyboard.main && keyboard.sub && keyboard.escapeClosed),
      fps: perf.avgFps
    })
  );
  app.exit(0);
}

async function createWindow() {
  win = new BrowserWindow({
    width: viewWidth,
    height: viewHeight,
    useContentSize: true,
    show: true,
    backgroundColor: '#080a08',
    title: 'Flipside · 周计划 2.5D 验收',
    webPreferences: {
      preload: path.join(projectRoot, 'dist-electron', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });
  win.webContents.setFrameRate(60);
  win.setPosition(0, 0);
  win.show();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.focus();
  win.webContents.focus();
  win.webContents.setBackgroundThrottling(false);
  powerSaveBlocker.start('prevent-display-sleep');
  setInterval(() => {
    if (win.isDestroyed()) return;
    win.moveTop();
    win.focus();
  }, 800);
  win.webContents.setZoomFactor(1);
  win.webContents.on('console-message', (event) => {
    const level = typeof event.level === 'number' ? event.level : String(event.level);
    const message = event.message ?? '';
    if (level === 3 || level === 'error') errors.push(message);
    console.log('CONSOLE', String(level), message);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (captureMode) {
    await runCapture().catch(async (error) => {
      console.error('PLAN-PARALLAX FAIL', error);
      try {
        await shot('plan-parallax-fail.png');
      } catch {
        /* 失败截图忽略 */
      }
      app.exit(1);
    });
  }
}

app.whenReady().then(() => {
  registerIpc();
  setTimeout(() => {
    console.error('PLAN-PARALLAX GLOBAL TIMEOUT');
    app.exit(2);
  }, 180000);
  createWindow();
});

app.on('window-all-closed', () => app.quit());

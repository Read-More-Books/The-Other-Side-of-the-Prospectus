/**
 * 周计划桌面样机（多层视差）· 独立窗口
 * 正常启动：electron scripts/desk3d.cjs
 * 自动验收：electron scripts/desk3d.cjs --capture
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const captureMode = process.argv.includes('--capture');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let win;

function log(...args) {
  console.log(...args);
}

async function waitForReady() {
  for (let i = 0; i < 200; i += 1) {
    const ready = await win.webContents
      .executeJavaScript('Boolean(window.__desk3d && window.__desk3d.ready)', true)
      .catch(() => false);
    if (ready) return;
    await sleep(50);
  }
  throw new Error('desk3d 样机未就绪（多层视差初始化失败）');
}

async function js(code) {
  return win.webContents.executeJavaScript(code, true);
}

async function state() {
  return js('window.__desk3d.state()');
}

async function clickSelector(selector) {
  const rect = await js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  })()`);
  if (!rect) throw new Error(`找不到可点击元素：${selector}`);
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  await sleep(220);
  return rect;
}

async function press(key) {
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key });
  if (key.length === 1) win.webContents.sendInputEvent({ type: 'char', keyCode: key });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key });
  await sleep(180);
}

async function screenshot(name) {
  const image = await win.webContents.capturePage();
  const dir = path.join(projectRoot, '..', '_workspace', 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, image.toPNG());
  const size = image.getSize();
  log(`CAPTURE ${file} ${size.width}x${size.height}`);
  return { file, width: size.width, height: size.height };
}

async function measure(ms = 5000) {
  const result = await js(`window.__desk3d.measure(${ms})`);
  log('MEASURE', JSON.stringify(result));
  return result;
}

async function dragBy(dx, dy = 0) {  const x = 640;
  const y = 360;
  win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 8; i += 1) {
    win.webContents.sendInputEvent({
      type: 'mouseMove',
      x: Math.round(x + (dx * i) / 8),
      y: Math.round(y + (dy * i) / 8),
      button: 'left'
    });
    await sleep(24);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', x: x + dx, y: y + dy, button: 'left', clickCount: 1 });
  await sleep(500);
}

async function runMouseFlow() {
  await js('window.__desk3d.reset()');
  await sleep(350);

  const before = await state();
  await dragBy(-430);
  const after = await state();
  const dragOk = Math.abs(after.camera.pan - before.camera.pan) > 0.2;
  if (!dragOk) throw new Error(`鼠标拖拽未平移：${before.camera.pan} -> ${after.camera.pan}`);

  await js('window.__desk3d.reset()');
  await sleep(350);

  await clickSelector('[data-module="books"]');
  let s = await state();
  if (s.openModule !== 'books') throw new Error(`鼠标打开书堆失败：${JSON.stringify(s)}`);
  await clickSelector('.plan-row[data-plan-index="0"]');
  s = await state();
  if (!s.slots.main) throw new Error('鼠标：主计划未写入');
  await js('window.__desk3d.close()');
  await sleep(220);
  await js('window.__desk3d.view()');
  await sleep(350);

  await clickSelector('[data-module="noodles"]');
  await clickSelector('.plan-row[data-plan-index="0"]');
  s = await state();
  if (!s.slots.sub) throw new Error('鼠标：副计划未写入');
  await js('window.__desk3d.close()');
  await sleep(220);

  await js('window.__desk3d.view()');
  await sleep(320);
  await clickSelector('[data-module="calendar"]');
  await clickSelector('.plan-row[data-plan-index="0"]');
  s = await state();
  if (!s.slots.window) throw new Error('鼠标：窗口未写入');

  return { ...s, dragOk };
}

async function runKeyboardFlow() {
  await js('window.__desk3d.reset()');
  await sleep(250);
  const labelInfo = await js(`Array.from(document.querySelectorAll('[data-module]')).map((b) => ({ m: b.dataset.module, x: b.style.getPropertyValue('--x'), y: b.style.getPropertyValue('--y'), tab: b.tabIndex }))`);
  log('LABELS', JSON.stringify(labelInfo));
  await js(`document.querySelector('[data-module="books"]').focus()`);
  await press('Tab');
  let active = await js('document.activeElement?.dataset?.module ?? null');
  const tabWorks = active === 'headphones';
  if (!tabWorks) throw new Error(`Tab 未切到下一个物件，当前=${active}`);

  await js(`document.querySelector('[data-module="books"]').focus()`);
  await press('Enter');
  let s = await state();
  if (s.openModule !== 'books') throw new Error('键盘：Enter 未展开书堆');
  const rowFocused = await js('document.activeElement?.classList?.contains("plan-row") ?? false');
  if (!rowFocused) throw new Error('键盘：展开后未聚焦计划行');
  await press('1');
  s = await state();
  if (!s.slots.main) throw new Error('键盘：1 未写入主计划');

  await press('Escape');
  await press('Tab');
  active = await js('document.activeElement?.dataset?.module ?? null');
  if (active !== 'headphones') throw new Error(`键盘：Tab 未到耳机，当前=${active}`);
  await press('Enter');
  await press('2');
  s = await state();
  if (!s.slots.sub) throw new Error('键盘：2 未写入副计划');

  await press('Escape');
  await press('Tab');
  await press('Tab');
  await press('Tab');
  active = await js('document.activeElement?.dataset?.module ?? null');
  if (active !== 'calendar') throw new Error(`键盘：Tab 未到台历，当前=${active}`);
  await press('Enter');
  await press('3');
  s = await state();
  if (!s.slots.window) throw new Error('键盘：3 未写入窗口');

  await press('Escape');
  for (let i = 0; i < 5; i += 1) await press('Tab');
  active = await js('document.activeElement?.id ?? null');
  if (active !== 'completeBtn') throw new Error(`键盘：Tab 未到完成按钮，当前=${active}`);
  await press('Enter');
  s = await state();
  if (!s.completed) throw new Error('键盘：未完成排期');

  return { ...s, tabWorks };
}

async function parkMouse() {
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 640, y: 600 });
  await sleep(260);
}

async function runCapture() {
  await win.webContents.executeJavaScript('document.fonts ? document.fonts.ready : true', true);
  await waitForReady();
  await sleep(1000);

  const mouseState = await runMouseFlow();
  await sleep(2100);
  await js('window.__desk3d.close()');
  await js('window.__desk3d.view()');
  await sleep(650);
  await parkMouse();
  const shot1280 = await screenshot('desk3d-1280x720.png');
  const full = await win.webContents.capturePage();
  const close = full.crop({ x: 50, y: 336, width: 600, height: 300 }).resize({ width: 1200, height: 600 });
  const closeFile = path.join(projectRoot, '..', '_workspace', 'screenshots', 'desk3d-closeup-1280.png');
  fs.writeFileSync(closeFile, close.toPNG());
  log(`CAPTURE ${closeFile} ${close.getSize().width}x${close.getSize().height}`);
  await js('window.__desk3d.pano(90)');
  await sleep(700);
  const shotPanRight = await screenshot('desk3d-1280x720-pan-right.png');
  await js('window.__desk3d.pano(-90)');
  await sleep(700);
  const shotPanLeft = await screenshot('desk3d-1280x720-pan-left.png');
  await js('window.__desk3d.view()');
  await sleep(400);
  await js('window.__desk3d.open("books")');
  await sleep(450);
  const shotPanel = await screenshot('desk3d-1280x720-panel.png');
  await js('window.__desk3d.close()');
  await sleep(250);
  const stateBeforeComplete = await state();
  await js('window.__desk3d.view()');
  await sleep(400);
  await clickSelector('#completeBtn');
  const completedState = await state();
  const shotComplete = await screenshot('desk3d-1280x720-complete.png');

  const keyboardResult = await runKeyboardFlow();
  await js('window.__desk3d.reset()');
  await sleep(600);

  const perf1280 = await measure(5000);

  win.setContentSize(1024, 640);
  await sleep(900);
  await js('window.__desk3d.demo()');
  await js('window.__desk3d.view()');
  await sleep(450);
  await parkMouse();
  const shot1024Home = await screenshot('desk3d-1024x640-home.png');
  await js('window.__desk3d.open("books")');
  await sleep(350);
  const shot1024 = await screenshot('desk3d-1024x640.png');
  await js('window.__desk3d.close()');
  await sleep(700);
  const perf1024 = await measure(5000);

  const gpu = await app.getGPUInfo('basic').catch(() => null);
  const report = {
    generatedAt: new Date().toISOString(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    hardwareAcceleration: app.isHardwareAccelerationEnabled(),
    mouse: {
      ok: Boolean(mouseState.slots.main && mouseState.slots.sub && mouseState.slots.window),
      state: stateBeforeComplete,
      completed: completedState.completed
    },
    keyboard: {
      ok: Boolean(keyboardResult.slots.main && keyboardResult.slots.sub && keyboardResult.slots.window && keyboardResult.completed),
      state: keyboardResult
    },
    perf: {
      '1280x720': perf1280,
      '1024x640': perf1024
    },
    screenshots: { shot1280, close, shotPanRight, shotPanLeft, shotPanel, shotComplete, shot1024Home, shot1024 },
    gpu
  };

  const dir = path.join(projectRoot, '..', '_workspace', 'perf');
  fs.mkdirSync(dir, { recursive: true });
  const reportPath = path.join(dir, 'desk3d-perf.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  log(`REPORT ${reportPath}`);
  log('RESULT', JSON.stringify({
    mouseOk: report.mouse.ok,
    keyboardOk: report.keyboard.ok,
    fps1280: perf1280.avgFps,
    min1280: perf1280.minFps,
    fps1024: perf1024.avgFps,
    min1024: perf1024.minFps
  }));
  app.exit(report.mouse.ok && report.keyboard.ok ? 0 : 1);
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    show: true,
    backgroundColor: '#080b08',
    title: 'Flipside · 周计划桌面样机（多层视差）',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });
  win.webContents.setZoomFactor(1);
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) log('CONSOLE', message);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'desk.html'));

  if (captureMode) {
    win.webContents.on('render-process-gone', (_event, details) => {
      log('RENDER_GONE', JSON.stringify(details));
    });
    await runCapture();
  }
}

app.whenReady().then(() => {
  createWindow().catch((error) => {
    console.error('DESK3D FAIL', error);
    app.exit(1);
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

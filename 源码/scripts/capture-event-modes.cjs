/**
 * 事件页 A/B/C 与本周记录抽屉实测 + 截图。
 * 运行：npx electron scripts/capture-event-modes.cjs --size=1280x720 --dsf=1
 *      npx electron scripts/capture-event-modes.cjs --size=1024x640 --dsf=2
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const sizeArg = process.argv.find((arg) => arg.startsWith('--size='));
const [viewWidth, viewHeight] = (sizeArg ? sizeArg.split('=')[1] : '1280x720')
  .split('x')
  .map((value) => Number(value));
const dsfArg = process.argv.find((arg) => arg.startsWith('--dsf='));
const dsf = dsfArg ? Number(dsfArg.split('=')[1]) : 1;
const tagArg = process.argv.find((arg) => arg.startsWith('--tag='));
const tag = tagArg ? `${tagArg.split('=')[1]}-` : '';
const label = `${viewWidth}x${viewHeight}-${dsf}x`;
const { version } = require(path.join(projectRoot, 'package.json'));
const outDir = path.join(projectRoot, 'prototype', 'shots', version);
fs.mkdirSync(outDir, { recursive: true });

app.commandLine.appendSwitch('disable-gpu');
app.disableHardwareAcceleration();
const userData = fs.mkdtempSync(path.join(os.tmpdir(), `event-modes-${label}-`));
app.setPath('userData', userData);

const { SaveStore } = require('../dist-electron/main/saveStore.js');
const { createEndingCollectionStore, createSettingsStore } = require('../dist-electron/main/jsonStore.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let win;
const errors = [];
const rows = [];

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
  ipcMain.handle('app:set-zoom', (_event, factor) => factor);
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

async function waitFor(selector, timeout = 12000) {
  const maxTries = Math.ceil(timeout / 50);
  for (let i = 0; i < maxTries; i += 1) {
    if (await js(`!!document.querySelector(${JSON.stringify(selector)})`)) return true;
    await sleep(50);
  }
  throw new Error(`等待元素超时: ${selector}`);
}

async function click(selector) {
  const ok = await js(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`
  );
  if (!ok) throw new Error(`无法点击: ${selector}`);
}

async function key(key) {
  await js(
    `(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(
      key
    )}, bubbles: true, cancelable: true }))`
  );
}

async function waitImages() {
  await js(
    `Promise.all(Array.from(document.images).map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; })))`
  );
}

async function grab(name) {
  const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  const buffer = Buffer.from(shot.data, 'base64');
  const file = path.join(outDir, `${label}-${tag}${name}.png`);
  fs.writeFileSync(file, buffer);
  console.log(`CAPTURE ${path.basename(file)}`);
}

async function measure(name) {
  const report = await js(`(() => {
    const box = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        x: Math.round(r.x * 10) / 10,
        y: Math.round(r.y * 10) / 10,
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        right: Math.round(r.right * 10) / 10,
        bottom: Math.round(r.bottom * 10) / 10,
        display: cs.display,
        fontSize: cs.fontSize,
        lineHeight: cs.lineHeight,
        overflowY: cs.overflowY
      };
    };
    const de = document.documentElement;
    const screenEl = document.querySelector('.event-screen');
    return {
      viewport: [innerWidth, innerHeight, devicePixelRatio],
      scroll: { w: de.scrollWidth - de.clientWidth, h: de.scrollHeight - de.clientHeight },
      presentation: screenEl && screenEl.dataset.presentation,
      mode: screenEl && screenEl.className,
      choicesOpen: !!(screenEl && screenEl.classList.contains('choices-open')),
      drawerOpen: document.querySelector('#eaDrawer') && document.querySelector('#eaDrawer').dataset.open,
      top: box('.ea-top'),
      status: box('.ea-status'),
      textbox: box('.textbox'),
      line: box('.line-txt'),
      read: box('.ea-read'),
      readBody: box('#eaReadBody'),
      readPara: box('.ea-para .txt'),
      portrait: box('.portrait'),
      portraitImg: box('.portrait-img'),
      choices: box('.choice-area'),
      choiceBtn: box('.choice-btn'),
      drawer: box('#eaDrawer'),
      drawerTab: box('.ea-drawer-tab')
    };
  })()`);
  rows.push({ screen: name, ...report });
  console.log(
    `MEASURE ${name} mode=${report.presentation} overflow=${report.scroll.w}x${report.scroll.h} ` +
      `line=${report.line ? report.line.fontSize + '/' + report.line.lineHeight : '-'} ` +
      `read=${report.readPara ? report.readPara.fontSize + '/' + report.readPara.lineHeight + ' w' + report.readPara.w : '-'}`
  );
}

async function fillPlansAndStart() {
  const ready = () => js('!document.querySelector(\'[data-action="start-week"]\')?.disabled');
  const modules = [
    ['books', ['P01', 'P02', 'P04', 'P03']],
    ['lamp', ['P09', 'P10']],
    ['headphones', ['P06', 'P05', 'P11']],
    ['coins', ['P14', 'P13', 'P16']]
  ];
  for (const [mod, ids] of modules) {
    if (await ready()) break;
    if (!(await js(`!!document.querySelector('[data-module="${mod}"]')`))) continue;
    await click(`[data-module="${mod}"]`);
    await sleep(80);
    for (const id of ids) {
      if (await ready()) break;
      const row = `[data-plan-row][data-id="${id}"]`;
      if (!(await js(`!!document.querySelector(${JSON.stringify(row)})`))) continue;
      const pressed = await js(
        `document.querySelector(${JSON.stringify(row)})?.getAttribute('aria-pressed') === 'true'`
      );
      if (pressed) continue;
      await click(row);
      await sleep(60);
    }
  }
  if (!(await ready())) throw new Error('计划位没有补满，无法进入事件');
  await click('[data-module="notes"]');
  await sleep(200);
  const winId = await js(
    'document.querySelector(\'.panel [data-action="select-window"]\')?.getAttribute("data-id") ?? null'
  );
  if (winId) await click(`[data-action="select-window"][data-id="${winId}"]`);
  await sleep(100);
  await click('[data-action="start-week"]');
  await waitFor('.event-screen');
  await waitImages();
  await sleep(500);
}

async function seekEvent(target) {
  for (let step = 0; step < 18; step += 1) {
    await sleep(300);
    if (await js('!!document.querySelector(".event-screen")')) {
      const current = await js('document.querySelector(".event-screen")?.dataset.eventId || ""');
      console.log(`SEEK EVENT ${current}`);
      if (current === target) {
        await click('[data-action="event-mode"][data-mode="cinematic"]');
        await waitFor('.ev-mode-b');
        await sleep(1100);
        for (let i = 0; i < 10; i += 1) {
          const speaker = await js('(document.querySelector("#speaker")?.textContent || "").trim()');
          if (speaker && speaker !== '旁白') break;
          if (await js('!!document.querySelector(".choice-btn")')) break;
          await click('#textbox');
          await sleep(160);
        }
        await waitImages();
        await sleep(1100);
        await grab(`${target}-B`);
        await measure(`${target}-B`);
        await click('[data-action="event-mode"][data-mode="reading"]');
        await waitFor('.ev-mode-a');
        await sleep(260);
        await grab(`${target}-A`);
        await measure(`${target}-A`);
        return true;
      }
      for (let i = 0; i < 12; i += 1) {
        if (await js('!!document.querySelector(".choice-btn")')) break;
        await click('#textbox');
        await sleep(90);
      }
      if (await js('!!document.querySelector(".choice-btn")')) {
        await click('.choice-btn');
        await waitFor('[data-action="advance"]');
        await click('[data-action="advance"]');
        await sleep(320);
        continue;
      }
    }
    if (await js('!!document.querySelector("[data-action=\\"advance\\"]")')) {
      await click('[data-action="advance"]');
      await sleep(320);
      continue;
    }
    if (await js('!!document.querySelector(".plan-desk")')) {
      await fillPlansAndStart();
      continue;
    }
  }
  return false;
}

async function run() {
  win = new BrowserWindow({
    width: viewWidth,
    height: viewHeight,
    show: false,
    backgroundColor: '#05080e',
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
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2 && !/Too many active WebGL contexts/.test(message)) errors.push(message);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('RENDER GONE:', JSON.stringify(details));
    app.exit(3);
  });

  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'index.html'));
  await waitFor('.t-title');
  await waitImages();
  if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
    width: viewWidth,
    height: viewHeight,
    deviceScaleFactor: dsf,
    mobile: false,
    screenWidth: viewWidth,
    screenHeight: viewHeight
  });
  await sleep(600);
  await waitImages();

  await js('(() => { Date.now = () => 1760000000000; })()');
  await click('[data-action="start-new"]');
  await waitFor('.plan-desk');
  await sleep(300);
  await fillPlansAndStart();

  // 自动模式：重文本自动阅读，轻文本默认影游。
  await waitFor('.event-screen');
  const autoMode = await js('document.querySelector(".event-screen")?.dataset.presentation || "cinematic"');
  await sleep(1100);
  await grab(`auto-${autoMode}`);
  await measure(`auto-${autoMode}`);

  // B 影游：先保留旁白（无立绘），再推进到有 speaker 的一拍（有立绘）。
  await click('[data-action="event-mode"][data-mode="cinematic"]');
  await waitFor('.ev-mode-b');
  await sleep(1100);
  const narrationHidden = await js(
    'getComputedStyle(document.querySelector("#portrait")).opacity === "0"'
  );
  if (!narrationHidden) throw new Error('旁白行仍然显示了立绘');
  await grab('B-narration');
  await measure('B-narration');
  for (let i = 0; i < 8; i += 1) {
    const speaker = await js('(document.querySelector("#speaker")?.textContent || "").trim()');
    if (speaker && speaker !== '旁白') break;
    if (await js('!!document.querySelector(".choice-btn")')) break;
    await click('#textbox');
    await sleep(160);
  }
  await waitImages();
  await sleep(1100);
  await grab('B');
  await measure('B');

  // A 阅读
  await click('[data-action="event-mode"][data-mode="reading"]');
  await waitFor('.ev-mode-a');
  await sleep(260);
  await grab('A');
  await measure('A');

  // C 融合
  await click('[data-action="event-mode"][data-mode="fusion"]');
  await waitFor('.ev-mode-c');
  await sleep(1100);
  await grab('C');
  await measure('C');
  // B + 本周记录抽屉：用 Tab 打开、Esc 关闭，验证键盘路径。
  await click('[data-action="event-mode"][data-mode="cinematic"]');
  await waitFor('.ev-mode-b');
  await sleep(1100);
  await key('Tab');
  await waitFor('#eaDrawer[data-open="true"]');
  await sleep(400);
  await grab('B-drawer');
  await measure('B-drawer');
  await key('Escape');
  await sleep(200);

  // 立绘节点必须原地更新：记录节点标记，推进后仍然存在且不重新挂载。
  const hasProbe = await js(
    '!!document.querySelector("#portrait:not(.is-hidden) .portrait-frame")'
  );
  if (hasProbe) {
    await js('document.querySelector("#portrait .portrait-frame")?.setAttribute("data-probe", "1")');
    for (let i = 0; i < 2; i += 1) {
      if (await js('!!document.querySelector(".choice-btn")')) break;
      await click('#textbox');
      await sleep(140);
    }
    const kept = await js(
      'document.querySelector("#portrait .portrait-frame")?.getAttribute("data-probe") === "1"'
    );
    if (!kept) throw new Error('立绘节点在切句时被重新挂载');
    console.log('PORTRAIT NODE PERSIST PASS');
    await grab('B-next-line');
  }

  // B 选项：连续推进到选择，选项应替换字幕。
  for (let i = 0; i < 8; i += 1) {
    if (await js('!!document.querySelector(".choice-btn")')) break;
    await click('#textbox');
    await sleep(80);
  }
  await waitFor('.choice-btn');
  await sleep(220);
  await grab('B-choices');
  await measure('B-choices');

  // A 选项：切换后保留选择状态，阅读栏仍在。
  await click('[data-action="event-mode"][data-mode="reading"]');
  await waitFor('.ev-mode-a');
  await sleep(260);
  await grab('A-choices');
  await measure('A-choices');

  // 数字键选择：应进入结算。
  await key('1');
  await waitFor('[data-action="advance"]');
  console.log('KEYBOARD CHOICE PASS');

  const seekArg = process.argv.find((arg) => arg.startsWith('--seek='));
  if (seekArg) {
    const target = seekArg.split('=')[1];
    const found = await seekEvent(target);
    if (!found) throw new Error(`没有在当前路径中遇到事件 ${target}`);
  }

  if (errors.length) throw new Error(`控制台错误: ${errors.slice(0, 5).join(' | ')}`);
  const resultFile = path.join(outDir, `metrics-${label}-${tag || 'core'}.json`);
  fs.writeFileSync(resultFile, JSON.stringify(rows, null, 2), 'utf8');
  console.log(`METRICS ${resultFile}`);
  console.log(`EVENT MODES PASS ${label}`);
  app.exit(0);
}

app.whenReady().then(async () => {
  registerIpc();
  try {
    await run();
  } catch (err) {
    console.error('EVENT MODES FAIL:', err);
    app.exit(1);
  }
});

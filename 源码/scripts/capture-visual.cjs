/**
 * 1x / 2x 视觉截图：离屏渲染，不依赖真实显示器。
 * 运行：npx electron scripts/capture-visual.cjs --dsf=1
 *      npx electron scripts/capture-visual.cjs --dsf=2
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const dsfArg = process.argv.find((arg) => arg.startsWith('--dsf='));
const dsf = dsfArg ? Number(dsfArg.split('=')[1]) : 1;
const toEnding = process.argv.includes('--ending');
const outArg = process.argv.find((arg) => arg.startsWith('--out='));
const outName = outArg ? outArg.split('=')[1] : 'captures';
const sizeArg = process.argv.find((arg) => arg.startsWith('--size='));
const [viewWidth, viewHeight] = (sizeArg ? sizeArg.split('=')[1] : '1280x720')
  .split('x')
  .map((value) => Number(value));
const auditMode = process.argv.includes('--audit');
app.commandLine.appendSwitch('disable-gpu');
app.disableHardwareAcceleration();

const userData = fs.mkdtempSync(path.join(os.tmpdir(), `u4-capture-${dsf}x-`));
app.setPath('userData', userData);

const { SaveStore } = require('../dist-electron/main/saveStore.js');
const { createEndingCollectionStore, createSettingsStore } = require('../dist-electron/main/jsonStore.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const outDir = path.join(projectRoot, '..', '_workspace', 'screenshots', outName);
fs.mkdirSync(outDir, { recursive: true });

let win;
let lastImage = null;
let frames = 0;
const errors = [];

function registerIpc() {
  const saveStore = new SaveStore(path.join(userData, 'saves'));
  const settingsStore = createSettingsStore(userData);
  const collectionStore = createEndingCollectionStore(userData);

  // --seed-endings：给图鉴/结局截图准备已解锁样本（仅测试用，不写玩家目录）。
  if (process.argv.includes('--seed-endings')) {
    collectionStore.write({
      ending_delay: { id: 'ending_delay', title: '延毕', date: '2026-07-01', gpa: 2.1 },
      ending_baoyan_top: { id: 'ending_baoyan_top', title: '推免上岸', date: '2026-07-01', gpa: 3.8 },
      ending_job_big: { id: 'ending_job_big', title: '大厂 offer', date: '2026-07-01', gpa: 3.2 },
      ending_abroad: { id: 'ending_abroad', title: '出国', date: '2026-07-01', gpa: 3.5 },
      ending_relation_lover: { id: 'ending_relation_lover', title: '有人同行', date: '2026-07-01', gpa: 3.1 },
      ending_relation_alone: { id: 'ending_relation_alone', title: '一个人', date: '2026-07-01', gpa: 2.8 },
      ending_org_leader: { id: 'ending_org_leader', title: '社团负责人', date: '2026-07-01', gpa: 3.0 },
      ending_home: { id: 'ending_home', title: '回家乡', date: '2026-07-01', gpa: 2.6 }
    });
  }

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
  // 注意：脚本会把 Date.now 固定成常量以保证同一局，因此这里不能用 Date.now 计时。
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

async function waitImages() {
  await js(`Promise.all(Array.from(document.images).map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; })))`);
}

async function grab(name) {
  const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  const buffer = Buffer.from(shot.data, 'base64');
  const file = path.join(outDir, `${dsf}x-${name}.png`);
  fs.writeFileSync(file, buffer);
  const size = { width: 0, height: 0 };
  // 从 PNG IHDR 读取宽高，避免依赖图像库
  size.width = buffer.readUInt32BE(16);
  size.height = buffer.readUInt32BE(20);
  console.log(`CAPTURE ${path.basename(file)} ${size.width}x${size.height}`);
  if (auditMode) await audit(name);
  return size;
}

// v4 一致性审计：在每一张截图的状态下，收集可见文字元素的
// transform / 斜体 / 字号 / 字体回退 / 视口溢出问题。
const MISSING_GLYPHS = '且仓判左布循捷栈残波涣激磁稍聚藏议钮链隐颜驻';
async function audit(name) {
  const report = await js(`(() => {
    const missing = ${JSON.stringify(MISSING_GLYPHS)};
    const issues = [];
    const seen = new Set();
    const sig = (el) => {
      let s = el.tagName.toLowerCase();
      if (el.id) s += '#' + el.id;
      if (el.classList.length) s += '.' + Array.from(el.classList).slice(0, 3).join('.');
      return s;
    };
    const hasDirectText = (el) => {
      for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true;
      return false;
    };
    const isVisible = (el, cs, r) => {
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (Number(cs.opacity) === 0) return false;
      if (r.width < 2 || r.height < 2) return false;
      return true;
    };
    const push = (el, type, detail, text) => {
      const key = type + '|' + sig(el) + '|' + text.slice(0, 20);
      if (seen.has(key)) return;
      seen.add(key);
      issues.push({ type, sel: sig(el), text: text.slice(0, 48), detail });
    };
    const vw = innerWidth, vh = innerHeight;
    for (const el of document.querySelectorAll('body *')) {
      if (['SCRIPT', 'STYLE', 'IMG', 'SVG', 'PATH', 'CANVAS'].includes(el.tagName)) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (!isVisible(el, cs, r)) continue;
      const text = (el.textContent || '').trim();
      if (!text) continue;
      const direct = hasDirectText(el);
      const size = parseFloat(cs.fontSize);
      // 祖先/自身的旋转或斜切：只报直接承载文字的元素，避免重复。
      if (direct) {
        let node = el, tf = '';
        for (let i = 0; i < 8 && node; i += 1) {
          const t = getComputedStyle(node).transform;
          if (t && t !== 'none') {
            const m = new DOMMatrixReadOnly(t);
            if (Math.abs(m.b) > 0.01 || Math.abs(m.c) > 0.01) { tf = t + ' @ ' + sig(node); break; }
          }
          node = node.parentElement;
        }
        if (tf) push(el, 'skew', tf, text);
        if (cs.fontStyle !== 'normal') push(el, 'italic', cs.fontStyle, text);
        if (size < 11) push(el, 'tiny', String(size), text);
        if (Math.abs(size - Math.round(size)) > 0.01) push(el, 'fractional', String(size), text);
        if (/[\\u3400-\\u9fff]/.test(text)) {
          const hit = Array.from(text).filter((ch) => missing.includes(ch)).join('');
          if (hit) push(el, 'missing-glyph', hit, text);
        }
      }
      if (r.right > vw + 1 || r.left < -1) {
        // 只报页面级/弹层级容器，滚动内容不算错误
        let p = el.parentElement, inScroller = false;
        while (p && p !== document.body) {
          const ps = getComputedStyle(p);
          if (/(auto|scroll)/.test(ps.overflowX + ps.overflowY)) { inScroller = true; break; }
          p = p.parentElement;
        }
        if (!inScroller) push(el, 'overflow-x', Math.round(r.left) + '..' + Math.round(r.right) + ' / ' + vw, text);
      }
      if (r.bottom > vh + 1 && !el.closest('.plan-desk .plan-list, .rel-grid, .backlog-list, .ledger-list, .gal-grid, .save-list, .ending-screen, .report-screen')) {
        let p = el.parentElement, inScroller = false;
        while (p && p !== document.body) {
          const ps = getComputedStyle(p);
          if (/(auto|scroll)/.test(ps.overflowX + ps.overflowY)) { inScroller = true; break; }
          p = p.parentElement;
        }
        if (!inScroller) push(el, 'overflow-y', Math.round(r.top) + '..' + Math.round(r.bottom) + ' / ' + vh, text);
      }
    }
    return { viewport: [vw, vh], count: issues.length, issues };
  })()`);
  auditRows.push({ screen: name, ...report });
}

const auditRows = [];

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
  win.webContents.on('paint', (_event, _dirty, image) => {
    lastImage = image;
    frames += 1;
  });
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) errors.push(message);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('CAPTURE RENDER GONE:', JSON.stringify(details));
    app.exit(3);
  });
  win.webContents.on('unresponsive', () => {
    console.error('CAPTURE RENDERER UNRESPONSIVE');
  });

  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'index.html'));
  await waitFor('.t-title');
  await waitImages();

  // 页面加载后再开启设备像素模拟：离屏 OSR 默认 1x，用 CDP 强制 2x。
  if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
    width: viewWidth,
    height: viewHeight,
    deviceScaleFactor: dsf,
    mobile: false,
    screenWidth: viewWidth,
    screenHeight: viewHeight
  });
  await sleep(700);
  await waitImages();
  const dpr = await js('document.documentElement.dataset.dpr');
  console.log(`DPR=${dpr} (requested ${dsf * 100})`);
  await sleep(1000);
  await grab('title');

  // 固定种子，保证 1x / 2x 两次截图是同一局、同一事件。
  await js('(() => { Date.now = () => 1760000000000; })()');
  await click('[data-action="start-new"]');
  await waitFor('.plan-desk');
  await waitImages();
  await sleep(700);
  await grab('plan');

  // 关键浮层：设置 / 存档 / 图鉴 / 账本 / 关系（周计划阶段顶栏可用）
  const overlays = [
    ['settings', 'open-settings'],
    ['saves', 'open-saves'],
    ['gallery', 'open-gallery'],
    ['ledger', 'open-ledger'],
    ['relations', 'open-relations'],
    ['items-shop', 'open-items'],
    ['checklist', 'open-checklist']
  ];
  for (const [name, action] of overlays) {
    await click(`[data-action="${action}"]`);
    await waitFor('.modal');
    await sleep(220);
    await grab(name);
    await click('[data-action="close-overlay"]');
    await sleep(160);
  }

  // 校园地图：13 个建筑与地点行动
  await click('[data-action="open-campus"]');
  await waitFor('.bld-card');
  await sleep(260);
  await grab('campus-map');
  await click('[data-action="close-overlay"]');
  await sleep(160);

  // 校历：本学期年度节点。
  await click('[data-module="notes"]');
  await sleep(280);
  await grab('calendar');
  await click('[data-pd-close="1"]');
  await sleep(160);

  // 确认弹层（删除存档）单独抓一张，随后取消。
  await click('[data-action="open-saves"]');
  await waitFor('.modal');
  if (await js('!!document.querySelector("[data-action=\\"delete-save\\"]")')) {
    await click('[data-action="delete-save"]');
    await waitFor('[data-action="confirm-no"]');
    await sleep(200);
    await grab('confirm');
    await click('[data-action="confirm-no"]');
    await sleep(150);
  }
  if (await js('!!document.querySelector("[data-action=\\"close-overlay\\"]")')) {
    await click('[data-action="close-overlay"]');
    await sleep(120);
  }

  let portraitShot = false;
  let reportShot = false;
  let resultShot = false;
  let finalShot = false;
  let endingShot = false;
  let checkpointShot = false;
  let checkpointResultShot = false;
  let transitionShot = false;
  let backlogShot = false;
  let courseSelectShot = false;

  for (let guard = 0; guard < 320 && !endingShot; guard += 1) {
    if (await js('!!document.querySelector(".ed-title")')) {
      await js('document.querySelector(".ending-screen")?.scrollTo(0, 0)');
      await sleep(900);
      await grab('ending');
      if (await js('!!document.querySelector("[data-action=\\"new-game\\"]")')) {
        await click('[data-action="new-game"]');
        await waitFor('[data-action="confirm-no"]');
        await sleep(200);
        await grab('confirm');
        await click('[data-action="confirm-no"]');
        await sleep(120);
      }
      endingShot = true;
      break;
    }
    if (await js('!!document.querySelector("[data-action=\\"after-final\\"]")')) {
      const isGraduation = await js(
        'document.querySelector("[data-action=\\"after-final\\"]")?.textContent.includes("毕业") ?? false'
      );
      if (isGraduation && !finalShot) {
        await sleep(500);
        await grab('final');
        finalShot = true;
      }
      await click('[data-action="after-final"]');
      await sleep(400);
      continue;
    }
    if (await js('!!document.querySelector("[data-action=\\"checkpoint-take\\"]")')) {
      if (!checkpointShot) {
        await sleep(320);
        await grab('checkpoint');
        checkpointShot = true;
      }
      await click('[data-action="checkpoint-take"]');
      await waitFor('[data-action="checkpoint-continue"]');
      if (!checkpointResultShot) {
        await sleep(320);
        await grab('checkpoint-result');
        checkpointResultShot = true;
      }
      await click('[data-action="checkpoint-continue"]');
      await sleep(120);
      continue;
    }
    if (await js('!!document.querySelector("[data-action=\\"checkpoint-continue\\"]")')) {
      await click('[data-action="checkpoint-continue"]');
      await sleep(120);
      continue;
    }
    if (await js('!!document.querySelector("[data-action=\\"choose-holiday\\"]")')) {
      if (!transitionShot) {
        await sleep(320);
        await grab('transition');
        transitionShot = true;
      }
      await click('[data-action="choose-holiday"]');
      await sleep(160);
      continue;
    }
    if (await js('!!document.querySelector("[data-action=\\"after-mid\\"]")')) {
      if (!reportShot) {
        await sleep(500);
        await grab('report');
        reportShot = true;
      }
      if (!toEnding) break;
      await click('[data-action="after-mid"]');
      await sleep(400);
      continue;
    }
    if (await js('!!document.querySelector("[data-action=\\"select-course\\"]")')) {
      if (!courseSelectShot) {
        await sleep(500);
        await grab('course-select');
        courseSelectShot = true;
      }
      await click('[data-action="select-course"]');
      await sleep(220);
      continue;
    }
    if (await js('!!document.querySelector(".plan-desk")')) {
      // 计划位可能被剧情封锁：按可用性补满，直到推进按钮解锁。
      const ready = () => js('!document.querySelector(\'[data-action="start-week"]\')?.disabled');
      const modules = [
        ['books', ['P01', 'P02', 'P04', 'P03', 'P15', 'P12', 'P19']],
        ['lamp', ['P09', 'P10']],
        ['headphones', ['P06', 'P05', 'P11', 'P07']],
        ['coins', ['P14', 'P13', 'P16', 'P17', 'P18', 'P08']],
        ['headphones', ['P13', 'P16']]
      ];
      for (const [mod, ids] of modules) {
        if (await ready()) break;
        if (!(await js(`!!document.querySelector('[data-module="${mod}"]')`))) continue;
        await click(`[data-module="${mod}"]`);
        await sleep(80);
        for (const id of ids) {
          if (await ready()) break;
          const row = `[data-action="toggle-plan"][data-id="${id}"]`;
          if (!(await js(`!!document.querySelector('[data-action="toggle-plan"][data-id="${id}"]')`))) continue;
          const blocked = await js(
            `(() => { const el = document.querySelector('[data-action="toggle-plan"][data-id="${id}"]'); return !el || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-pressed') === 'true'; })()`
          );
          if (blocked) continue;
          await click(row);
          await sleep(60);
        }
      }
      await click('[data-module="notes"]');
      const winId = await js(
        'document.querySelector(".panel [data-action=\\"select-window\\"]")?.getAttribute("data-id") ?? null'
      );
      if (winId) await click(`[data-action="select-window"][data-id="${winId}"]`);
      await click('[data-action="start-week"]');
      await waitFor('.event-screen');
      continue;
    }
    if (await js('!!document.querySelector(".event-screen")')) {
      if (!backlogShot && (await js('!!document.querySelector("[data-action=\\"backlog\\"]")'))) {
        await click('[data-action="backlog"]');
        await waitFor('.backlog-list');
        await sleep(220);
        await grab('backlog');
        await click('[data-action="close-overlay"]');
        await sleep(150);
        backlogShot = true;
      }
      for (let step = 0; step < 70; step += 1) {
        if (!portraitShot && (await js('!!document.querySelector("#portrait .portrait-img")'))) {
          await sleep(1000);
          await grab('event');
          portraitShot = true;
        }
        if (await js('!!document.querySelector(".choice-btn")')) break;
        await click('#textbox');
        await sleep(70);
      }
      if (await js('!!document.querySelector(".choice-btn")')) {
        await click('.choice-btn');
        await waitFor('[data-action="advance"]');
        await sleep(260);
        if (!resultShot) {
          await grab('result');
          resultShot = true;
        }
        await click('[data-action="advance"]');
        await sleep(140);
      }
      continue;
    }
    if (await js('!!document.querySelector("[data-action=\\"advance\\"]")')) {
      await click('[data-action="advance"]');
      await sleep(120);
      continue;
    }
    await sleep(80);
  }

  if (!portraitShot) throw new Error('没有截到带立绘的事件');
  if (!reportShot) throw new Error('没有截到期中成绩单');
  if (toEnding && !endingShot) throw new Error('没有截到结局页');

  if (errors.length) throw new Error(`控制台错误: ${errors.slice(0, 5).join(' | ')}`);
  if (auditMode) {
    const auditFile = path.join(projectRoot, '..', '_workspace', 'logs', `audit-${outName}.json`);
    fs.mkdirSync(path.dirname(auditFile), { recursive: true });
    fs.writeFileSync(auditFile, JSON.stringify(auditRows, null, 2), 'utf8');
    console.log(`AUDIT ${auditFile}`);
  }
  console.log(`CAPTURE PASS ${dsf}x`);
  app.exit(0);
}

app.whenReady().then(async () => {
  registerIpc();
  try {
    await run();
  } catch (err) {
    console.error('CAPTURE FAIL:', err);
    app.exit(1);
  }
});

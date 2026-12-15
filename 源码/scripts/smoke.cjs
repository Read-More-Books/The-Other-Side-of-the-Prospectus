/**
 * 桌面端冒烟测试：用真实 preload + IPC 启动渲染层，自动走完一学期。
 * 运行：npx electron scripts/smoke.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'u4-smoke-'));
app.setPath('userData', userData);
app.disableHardwareAcceleration();

const { SaveStore } = require('../dist-electron/main/saveStore.js');
const { createEndingCollectionStore, createSettingsStore } = require('../dist-electron/main/jsonStore.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
  ipcMain.handle('update:check', () => ({
    status: 'error',
    currentVersion: pkg.version,
    checkedAt: Date.now(),
    detail: 'smoke 不联网'
  }));
  ipcMain.handle('update:state', () => ({ lastCheckAt: 0, lastResult: null }));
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

async function exists(selector) {
  return js(`!!document.querySelector(${JSON.stringify(selector)})`);
}

async function waitFor(selector, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await exists(selector)) return true;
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

async function textOf(selector) {
  return js(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
}

async function shot(name) {
  try {
    const image = await win.webContents.capturePage();
    const dir = path.join(projectRoot, 'release', 'smoke');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), image.toPNG());
  } catch (err) {
    console.log(`截图不可用（无显示表面）: ${name}`);
  }
}

async function autoPlay(prefix = '', collectNodes = false) {
  const seenNodes = new Set();
  let rounds = 0;
  while (rounds < 1500) {
    rounds += 1;
    if (await exists('.ed-title')) break;

    if (collectNodes && (await exists('.tb-week'))) {
      const text = await textOf('.tb-week');
      const match = text.match(/第\s*(\d+)\s*个拐点/);
      if (match) seenNodes.add(Number(match[1]));
    }

    // 学期初选课：选第一个方向，继续推进。
    if (await exists('[data-action="select-course"]')) {
      if (rounds < 60) await shot(`${prefix}02d-course-select.png`);
      await click('[data-action="select-course"]');
      await sleep(120);
      continue;
    }

    if (await exists('.plan-desk')) {
      // 计划位可能因剧情封锁而少于两个：按可用性从各物件里补满，直到推进按钮解锁。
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
        if (!(await exists(`[data-module="${mod}"]`))) continue;
        await click(`[data-module="${mod}"]`);
        await sleep(80);
        for (const id of ids) {
          if (await ready()) break;
          const row = `[data-action="toggle-plan"][data-id="${id}"]`;
          if (!(await exists(row))) continue;
          const blocked = await js(
            `(() => { const el = document.querySelector(${JSON.stringify(row)}); return !el || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-pressed') === 'true'; })()`
          );
          if (blocked) continue;
          await click(row);
          await sleep(60);
        }
      }
      await click('[data-module="notes"]');
      const winButton = await js(
        'document.querySelector(".panel [data-action=\\"select-window\\"]")?.getAttribute("data-id") ?? null'
      );
      if (winButton) {
        await click(`[data-action="select-window"][data-id="${winButton}"]`);
      }
      await click('[data-action="start-week"]');
      await waitFor('.event-screen');
      continue;
    }

    if (await exists('[data-action="checkpoint-take"]')) {
      await click('[data-action="checkpoint-take"]');
      await waitFor('[data-action="checkpoint-continue"]');
      await click('[data-action="checkpoint-continue"]');
      await sleep(60);
      continue;
    }

    if (await exists('.event-screen')) {
      let guard = 0;
      while (!(await exists('.choice-btn')) && guard < 40) {
        guard += 1;
        if (await exists('#textbox')) await click('#textbox');
        await sleep(20);
      }
      if (await exists('.choice-btn')) {
        await click('.choice-btn');
        await waitFor('[data-action="advance"]');
        await click('[data-action="advance"]');
      } else {
        throw new Error('事件没有出现选项');
      }
      await sleep(60);
      continue;
    }

    if (await exists('[data-action="choose-holiday"]')) {
      await click('[data-action="choose-holiday"]');
      await sleep(100);
      continue;
    }
    if (await exists('[data-action="after-mid"]')) {
      await click('[data-action="after-mid"]');
      await sleep(100);
      continue;
    }
    if (await exists('[data-action="after-final"]')) {
      await click('[data-action="after-final"]');
      await sleep(150);
      continue;
    }
    if (await exists('[data-action="advance"]')) {
      await click('[data-action="advance"]');
      await sleep(60);
      continue;
    }
    await sleep(100);
  }

  await waitFor('.ed-title');
  const endingTitle = (await textOf('.ed-title')).trim();
  const endingMeta = (await textOf('.ed-sub')).trim();
  console.log(`${prefix}结局页:`, endingTitle, '|', endingMeta);
  await shot(`${prefix}04-ending.png`);
  return [...seenNodes].sort((a, b) => a - b);
}

async function run() {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    show: true,
    backgroundColor: '#24221d',
    webPreferences: {
      preload: path.join(projectRoot, 'dist-electron', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) errors.push(message);
  });
  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'index.html'));
  await waitFor('.t-title');

  const title = await textOf('.t-title');
  console.log('标题页:', title.trim());
  await sleep(400);
  await shot('01-title.png');

  await click('[data-action="start-new"]');
  await waitFor('.plan-desk');
  const objects = await js('document.querySelectorAll(".plan-desk [data-module]").length');
  console.log('周计划物件数量:', objects);
  if (objects !== 6) throw new Error(`周计划物件数量异常: ${objects}`);
  // 2.5D 运行时断言：三层图与控制器的真实状态直接打印，缺一层就失败。
  let parallax = null;
  const parallaxStart = Date.now();
  while (Date.now() - parallaxStart < 8000) {
    parallax = await js(`(() => {
      const stage = document.querySelector('.plan-desk [data-parallax-stage]');
      const layers = stage ? Array.from(stage.querySelectorAll('.p-layer')) : [];
      return {
        stage: Boolean(stage),
        layers: layers.length,
        loaded: layers.every((img) => img.complete && img.naturalWidth > 0),
        ready: Boolean(window.__planDeskParallax && window.__planDeskParallax.ready()),
        state: window.__planDeskParallax ? window.__planDeskParallax.state() : null
      };
    })()`);
    if (parallax.stage && parallax.layers === 3 && parallax.loaded && parallax.ready) break;
    await sleep(100);
  }
  console.log('周计划2.5D状态:', JSON.stringify(parallax));
  if (!parallax.stage || parallax.layers !== 3 || !parallax.loaded || !parallax.ready) {
    throw new Error(`周计划分层视差未就位: ${JSON.stringify(parallax)}`);
  }
  await shot('02-plan.png');

  // 先选两张计划，验证建筑地点层能真的把计划安排到具体建筑。
  await click('[data-module="books"]');
  await waitFor('[data-plan-row][data-id="P01"]');
  await click('[data-plan-row][data-id="P01"]');
  await click('[data-module="lamp"]');
  await waitFor('[data-plan-row][data-id="P09"]');
  await click('[data-plan-row][data-id="P09"]');
  if (await exists('[data-pd-close]')) await click('[data-pd-close]');

  // 道具 / 商店 / 校园浮层
  await click('[data-action="open-items"]');
  await waitFor('.items-modal');
  const shopCards = await js('document.querySelectorAll(".items-modal .item-card").length');
  if (shopCards < 10) throw new Error(`商店道具数量异常: ${shopCards}`);
  await shot('02b-items.png');
  await click('[data-action="item-tab"][data-value="campus"]');
  await waitFor('.campus-card');
  const buildings = await js('document.querySelectorAll(".items-modal .bld-card").length');
  const buildingActions = await js('document.querySelectorAll(".items-modal .bld-action").length');
  console.log('建筑数量:', buildings, '地点行动数量:', buildingActions);
  if (buildings !== 13) throw new Error(`建筑数量异常: ${buildings}`);
  if (buildingActions < 40) throw new Error(`地点行动数量异常: ${buildingActions}`);
  const selectedNames = await js(
    '[...document.querySelectorAll(".plan-desk .slot .sname")].map((el) => el.textContent).join(" / ")'
  );
  const assignTitle = await js(
    'document.querySelector(\'[data-action="assign-location"][data-building="library"][data-loc-action="study-library"][data-slot="0"]\')?.title ?? "缺失"'
  );
  console.log('当前计划:', selectedNames, '| 图书馆按钮:', assignTitle);
  await click('[data-action="assign-location"][data-building="library"][data-loc-action="study-library"][data-slot="0"]');
  await sleep(180);
  const assigned = await js(
    'document.querySelector(\'[data-action="clear-location"][data-slot="0"]\')?.textContent ?? ""'
  );
  if (!assigned.includes('已安排')) throw new Error(`地点按钮没有切换为已安排: ${assigned}`);
  await shot('02c-campus.png');
  await click('[data-action="close-overlay"]');
  await sleep(180);
  const venue = await js('document.querySelector(".plan-desk .svenue")?.textContent ?? ""');
  console.log('本周地点:', venue.trim());
  if (!venue.includes('图书馆')) throw new Error(`地点没有写入周计划: ${venue}`);

  // 清掉临时计划，避免影响后续自动推进（移除计划会同时清空地点）。
  const planSlotSelector = '.plan-desk .slot[data-slot="main"]:not(.empty), .plan-desk .slot[data-slot="sub"]:not(.empty)';
  let cleanupGuard = 0;
  while ((await exists(planSlotSelector)) && cleanupGuard < 4) {
    cleanupGuard += 1;
    await click(planSlotSelector);
    await sleep(80);
  }
  const remainingSlots = await js(
    'document.querySelectorAll(\'.plan-desk .slot[data-slot="main"]:not(.empty), .plan-desk .slot[data-slot="sub"]:not(.empty)\').length'
  );
  if (remainingSlots !== 0) throw new Error(`临时计划没有清空: ${remainingSlots}`);

  // 存档到 1 号位，验证 preload + IPC + 原子写
  await click('[data-action="open-saves"]');
  await waitFor('[data-action="save-slot"][data-slot="1"]');
  await click('[data-action="save-slot"][data-slot="1"]');
  await waitFor('.feedback');
  for (let i = 0; i < 40; i++) {
    if ((await textOf('.feedback')).includes('已保存')) break;
    await sleep(100);
  }
  const feedback = await textOf('.feedback');
  console.log('存档反馈:', feedback.trim());
  if (!feedback.includes('已保存')) throw new Error(`存档失败: ${feedback}`);
  const savedFile = path.join(userData, 'saves', 'slot-1.json');
  if (!fs.existsSync(savedFile)) throw new Error('存档文件未落盘');
  const savedEnvelope = JSON.parse(fs.readFileSync(savedFile, 'utf8'));
  if (savedEnvelope.saveVersion !== 9) throw new Error('存档版本号不对');
  await shot('03-saves.png');
  await click('[data-action="close-overlay"]');

  // 返回主界面：按钮与 Esc 都进入三选项确认；取消不丢状态；保存后「继续」回到原位置。
  await click('#wb-home');
  await waitFor('.return-confirm-modal');
  await sleep(400);
  await shot('06-return-confirm.png');
  await click('[data-action="return-cancel"]');
  if (!(await exists('.plan-desk'))) throw new Error('取消返回后计划界面丢失');
  const weekBefore = await js('document.querySelector(".pd-week")?.textContent ?? ""');
  await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await waitFor('.return-confirm-modal');
  await click('[data-action="return-save"]');
  await waitFor('.t-title');
  await click('[data-action="continue"]');
  await waitFor('.plan-desk');
  const weekAfter = await js('document.querySelector(".pd-week")?.textContent ?? ""');
  if (!weekBefore || weekBefore !== weekAfter) {
    throw new Error(`返回后继续位置不一致: ${weekBefore} != ${weekAfter}`);
  }
  console.log('返回主界面与继续:', weekAfter.trim());

  // 设置页的更新面板：手动检查失败时只显示行内状态，不打断游戏。
  await click('[data-action="open-settings"]');
  await waitFor('[data-action="check-updates"]');
  await click('[data-action="check-updates"]');
  await sleep(200);
  const updatePanel = await textOf('.update-section');
  if (!updatePanel.includes('检查失败')) throw new Error(`更新检查状态异常: ${updatePanel.slice(0, 120)}`);
  await shot('05-settings-update.png');
  await click('[data-action="close-overlay"]');

  // 自动推进四年
  await autoPlay('', false);

  const autoFile = path.join(userData, 'saves', 'auto.json');
  if (!fs.existsSync(autoFile)) throw new Error('自动存档没有落盘');
  const autoEnvelope = JSON.parse(fs.readFileSync(autoFile, 'utf8'));
  console.log('自动存档:', autoEnvelope.state.semesterIndex, autoEnvelope.state.week, autoEnvelope.state.phase);
  if (autoEnvelope.state.semesterIndex !== 7) throw new Error('没有跑到大四下');

  if (errors.length) {
    throw new Error(`控制台出现错误: ${errors.slice(0, 5).join(' | ')}`);
  }

  console.log('SMOKE PASS');
  console.log('USERDATA=' + userData);
}

async function runNodesMode() {
  await win.loadFile(path.join(projectRoot, 'dist', 'renderer', 'index.html'), { query: { timeMode: 'nodes' } });
  await waitFor('.t-title');
  await click('[data-action="start-new"]');
  if (await exists('[data-action="confirm-yes"]')) {
    await click('[data-action="confirm-yes"]');
  }
  await waitFor('.plan-desk');
  const progress = (await textOf('.tb-week')).trim();
  console.log('节点模式进度:', progress);
  if (!progress.includes('第 1 个拐点')) throw new Error(`节点模式未显示拐点进度: ${progress}`);
  await shot('nodes-01-plan.png');

  const seen = await autoPlay('nodes-', true);
  console.log('节点模式走过的拐点:', seen.join(','));
  const expected = [1, 2, 3, 4, 5, 6];
  if (JSON.stringify(seen) !== JSON.stringify(expected)) {
    throw new Error(`节点模式没有走完 S1 六个拐点: ${seen.join(',')}`);
  }

  const autoFile = path.join(userData, 'saves', 'auto.json');
  if (!fs.existsSync(autoFile)) throw new Error('节点模式自动存档没有落盘');
  const autoEnvelope = JSON.parse(fs.readFileSync(autoFile, 'utf8'));
  if (autoEnvelope.state.semesterIndex !== 7) throw new Error('节点模式没有跑到大四下');
  if (autoEnvelope.state.nodeMode !== true) throw new Error('节点模式存档没有单独标记 nodeMode');
  if (errors.length) {
    throw new Error(`节点模式控制台出现错误: ${errors.slice(0, 5).join(' | ')}`);
  }
  console.log('SMOKE NODES PASS');
  app.exit(0);
}

app.whenReady().then(async () => {
  registerIpc();
  try {
    await run();
    await runNodesMode();
  } catch (err) {
    console.error('SMOKE FAIL:', err);
    try {
      await shot('99-failure.png');
    } catch {
      // ignore
    }
    app.exit(1);
  }
});

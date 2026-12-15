/* 原型截图：离屏 Electron，不依赖真实显示器。
   运行：node_modules\.bin\electron prototype\capture.cjs
   输出：prototype/shots/*.png + bench-results.json */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer } = require('./serve.cjs');

const PORT = 4177;
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(__dirname, 'shots');
fs.mkdirSync(outDir, { recursive: true });

app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('enable-precise-memory-info');
app.commandLine.appendSwitch('js-flags', '--expose-gc');
app.disableHardwareAcceleration();
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'story-proto-')));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
let server;
const errors = [];

async function js(code) {
  return win.webContents.executeJavaScript(code, true);
}

async function waitReady(timeout = 15000) {
  const steps = Math.ceil(timeout / 50);
  for (let i = 0; i < steps; i += 1) {
    const ok = await js(`(() => {
      if (!window.__READY__) return false;
      if (document.fonts && document.fonts.status !== 'loaded') return false;
      if (document.body.dataset.render === 'canvas' && window.__CANVAS_READY__ === false) return false;
      const imgs = Array.from(document.images);
      if (imgs.some((img) => !img.complete)) return false;
      return true;
    })()`).catch(() => false);
    if (ok) return true;
    await sleep(50);
  }
  throw new Error('waitReady timeout');
}

async function capture(name, query, width, height, dsf = 1) {
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dsf,
    mobile: false,
    screenWidth: width,
    screenHeight: height
  });
  await win.loadURL(`http://127.0.0.1:${PORT}/prototype/index.html?${query}`);
  await waitReady();
  await sleep(450);
  const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  const buf = Buffer.from(shot.data, 'base64');
  const file = path.join(outDir, `${name}.png`);
  fs.writeFileSync(file, buf);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  console.log(`SHOT ${name} ${w}x${h} ${Math.round(buf.length / 1024)}KB`);
}

async function runBench() {
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
    screenWidth: 1280,
    screenHeight: 720
  });
  await win.loadURL(`http://127.0.0.1:${PORT}/prototype/bench.html?auto=1`);
  for (let i = 0; i < 600; i += 1) {
    if (await js('!!window.__BENCH_DONE__').catch(() => false)) break;
    await sleep(100);
  }
  const results = await js('window.__BENCH_RESULTS__');
  fs.writeFileSync(path.join(__dirname, 'bench-results.json'), JSON.stringify(results, null, 2));
  console.log('BENCH', JSON.stringify(results.summary || results, null, 2));
  const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  fs.writeFileSync(path.join(outDir, 'bench-page.png'), Buffer.from(shot.data, 'base64'));
  console.log('SHOT bench-page.png');

  // 完整结果页（加高视口，避免表格被裁）
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
    screenWidth: 1280,
    screenHeight: 1100
  });
  await sleep(300);
  const full = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  fs.writeFileSync(path.join(outDir, 'bench-full.png'), Buffer.from(full.data, 'base64'));
  console.log('SHOT bench-full.png');

  // 清晰度对照：DPR 1 与 DPR 2 各一张
  for (const dsf of [1, 2]) {
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 1024,
      height: 640,
      deviceScaleFactor: dsf,
      mobile: false,
      screenWidth: 1024,
      screenHeight: 640
    });
    await win.loadURL(`http://127.0.0.1:${PORT}/prototype/bench.html?clarity=1`);
    await sleep(500);
    await js("document.getElementById('clarity').scrollIntoView({block:'center'})");
    await sleep(250);
    const clarity = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false
    });
    const file = path.join(outDir, `clarity-1024x640-dsf${dsf}.png`);
    fs.writeFileSync(file, Buffer.from(clarity.data, 'base64'));
    console.log('SHOT clarity-1024x640-dsf' + dsf + '.png');
  }
}

async function run() {
  server = await startServer(PORT);
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    show: false,
    backgroundColor: '#050604',
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });
  win.webContents.setFrameRate(60);
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) errors.push(message);
    console.log('CONSOLE', level, message);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('RENDER GONE', details);
    app.exit(3);
  });
  await win.loadURL('about:blank');
  win.webContents.debugger.attach('1.3');

  const base = 'ui=0&motion=0&typed=1&event=E01';
  if (!process.argv.includes('--bench-only')) {
    await capture('A-1280x720', `${base}&view=A&line=2`, 1280, 720);
    await capture('A-1024x640', `${base}&view=A&line=2`, 1024, 640);
    await capture('A-choices-1280x720', `${base}&view=A&choices=1`, 1280, 720);
    await capture('A-choices-1024x640', `${base}&view=A&choices=1`, 1024, 640);

    await capture('B-1280x720', `${base}&view=B&line=2`, 1280, 720);
    await capture('B-1024x640', `${base}&view=B&line=2`, 1024, 640);
    await capture('B-choices-1280x720', `${base}&view=B&choices=1`, 1280, 720);
    await capture('B-choices-1024x640', `${base}&view=B&choices=1`, 1024, 640);

    await capture('C-1280x720', `${base}&view=C&line=2`, 1280, 720);
    await capture('C-1024x640', `${base}&view=C&line=2`, 1024, 640);
    await capture('C-choices-1280x720', `${base}&view=C&choices=1`, 1280, 720);
    await capture('C-choices-1024x640', `${base}&view=C&choices=1`, 1024, 640);
    await capture('C-canvas-1280x720', `${base}&view=C&render=canvas&line=2`, 1280, 720);
    await capture('C-canvas-1024x640', `${base}&view=C&render=canvas&line=2`, 1024, 640);
    await capture('C-result-1280x720', `${base}&view=C&result=1`, 1280, 720);
    await capture('C-chapter-1280x720', `${base}&view=C&line=2&card=1`, 1280, 720);
  }

  if (!process.argv.includes('--no-bench')) await runBench();

  if (errors.length) {
    console.log('CONSOLE_ERRORS', errors.length);
    fs.writeFileSync(path.join(outDir, 'console-errors.json'), JSON.stringify(errors, null, 2));
  }
  console.log('DONE', outDir);
  win.destroy();
  server.close();
  app.quit();
}

app.whenReady().then(run).catch((err) => {
  console.error('FAILED', err);
  app.exit(2);
});

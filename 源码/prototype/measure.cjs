/* 原型版式实测：输出每个版本在 1280×720 / 1024×640 下的盒子、字号、行数、溢出。 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer } = require('./serve.cjs');

const PORT = 4178;
app.commandLine.appendSwitch('disable-gpu');
app.disableHardwareAcceleration();
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'story-measure-')));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;

async function waitReady(timeout = 15000) {
  for (let i = 0; i < Math.ceil(timeout / 50); i += 1) {
    const ok = await win.webContents.executeJavaScript(`(() => {
      if (!window.__READY__) return false;
      if (document.body.dataset.render === 'canvas' && window.__CANVAS_READY__ === false) return false;
      return true;
    })()`).catch(() => false);
    if (ok) return;
    await sleep(50);
  }
  throw new Error('ready timeout');
}

async function inspect(query, width, height) {
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
    screenWidth: width,
    screenHeight: height
  });
  await win.loadURL(`http://127.0.0.1:${PORT}/prototype/index.html?${query}`);
  await waitReady();
  await sleep(300);
  return win.webContents.executeJavaScript(`(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return {
        x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height),
        right: Math.round(b.right), bottom: Math.round(b.bottom),
        font: s.fontSize, line: s.lineHeight, color: s.color
      };
    };
    const lines = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (!node) return null;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects()).filter((x) => x.height > 1);
      const tops = Array.from(new Set(rects.map((x) => Math.round(x.top))));
      return { lineBoxes: tops.length, text: node.nodeValue.length };
    };
    const overflow = {
      docX: document.documentElement.scrollWidth - innerWidth,
      docY: document.documentElement.scrollHeight - innerHeight,
      bodyX: document.body.scrollWidth - innerWidth,
      bodyY: document.body.scrollHeight - innerHeight
    };
    const typo = (() => {
      const sample = '报到那天下了雨。宿舍在六楼，没有电梯。你把最后一个纸箱拖进门时，陈屿已经把自己的桌面擦了两遍。';
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;left:-9999px;top:0;width:437px;font-family:"Flipside Text SC",serif;font-size:18.176px;line-height:32.35px;text-align:justify;';
      d.textContent = sample;
      document.body.appendChild(d);
      const count = () => {
        const range = document.createRange();
        range.selectNodeContents(d);
        const rects = Array.from(range.getClientRects()).filter((x) => x.height > 1);
        return new Set(rects.map((r) => Math.round(r.top))).size;
      };
      d.style.textSpacingTrim = 'normal';
      const normal = count();
      d.style.textSpacingTrim = 'space-first';
      const trimmed = count();
      d.style.textAlign = 'left';
      const left = count();
      d.remove();
      return {
        width: 437,
        fontSize: 18.176,
        sampleChars: sample.length,
        linesNormal: normal,
        linesTrimmed: trimmed,
        linesLeft: left,
        supported: CSS.supports('text-spacing-trim', 'space-first')
      };
    })();
    return {
      typo,
      viewport: [innerWidth, innerHeight],
      overflow,
      col: r('.a-col'), read: r('.a-read'), aText: r('.a-para.current .txt'),
      aLines: lines('.a-para.current .txt'),
      aReadOverflow: (() => { const e = document.querySelector('.a-read'); return e ? { client: e.clientHeight, scroll: e.scrollHeight, scrollTop: e.scrollTop } : null; })(),
      aChoices: r('.a-choices'),
      bSub: r('.b-sub .txt'), bSubLines: lines('.b-sub .txt'), bChoices: r('.b-choices'), bFoot: r('.b-foot'),
      cRail: r('.c-rail'), cSub: r('.c-sub .txt'), cSubLines: lines('.c-sub .txt'),
      cChoices: r('.c-choice-wrap'), cFoot: r('.c-foot'),
      canvas: (() => { const e = document.querySelector('#story-canvas'); return e ? { cssW: e.clientWidth, cssH: e.clientHeight, w: e.width, h: e.height, dpr: e.width / e.clientWidth } : null; })(),
      portrait: r('.portrait-layer'), stage: r('#stage')
    };
  })()`);
}

async function run() {
  const server = await startServer(PORT);
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    show: false,
    webPreferences: { offscreen: true, contextIsolation: true, sandbox: true, backgroundThrottling: false }
  });
  await win.loadURL('about:blank');
  win.webContents.debugger.attach('1.3');
  const base = 'ui=0&motion=0&typed=1&event=E01&line=2';
  const queries = [
    ['A-1280x720', `${base}&view=A`, 1280, 720],
    ['A-1024x640', `${base}&view=A`, 1024, 640],
    ['A-choices-1280x720', `${base}&view=A&choices=1`, 1280, 720],
    ['A-choices-1024x640', `${base}&view=A&choices=1`, 1024, 640],
    ['B-1280x720', `${base}&view=B`, 1280, 720],
    ['B-1024x640', `${base}&view=B`, 1024, 640],
    ['B-choices-1280x720', `${base}&view=B&choices=1`, 1280, 720],
    ['B-choices-1024x640', `${base}&view=B&choices=1`, 1024, 640],
    ['C-1280x720', `${base}&view=C`, 1280, 720],
    ['C-1024x640', `${base}&view=C`, 1024, 640],
    ['C-choices-1280x720', `${base}&view=C&choices=1`, 1280, 720],
    ['C-choices-1024x640', `${base}&view=C&choices=1`, 1024, 640],
    ['C-canvas-1280x720', `${base}&view=C&render=canvas`, 1280, 720],
    ['C-canvas-1024x640', `${base}&view=C&render=canvas`, 1024, 640]
  ];
  const out = {};
  for (const [name, q, w, h] of queries) {
    out[name] = await inspect(q, w, h);
    console.log(name, JSON.stringify(out[name]));
  }
  fs.writeFileSync(path.join(__dirname, 'layout-metrics.json'), JSON.stringify(out, null, 2));
  console.log('MEASURE_DONE');
  win.destroy();
  server.close();
  app.quit();
}

app.whenReady().then(run).catch((e) => {
  console.error(e);
  app.exit(2);
});

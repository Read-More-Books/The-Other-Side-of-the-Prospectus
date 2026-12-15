const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;

app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    show: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  await win.loadFile(path.join(root, 'dist', 'renderer', 'desk.html'));
  for (let i = 0; i < 200; i += 1) {
    if (await win.webContents.executeJavaScript('Boolean(window.__desk3d&&window.__desk3d.ready)', true).catch(() => false)) break;
    await sleep(60);
  }
  await sleep(800);
  const dir = path.join(root, '..', '_workspace', 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  for (const deg of [0, 90, 180, 270]) {
    await win.webContents.executeJavaScript(`window.__desk3d.pano(${deg})`, true);
    await sleep(500);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `pano-${deg}.png`), img.toPNG());
    console.log('pano', deg);
  }
  app.exit(0);
}).catch((e) => {
  console.error(e);
  app.exit(1);
});

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const HTML = 'D:/DMGAME/大学四年游戏设计文档/30_美术与视听/FLIPSIDE_TYPE_SPECIMEN.html';
const OUT = 'D:/DMGAME/大学四年游戏设计文档/30_美术与视听/font-integration/FLIPSIDE_TYPE_SPECIMEN.png';

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 1000,
    webPreferences: { offscreen: true, backgroundThrottling: false }
  });
  await win.loadFile(HTML);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await new Promise((r) => setTimeout(r, 1200));
  const h = await win.webContents.executeJavaScript('document.documentElement.scrollHeight');
  console.log('page height', h);
  win.setContentSize(1280, Math.min(h + 20, 7000));
  await new Promise((r) => setTimeout(r, 900));
  const image = await win.webContents.capturePage();
  fs.writeFileSync(OUT, image.toPNG());
  console.log('saved', OUT, image.getSize());
  app.quit();
});

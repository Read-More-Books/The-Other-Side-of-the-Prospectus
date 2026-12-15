/**
 * 生成应用图标（build/icon.ico），不依赖任何图形库。
 * 画布 256×256：纸色底 + 青绿色拱门 + 暖橙灯点，呼应游戏的纸感与校园门廊。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const size = 256;

// 校徽是正式应用图标：存在 build/icon-source.ico 时直接使用，并同步导出 256px PNG。
const iconSource = path.join(root, 'build', 'icon-source.ico');
if (fs.existsSync(iconSource)) {
  const ico = fs.readFileSync(iconSource);
  const count = ico.readUInt16LE(4);
  let best = null;
  for (let i = 0; i < count; i += 1) {
    const offset = 6 + i * 16;
    const width = ico[offset] || 256;
    const bytes = ico.readUInt32LE(offset + 8);
    const start = ico.readUInt32LE(offset + 12);
    if (!best || width > best.width) best = { width, bytes, start };
  }
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), ico);
  if (best && ico.slice(best.start, best.start + 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    fs.writeFileSync(path.join(root, 'build', 'icon.png'), ico.slice(best.start, best.start + best.bytes));
  }
  console.log('已使用校徽图标: build/icon-source.ico -> build/icon.ico');
  process.exit(0);
}

const rgb = {
  paper: [247, 243, 234],
  paper2: [237, 230, 216],
  ink: [28, 27, 25],
  term: [111, 163, 160],
  amber: [217, 138, 78],
  indigo: [51, 88, 122]
};

const px = Buffer.alloc(size * size * 4);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    px[i] = rgb.paper[0];
    px[i + 1] = rgb.paper[1];
    px[i + 2] = rgb.paper[2];
    px[i + 3] = 255;
  }
}

function put(x, y, c, a = 1) {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const i = (y * size + x) * 4;
  for (let k = 0; k < 3; k++) px[i + k] = Math.round(px[i + k] * (1 - a) + c[k] * a);
}

function rect(x0, y0, w, h, c, a = 1) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(x, y, c, a);
}

// 圆角纸页
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const r = 46;
    const dx = Math.max(0, Math.max(24 + r - x, x - (size - 24 - r)));
    const dy = Math.max(0, Math.max(24 + r - y, y - (size - 24 - r)));
    if (dx * dx + dy * dy > r * r) {
      const i = (y * size + x) * 4;
      px[i + 3] = 0;
    }
  }
}

// 拱门（青绿）
for (let y = 70; y < 232; y++) {
  for (let x = 62; x < 194; x++) {
    const inArch = y >= 118 ? x >= 62 && x < 194 : Math.pow(x - 128, 2) + Math.pow(y - 118, 2) <= 66 * 66;
    if (inArch) put(x, y, rgb.term, 0.95);
  }
}
// 门洞（纸色）
for (let y = 108; y < 232; y++) {
  for (let x = 86; x < 170; x++) {
    const inArch = y >= 150 ? x >= 86 && x < 170 : Math.pow(x - 128, 2) + Math.pow(y - 150, 2) <= 42 * 42;
    if (inArch) put(x, y, rgb.paper2, 1);
  }
}
// 灯光
for (let y = 148; y < 210; y++) {
  for (let x = 112; x < 144; x++) {
    if (Math.pow(x - 128, 2) / 256 + Math.pow(y - 178, 2) / 1024 <= 1) put(x, y, rgb.amber, 0.96);
  }
}
// 地面
rect(40, 228, 176, 5, rgb.ink, 0.22);
rect(110, 214, 36, 3, rgb.ink, 0.18);

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(size, 0);
ihdr.writeUInt32BE(size, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const raw = Buffer.alloc((size * 4 + 1) * size);
for (let y = 0; y < size; y++) {
  raw[y * (size * 4 + 1)] = 0;
  px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

const ico = Buffer.alloc(22);
ico.writeUInt16LE(0, 0); // reserved
ico.writeUInt16LE(1, 2); // type icon
ico.writeUInt16LE(1, 4); // count
ico[6] = 0; // width 256
ico[7] = 0; // height 256
ico[8] = 0;
ico[9] = 0;
ico.writeUInt16LE(1, 10); // planes
ico.writeUInt16LE(32, 12); // bpp
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);

fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'build', 'icon.ico'), Buffer.concat([ico, png]));
fs.writeFileSync(path.join(root, 'build', 'icon.png'), png);
console.log('图标已生成: build/icon.ico, build/icon.png');

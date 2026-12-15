/**
 * 一次性工具：把旧版原型中的内联 SVG 美术模块与基础样式抽取到渲染层。
 * 美术模块是纯函数（输入场景/角色，输出 SVG 字符串），不含游戏逻辑。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const legacy = 'D:/DMGAME/大学四年游戏设计文档/90_原型/大学四年_大一上_可玩版.html';
const html = fs.readFileSync(legacy, 'utf8');

const styleStart = html.indexOf('<style>') + '<style>'.length;
const styleEnd = html.indexOf('</style>');
const css = html.slice(styleStart, styleEnd).trim();

const artStart = html.indexOf('const ART = (function(){');
const artEndMarker = '/* ==================== 基础常量';
const artEnd = html.indexOf(artEndMarker);
if (artStart < 0 || artEnd < 0) throw new Error('找不到 ART 模块');
const art = html.slice(artStart, artEnd).trim();
if (!art.endsWith('})();')) throw new Error('ART 模块结尾异常');

const artTs = `// @ts-nocheck
/**
 * 场景与人物立绘（SVG 字符串生成）。
 * 由旧版单文件原型抽取而来，纯展示层代码，不含任何游戏规则。
 */
${art.replace('const ART = (function(){', 'export const ART = (function(){')}
`;

fs.writeFileSync(path.join(root, 'src/renderer/art.ts'), artTs, 'utf8');
fs.writeFileSync(path.join(root, 'src/renderer/styles.base.css'), css + '\n', 'utf8');
console.log('已抽取 art.ts 与 styles.base.css');

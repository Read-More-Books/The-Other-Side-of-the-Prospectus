# 校徽品牌资产（assets/brand）

## 一、素材结论

`D:\badge_work\final` 里的 9 个碎片：

- `fin_top.png` / `fin_top2.png` / `fin_bottom.png` / `fin_left.png` / `fin_right.png`
  经外圆拟合，半径一致（R≈737–746px，约合 1486px 直径），可以拼出**外圈、英文文字环、
  双角与脚部**，比例与项目内 256px 校徽一致。
- `fin_hornL_1x.png` / `fin_hornL_2.png` / `fin_dot.png` / `fin_dot2.png` 是同一校徽面部
  细节的高倍裁切（不同缩放），不能作为拼图块使用。
- 四块大碎片拼合后**中央脸/躯干是空的**，且细节碎片无法铺满面部，所以这套碎片
  **不能单独拼成完整校徽**。

项目内已有完整的 `src/renderer/assets/badge.png`（256×256）。因此：

- `badge_full_1024.png` = 四块碎片的**高清外环**（约 1486px 拼合）+ 原生 256 校徽的
  **中央脸/躯干**；接缝落在内圈白色缝隙处，1024 下不可见。
- `badge_full_256/128/64/48/32.png` = 直接对原生 256 校徽重新抠图后按尺寸缩放，
  保证每个尺寸都是原生质量。
- 若后续拿到整张 ≥1024 的原始校徽，直接替换 `badge_full_1024.png` 与 256 系即可。

## 二、抠图 / 去白边做法

1. 以白底亮度反解 alpha：`a = 1 - L/255`，边缘保留半透明渐变（无硬阈值）。
2. 颜色反解（去白边）：`C = (F - (1-a)·B) / a`，把半透明像素里的白底成分反算掉，
   只保留徽标本色，避免深色底上的灰白晕。
3. alpha 内收：1024 母版沿半径内收约 2px（256 约 0.6px），防止视觉外溢。
4. 外圈白缝清理：碎片矩形边留下的白条在切圆前统一压成墨色，再按圆形 alpha 裁切，
   避免深色底出现白点/缺口。
5. 缩小时使用预乘 alpha 的 Lanczos，避免透明边缘颜色渗色。

> 结论：白边已按“亮度反解 + 颜色去污 + alpha 内收”处理，不是简单删白像素。
> `_workspace/screenshots/brand-proof/` 下有深色 #141414、中灰 #808080、浅色 #F5F5F5
> 三张 400% 验收图。

## 三、尺寸 → 版本对照

| 文件 | 版本 | 建议用途 |
| --- | --- | --- |
| `badge_full_1024.png` | 完整版（碎片环 + 256 中心） | 大尺寸展示 / 品牌母版 |
| `badge_full_256.png` | 完整版 | 窗口图标、大图标 |
| `badge_full_128.png` | 完整版 | 128px 图标 |
| `badge_full_64.png` | 完整版 | 64px 图标 |
| `badge_full_48.png` | 完整版 | 48px 图标 |
| `badge_full_32.png` | 完整版 | 32px 图标 |
| `badge_simple_24.png` | **简化版** | 24px 槽位（重新绘制：外轮廓 + 中间主形，砍掉内圈细纹与小字） |
| `badge_simple_16.png` | **简化版** | 16px 槽位（同上） |
| `badge_simple_32/48/64.png` | 简化版（高分辨率） | HiDPI 下缩放显示 16–24px 槽位，避免放大糊 |
| `badge_reverse_64/48/32/24/18.png` | 完整反白版（白墨透明底） | 大尺寸深色底展示；≤32px 会糊，不建议 |
| `badge_simple_reverse_64/48/32/24/16.png` | 简化反白版（白墨透明底） | **深色标题栏 / 顶栏 / 周计划**的 16–26px 槽位 |
| `badge.ico` | 多帧：16/24 简化 + 32/48/64/128/256 完整 | Electron / Windows 打包 |
| `build/icon.ico`、`build/icon-source.ico`、`build/icon.png` | 与 `badge.ico` / 256 完整版同步 | BrowserWindow 与 electron-builder |

> 16–24px 一律用简化版；深色背景一律用反白版；反白完整版在 ≤32px 会糊成白团，
> 所以深色小尺寸槽位使用“简化反白版”。

## 四、代码引用位置

- 标题栏：`src/renderer/index.html` → `badge_simple_reverse_48.png`（显示 18px）
- 顶栏侧标：`src/renderer/ui.ts` → `badge_simple_reverse_64.png`（显示 26px）
- 周计划左上角：`src/renderer/planDesk.ts` → `badge_simple_reverse_64.png`（显示 24px）
- 桌面样机：`src/renderer/desk.html` → `badge_simple_reverse_48.png`（显示 24px）
- 窗口图标：`src/main/main.ts` → `build/icon.ico`
- 打包图标：`package.json` → `build/icon.ico`

## 五、验收图

- 游戏截图：`_workspace/screenshots/brand-1280/` 与 `brand-1024/`
  （`annotated-plan.png`、`annotated-topbar.png`、`annotated-title.png` 标出了原 F 位置）
- 白边/尺寸/ICO 验收：`_workspace/screenshots/brand-proof/`

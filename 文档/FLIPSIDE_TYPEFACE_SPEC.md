# FLIPSIDE 字体规范 / Typeface Specification

**项目**：Flipside — The Other Side of the Prospectus（校园档案 / CAMPUS ARCHIVE）  
**版本**：1.000 · 2026-12  
**交付目录**：`30_美术与视听/`（本文件、样张、字体、对比图）与 `90_项目/src/renderer/assets/fonts/`（游戏内资产）

---

## 0. 交付一览

| 家族 | 字重 | 文件 | 用途 | 授权 |
|---|---|---|---|---|
| Flipside Display | Label 500 | `FlipsideDisplay-Label.woff2 / .ttf` | 13–18px 标签、窗口字标、序号 | 项目原创，归项目所有 |
| Flipside Display | Regular 600 | `FlipsideDisplay-Regular.woff2 / .ttf` | 章节标题、副标题、中大字 | 同上 |
| Flipside Display | Heavy 800 | `FlipsideDisplay-Heavy.woff2 / .ttf` | 主标题、开机字标、大字数字 | 同上 |
| Flipside Text SC | Regular 400 | `FlipsideTextSC-Regular.woff2 / .ttf` | 中文正文、对白、说明 | Noto Serif SC 子集，SIL OFL 1.1 |
| Flipside Text SC | Medium 500 | `FlipsideTextSC-Medium.woff2 / .ttf` | 表格、元数据、小标签 | 同上 |
| Flipside Text SC | SemiBold 600 | `FlipsideTextSC-SemiBold.woff2 / .ttf` | 中文小标题、姓名、强调 | 同上 |

配套文件：

- 样张：`FLIPSIDE_TYPE_SPECIMEN.html` / `font-integration/FLIPSIDE_TYPE_SPECIMEN.png`
- 接入前后对比：`font-integration/compare/compare-title.png`、`compare-plan.png`、`compare-report.png`
- 字体：`fonts/`（woff2 + ttf + 两份授权文本）
- 游戏内字体：`90_项目/src/renderer/assets/fonts/`

---

## 1. 设计概念

Flipside 的视觉是“校园档案 / CAMPUS ARCHIVE”：录取通知书、学生证、成绩单、胶片与油印。字体不追求中性无衬线，而是模拟**刻版与油印**的物证感：

- **横细竖粗**：竖干沉、横画薄，远看是深色块，近看有强烈的明暗对比。
- **刻版骨架**：椭圆用 12° 折线近似，保留轻微棱面；C/G/S 的终端是平切或楔形，像木刻/铅字的收刀。
- **字重偏沉**：Heavy 竖干 146/1000 em，主标题在 48px 以上有“盖章”的重量。
- **边缘轻微不完美**：所有轮廓在生成时做确定性抖动（±2.2/1000 em），并保留不完全对称的衬线；不做运行时随机噪点，保证跨平台一致。
- **中文标题字同骨架**：大、学、四、年、江、州 六个字按同一竖/横笔宽与同一墨色设计，能和拉丁字标并置，而不是另找一款中文字体硬凑。

---

## 2. 字形规则（可验收数值）

### 2.1 度量

| 项目 | 数值 | 说明 |
|---|---:|---|
| UPM | 1000 | 全家族统一 |
| 大写高 Cap Height | 700 | 70% em |
| 小写 x-height | 500 | 50% em |
| 上伸 Ascender | 760 | b/d/f/h/k/l 等 |
| 下伸 Descender | -220 | g/j/p/q/y 等 |
| CJK 字面 | 840 | 上沿 790，下沿 -50；84% em |
| CJK 视觉中心 | 370 | 拉丁 Cap 中心 350；中文略高 20 单位，避免混排下坠 |
| 数字字宽 | 580 | 58% em，全部数字等宽 |
| 拉丁侧边距 | 40–70 | 视字形而定；数字统一 50 |
| 标点 | 比例宽度 | 仅拉丁标点；中文标点由 Text SC 承担 |

### 2.2 笔宽与对比

| 字重 | 竖干 | 横画 | 竖/横比 | CJK 竖/横 | 观感 |
|---|---:|---:|---:|---|---|
| Label 500 | 104 | 56 | 1.86 : 1 | 104 / 56 | 小字号可读，仍保留刻版味 |
| Regular 600 | 118 | 40 | 2.95 : 1 | 118 / 40 | 章节标题的标准字重 |
| Heavy 800 | 146 | 48 | 3.04 : 1 | 146 / 48 | 主标题/字标，墨色最沉 |

> 结论：**是横细竖粗**，但不是“发丝对比”。Heavy 的横画仍保留 48 单位，保证 48px 以上不会断线；Label 的横画提高到 56 单位，保证 13px 标签仍可读。

### 2.3 衬线与终端

- 竖干顶部/底部加 **22–34 单位**平板衬线（slab），形成铅字脚。
- 横画左端有轻微“顿笔”块，右端为短楔形收尾；不是现代无衬线的平切。
- 椭圆以 12° 折线近似，形成 30 段左右的轻微棱面；在 48px 以上可见“刻”的痕迹，在 14px 以下不会变成锯齿。
- C/G/c/e 的开口终端为平切，部分加短衬线；S 为各向异性笔画（横向走笔变细、纵向走笔变粗）。

### 2.4 中名对齐（中西混排）

- **共享基线 0**：拉丁与中文都坐在同一条基线上，不做垂直偏移。
- 拉丁 Cap 高 700；中文墨迹上沿 790、下沿 -50，视觉中心 370。
- 行内混排时以拉丁 baseline 为准；中文不会整体下沉。
- 中文正文使用 Text SC（Noto Serif SC 子集），其 `sTypoAscender = 880`、`sTypoDescender = -120`；CSS 行高单独控制，不依赖字体默认行距。
- 中文标点使用 Text SC 的全角标点；Display 只带 6 个中文标题字，不含中文标点，避免半角/全角混用。

### 2.5 数字

- **等高（lining）**：0–9 全部在大写高度内，没有旧式数字的上伸/下伸。
- **等宽（tabular）**：所有数字 advance = 580/1000 em，适合 GPA、周次、排名、分数、序号、倒计时。
- 表格中同时启用 `font-variant-numeric: tabular-nums`，保证浏览器不会做比例数字替换。
- 数字风格是刻版几何：0 为高对比椭圆环，1 有旗标与宽底，3/5 为右半环 + 横梁。**14px 以下的数据表请使用 Text SC 数字**（见 4.1），Display 数字在 14px 以下横画会变细。

### 2.6 标点风格

- 拉丁标点：比例宽度，机械、平切、短楔形；连字符 420，en dash 560，em dash 1000。
- 引号：单引号 220、双引号 380，短而硬，像铅字。
- 括号：圆括号为 400 半径的弧带，方括号/花括号为直角折线；不做手写感。
- 中文标点：不重画，直接使用 Text SC 的全角标点（，。、；：？！“”《》等）。

### 2.7 边缘不完美

- 每个字形在生成阶段用固定种子做 **±2.2/1000 em** 的轮廓抖动；同一字形在任何机器上结果一致。
- 竖干宽度在字形之间存在 ±2–4 单位的轻微差异；衬线长度不完全相同。
- 不添加位图噪点、不做运行时随机；纸纹与油墨颗粒由 UI 的 CSS/背景图承担，字体本身保持矢量干净。

---

## 3. 字符集与字重

### 3.1 Flipside Display

- 拉丁：`A–Z`、`a–z`、`0–9`
- 标点/符号：`. , : ; ! ? ' " - – — ( ) [ ] { } / \ & @ # % + = < > * _ · × → ¥ $ € © ° …`
- 中文标题字：**大 学 四 年 江 州**（6 个，手工矢量）
- 字形数：108（含 `.notdef` 与空格），cmap 107。
- 三个字重：Label 500 / Regular 600 / Heavy 800。

### 3.2 Flipside Text SC

- 来源：Noto Serif SC（SIL OFL 1.1）的 `chinese-simplified` 子集，重新子集化并改名为 Flipside Text SC。
- 字符数：**1455**（其中 CJK 1240；含 ASCII、全角标点、全角字母数字、常用符号与游戏内全部中文）。
- 覆盖校验：对 `src/renderer` 全量文本抽取 CJK 后逐字比对，**0 缺字**。
- 字重：Regular 400 / Medium 500 / SemiBold 600。
- 文件：TTF 约 482 KB/字重；WOFF2 约 234–238 KB/字重。

> 为什么不用系统黑体？黑体太中性，和“油印档案”的气质冲突。Noto Serif SC 是宋体/明朝体骨架，横细竖粗，与自定义标题的刻版感同源；同时它是 OFL，可商用、可子集化、覆盖完整。

---

## 4. 使用场景

### 4.1 按字号与场景分配

| 场景 | 字体 | 字重 | 建议字号 | 备注 |
|---|---|---|---:|---|
| 标题页主标题 / 开机字标 | Display | Heavy 800 | 44–168px | `t-title`、`bl-title` |
| 窗口字标 FLIPSIDE | Display | Label 500 | 13px | `wb-mark`；再小会损失 S 的横画 |
| 副标题 / 英文小标题 | Display | Label 500 / Regular 600 | 13–24px | `t-sub` 用 Label；章节英文用 Regular |
| 中文章节标题 | Text SC | SemiBold 600 | 18–28px | 中文长标题不要用 Display |
| 中文正文 / 对白 / 说明 | Text SC | Regular 400 | 14–18px | 行高 1.8–2.05 |
| 表格 / 元数据 / 小标签 | Text SC | Medium 500 | 10–13px | `exam-table`、meta、状态值 |
| 大字数字（GPA/排名/均分） | Display | Regular 600 / Heavy 800 | 24–48px | `rp-box .v` |
| 数据表数字 | Text SC | Medium 500 | 10–13px | 等宽数字，保证可读 |
| 中文姓名 / 强调 | Text SC | SemiBold 600 | 12–15px | 不使用假粗体 |

### 4.2 游戏内落点

- **标题页**：`The Other Side of the Prospectus` → Display Heavy 800；副标题 → Display Label 500；中文说明 → Text SC 400。
- **窗口栏**：`FLIPSIDE` → Display Label 500；`CAMPUS ARCHIVE` → Text SC Medium 500（8px 微标签）。
- **计划页**：周标题 → Text SC 600；卡片编号/学分/分数 → Text SC 500；`SELECTED`、`REEL` → Display Regular/Label。
- **成绩单**：标题 → Text SC 600；表格与分数 → Text SC 500；均分/排名大字 → Display Regular 600。
- **结局页**：标题 → Display Heavy 800；正文 → Text SC 400。

### 4.3 字距

- 英文大写字标：`letter-spacing: 0.12–0.18em`。
- 英文小标签：`0.14–0.24em`。
- 中文正文：`0–0.03em`，**不要**给中文加大字距。
- 中文标题：`0.03–0.08em`，最多不超过 `0.1em`。
- 数据表数字：依赖 580 等宽 + `tabular-nums`，不再额外加字距。

---

## 5. 禁止用法

**不要：**

1. 用 Display 排超过两行的正文；它是标题/字标，不是阅读字体。
2. 在 14px 以下的表格/标签里使用 Display 数字；用 Text SC 500。
3. 对 Display 或 Text SC 做 `font-style: italic` 或 `font-weight: 900` 的合成；家族没有斜体，也没有 900。
4. 拉伸、压扁、倾斜、描边、渐变、投影、发光；会破坏刻版的平切终端。
5. 给中文正文加 `letter-spacing: 0.1em` 以上；会让宋体的字面关系散掉。
6. 用 Display 的 6 个中文标题字排长句；缺字会逐字回退到 Text SC，造成风格跳跃。
7. 把 Display 的 `font-weight: 700` 当作 Regular：家族的可用权重是 500/600/800，700 会匹配到 800（Heavy）。请显式写 600 或 800。
8. 把中文标点交给 Display：Display 没有中文标点，会回退到 Text SC 或系统字体，产生不一致。

---

## 6. 授权与来源

### 6.1 Flipside Display（自定义）

- 版权：**Copyright (c) 2026 DMGAME. All rights reserved.**
- 字形为项目原创矢量，未使用任何第三方轮廓数据。
- 允许：在 Flipside 游戏本体、构建、文档、宣传物料中使用、嵌入、复制、再分发。
- 限制：将字体作为独立字体产品销售、或修改轮廓后转售，需要项目方书面许可。
- 授权全文：`fonts/LICENSE-FlipsideDisplay.txt`。

### 6.2 Flipside Text SC（Noto Serif SC 子集）

- 原字体：**Noto Serif SC**，Copyright 2017–2024 Adobe，SIL Open Font License 1.1。
- 来源：
  - 上游仓库：<https://github.com/notofonts/noto-cjk>
  - 取字包：`@fontsource/noto-serif-sc@5.3.1` 的 `chinese-simplified` 子集（Google Fonts 分发切片）。
- 修改：仅做**子集化**（保留游戏用字与基础拉丁/标点）、重命名家族为 `Flipside Text SC`、调整 name 表与 OS/2 字重标记；未重画字形。
- 授权：衍生子集仍为 **SIL OFL 1.1**。可商用、可嵌入、可再分发；再分发时需保留版权与许可证文本，且不得使用原字体的保留字体名（本子集已改名）。
- 授权全文：`fonts/OFL-NotoSerifSC.txt`。
- 选择理由：
  - 宋体/明朝体骨架，横细竖粗，和刻版标题同源；比黑体更符合“档案/通知书/成绩单”。
  - OFL 1.1，商用与嵌入条款干净。
  - 简体覆盖完整，子集后体积可控（1455 字符、3 字重、WOFF2 共约 700 KB）。
  - 有 400/500/600 三档，能覆盖正文、表格、姓名与小标题。
- 备选与取舍：
  - 思源黑体/Noto Sans SC：太中性，放弃。
  - 霞鹜文楷：手写感强、正文密度低，放弃。
  - 系统宋体/雅黑：不可再分发，放弃。

### 6.3 文件校验（SHA-256 前 16 位）

| 文件 | 字节 | SHA-256 前缀 |
|---|---:|---|
| FlipsideDisplay-Label.ttf | 13,524 | `b74d8823adf7640a` |
| FlipsideDisplay-Regular.ttf | 13,552 | `fa81c66bfd4f720c` |
| FlipsideDisplay-Heavy.ttf | 13,428 | `506a994a591a715a` |
| FlipsideTextSC-Regular.ttf | 482,672 | `a7f23fbeb7224a15` |
| FlipsideTextSC-Medium.ttf | 482,636 | `2f39907d7c550a2e` |
| FlipsideTextSC-SemiBold.ttf | 482,608 | `fe599351d0cf0a0c` |

---

## 7. 接入实现

### 7.1 文件位置

```
90_项目/src/renderer/assets/fonts/
  FlipsideDisplay-Label.woff2 / .ttf
  FlipsideDisplay-Regular.woff2 / .ttf
  FlipsideDisplay-Heavy.woff2 / .ttf
  FlipsideTextSC-Regular.woff2 / .ttf
  FlipsideTextSC-Medium.woff2 / .ttf
  FlipsideTextSC-SemiBold.woff2 / .ttf
  OFL-NotoSerifSC.txt
  LICENSE-FlipsideDisplay.txt
```

### 7.2 @font-face

在 `src/renderer/styles.design.css` 顶部声明：

```css
@font-face {
  font-family: "Flipside Display";
  src: url("./assets/fonts/FlipsideDisplay-Regular.woff2") format("woff2");
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}
/* Label 500 / Heavy 800 同理；Text SC 400/500/600 同理 */
```

只引用 WOFF2 进入 Vite 构建；TTF 作为交付/桌面安装格式保留在 `assets/fonts/`，不参与打包，避免重复体积。

### 7.3 字体栈

```css
--font-display: "Flipside Display", "Flipside Text SC",
  "Source Han Serif SC", "Noto Serif SC", "Songti SC", serif;
--font-ui: "Flipside Text SC", "Flipside Display",
  "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", system-ui, sans-serif;
--font-serif: "Flipside Text SC", "Source Han Serif SC", "Noto Serif SC", serif;
--font-mono: "Flipside Text SC", "Flipside Display",
  "Cascadia Mono", "Consolas", monospace;
```

说明：`--font-mono` 在数据表/小标签场景优先 Text SC，保证 10–13px 可读；Display 通过 `--font-display` 或显式 `font-family` 使用。

### 7.4 构建与打包

```powershell
npm run build
npm run package
```

Electron 的 CSP 已允许 `font-src 'self'`；WOFF2 由 Vite 打包进 `dist/renderer/assets/`，`app.asar` 内直接按相对路径加载。

---

## 8. 验证与截图

- 构建：`npm run build` 通过（Vite，402 KB JS / 84 KB gzip）。
- 打包：`npm run package` 通过，产物 `90_项目/release/Flipside-0.1.0.exe`（约 127 MB，2026-12-02）。asar 内含 `dist/renderer/assets/FlipsideTextSC-*.woff2`；Display 的 3 个 WOFF2 因体积很小被 Vite 内联为 `data:font/woff2`，源文件仍完整保留在 `assets/fonts/`。
- 截图：`npx electron scripts/capture-visual.cjs --dsf=1`，1280×720，1x。
- 覆盖：`body-text.txt` 1455 字符，对 Noto 源 cmap 逐字比对 0 缺字。
- 视觉检查：标题页、计划页、成绩单三屏在接入后无溢出、无缺字、数字表格可读。
- 接入前后差异：
  - 标题页：主标题 Source Han Serif 700 → Flipside Display Heavy 800；副标题 → Display Label 500；中文说明 → Text SC 400；菜单序号 → Text SC Medium 500；窗口字标 → Display Label 500。
  - 计划页：周标题 → Text SC SemiBold 600；卡片编号/学分/分数 → Text SC Medium 500；`REEL`/`SELECTED` 等英文标签 → Display Regular/Label。
  - 成绩单：表格与分数 → Text SC Medium 500；均分/排名大字 → Display Regular 600；中文标题 → Text SC SemiBold 600。
- 对比图：
  - `30_美术与视听/font-integration/compare/compare-title.png`
  - `compare-plan.png`
  - `compare-report.png`
- 样张：
  - `30_美术与视听/FLIPSIDE_TYPE_SPECIMEN.html`
  - `30_美术与视听/font-integration/FLIPSIDE_TYPE_SPECIMEN.png`

---

## 9. 已知限制

1. Display 的中文只覆盖 6 个标题字；写长句会逐字回退到 Text SC。需要新增标题字时，按同一 840 字面、118/40（Regular）笔宽补画，并重新生成三个字重。
2. Display 没有 kerning（GPOS）；大标题的字距由 CSS `letter-spacing` 与侧边距控制。若未来要做严格的字标排版，可补 `kern` 表。
3. Display 数字为刻版几何风格，14px 以下横画会变细；数据表请使用 Text SC 500 的等宽数字。
4. 没有斜体、没有 900 字重；不要合成。
5. Text SC 子集只覆盖游戏现有文本与常用符号；新增生僻字时需要重新子集化并更新 `body-text.txt`。

---

## 10. 复现

字体由脚本生成（工作目录 `D:\DMGAME\_fontwork\`）：

- `build_display.py`：原创 Display 的拉丁/标点/中文标题字与三个字重。
- `build_body.py`：Noto Serif SC 子集化、改名、三字重导出。
- `make_woff2.py` / `rebuild_all.py`：TTF → WOFF2。
- `check_coverage.py` / `verify_body.py`：缺字校验。

字体文件是最终产物；脚本不随游戏发布，仅用于后续增字与复现。

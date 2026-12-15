# Flipside v4 · 跨屏一致性审计与修复说明

> 工程：`D:\DMGAME\The Other Side of the Prospectus\90_项目`
> 版本：v4（产品版本号仍为 0.2.0，安装包标记 `ui-v4`）
> 安装包：`_workspace\build-output\Flipside-0.2.0-ui-v4.exe`
> 截图：`_workspace\screenshots\`
> 日志：`_workspace\logs\`

## 0. 结论

这一版没有推翻「红头文件 / 监控考勤 / 公告栏拼贴」三层视觉语言，而是把三层共用的
**排版、间距、描边、圆角、动效、组件状态** 收敛到一套 `v4 token`。三层仍然各用各的
纸色/监控底色/软木底，但尺寸与节奏不再各写一套。

修复前最容易“像外来户”的屏是：

| 屏 | 具体问题 | v4 处理 |
|---|---|---|
| 关系网络 | 标题/kicker/便签仍带旋转；角色名 `13.5px` 分数像素；好感/信任/张力被拆成“标签一行、进度条一行、数字一行”；720 高下弹层底部溢出 6px | 去旋转；名字回到 14px；三条数值改为同一行 grid；弹层 `max-height:100%` |
| 回看 | `对话记录` kicker 仍是 10px + 旋转 | 12px，去旋转 |
| 成绩单 / 假期 / 考试 | 印章标签 `成绩单` 仍是旋转文字 | 去旋转，保留红章造型 |
| 结局页 | `江州大学 招生办公室` 骑缝章旋转 | 去旋转 |
| 图鉴 | 日期占位 `—` 是 10px | 11px |
| 标题页 | 1024×640 下 flex 居中导致顶部 kicker 被裁；滚动条是白色系统条 | `justify-content:safe center`；细滚动条；≤560 高压缩版 |
| 1920 | 标题面板只有 560px、成绩单只有 800px，像放大后的 1280 | 1920 断点加宽标题/成绩单，字号只抬一级 |

## 1. 一致性审计

### 1.1 审计口径

- 视口：960×540、1024×640、1280×720、1920×1080。
- DPI：100% / 125% / 150% / 200%（同一 CSS 视口，设备像素比 1 / 1.25 / 1.5 / 2）。
- 逐屏：标题、计划、事件、结果、成绩单、关系、回看、设置、存档、图鉴、账本。
- 脚本检查：可见文字元素的 `transform`（旋转/斜切）、`font-style`、字号是否 <11px、
  字号是否分数像素、是否包含字体缺字、是否超出视口。
- 结果文件：`_workspace\logs\audit-*.json`。
- 修复前基线（1280×720）：25 项，其中关系页 14 项（12 个 13.5px 分数像素 +
  10px kicker + 弹层底部溢出 6px）、回看 2 项、图鉴 2 项，其余每屏 1 项
  （10px 的 Esc 键提示）。修复后全矩阵为 0。

### 1.2 修复前的字面量规模

| 文件 | 不同 `font-size` 字面量 | 不同 `border-radius` | 动效 |
|---|---:|---:|---|
| `styles.base.css` | 30 个（含 6 / 6.5 / 7 / 7.5 / 9.5 / 10.5 / 11.5 / 12.5 / 13.5px） | 15 个（1/2/3/4/5/6/7/8/9/14px、50%、999px…） | 0.16s–0.9s + 26s 环境动画 |
| `styles.design.css` | 37 个（含 9 / 10.5 / 11.5 / 12.5 / 13.5px） | 5 个 | 0.15s–1.1s + 无限脉冲 |
| `styles.v3.css` | 19 个（11–62px） | 3 个（2px、11px、50%） | 0.15 / 0.18 / 0.22s |

v4 新增 `styles.v4.css`，把组件层收敛为：

- 字号阶梯：11 / 12 / 13 / 14 / 15 / 16 / 17 / 18 / 20 / 22 / 26 / 30 / 34 / 40 / 48 / 56 / 64px。
  组件只引用 `var(--fs-*)`，唯一字面量是根字号 `16px`。
- 行高：`1.2` 标题 / `1.5` UI / `1.7` 正文。
- 间距：4 / 8 / 12 / 16 / 24 / 32 / 48 / 64。
- 描边：1 / 2 / 3px，语义不变（纸面细线、监控分隔、红头/强调）。
- 圆角：结构件统一 `--rad-ui: 2px`；50% 只保留给头像、开关等真正的圆形件。
- 动效：120ms 反馈 / 180ms 弹层 / 280ms 页面入场；场景 26s 环境漂移不变。

### 1.3 三层如何继续分工

| 层 | 保留的材质/语义 | 共用部分 |
|---|---|---|
| `layer-shell` 红头文件 | 纸色、印章红、衬线标题、横线表 | 字号阶梯、4/8/12 间距、2px 圆角、120/180/280ms |
| `layer-op` 监控考勤 | 深底、荧光黄/绿、等宽小字、ID 卡 | 同上；卡片高度、按钮高度、焦点环一致 |
| `layer-life` 公告栏拼贴 | 软木底、便签、胶带、手写感 | 同上；便签不再旋转文字，胶带仍是图形 |

## 2. 尺寸自适应与清晰度

### 2.1 策略

1. **文字全部整数像素**：根字号 16px；断点只做阶梯（≤1180、≤900、≥1700、高≤700、高≤560），
   不用 `transform: scale()`、不用分数 `font-size`。
2. **布局用相对单位**：`minmax(0,1fr)`、`min()`、`clamp()` 只用于容器宽度/列数，不用于字号。
3. **窗口钳制到工作区**：启动时按 `screen.getPrimaryDisplay().workAreaSize` 计算初始尺寸；
   最小窗口从 1024×640 放宽到 960×540，覆盖 1920×1080 @200% 的逻辑视口。
4. **弹层不超出视口**：`overlay-wrap` 8px 内边距，`.modal { max-height:100% }`；
   关系板内部 `min-height:0` + 独立滚动。
5. **文字栅格**：`font-synthesis:none`、`-webkit-font-smoothing:auto`、`text-rendering:auto`；
   不再用合成斜体/合成粗体。
6. **小高度压缩**：≤560 高只压缩标题页留白、隐藏叙事段与装饰性侧栏，不把字号降到 11px 以下。

### 2.2 验证矩阵

以下矩阵的单元格是审计脚本报告的问题数（`0` = 无旋转/斜体/分数字号/缺字/溢出）：

| CSS 视口 \ 设备像素比 | 100% (1.0) | 125% (1.25) | 150% (1.5) | 200% (2.0) |
|---|---:|---:|---:|---:|
| 1024×640 | 0 | 0 | 0 | 0 |
| 1280×720 | 0 | 0 | 0 | 0 |
| 1920×1080 | 0 | 0 | 0 | 0 |
| 960×540（1920×1080@200% 的等效逻辑视口） | 0 | — | — | 0 |

物理分辨率换算后的真实场景也单独验证：

| 物理屏 / 缩放 | 逻辑视口 | 结果 |
|---|---|---:|
| 1280×720 @125% | 1024×576 | 0 |
| 1920×1080 @200% | 960×540 | 0 |

> 说明：1024×640 这类物理屏在 125% 以上时逻辑视口会小于 960×540
>（例如 1024@200% = 512×320），已低于桌面应用可用下限；v4 覆盖到
> 960×540（1920×1080@200%）这一现实最坏情况。

完整矩阵原始数据：[audit-matrix-summary.csv](logs/audit-matrix-summary.csv)。

- 全尺寸布局对比：[layout-plan-1024-1280-1920.png](screenshots/compare-v4/layout-plan-1024-1280-1920.png)
- DPI 局部放大对比：[dpi-text-crispness.png](screenshots/compare-v4/dpi-text-crispness.png)
- 真实 1920×1080@200%（960×540 CSS @2x）：`screenshots/real-1920-200b/`
- 真实 1280×720@125%（1024×576 CSS @1.25x）：`screenshots/real-1280-125/`

DPI 对比图的裁切方法：同一块 `330×160 CSS` 区域，100% 取 330×160 原生像素，
125% 取 412×200，150% 取 495×240，200% 取 660×320，再统一放大到 660×320 显示。
因此 100% 那一行是“数字放大”，看起来略软是放大造成的；200% 行是 1:1 原生像素。
实际窗口按各自 DPI 原生渲染，未发现分数字号或整层缩放导致的发虚。

## 3. 残留“歪字”的根因与修复

“歪”不是字体本身斜，而是旧版 CSS 通过 `transform: rotate()/skew()` 做的“手贴”效果，
在 v3 只覆盖了一部分，剩下的继续作用在文字上。

| 位置 | 修复前 | 来源 | v4 |
|---|---|---|---|
| 成绩单/假期/考试印章 | `rotate(-1.5deg)` | `.rp-stamp` | `transform:none` |
| 关系板标题 | `rotate(-0.35deg)` | `.modal.layer-life h2` | `transform:none` |
| 关系板 kicker | `rotate(-0.5deg)` 左右 | `.modal.layer-life .m-kicker` | `transform:none` |
| 关系板说明便签 | `rotate(-0.6deg)` | `.modal.layer-life .rp-note` | `transform:none` |
| 关系卡 | 每张轻微旋转 | `.rel-card:nth-child()` | `transform:none` |
| 回看便签 | `rotate(±0.5deg)` | `.bl-item:nth-child()` | `transform:none` |
| 标题骑缝章 | `rotate(-7deg)` | `.title-inner::after` | `transform:none` |
| 关系数值行 | 标签、进度条、数字三行 | `<span>` 内 `<i>` 是 block | grid 三列同一行 |
| 角色名 | 13.5px | v3 用 `13.5px` | 14px 整数 |
| `Esc` 键提示 | 10px | `.wb-home kbd` / `.home-fab kbd` | 11px |

另外处理了字体 fallback：

- `FlipsideTextSC` 对少量 UI 文案缺字（会回退到系统字体/衬线体，造成字形与基线不一致）。
- 已把可见文案替换为字体覆盖的写法：
  - `涣散` → `散乱`
  - `仓库` → `项目页`
  - `快捷键` → `组合键`
  - `波动` → `起伏`
  - `稍后重试` → `之后再试`
  - `外部链接` → `外部地址`
- 全局 `font-synthesis:none`，并让 `em/i` 不再使用浏览器默认斜体。

验证：修复后 1024×640 / 1280×720 / 1920×1080 × 100/125/150/200%，
以及真实 1920@200 的审计中，`skew / italic / fractional / missing-glyph` 均为 0。

## 4. 安装包图标白块

### 4.1 根因

不是安装包 exe 没有图标，而是**桌面快捷方式指向了一个不存在的 app.ico**：

- 升级到 v3 后残留的桌面快捷方式（来自更早安装版本）：`IconLocation = %LOCALAPPDATA%\Programs\flipside\app.ico,0`
- 但新版安装目录里没有 `app.ico`。
- 这是旧版安装器创建的快捷方式被 `keepShortcuts` 保留下来，新版安装时没有重建。
- 旧 `package.json` 没有设置 `installerIcon / uninstallerIcon`；electron-builder 的桌面快捷方式图标跟随 exe，
  并没有一个能单独修旧 `.lnk` 的 `shortcutIcon` 配置项。
- `build/icon.ico` 本身是好的：6 帧（16/32/48/64/128/256），SHA256 与
  `build/icon-source.ico` 完全一致，重打包没有被覆盖回默认图标。

### 4.2 修复

- `nsis.createDesktopShortcut: "always"`：升级时强制重建桌面快捷方式。
- `nsis.installerIcon / uninstallerIcon: "build/icon.ico"`：安装器/卸载器显式使用校徽。
- `extraFiles: build/icon.ico -> app.ico`：把 `app.ico` 也带进安装目录，兼容旧快捷方式。
- `build/installer.nsh` 的 `customInstall`：安装结束时用 `$INSTDIR\Flipside.exe` 重建
  桌面和开始菜单快捷方式，并调用 `SHChangeNotify` 刷新图标缓存。

### 4.3 验证

| 状态 | 桌面快捷方式 IconLocation | 图标文件存在 | app.ico 在安装目录 |
|---|---|---:|---:|
| 模拟 v3 残留 | `...\flipside\app.ico,0` | 否 | 否 |
| 装 v4 后 | `...\flipside\Flipside.exe,0` | 是 | 是 |

开始菜单快捷方式同样指向 `Flipside.exe,0`。安装包 exe 与安装后 exe 的
32px 关联图标均能提取出校徽（`screenshots/v4-icon/`）。

![快捷方式图标对比](screenshots/compare-v4/before-after-icon.png)

## 5. 安装进度条回退

### 5.1 根因

v3 使用的是「7z 包先解到临时目录，再复制到安装目录」的两段式：

1. NSIS 把内嵌 `app-64.7z` 解到 `$PLUGINSDIR`（进度 0→100）。
2. `Nsis7z::Extract` 解压（进度再次 0→100）。
3. `CopyFiles` 复制到 `$INSTDIR`（进度再次变化）。

用 Win32 `PBM_GETPOS` 直接读进度条（日志 `_workspace\logs\install-progress-v3.csv`），
v3 实际出现两次明显回退：

- `17694 → 8`（约 11.0s）
- `30000 → 18786`（约 13.6s）

### 5.2 修复

- `nsis.differentialPackage: false` + `nsis.useZip: true`：
  安装包改为 ZIP 载荷，`nsisunz::Unzip` 直接解到 `$INSTDIR`，去掉“临时目录 + 复制”阶段。
- `compression: "normal"`：避免 `-mx=9` 对 250MB 应用做极限压缩造成构建/安装时间过长。
- `customInstall` 只做快捷方式修复，不再引入额外解压阶段。

### 5.3 验证

同一探针读取最终 v4（`install-progress-v4-final.csv`）：

```
724ms   2639
2352ms  3125
3724ms  4931
5346ms  13056
10253ms 16944
10377ms 17431
14881ms 18958
14993ms 26597
15225ms 29722
```

单调递增，无回退；采样到 29722/30000 后安装器关闭并启动应用
（安装窗口销毁后探针读到 0/0，不属于安装阶段）。

代价：ZIP 载荷比 7z 大，安装包从 v3 的 121.2MiB 变为 v4 的 152.5MiB，
安装阶段约 16–33s（取决于磁盘与文件缓存）。换来的是一段连续、可预期的进度。

![安装进度对比](screenshots/compare-v4/install-progress-v3-v4.png)

## 6. 改动文件

- 新增 `src/renderer/styles.v4.css`：token + 跨层覆盖。
- `src/renderer/main.ts`：追加 `styles.v4.css`（最后加载）。
- `src/main/main.ts`：初始窗口钳制到 `workAreaSize`；最小窗口 960×540。
- `src/renderer/ui.ts` / `app.ts` / `views.ts`：缺字文案替换。
- `package.json`：图标、快捷方式、ZIP 进度修复。
- 新增 `build/installer.nsh`：强制重建快捷方式 + 刷新图标缓存。
- `scripts/capture-visual.cjs`：新增 `--audit`，输出跨屏一致性 JSON。
- 交付产物：`_workspace\build-output\Flipside-0.2.0-ui-v4.exe`
  （SHA256 `7FC478EE42A491784EF0F1E02BBF90EC089074D718DB947E76F5885512710AB9`）。

## 7. 复验命令

```powershell
cd "D:\DMGAME\The Other Side of the Prospectus\90_项目"

# 构建 + 审计（1280）
npm run build
npx electron scripts/capture-visual.cjs --dsf=1 --size=1280x720 --out=verify-1280 --audit

# 高 DPI 审计
npx electron scripts/capture-visual.cjs --dsf=2 --size=960x540 --out=verify-1920-200 --audit

# 重新打包
npm run package
```

审计 JSON 里 `count` 应为 0，`issues` 为空数组。

## 8. 边界说明

- 三层语言的颜色、材质、图案未改；只统一了底层尺寸与状态。
- 标题页骑缝章、成绩单红章仍保留红章造型，但文字不再旋转。
- 场景照片的 26s 漂移、雨雪动画属于氛围层，未纳入 UI 动效时长。
- 安装包从 7z 改为 ZIP 后体积约增大 31.3MiB（121.2MiB → 152.5MiB）；这是进度单调的代价。
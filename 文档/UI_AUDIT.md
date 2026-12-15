# 界面审计 · v3（2026-12-03）

审查范围：标题、周计划、事件对白与选项、结果反馈、期中/期末成绩单、考试检查点、结局、存档读档、设置、结局图鉴、关系网络、账本、回看、返回主界面确认、更新提示、假期选择。
审查方法：离屏 Electron 运行时测量（真实 DPR / 布局 / 计算样式）+ `software-ui-design/scripts/scan.mjs` 静态扫描 + 1280×720 与 1024×640 逐屏人工读图。
本文取代此前 v2 版审计结论。

## 结论

这次“发糊”不是单一配色问题，而是文字渲染链路的四个错误叠加：

1. Windows 上强制 `-webkit-font-smoothing: antialiased`，把所有文字从系统子像素抗锯齿降级为灰度抗锯齿，浅色纸面上表现为整体发灰、笔画变细。
2. 大标题请求 800 字重，但 Flipside Text SC 只有 400/500/600 三档，浏览器合成粗体；第二行还用 `color: transparent + 1.2px text-stroke` 做空心字，1x/1.25x 下边缘必然发毛。
3. 全屏颗粒层位于所有文字之上并使用 `mix-blend-mode: multiply`，文字被卷进混合，进一步发灰。
4. 大量分数字号（49.92 / 13.5 / 153.6px）与模态 `scale()` 入场动画，让文字在非整数像素上重采样。

修复后重新测量：标题 50px / 600 字重，`font-smoothing: auto`，DPR 1 / 1.25 / 1.5 / 2 下设置弹层 `clientHeight = scrollHeight = 586`（删除重复小标题后），无溢出裁切。

功能层另外修掉三处硬伤：设置开关同时显示“开启/关闭”、系统信息路径按字符硬断、1024×640 周计划网格第 4 行钻到页脚下面。

## 运行时证据

| 项目 | 改动前 | 改动后 |
|---|---|---|
| 窗口内容尺寸 | 1280×720 | 1280×720 |
| `webContents.zoomFactor` | 1.0 | 1.0 |
| `devicePixelRatio`（实测档位） | 1 / 1.25 / 1.5 / 2 | 1 / 1.25 / 1.5 / 2 |
| `body` 计算样式 | `-webkit-font-smoothing: antialiased` | `auto` |
| 大标题 | 49.92px / 800 | 50px / 600 |
| 标题第二行 | 透明填充 + 1.2px 描边 | 实心印章红 |
| 颗粒覆盖层 | `#stage::after`，multiply | 已移除 |
| 设置系统信息 | 11px + `word-break: break-all` | 12px，路径独占一列，必要时才换行 |
| 设置弹层高度 | 底部“返回”被裁，需滚动 | 586 / 586，无溢出 |
| 场景照片 | `scale(1.04→1.07)` 持续漂移 | 原始尺寸 cover |
| 文字 transform / 分数字号异常 | 21 处 | 13 处（仅图片滤镜） |

证据：
- 四档缩放整页：[100%](../_workspace/screenshots/clarity/1x-title.png) / [125%](../_workspace/screenshots/clarity/1.25x-title.png) / [150%](../_workspace/screenshots/clarity/1.5x-title.png) / [200%](../_workspace/screenshots/clarity/2x-title.png)
- 四档缩放汇总图：[clarity-scales-title.png](../_workspace/screenshots/compare/clarity-scales-title.png)
- 标题 4× 局部前后对比：[clarity-crop-title.png](../_workspace/screenshots/compare/clarity-crop-title.png)
- 系统信息 4× 局部前后对比：[clarity-crop-help.png](../_workspace/screenshots/compare/clarity-crop-help.png)
- 原始测量数据：[clarity-report.json](../_workspace/logs/clarity-report.json)

> 说明：沙箱主显示器为 100%，125/150/200% 通过 Chromium `Emulation.setDeviceMetricsOverride` 设置 `deviceScaleFactor` 复现，文字栅格化路径与 Windows 系统缩放一致；四档截图均保留原始像素，未做二次拉伸。

## 评分

| 维度 | 改动前 | 改动后 | 说明 |
|---|---:|---:|---|
| 任务清晰度 | 3/4 | 4/4 | 设置开关不再二义；主操作统一。 |
| 层级与密度 | 2/4 | 3/4 | 计划页信息密度仍高，但主次稳定。 |
| 状态完整性 | 2/4 | 3/4 | 补齐开关、空档、锁定、悬停、焦点；加载态仍靠骨架。 |
| 交互与键盘 | 3/4 | 4/4 | 焦点环统一，Esc/方向键保留，开关可键盘操作。 |
| 视觉系统 | 2/4 | 3/4 | 纸面/夜间/公告栏三层收敛为一个强调色。 |
| 内容与可访问性 | 2/4 | 3/4 | 正文 ≥12px，对比度见表；仍有装饰性 11px 标签。 |
| 合计 | 14/24 | 20/24 | — |

关键对比度（实测）：墨字/纸 16.02:1；次级字/纸 5.16:1；夜间灰字/面板 5.08:1；暖灯黄/夜间面板 9.03:1；印章红/纸 6.66:1。均达到正文 4.5:1。

## 问题清单

### P0 · 阻断阅读

- `src/renderer/styles.base.css:52`、`src/renderer/styles.design.css:255-256` — 全局 `-webkit-font-smoothing: antialiased` + `text-rendering: optimizeLegibility`。Windows 上强制灰度抗锯齿，浅底细字整体发灰。改法：`auto`，仅保留字距/字重控制（`styles.v3.css:18`）。
- `src/renderer/styles.design.css:792-818` — 大标题请求 800 字重，第二行 `color: transparent` + `-webkit-text-stroke: 1.2px`，而字体只有 400/500/600。合成粗体 + 空心描边在 1x/1.25x 下边缘发毛。改法：`font-synthesis: none`、统一 600、第二行实心红（`styles.v3.css:667`）。
- `src/renderer/styles.design.css:292` — `#stage::after` 颗粒层覆盖全部文字且 `mix-blend-mode: multiply`，文字参与混合后发灰。改法：移除覆盖层（`styles.v3.css:29`）。

### P1 · 严重

- `src/renderer/views.ts:917-925`（原分段按钮）— “自动检查更新”用开启/关闭两个并排按钮，同一时刻两个状态词都可见，用户无法一眼确认当前值。改法：单一 `role="switch"` + “已开启/已关闭”文字（`styles.v3.css:421`）。
- `src/renderer/styles.design.css:3898-3903` — 系统信息 11px、`word-break: break-all`，路径在任意字符处断行，出现“孤字”。改法：路径单独成列，12px，`word-break: normal`（`views.ts:1008`、`styles.v3.css:2162`）。
- `src/renderer/styles.design.css:3853-3910` — 设置弹层在 720 高下内容高于容器，底部“返回”被裁。改法：压缩分区、更新区两栏、底部操作吸底（`styles.v3.css` 设置段）。
- `src/renderer/styles.design.css:1566` — `.plan-screen` 没有 `grid-template-rows`，卡片内容把 grid 行撑高，1024×640 下第 4 行钻到页脚下面。改法：`grid-template-rows: minmax(0, 1fr)` + `.plan-main { overflow: hidden }`（`styles.v3.css:953-956`）。
- `src/renderer/styles.design.css:2985-2986`、`3552`、`3569` — 模态用 `panelIn` 的 `scale()` 入场，测量到 0.99 矩阵；缩放入场期间文字被整体重采样。同时背景 `backdrop-filter: blur(4px)` 让整页看起来发糊。改法：只做位移+透明度，去掉背景模糊（`styles.v3.css:492-530`）。

### P2 · 一般

- `src/renderer/styles.base.css` 全文件 — 238 处 <12px 声明（示例 `:327`、`:392`、`:440`、`:494`）。渲染层已被 v3 覆盖，但静态扫描仍会报；建议后续清理旧层。
- `src/renderer/styles.base.css:164-165`、`3289-3295` — 场景图 `scale(1.04)→1.07` 持续漂移，等于整张照片在反复重采样。改法：`transform:none; animation:none`。
- `src/renderer/styles.design.css:809-818` — 标题页“04”也是空心描边，在照片上边缘发毛。改法：移除（`styles.v3.css:690`）。
- `src/renderer/views.ts:865/968/1036/1056`（原样）— 存档、设置、结局图鉴、回看的 kicker 与 h2 语义重复。改法：删除重复 kicker。
- `src/renderer/styles.design.css` 账本/存档空状态 — 虚线框视觉上像输入框。改法：空状态只用文字 + 左侧细线（`styles.v3.css` `.save-empty`）。
- `src/renderer/styles.design.css:4248` 一带 — 关系卡 4 列 + 旋转 + 浅蓝说明条，信息挤且颜色体系跳脱。改法：3 列、去旋转、公告纸色说明条（`styles.v3.css` 关系段）。
- 成绩单脚注整块浅灰底、考试分数整块描边 — 都像输入框。改法：左侧细线 + 大字号（`styles.v3.css` `.rp-note` / `.cp-score`）。

### P3 · 打磨

- 中文小标签使用 0.14–0.32em 大字距，连续读三行会累。改法：内容区归零，字距只留给拉丁文小标签。
- 纸面页红色主按钮 + 红标签 + 红顶线同时抢注意力。改法：主按钮改墨黑，红色只做印章/标签/选中态。
- 标题右侧竖排字压在亮树叶上对比不足。改法：窄暗色渐变底 + 1px 投影（不做模糊阴影）。
- 成绩单使用斑马纹，像 Excel 模板。改法：去掉斑马纹，只保留横向细线。
- 更新提示的发布说明区整块描边，容易误认为可输入。改法：保留为只读说明区，弱化边框。

## 静态扫描

命令：`node …/scripts/scan.mjs src --json`

| 级别 | 数量 |
|---|---:|
| P0 | 0 |
| P1 | 0 |
| P2 | 262 |
| P3 | 115 |

P2 中 238 条是旧层 `tiny-text`（`styles.base.css` 为主），另有 `hardcoded-hex` 112、`eyebrow-class` 19。扫描是静态的，无法感知 v3 的层叠覆盖；渲染验收以 1280/1024 截图与计算样式为准。P0/P1 为 0。

## 仍保留的取舍

- 1024×640 周计划只能完整显示 3 行（9 张卡），第 4 行以渐隐提示可滚动；这是 16 个选项与 640 高度的硬冲突。
- 结局图鉴 22 项、关系网络 8 人，在 720 高下都需要内部滚动。
- 设置页在 640 高下若启用更大字号会轻微滚动，底部“返回”已吸底，不会被裁。

以上取舍均已写入交付报告的“主观评价”。

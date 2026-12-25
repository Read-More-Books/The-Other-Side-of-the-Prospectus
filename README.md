# The Other Side of the Prospectus · Flipside

《The Other Side of the Prospectus》（产品名 **Flipside**）是一款八学期叙事生活模拟游戏：玩家在八个学期里安排每周计划、应对事件与关系、经历考试与假期，走向不同的大学结局。本仓库包含可运行的 Electron 桌面端源码、数据、测试与设计文档。

> **当前快照：2026-12-25 · `v1.3.3`。** 版本以 [`源码/package.json`](源码/package.json) 为准。`源码/README.md` 是 0.1.0 时期的历史说明，里面的目录名、数量与发布包路径已经过时，请以本页和交接文档为准。

## 从这里开始

| 目标 | 入口 |
| --- | --- |
| 接着开发：先看现状、验证结果与未落地提案 | [`文档/开发交接_2026-12-25.md`](文档/开发交接_2026-12-25.md) |
| clone 后安装、构建、打包 | [`文档/构建与发布.md`](文档/构建与发布.md) |
| 看游戏流程、存档、UI 的实现入口 | [`源码/src/`](源码/src/) · [`源码/tests/`](源码/tests/) |
| 看设计分册与历史报告 | [`文档/`](文档/)（先读下面的“文档怎么读”） |

## 快速开始

目标平台是 Windows 10/11 x64；需要 Node.js 22.12 或更高版本（含 npm）。PowerShell：

```powershell
git clone https://github.com/Read-More-Books/The-Other-Side-of-the-Prospectus.git
cd "The-Other-Side-of-the-Prospectus\源码"
npm ci            # 按 package-lock.json 安装依赖（本次实测 357 个包）
npm run dev       # 编译主进程，启动 Vite(5173) + Electron
npm run verify    # 数据校验 + 类型检查 + 全量 Vitest
npm run build     # 数据校验 + 类型检查 + 主进程/preload + 渲染层产物
npm run smoke     # 构建后用 Electron 真实 IPC 跑流程（需要可用桌面环境）
npm run package   # electron-builder 生成 release/Flipside-<version>.exe
```

`npm ci` 后即可运行 `verify` / `build`，不需要先有 Electron 运行时。首次执行 `npm run dev`、`npm run smoke` 或 `npm start` 时，Electron 45 才会按需下载 Windows 运行时到 `node_modules/electron/dist/`（本次实测约 239 MB，不随仓库分发）。

2026-12-25 在远端提交 `fa818a6` 的全新克隆里复验（Windows、Node v26.15.0、npm 11.21.3）：`npm ci` 成功（357 个包）；`npm run verify` 通过（24 个测试文件、165 条测试）；`npm run build` 四步通过。`npm run smoke` 的构建阶段通过，但 Electron 在当前自动化环境启动即以 `-2147483645` 退出，需在可用的 Windows 桌面终端补跑；`npm run package` 本次未重跑。详见[交接文档的验证记录](文档/开发交接_2026-12-25.md#5-验证记录本机实测)。

## 源码导览

应用集中在 [`源码/`](源码/)；依赖与构建产物不入库，安装后生成。

| 路径 | 内容 |
| --- | --- |
| [`源码/src/core/`](源码/src/core/) | 游戏规则：`engine.ts` 流程与事件调度、`conditions.ts` 条件求值、`nodeRules.ts`、`buildings.ts`、`rng.ts` |
| [`源码/src/renderer/`](源码/src/renderer/) | 原生 TypeScript 渲染层与样式：`main.ts`、`app.ts`、`views.ts`、`planDesk.ts`、`desk3d.ts`、`art.ts`、`audio.ts` 等，`assets/` 是随仓库发布的字体与美术 |
| [`源码/src/data/`](源码/src/data/) | 可直接改的 JSON：`events.json`、`events-later.json`、`plans.json`、`relations.json`、`endings.json`、`nodes/`、`invitations/` 等；`schema.ts` / `index.ts` 负责载入 |
| [`源码/src/main/`](源码/src/main/) · [`preload/`](源码/src/preload/) · [`shared/`](源码/src/shared/) | Electron 主进程（窗口、原子写存档、设置、更新检查）、`contextBridge`、共享类型与存档迁移 |
| [`源码/tests/`](源码/tests/) | 24 个 Vitest 文件。统一模拟口径在 `tests/helpers.ts` 的 `simulate()`，覆盖引擎、节点、关系、存档、确定性、渲染等 |
| [`源码/scripts/`](源码/scripts/) | `validate-data.ts` 数据校验、`smoke.cjs` 桌面冒烟、截图与数值扫描工具；具体命令看 `package.json` |
| [`源码/tools/desk_props/`](源码/tools/desk_props/) · [`源码/prototype/`](源码/prototype/) | 3D 桌面道具构建/校验；早期可运行原型与报告（历史参考） |
| [`tools/validate-invitations.mjs`](tools/validate-invitations.mjs) | 邀约制独立校验器，当前未接入 `npm run verify` |
| [`文档/`](文档/)、[`源码/README.md`](源码/README.md) | 设计提案、审计/平衡报告与历史快照；旧文档中的数字不一定是当前值 |

## 当前状态速览（2026-12-25）

- **可验证的基线**：`npm run validate:data` 通过，当前数据为 177 个事件、19 个周计划、43 门课程、15 个角色、14 个场景、8 个学期、48 个窗口、27 条账本、22 个结局、13 件道具、38 张节点卡。
- **结构通过不等于内容收尾**：校验同时报告 157 条非阻断警告（如选项“支配解”），`src/data/content-todo.json` 列出 32 条待写正文；这些不会阻断 `npm run verify`。
- **最新三份文档不是同一进度**：[`50`](文档/50_时间选择与周计划安排_界面设计_v1.md) 是纯设计提案；[`51`](文档/51_时间选择_邀约制_规格_v1.md) 只有首节点的邀约数据与独立校验器，渲染和结算未实现；[`52`](文档/52_场景调度条款_v1.md) 是条款稿，文档自述未改引擎或数据。
- **仓库不包含**本地依赖、安装包、旧版本、过程截图、约 1.4 GB 的 `素材/` 与 `_workspace/` 中的 Blender 草稿；不要从干净 clone 中期待它们。游戏构建所需的已跟踪资产在 `src/renderer/assets/` 与 `src/data/` 等源码路径内。

## 文档怎么读

1. **要改代码或继续排期**：先读 [`开发交接_2026-12-25.md`](文档/开发交接_2026-12-25.md)，再读 [`统一内核与基线落带.md`](文档/统一内核与基线落带.md) 了解统一模拟口径、测试基线与已知口径问题（其中部分数字是 2026-12-11 的历史快照）。
2. **要动内容**：看 [`04_事件与文本设计规范.md`](文档/04_事件与文本设计规范.md)、[`41_全局触发判定机制_三层随机与抽卡约束.md`](文档/41_全局触发判定机制_三层随机与抽卡约束.md) 与 `源码/src/data/schema.ts`；改完运行 `npm run verify`。
3. **要改界面/系统**：最近的相关提案是 `50`–`52`，注意它们尚未全部落地；视觉基线见 [`DESIGN_SYSTEM.md`](文档/DESIGN_SYSTEM.md)。
4. **旧材料**：`文档/` 中编号 00–11 的分册与多份 `Flipside_*`、`第*波_*报告`、旧版 `源码/README.md` 属于调研、历史方案或阶段报告；遇到与当前代码/校验输出冲突，以代码、数据校验和最新交接为准。

## 协作约定

- 只改与当前任务相关的文件；`node_modules/`、`dist*/`、`release/`、`*.exe`、`素材/`、`旧版本/`、`临时/`、`_workspace/` 等已由 `.gitignore` 排除，不要为提交文档强行纳入大二进制。
- 文本文件由 [`.gitattributes`](.gitattributes) 统一按 LF 检出；源码纯度测试也兼容已有的 CRLF 工作区，不要删除该策略。
- 提交前至少运行 `npm run verify`；涉及构建或发布时另跑 `npm run build` / `npm run smoke` / `npm run package`，并在交接或提交说明中区分实测与未测。

# Flipside · The Other Side of the Prospectus（Electron 桌面端）

> [!IMPORTANT]
> **历史快照，部分内容已过时。** 本文保留作 0.1.0 时期垂直切片的流程、设计取舍与开发记录，其中 `release/Flipside-0.1.0.exe`、`90_项目/`、旧事件/计划数量等已不代表现状。当前版本、目录、启动与验证命令请看[根目录 README](../README.md)，接手开发请看[开发交接 · 2026-12-25](../文档/开发交接_2026-12-25.md)，数据/测试现状以 `npm run verify` 输出为准。

从「大一上垂直切片」扩展为可完整跑完四年的框架：8 个学期、128 个教学周、每周 3 个时间槽（S1/S2 自由计划 + S3 窗口/系统补位）、48 个互斥窗口、28 条延迟结算账本、6 类关系、节点考试、22 个软结局与多周目收集。

> 当前状态：**系统框架已全部铺满并跑通；除大一上原有内容外，后续剧情文本大多是占位文本**。数值与流程可运行，但不代表最终叙事质量。

- 安装版 exe：`release/Flipside-0.1.0.exe`（NSIS 安装包，安装后启动约 0.5s）
- 启动耗时与参考对照：`../30_美术与视听/STARTUP_PERF.md`
- 源码：完整 TypeScript 工程，未压缩、未混淆
- 存档版本：v4，支持从 v1–v3 迁移

---

## 1. 当前内容口径

| 内容 | 数量 | 状态 |
| --- | ---: | --- |
| 学期 | 8 | 实装 |
| 教学周 | 8 × 16 = 128 | 实装 |
| 每周时间槽 | 3（S1/S2 自选，S3 窗口/情报/系统补位） | 实装 |
| 事件 | 176（大一上 64 个原事件 + 后续 7 学期各 16 个占位） | 大一上为正式内容，其余占位 |
| 周计划 | 16 | 实装 |
| 课程 | 37（每学期 4–6 门） | 大一上 4 门沿用原内容，其余占位 |
| 互斥窗口 | 48 | 数据与结算实装，文本占位 |
| 延迟结算账本 | 28 | 判定/三节点批量结算实装，文本占位 |
| 关系类型 | 6 | 实装 |
| 节点考试 | 6（四级、六级、考研模拟、秋招、考研初试、春招） | 可运行占位流程 |
| 软结局 | 22 | 判定与优先级实装，正文占位 |
| 假期过渡 | 7（寒假/暑假） | 实装 |
| 经历条目 | 12 类 | 实装 |

---

## 2. 源码结构

```
90_项目/
├─ package.json                 # 依赖、脚本、electron-builder 配置
├─ tsconfig.json                # 全量类型检查（含测试）
├─ tsconfig.main.json           # 主进程 / preload 编译配置
├─ vite.config.ts               # 渲染层构建（minify 关闭）
├─ vitest.config.ts             # 单元测试 / 无头回归
├─ README.md
├─ build/                       # 应用图标
├─ scripts/
│  ├─ validate-data.ts          # 构建期数据校验入口
│  ├─ smoke.cjs                 # Electron 真实 IPC 冒烟（跑完四年）
│  ├─ capture-visual.cjs        # 1x / 2x 离屏截图（DPI 对比）
│  ├─ extract-legacy-data.mjs   # 一次性：旧版原型数据抽取
│  ├─ extract-art.mjs           # 一次性：旧版 SVG 美术抽取
│  └─ make-icon.mjs             # 零依赖生成 ico/png
├─ src/
│  ├─ main/                     # 主进程：窗口、IPC、原子写存档
│  │  ├─ main.ts
│  │  ├─ saveStore.ts
│  │  └─ jsonStore.ts
│  ├─ preload/preload.ts        # contextBridge：window.gameHost
│  ├─ shared/
│  │  ├─ gameTypes.ts           # 全量类型：学期/窗口/账本/关系/结局
│  │  ├─ saveFormat.ts          # v4 存档协议、归一化、迁移
│  │  ├─ settings.ts
│  │  └─ ipc.ts
│  ├─ core/
│  │  ├─ engine.ts              # 八学期流程、3 槽、窗口、账本、关系、考试、结局
│  │  ├─ conditions.ts          # 条件 DSL 求值（窗口/账本/结局共用）
│  │  └─ rng.ts                 # mulberry32 + Box–Muller
│  ├─ data/                     # 所有剧情与数值（可直接编辑）
│  │  ├─ events.json            # 大一上 64 事件
│  │  ├─ events-later.json      # 大一下～大四下 112 个占位事件
│  │  ├─ filler-event.json
│  │  ├─ plans.json             # 16 个周计划
│  │  ├─ semesters.json         # 8 学期、课程表、GPA 上限、期中期未周
│  │  ├─ courses.json           # 37 门课程
│  │  ├─ windows.json           # 48 个互斥窗口
│  │  ├─ ledgers.json           # 28 条延迟结算账本
│  │  ├─ endings.json           # 22 个软结局
│  │  ├─ holidays.json          # 7 个寒/暑假过渡
│  │  ├─ checkpoints.json       # 6 个节点考试
│  │  ├─ experiences.json       # 12 类经历
│  │  ├─ relations.json         # 6 类关系、联系动作、张力参数
│  │  ├─ characters.json        # 15 个角色与关系类型
│  │  ├─ scenes.json
│  │  ├─ config.json            # 初始数值、基线、组上限、内容计数
│  │  ├─ schema.ts              # zod schema + 引用完整性
│  │  └─ index.ts               # 汇总为 gameData
│  └─ renderer/
│     ├─ index.html
│     ├─ main.ts
│     ├─ app.ts                 # 阶段路由、操作、自动存档、平台调用
│     ├─ views.ts               # 标题/计划/事件/成绩单/假期/考试/结局/账本/关系
│     ├─ dialogue.ts
│     ├─ ui.ts
│     ├─ audio.ts
│     ├─ art.ts                 # 原创场景/立绘/图标装配
│     ├─ assets/                # 12 张场景插画 + 10 张角色立绘（2x）
│     ├─ styles.css
│     ├─ styles.base.css
│     └─ platform/adapter.ts
├─ tests/
│  ├─ data.test.ts              # 计数、schema、引用完整性
│  ├─ engine.test.ts            # 四年跑通、GPA 封顶、确定性、窗口/关系
│  ├─ save.test.ts              # 原子写、坏档、v3→v4 迁移
│  └─ helpers.ts
├─ dist/                        # 渲染层构建产物
├─ dist-electron/               # 主进程 / preload 构建产物
└─ release/                     # 便携 exe
```

分层约束不变：

- 主进程只负责窗口、文件与系统能力。
- 渲染层只调用 `src/core`，平台能力一律经 `adapter.ts` → preload。
- `src/core` 不依赖 Electron / DOM / 文件系统，可脱离界面测试。
- BrowserWindow 使用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。

### 视觉与 DPI

当前视觉方向是「暖纸档案 / ARCHIVE PAPER」：纸面底纹、档案卡片、排片表式周计划、字幕式对白，配合四个学年的强调色（琥珀 → 青 → 紫 → 珊瑚）形成时间推进感。标题与正文使用自带授权字体 Flipside Display / Flipside Text SC（见 `src/renderer/assets/fonts`），不依赖系统字体回退。

- **场景**：12 张 2x 插画（校门、宿舍、教室、图书馆、食堂、操场、社团、机房、办公室、校外、家、线上），按 `time` 做昼夜调色，按 `weather` 叠加雨/雪粒子。
- **角色**：10 张 2x 立绘，以「CHARACTER STILL」电影剧照框呈现；立绘有呼吸、进出场；表情通过色调层区分。
- **动效**：场景视差、天气粒子、立绘呼吸、状态条缓动、成绩/GPA 数字滚动、场景与面板转场；`prefers-reduced-motion` 或设置里的减少动态会关闭持续动画。
- **DPI**：`#stage` 铺满窗口，**没有** `transform: scale`；文字由系统按物理像素排版，矢量图标随字号清晰，位图统一 2x。窗口可自由缩放，F11 或顶栏按钮切换窗口/全屏。
- **验证**：`npm run capture:visual` 会以 100% 与 200% DPI 离屏截图，输出到 `release/captures/`；`compare-dpi.png` 是同一逻辑区域的 1x 放大 vs 2x 原生对比图。

---

## 3. 系统说明：已实装 vs 占位

### 真正实装

- **八学期推进与继承**：每学期 16 周、期中/期末、7 个寒暑假过渡；状态、关系、经历、账本、GPA、flags/counters、随机状态全部跨学期继承；学期 GPA 上限随学期抬升（3.30 → 3.95）。
- **3 槽规则**：每周 S1/S2 由玩家选两个计划（同组不能双选），S3 可用于参与一个窗口、花一周打听情报，或由系统补位。
- **48 个互斥窗口**：按互斥组上限参与；前置条件、情报等级（Lv.0–3）、错过后果、效果、经历产出全部走数据；窗口结束未处理会在周结算时执行错过后果。
- **信息差**：部分窗口 `baseInfo: 0`，只显示“？？？”；必须用 S3 打听一次以上才能参与，情报等级决定显示多少细节。
- **28 条延迟账本**：条件在学期末自动判定入账，统一在大三下、大四上、毕业三个节点批量结算；结算可改状态、flags、计数器、GPA 修正、金钱与经历。
- **6 类关系**：室友/同学/社团/导师/家人/恋人；每周按联系频率与亲密度衰减，家人长期不联系加压，恋人持续积累张力；张力过阈值会引爆并留下冲突 flag，后续道歉/低张力可触发和解；每个角色每周可主动联系一次。
- **经历账本**：经历条目有类型、投入周数、等级、证据、简历权重与过期学期。
- **节点考试占位流程**：四/六级、考研模拟、秋招、考研初试、春招均有报名 flag、指标加权、随机项、通过线、结果页和 effects；读档一致。
- **22 个软结局**：按 priority 顺序判定，支持 `all/any/not/flag/metric` 条件；毕业统一结算后进入结局；结算记录会进入结局图鉴。
- **多周目**：结局页可开新周目，按已收集结局数提供自信/金钱继承；结局收集持久化在本机。
- **存档 v4**：版本迁移、原子写、`.bak` 恢复、三手动档 + 自动档；v3 单学期档迁移后会落到大一上并补齐窗口/关系/账本结构。
- **无头回归**：4 年全流程、20 个种子、128 个事件不重复、GPA 封顶、读档重放一致、坏档/迁移。

### 只是占位 / 仍需内容生产

- **大一下到大四下的剧情**：`events-later.json` 是 7 × 16 个通用占位事件（普通周、电话、图书馆、争执等模板变体），只保证流程与选项可跑，不是正式剧情。
- **后续学期课程**：`courses.json` 后半部分是占位课程名与初始值；课程机制是真的，内容需要替换。
- **48 个窗口的文案**：标题、描述、情报文本、错过文本多为占位；效果与条件是真的。
- **28 条账本的叙事**：条目名/条件/结算效果已接入，正文是速写；部分计数器（如 `jobApply`）还没有事件持续写入，属于待补内容。
- **22 个结局正文**：判定、优先级、图鉴、周目继承是真的；结局正文是占位速写。
- **节点考试**：没有真实题目、听力、面试内容；只有“指标 + 随机 + 通过线”的可运行结算占位。
- **关系动作与时间槽**：联系动作限制“每人每周一次”，但不占用 S1/S2；规格里“深聊占 S1、共同完成占 S2”的时间耦合尚未实现。
- **假期**：7 个过渡段的选项与效果实装，文本为占位；没有独立假期小游戏。
- **美术/音频**：已替换为 2x 原创插画与立绘（12 场景 + 10 角色）；但立绘只有单张基础表情，表情差异靠色调层，不是逐表情重绘；场景是静态插画 + CSS 昼夜/天气调色与粒子，不是逐场景四季手绘。音频仍是 WebAudio 合成，无配音或正式 BGM。插画由生成式工具产出，风格统一但细节仍需人工复检。
- **数值平衡**：已做 20 个种子的四年回归，但未做大规模玩家测试；默认自动策略容易错过毕设窗口而触发“延毕”，这是流程真实但平衡仍需调。

---

## 4. 改内容：只动 JSON

### 4.1 事件（`events.json` / `events-later.json`）

事件结构新增 `semesterId`：

```json
{
  "id": "E2-01",
  "semesterId": "s2",
  "title": "普通的一周",
  "weeks": [1, 16],
  "scene": "classroom",
  "time": "day",
  "weather": "clear",
  "lines": [{ "who": "旁白", "text": "..." }],
  "choices": [
    { "text": "把进度往前赶一点", "effects": { "study": 6, "energy": -4 }, "result": "..." }
  ]
}
```

- 每个学期至少 16 个事件；`semesterId` 必须存在于 `semesters.json`。
- `weeks` 是学期内周区间；若某周没有匹配事件，引擎会退回到本学期未触发事件，避免重复。
- `forced` 保留但不再驱动期中/期末（考试是独立阶段）。

### 4.2 学期（`semesters.json`）

新增学期只改这个文件（以及 `config.content.semesters`）：

```json
{
  "id": "s2",
  "index": 1,
  "name": "大一下",
  "courseIds": ["math2", "english2", "physics", "data", "pe2"],
  "gpaCap": 3.55,
  "masteryCap": 12,
  "midtermWeek": 8,
  "finalWeek": 16
}
```

- `index` 必须连续（0 起）；引擎按 index 推进。
- 每学期 4–6 门课程，课程 id 必须存在于 `courses.json`。
- 学期数变化时同步 `config.content.semesters`，并在 `holidays.json` 为除最后学期外的每个学期提供过渡。

### 4.3 窗口（`windows.json`）

```json
{
  "id": "W5-03",
  "semesterId": "s5",
  "startWeek": 1,
  "endWeek": 3,
  "title": "秋招提前批",
  "group": "G-F",
  "baseInfo": 2,
  "requires": { "metric": "counter.internshipCount", "gte": 1 },
  "effects": { "counter": { "offers": 1 }, "flags": { "jobSearch": true } },
  "missEffects": { "flags": { "earlyJobMissed": true } },
  "missText": "提前批结束，你还没有投简历。"
}
```

- `group` 必须在 `config.windowGroupLimits` 中有上限；同组窗口按学期计数。
- `baseInfo` 0–3；0 表示默认不可见。
- `requires` 使用统一条件 DSL（见 4.8）。
- `effects` / `missEffects` 支持状态、关系、flags、counter、经历、账本、GPA 修正。

新增窗口只需增加数组项并同步 `config.content.windows`，无需改代码。

### 4.4 账本（`ledgers.json`）

```json
{
  "id": "L10",
  "title": "考研启动太晚",
  "recordCondition": {
    "all": [
      { "metric": "counter.kaoyanProgress", "lt": 30 },
      { "metric": "semester.index", "gte": 6 }
    ]
  },
  "settleAt": "seniorFall",
  "effects": { "counter": { "kaoyanProgress": -20 }, "pressure": 8 },
  "text": "别人开始二轮复习时，你还在补基础。",
  "visibleToPlayer": "partial"
}
```

- `settleAt` 只能是 `juniorSpring` / `seniorFall` / `graduation`。
- 每学期期末自动判定 `recordCondition`，满足则入账；到对应节点批量结算。
- 新增条目只需增加数组项并同步 `config.content.ledgerEntries`。

### 4.5 结局（`endings.json`）

```json
{
  "id": "ending_baoyan_local",
  "title": "本校保研",
  "priority": 4,
  "condition": { "flag": "baoyan" },
  "body": ["..."],
  "giveup": ["..."],
  "tags": ["baoyan"]
}
```

- 按 `priority` 从小到大判定，第一个命中的生效；最后一个 `{ "all": [] }` 作为兜底。
- 条件可引用 `gpa`、`credits`、`failedCount`、`counter.*`、`rel.<id>.<field>`、`silent.<id>`、`tension.<id>`、`semester.index`、`flag.*`。
- 新增结局只需增加数组项并同步 `config.content.endings`。

### 4.6 假期（`holidays.json`）

每个非最后学期一条，`afterSemesterId` 指定学期；`options` 为 2–4 个过渡选择。新增/修改选项不需要改代码。

### 4.7 节点考试（`checkpoints.json`）

- `semesterId` + `week` 指定触发周；事件结算后进入。
- `registrationFlag` 可控制是否报名；未报名会走缺考结果。
- `base + Σ(metric × weight) + 正态随机` 得到分数，`outcomes` 按 `minScore` 从高到低匹配。
- 这是占位流程，可替换为真实题目/面试系统。

### 4.8 条件 DSL 与效果

条件：

```json
{ "all": [ ... ] }
{ "any": [ ... ] }
{ "not": { ... } }
{ "flag": "baoyan", "value": true }
{ "metric": "counter.offers", "gte": 1 }
```

指标前缀：`stat.`、`rel.<角色>.<affection|trust|reliance|tension>`、`counter.`、`silent.<角色>`、`tension.<角色>`、`semester.index`、`flag.`，以及 `gpa`、`semesterGpa`、`credits`、`failedCount`、`maxAffection`、`minAffection`、`maxTension`、`maxSilentWeeks`、`avgAffection`、`week`、`runNo`、`ngPlus`。

效果字段：

| 字段 | 说明 |
| --- | --- |
| `study` / `english` | 学习点 / 英语掌握 |
| `energy` `pressure` `focus` `selfTrust` `boundary` `money` `sleep` | 六状态与睡眠债 |
| `rel` | 好感增量，键为角色 id |
| `relFields` | 信任/依赖/张力等四维增量 |
| `flags` / `unflag` | 剧情标记 |
| `counter` | 通用计数器（四级分、offer、科研、实习、考研进度等） |
| `experience` | 写入经历账本：`{ id, level, weeks, evidence }` |
| `ledger` | 直接记录账本条目 |
| `gpaDelta` | 修正累计 GPA |

### 4.9 关系（`relations.json` / `characters.json`）

- `characters.json` 的 `type` 必须是 6 类之一；`relatable` 控制是否出现在关系面板。
- `relations.json` 定义每类的每周衰减、近距离修正、联系宽限期、张力参数与联系动作。
- 联系动作 `rel` 为四维增量；`requires` 使用条件 DSL。

### 4.10 数值（`config.json`）

- `initialStats` / `initialRelations` / `baseline` / `autoSlot` / `windowGroupLimits` / `newGamePlus` 均可改。
- `content` 是内容计数，用于校验实际数据数量；增删内容时同步修改。

---

## 5. 重新构建与打包

完整步骤见 [构建与发布](../文档/构建与发布.md)。常用命令（在 `源码/` 目录执行）：

```powershell
npm install
npm run build      # 数据校验 + 类型检查 + 主进程/preload + 渲染层
npm test           # 单元 / 无头回归测试
npm run smoke      # Electron 真实 IPC 跑完四年
npm run capture:visual  # 1x/2x 截图到 _workspace/screenshots/，并生成 compare-dpi.png
npm run package    # release/Flipside-<version>.exe（NSIS 安装包，版本取自 package.json）
```

如果 Electron 二进制下载慢：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm install
node node_modules/electron/install.js
```

改完数据至少运行：

```powershell
npm run validate:data
npm test
```

校验会检查：学期/事件/窗口/账本/结局/课程/角色/场景/经历 id 不悬空，每学期 4–6 门课、至少 16 个事件，48 个窗口的组与引用，28 条账本的结算点，22 个结局优先级等。

---

## 6. 存档与迁移

- 目录：`%APPDATA%\Flipside\saves\`（首次启动会从旧的 `%APPDATA%\大学四年\` 复制一次）
  - `auto.json`、`slot-1.json` ~ `slot-3.json`、`*.bak`
- 当前 `saveVersion = 4`；`normalizeState` 补齐八学期字段。
- v1（无 rngState）→ 派生稳定种子；v2/v3 单学期档 → 落到大一上（index 0），补齐窗口/关系/学期记录。
- 原子写：临时文件 → `fsync` → `rename`；主文件损坏自动读 `.bak`；损坏/未来版本不会崩，只返回可展示错误。
- 旧版 8 个结局的图鉴记录不会自动映射到 22 个新结局；新结局按 id 重新收集。

---

## 7. 已知边界

- 除大一上外，剧情/窗口/账本/结局正文是占位，不是可发布叙事。
- `events-later.json` 由模板生成，正式制作时应逐条替换。
- 节点考试没有真实题目；秋招/考研只做占位结算。
- 关系联系动作不占 S1/S2；规格中的时间耦合待实现。
- 部分账本计数器（如 `jobApply`）尚无入口，条件可能永远不触发。
- 默认自动策略容易错过毕设窗口，触发“延毕”；数值与窗口提示仍需调优。
- 便携 exe 未签名；SmartScreen 可能提示未知发布者。
- 初始窗口 1280×720、最小 1024×640，可自由缩放；`#stage` 铺满窗口、无等比 `transform: scale`，支持 F11 / 顶栏按钮切换全屏。无自动更新、云存档、成就、多语言、手柄。
- 美术已替换为 12 张场景 + 10 张角色 2x 插画（表情靠色调层与呼吸动效区分）；音频仍为 WebAudio 合成，无配音与正式 BGM。

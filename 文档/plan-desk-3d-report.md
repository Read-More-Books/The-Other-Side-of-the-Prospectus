# 周计划 3D 桌面底图 · 验收报告

- 版本：Flipside 0.6.0
- 日期：2026-12-04
- 模型：`desk_warm_3d.glb`（Blender 导出，Y-up）
- 环境：Windows 10 19045 · Electron 45.5.0 / Chrome 156 · 硬件加速开启 · 1280×720 与 1024×640 两档

## 1. 实现要点

- `src/renderer/deskScene3d.ts` 用 Three.js 加载 GLB，替换原分层视差底图；上层 DOM（计划面板、底部三槽托盘、地点标签、道具入口）全部保留。
- 六个分类物件与场景实体一一映射，射线拾取命中即打开原计划面板：
  - 书堆 → `Book_stack_group`（学业）
  - 软木板 → `Cork_board_face/back` + `Board_pin_0..3`（人际）
  - 泡面杯 → `Noodle_cup_group`（生计）
  - 闹钟 → 根节点下全部 `Alarm_` 前缀（生存）
  - 耳机 → `Headphones_group`（自我）
  - 台历 → `Calendar_group`（窗口）
- 悬停/激活用克隆材质的暖色自发光（0xffa257，强度 0.22 / 0.42）做可见反馈，浮层标签随 3D 投影实时对齐。
- 光照不使用导出灯光：GLTF 灯光全部隐藏，引擎内重布 Hemisphere + 台灯 SpotLight（暖光桌面光池）+ 点光 + 窗外冷色 DirectionalLight + 房间补光，ACESFilmic tone mapping。
- 渲染按需：`invalidate()` 只调度单帧；静止时不跑常驻 rAF；平移/悬停/尺寸变化才重绘。
- 场景单例：模块级共享 handle，排期重渲染只把 canvas 重挂到新 `.world`，不重复解析 5.9MB GLB。
- 兜底：WebGL 不可用时直接保留原分层视差图；GLB 加载失败或 `webglcontextlost` 时移除 canvas、去掉 `has-3d` 并回落，功能不受影响。
- 加载顺序：先显示原视差底图，3D 首帧就绪后再 420ms 淡入，无白屏。

## 2. 性能（150 帧逐帧 `gl.finish()` 实测）

| 分辨率 | 帧数 | 总耗时 | 平均 FPS | 最低 FPS | P95 FPS | 平均帧耗 | 最差帧耗 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1280×720 | 150 | 1672 ms | 89.7 | 68.5 | 85.5 | 11.15 ms | 14.6 ms |
| 1024×640 | 150 | 1698 ms | 88.4 | 77.5 | 81.3 | 11.32 ms | 12.9 ms |

- 两档均稳定高于 60fps；渲染 buffer 固定 1280×720 设计坐标，`pixelRatio = 1`。
- 静止状态实测 `frames` 计数仅 3（进入、缩放、截图触发），无常驻渲染循环。

## 3. 显存与场景规模

| 项目 | 数值 |
| --- | --- |
| draw calls | 649 |
| triangles | 126,632 |
| textures | 3 |
| geometries | 490 |
| 估算 VRAM | 9.45 MB |

- 未触发贴图/阴影降级；GLB 内 3 张贴图按需上传，材质 shared 后仅一份。
- 若后续需进一步降显存，可在 `deskScene3d.ts` 的 `createDeskScene` 中降低 `pixelRatio`（当前 1）或关闭阴影（当前未启用实时阴影）。

## 4. 加载

| 项目 | 数值 |
| --- | --- |
| GLB 源文件 | 5,883,352 B（5.61 MiB） |
| 构建产物 | `assets/desk_warm_3d-BM1l7FXS.glb`，5,883.35 kB |
| 场景加载（1280） | 122 ms |
| 场景加载（1024） | 148 ms |

- 加载期间显示原视差图，首帧完成才淡入，无白屏。
- GLB 走相对路径 + `blob:` CSP 白名单，内嵌贴图在 Electron `file://` 下正常。

## 5. 键鼠流程验证

三种模式均 `mouseOk = true`、`keyboardOk = true`：

- 鼠标：点击书堆 / 泡面杯 / 台历均打开对应计划面板（“书堆 / 学业”“泡面与零钱 / 生计”“台历 / 窗口”）；拖拽平移生效（pan 到 1.0），物件标签同步移动；悬停态截图可见暖色高亮。
- 键盘：
  - Tab 依次聚焦 books → headphones → calendar；
  - Enter 打开面板；
  - ↑↓ 在计划行间移动；
  - 1 / 2 / 3 分配主计划、副计划与窗口位（窗口位提示“窗口位只放窗口安排，点台历选择”）；
  - Backspace 删除主计划并把副计划提升（`backspacePromoted = true`）；
  - R 重置平移（`panReset = 0`）；
  - Esc 关闭面板（`escapeClosed = true`）。
- 回落模式（`webgl: false`）：控制台输出“3D 底图不可用，保留多层视差”，拖拽/键盘流程同样通过，`panState = null` 且视差 `--pan` 正常。

## 6. 包体积

| 产物 | 大小 |
| --- | --- |
| `release/Flipside-0.6.0.exe` | 165,462,701 B（157.8 MiB） |
| `release/win-unpacked/resources/app.asar` | 25,667,931 B |

- 相对上一版 `Flipside-0.5.0.exe`（165,375,336 B）：**+87,365 B（+0.05%）**。
- 相对更早的 `Flipside-0.4.0.exe`（163,514,870 B）：**+1,947,831 B（约 +1.86 MiB）**，其中 GLB 5.61 MiB 经 NSIS 压缩后净增有限。
- 构建产物：`main-*.js` 1,624.29 kB（gzip 326.83）、`main-*.css` 290.51 kB（gzip 57.04）、`desk3d-*.js` 25.77 kB（gzip 8.02）。

## 7. 验收命令与结果

| 命令 | 结果 |
| --- | --- |
| `npm run verify` | 数据校验 177 事件通过；typecheck 通过；117/117 测试通过 |
| `npm run smoke` | SMOKE PASS（6 物件、13 建筑/59 地点行动、存档版本 7、返回确认、结局页、自动存档） |
| `npx electron scripts/plan3d.cjs --capture` | mouseOk / keyboardOk true，89.7 fps |
| `npx electron scripts/plan3d.cjs --capture --size=1024x640` | mouseOk / keyboardOk true，88.4 fps |
| `npx electron scripts/plan3d.cjs --capture --fallback` | 回落视差层，mouseOk / keyboardOk true |

## 8. 产物位置

截图（`_workspace/screenshots/`）：

- `plan3d-1280x720-plan.png` / `-hover.png` / `-arranged.png` / `-final.png`
- `plan3d-1024x640-plan.png` / `-hover.png` / `-arranged.png` / `-final.png`
- `plan3d-fallback-1280x720-plan.png` / `-arranged.png` / `-final.png`

原始数据（`_workspace/perf/`）：`plan3d-1280x720.json`、`plan3d-1024x640.json`、`plan3d-fallback.json`

安装包：`90_项目/release/Flipside-0.6.0.exe`

## 9. 备注

- 首次 `npm run package` 在 CI 环境下因 Electron 下载请求 600s 超时失败；改用本地 Electron 目录（`--config.electronDist=node_modules/electron/dist --publish never`）离线打包成功，产物一致。
- 已知非本任务问题：无。

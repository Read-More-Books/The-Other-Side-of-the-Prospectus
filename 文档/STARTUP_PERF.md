# Flipside 启动性能与窗口对照报告

日期：2026-12-02 · 版本：0.1.0

## 1. 测量方法

- 指标：从 `Start-Process` 发起，到主窗口 `MainWindowHandle != 0` 且标题出现的时间。
- 方式：PowerShell `Stopwatch`，每 20ms 轮询；每次测完强制结束进程；间隔 1s 再测。
- 次数：3 次取平均（参考游戏 2 次）。
- 说明：该指标是“窗口首帧可见”的近似值；窗口出现后仍可能继续加载场景与立绘，前后两组使用同一口径。
- 环境：Windows 10 x64，同一台机器，同一 Electron 版本（45.5.0）。

## 2. 实测结果

| 对象 | 包型 | 单次耗时 (ms) | 平均 (ms) |
| --- | --- | ---: | ---: |
| 参考《高三最后300天》 | Steam 安装目录 | 597 / 472 | **534** |
| Flipside 1.0.0（改前） | portable 单文件 | 10506 / 10458 / 10806 | **10590** |
| Flipside 0.1.0（改后） | NSIS 安装版 | 615 / 468 / 453 | **512** |

结论：

- 改前 → 改后：**10.59s → 0.51s，快 95.2%，约 20.7 倍**。
- 改后与参考游戏同级别（512ms vs 534ms）。
- 改前每次启动后 `%TEMP%\UniversityFourYears` 均不存在，确认 portable 每次启动都重新解包、退出即清理；这是 10s 的主要来源。

## 3. 参考游戏拆包对照

拆包位置：`D:\DMGAME\ClearLoveLA\高三最后300天\resources\app.asar`（824,403,882 字节）。

### 3.1 窗口参数（`desktop/main.cjs`）

- 未使用 `frame:false` / `titleBarStyle` / `titleBarOverlay`。
- `backgroundColor:'#18221f'`、`autoHideMenuBar:true`、`show:false`、`removeMenu()`。
- 默认 `setFullScreen(true)`，靠全屏避开原生标题栏；窗口化时仍是系统标题栏。
- `ready-to-show` 后再 `show()`。

### 3.2 启动流程

- 单窗口直开，无 splash。
- 创建窗口前同步加载最多 101 个存档、Steam 初始化、成就回填。
- 使用 `sendSync` IPC（渲染进程会阻塞等待主进程）。

### 3.3 打包

- Steam 安装目录分发，不是 portable；启动无解包。
- `asar:true`，`app.asar` 824MB，主 exe 245MB；另有 `app.asar.unpacked`。
- 资源以 webp 为主（683 个 webp / 82MB），但仍有 553MB PNG。

### 3.4 它比我们好的地方

1. **安装式分发**：没有每次启动解包，直接决定启动量级。
2. **深色 `backgroundColor` + `show:false` + `ready-to-show`**：避免白闪。
3. **全屏默认**：窗口化白条问题被绕开（但不是通用解法）。
4. **webp 资产**：同尺寸下显著减小包体与解码压力。
5. **单实例锁、窗口尺寸持久化、禁用刷新/DevTools、阻止外部导航**。

### 3.5 不适合我们的地方

1. **Steamworks / Steam Overlay / AppID 授权**：涉及平台与授权，我们的离线桌面版不需要。
2. **824MB asar / 245MB exe**：Phaser + 553MB PNG 的体量；我们当前 asar 仅 8.4MB，不应照搬。
3. **全屏唯一默认**：我们是窗口化叙事游戏，全屏会破坏多任务习惯。
4. **窗口创建前同步读 101 个存档**：把 I/O 放进关键路径，不应借鉴。
5. **`sendSync` IPC**：会阻塞渲染进程，我们继续用异步 `invoke`。

### 3.6 我们采纳的做法

- 改为 **NSIS 安装版**，不再 portable 每次解包。
- 图片转 **WebP**（22 张，8.02MB → 4.24MB，-47%）。
- 标题背景 `fetchpriority=high` + eager；场景/立绘 `loading=lazy` + `decoding=async`。
- 旧存档迁移改为**后台异步**，存档 IPC 读取前 `await dataReady`，不阻塞首帧。
- 保留 `show:false` + 深色 `backgroundColor` + `ready-to-show`。
- 增加单实例锁。
- **不照搬全屏**；改为 `frame:false` 自绘标题栏，窗口化也没有白条。

## 4. 顶部白条处理

- 根因：Windows 原生标题栏/边框，不是网页内容。
- 处理：`BrowserWindow({ frame:false })` + 40px 自绘标题栏：
  - 左侧 `FLIPSIDE / CAMPUS ARCHIVE` 品牌与拖拽区（`-webkit-app-region: drag`）。
  - 右侧最小化 / 最大化 / 关闭，均为真实 `<button>`，带 `aria-label` 与焦点环。
  - 双击品牌区/拖拽区最大化；右键品牌区或 `Alt+Space` 弹出系统菜单（还原/最大化、最小化、关闭）。
  - 关闭按钮走原有 `close` 事件，仍会触发渲染层保存确认。
  - `#stage` 整体下移 40px，不再与窗口控件重叠。
- 证据：`release/captures/window-frame-0.1.0.png`（真实窗口抓取）、`release/captures/1x-title.png`（渲染层）。

## 5. 版本与产物

- `package.json` version：`0.1.0`；目标：`nsis`；artifact：`Flipside-${version}.exe`。
- 产物：`release/Flipside-0.1.0.exe`
  - 大小：126,250,267 字节
  - SHA256：`0C2917839164DB25147DE47487D086BC2E565D472BFFD9C0977B899E15B2437B`
- asar：8,436,329 字节；内含 22 张 webp、0 张 jpg。

## 6. 复现命令

```powershell
# 构建与打包
npm run package

# 静默安装到测试目录
release\Flipside-0.1.0.exe /S /D=D:\DMGAME\flipside-test

# 计时（安装版）
$exe='D:\DMGAME\flipside-test\Flipside.exe'
$sw=[Diagnostics.Stopwatch]::StartNew()
$p=Start-Process $exe -PassThru
while ($sw.Elapsed.TotalSeconds -lt 60) {
  $c=Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -match 'Prospectus' }
  if ($c) { break }
  Start-Sleep -Milliseconds 20
}
$sw.ElapsedMilliseconds
Get-Process Flipside | Stop-Process -Force
```

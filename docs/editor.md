# Lin 编辑与调试

在 Windows 工作区根目录运行以下命令。`just setup` 准备 SDK 和编辑工程，`just vscode` 会把锁定版本的 Lin 语言插件和本项目的游戏帧调试插件安装到当前 VS Code。

```powershell
just setup
just vscode
code godot_lin.code-workspace
```

工作区与独立 SDK 的语言服务都使用项目锁定的 Lin 0.21.3。Just 和语言服务代理为子进程设置 `LIN_TOOLCHAIN=local`，避免机器上的其他工具链接管编译和诊断。升级后运行 `just lin version` 与 `just test-editor tower` 核对当前工作区。独立工程直接运行 `just test-editor`。完成 `just setup` 后，打开 `thirdparty/godot-lin/godot_lin.code-workspace`，工作区指向游戏根目录。

## 改动源码

- 在框架工作区运行「新建游戏」，可选固定横屏 `landscape`、固定竖屏 `portrait` 和[自动横竖屏](framework.md#自动横竖屏) `auto`。默认选中横屏。该任务调用 `just new`。
- 在 `examples/tower/` 或 `games/<id>/` 编辑原始 Lin 文件。`bin/editor/` 的内容由工具生成。改动单个源码文件时，语言服务会接收尚未保存的内容。
- 在工作区安装调试扩展后，增删或重命名 Lin 文件、修改 `game.json` 或共享功能清单会触发编辑索引刷新。只刷新一个游戏用 `just index <id>`。其他游戏映射和当前未保存的文本会保留。
- 打开游戏内文件后执行工作区任务，扩展按文件选择游戏。编辑公共文件时用“Godot + Lin · 选择共享源码与规则版本”切换，选择保存在 `bin/editor/selection.json`。没有预选项目时从已有游戏中选择。
- 需要调用其他 Godot 类时，先在 `game.json` 的 `api_classes` 中加入类名，重新生成编辑工程，再构建目标。使用 F12 查看定义、悬停看签名、Ctrl+Space 补全。对明确导入的 `godot.ImageApi.` 等生成类，编辑器可直接从生成源码列出方法和签名。接收者不明确时转交 Lin 语言服务。
- 只有 [godot_lin.code-workspace](../godot_lin.code-workspace) 会设置仓库内的 `bin/tools/lin_editor.exe`。语言服务经[路径映射](../tools/editor/language.mjs)访问真实 SDK。不要手改生成副本。

## 调试游戏帧

1. 选择「Lin · 调试游戏帧」，在源码中找到 `OnTick` 函数声明。可设置该入口的行断点或 `OnTick` 函数断点。
2. 按 F5，确认游戏 ID。启动任务用 `just debug <id>` 生成独立的 Windows 工程。默认在入口暂停。
3. 用 F10 推进下一个逻辑帧，用 F5 继续。变量和监视窗口显示游戏快照。`debug_view` 数组的字段顺序要和游戏导出的快照一致。
4. 停止调试时，调试器会等待 Godot 返回实际退出码。进程 4 秒内没有响应会被终止。若已收到 Lin 宿主的 `LIN_EXIT`，会额外保留最多 4 秒给引擎清理。进程结束后即可重新构建。调试器支持帧边界暂停、读取快照和只读监视，暂不支持任意 Lin 语句断点、修改变量或执行表达式。

### 条件断点与诊断页

在 `OnTick` 入口添加条件断点。可比较 `Game` 的快照整数、`Services.ticks` 或 `Services.command`。例如 `Services.ticks >= 7`、`Game.life < 5` 或 `Services.command == 20`。命令断点记录命中命令，在下一帧边界停止。监视路径支持 `Game`、`Services`、`Pages`、`Log` 和下文的五个诊断作用域，不能执行任意代码。游戏的 `OnCommand` 入口按模板保留 `if DebugBuild() { EditorCommand(op) }`。

调试窗口按 F3 显示或隐藏安全区、世界与操作区、最后触点和缓存等信息。停止时仍可看到布局。`just native-debug tower OnCommand` 通过可用的 LLDB 调试 Windows 固定 DLL，`just native-debug tower --check` 做一次函数入口和调用栈检查。可用 `LIN_LLDB` 指定本机 LLDB。当前工具链的函数体行表不足以保证语句单步，LBC 和 WASM 也没有在这个流程下验证源码单步。

### 调试面板与监视

使用 `just debug tower` 或 VS Code 的「Lin · 调试游戏帧」。在游戏窗口按 F3 检查布局，F4 依次打开下表的四个面板。事件和对象池面板可按 PageUp、PageDown 翻页。暂停在帧边界时依然可以翻页，按 F3 关闭面板。开发预览 `just dev` 有独立的 F4 网络检查，普通发行包不包含编辑器面板。

| 面板 | VS Code 只读监视示例 | 如何解读 |
|---|---|---|
| Performance | `Performance.game.p95` | 逻辑回调最近 120 次样本的 P95，单位微秒 |
| Memory & capacity | `Memory.cache_bytes`、`Memory.reserved_bytes`、`Capacity.entities.peak` | 横条表示当前占用，白线标出峰值。占用达到 90% 或已有拒绝记录时显示橙色。缓存和在读预留分开统计。仅当 `Memory.static_available` 为真时解读 Godot 静态内存数值，不能据此计算进程总内存 |
| Events & timers | `Events.pending`、`Events.listeners`、`Events.timers` | 依次列出待处理通知、订阅和计时器，保留作用域与操作码，省略消息载荷 |
| Object pool | `Pool.busy`、`Pool.idle`、`Pool.reused` | 对照场景路径和父节点查找未归还的实例，检查它们是否仍有效 |

调试快照保留事件与对象池的前 8 行。游戏内可调用 `services.InspectEvents(page,size)` 和 `services.InspectPool(page,size)` 查询其他页，页号从 0 开始，每页 1 至 32 行。读取只生成诊断数据，不会取走通知或租借对象。按需调用，避免把诊断开销引入平时的每帧循环。

### 读懂调试耗时

`just debug` 的调试会话开启计时。F3 显示 P95，监视 `Services.timing_us.game.p95` 可读微秒值。各项分别保留最近 120 次采样的数据，`count` 为窗口样本数，`p50`、`p95`、`p99` 为最近秩分位数，`peak` 为启用以来的峰值。无样本时省略分位数。关闭再开启会清空历史。

| 字段 | 计时区间 |
|---|---|
| `layout` | 物理帧内屏幕测量与必要的重排 |
| `game` | 游戏的 `OnTick` 回调 |
| `network` | 传输队列与 WebSocket 轮询 |
| `updates` | 更新事务的轮询 |
| `asset` | 每次资源租用和分帧加载的推进，含依赖与缓存命中。推进内的租用会单独采样 |

这些计时会包含调用的子操作，不能相加估算整帧时长。它们没有统计 GPU、异步等待全程或单独的 GC 暂停。发行配置默认关闭计时。仅在检查快照或刷新诊断页时计算分位数。

## 保存后预览

```powershell
just dev tower
just dev tower --version 1
just dev tower --check
```

一次运行一条命令。`just dev` 为该会话生成隔离的 Windows 开发包和本机更新目录。修改 `resources/` 或 `hot/` 后连续保存会合并。单独修改一份配置时自动选对应版本，热规则默认使用最后一个版本，`--version` 可锁定。游戏确认激活后终端才显示耗时。编译失败或更早的构建已过期时保留原对局，配置更新只复用运行中游戏已经确认的规则。

- Excel 表由 [lin-xlsx-config](https://github.com/gmbytes/lin-xlsx-config) 导出。首次导出会生成 Lin 类型，预览自动重建并重新开始游戏。以后只改数据会保留当前对局和规则档位。新增表或修改字段类型后输入 `r` 回车重建。VS Code 工作区扩展监听生成的 Lin 源码，只有类型代码变化才刷新表索引。手动刷新可用 `just index <id>`。
- 安装工作区扩展后，保存 `ui_*.tscn`、`ui_*.lin` 或模块的 `controller.lin` 会触发索引刷新，同时更新 `bin/games/<id>/generated/ui/manifest.json`。空工程也能查到支持的控件、信号参数和共享页面。只刷新绑定时运行 `just gen-view <id>`，独立工程省略游戏 ID。详见[页面绑定](ui.md)。
- 固定源码、共享页面、场景和绑定变化需要重建，在终端输入 `r` 回车。输入 `q` 回车结束。开发会话独立于正式存档和 `bin/dist/`。
- 在有共享弹窗的项目中按 F4 开启本地网络检查。关闭页面即可取消。`--check` 也会运行同样一组请求，核对成功、超时、503 后重试、取消，再验证规则和资源激活。
- `just validate <id>` 检查静态资源路径、场景引用、依赖图与语言键。`just check --blank` 在临时目录创建并验证空工程。

## 升级后复查

`just test-editor <id>` 先用临时空工程回归 `@lin` 生成规则，包括重复导出、签名错误、继承与节点移动。随后启动真实 LSP 和 Godot 进程，验证版本、诊断、未保存编辑、撤销、补全、跳转、断点、单步、继续、暂停与退出。无窗口调试会在窗口过小时使用工程的预览尺寸。游戏可提供 `tests/host/editor_ui.lin` 验证真实信号和业务结果，详见[页面交互示例](ui.md#让编辑器验证操作结果)。若提示编译器版本不符，先执行 `just lin version` 与 `just editor`，再检查 VS Code 是否打开了工作区文件。

不传 ID 时，交互式终端会提示选择游戏。每个项目用 `tests/editor.json` 描述自己的源码、符号、监视值与可选的命令回放。`definition` 指定用于验证跳转和补全的服务符号，默认 `services.Host`。`just bench-editor <id>` 分别对补全、诊断和配置保存做一次预热及 50 次测量。声明 `preview_rule` 的游戏额外测量规则保存。用例修改隔离副本，实际预览终点为运行进程确认激活。`bin/reports/<id>_*.json` 保留原始毫秒值、失败数和各分位数。若出现未确认的更新则停止该项，避免把后续样本混入统计。

### 本机实测

2026-12-19 在 Windows x64、Core i5-14400、Godot 4.8 Standard 和 Lin 0.16.0 上执行两次 `just bench-editor tower`，分别记录修复索引前后的结果。每项预热一次，正式测量 50 次，时间单位为毫秒。

| 操作 | 修复前 P95 | 修复后 P50 | 修复后 P95 | 修复后 P99 | P95 目标 | 失败 |
|---|---:|---:|---:|---:|---:|---:|
| `godot.ImageApi` 静态方法补全 | 381.24 | 0.62 | 0.77 | 0.82 | 300 | 0 |
| 编辑缓冲区诊断 | 615.03 | 13.62 | 616.61 | 650.55 | 1000 | 0 |
| 配置写入至游戏确认 | 1054.09 | 1028.63 | 1044.32 | 1052.77 | 2000 | 0 |
| 可热更规则写入至游戏确认 | 3629.01 | 3597.25 | 3623.29 | 3628.59 | 5000 | 0 |

原先的文件头判断与 `godot_bindgen` 实际输出不一致，导致每次静态补全都发往语言服务。修复后编辑器直接读取当前工程生成的静态方法列表。测试单独检查索引命中，再与未修改的官方语言服务核对 78 项补全、前缀与签名。接收者有歧义或类定义不完整时仍由语言服务解析。这个结果只适用于已预热的静态 API 补全。诊断、配置和规则走各自的处理流程。

### Lin 0.13.1 历史记录

2026-12-18 在 Windows x86_64、Godot 4.8 Standard、Lin 0.13.1 上执行 `just bench-editor tower`。每项先预热一次，再取 50 次，表中时间单位为毫秒。

| 操作 | P50 | P95 | P99 | P95 目标 | 失败 |
|---|---:|---:|---:|---:|---:|
| `godot.ImageApi` 静态方法补全 | 1.44 | 2.23 | 2.54 | 300 | 0 |
| 编辑缓冲区诊断 | 17.24 | 1,114.42 | 1,316.85 | 1,000 | 0 |
| 配置写入至游戏确认 | 1,531.85 | 1,562.31 | 1,570.21 | 2,000 | 0 |
| 可热更规则写入至游戏确认 | 3,584.99 | 3,619.88 | 4,064.91 | 5,000 | 0 |

首轮同时运行了其他平台的验证，编辑缓冲区诊断的 P95 超过目标。停止其他构建后，单独复测语言服务 50 次，诊断 P95 为 880.04 毫秒、补全 P95 为 1.48 毫秒。并行构建时的诊断延迟仍需关注。

补全测试计入语言协议请求和响应。完整列表、前缀与方法签名已和原版 Lin 语言服务比对，当前类有 78 个方法。其他符号、悬停或冷启动耗时需另测。配置用例修改同一份文件的空白字符以触发资源摘要变化，规则用例交替修改和还原指定公式。两者包含文件事件、合并保存、构建、签名和运行中进程确认。所有数字只描述这次本机运行。

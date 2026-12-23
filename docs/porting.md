# 用同一框架接入自己的游戏

在根目录执行 `just setup`。`just check --api --blank` 隔离验证绑定与空工程，不向 `games/` 写入游戏。下文的 `my_game` 代表自己的[项目 ID](naming.md)。

建项完成后，独立工程先阅读 `thirdparty/godot-lin/framework_rules.md`，工作区游戏先阅读 `games/my_game/framework_rules.md`。这份[开发规范](framework_rules.md)与游戏源码一起维护，独立工程在首次恢复 SDK 前就能阅读。团队可以补充自己的约定。升级框架后，对照 `docs/framework_rules.md` 按需合并新版规范。

**独立目录**　要把游戏作为单独的项目维护，指定一个尚不存在的目录。下面的命令会生成带[SDK 版本锁](framework.md#独立仓库)的竖屏工程。

```text
just new my_game --orientation portrait --output ../my_game
cd ../my_game
just setup
just test-editor
just build
just run
```

在独立工程根目录用 Godot 打开 `godot/project.godot`。提交游戏源文件、场景和 `thirdparty/godot-lin/` 下的规范、SDK 版本锁、引导工具与版本包。`keys/`、`bin/` 和同步到 Godot 的框架产物仍由 Git 忽略。本页后续命令中的游戏 ID 在独立工程中可以省略。

**同一工作区**　希望与框架共用源码时，在框架根目录执行以下命令。

```text
just new my_game
just test-editor my_game
just build my_game
just run my_game
```

默认横屏 1920 × 1080 按宽度适配。用 `just new my_game --orientation portrait` 创建 1080 × 1920 的竖屏项目，按高度适配。已有项目用 `just migrate my_game` 只读比较配置和页面注册点，可传 `--orientation` 查看方向差异。保留 ID、包名和存档，修改前检查自己的 UI、场景和输入。使用 `just validate my_game` 复查引用。

运行时需要切换方向时，新建用 `just new my_game --orientation auto`，旧工程先跑 `just migrate my_game --orientation auto`。按差异启用 `ui_mount`，在 `game.json` 使用 `"display": {"orientation": "auto"}`，把 `project.godot` 的横屏基准、方向和传感器设置一并更新。对已有 `[input_devices]` 区段合并键值。按[布局快照](framework.md#自动横竖屏)重排控件后重新构建各端固定包。

用 `just validate my_game` 确认配置。出现 `Automatic rotation requires ui_mount` 时，检查 `features` 是否包含 `ui_mount`，并确认 `main.tscn` 已接入双根场景。切回固定方向时，若其他功能也用重力或加速度计，请保留相应传感器设置。

用 `just new` 直接创建空工程。默认只显示深色背景。`godot/main.tscn` 的 `UIRoot` 直接引用框架资源，游戏目录只维护自己的入口、状态、规则、场景和配置。日常使用 `just test-editor my_game` 验证源码跳转、调试与断点。独立项目用 `just test-editor`。

**新项目从版本 0 开始。** 随包代码放在 `game/`。`game/rules/game_logic.lin` 只提供用于首版更新自测的 `Revision()`。`hot/` 下各目录仅保留 `.keep`，发布规则修复时才添加版本文件。Tower 保留两个演示更新，用于验证切换与回退。

共用服务入口、页面生命周期和独立仓库升级见[框架手册](framework.md)。

| 顺序 | 相对于 `games/<id>/` 的位置 | 需要提供的内容 |
|---|---|---|
| 1 | `game.json`、`godot/project.godot` | 保持 ID 不变，填写标题、唯一 Android 包名、画布尺寸和预置版本。需要联网的 Android 项目在 `game.json` 设置 `"internet": true` 后重新导出。 |
| 2 | `godot/main.tscn`、`godot/features/<模块>/`、`game/features/<模块>/ui_*.lin` | 在 Godot 编辑场景，用[页面声明](ui.md)生成节点引用、信号与参数。 |
| 3 | `game/state/state.lin` | 定义 `Game`、长期不变的状态结构和 Godot 节点句柄。场景中存在的对象只保留运行时引用，落盘时写业务 ID。 |
| 4 | `game/bootstrap/main.lin` | 初始化、操作码和快照。纯业务放在 `game/features/<模块>/model.lin`，页面显示逻辑放在 `game/features/<模块>/ui_*.lin`。`game/bootstrap/` 和 `game/state/` 组装后共享源码根，相对路径不能重复。 |
| 5 | `game/rules/`、`hot/` | 初始规则和各版本覆盖。公共规则函数的名称、参数、类型、返回值在一个基线内保持兼容。 |
| 6 | `resources/` | 配置、纹理、音频、语言。档位 JSON 交给 `ValidateProfile`。Excel 配置由工具导出到游戏的 `bin/config`。 |
| 7 | `game/bootstrap/main.lin` 的 `RunSmoke`、`tests/` | 默认调用共享的 `CheckFramework`。新增玩法后补充自己的断言、控件触控、WASM 操作和更新用例。 |

`godot/addons/godot_lin/` 是构建工具同步的目录。修改源文件应在 `framework/`、游戏源码目录和 `framework/platforms/` 进行。工具只替换带 `.lin_generated` 标记的同步目录，避免覆盖手工内容。先关闭使用该游戏 DLL 的 Godot 编辑器，再重建固定包。

## 更新外部游戏

支持相对于框架根目录的路径和本机盘符路径。独立 SDK 工程只需传根目录，例如 `just update-framework "../我的游戏/client app"`。工具读取根目录的 `game.json` 并在副本中验证游戏。独立工程根目录禁用 `--apply`，正式升级请在该工程内按[版本锁流程](framework.md#独立仓库)操作。

如果把 `games/<id>/` 整个移出工作区，可直接指定含 `game.json`、`game/`、`hot/`、`resources/` 和 `godot/` 的目录，例如 `just update-framework ../client`。目录名可以和 `game.json` 的 `product` 不同。下文写回操作只用于这种单独移出的游戏目录。

在框架根目录运行。使用本地当前版本的框架和绑定，不自动拉取 Git。首次使用先执行 `just setup`。只对自己信任的游戏运行，因为验证会执行该游戏的代码。

```text
just update-framework "D:/games/client"
```

默认用独立测试密钥，在 `bin/games/` 的临时副本中检查引用、编译 Windows x64 固定包、导入场景并运行游戏自己的 `RunSmoke`。命令结束时清理副本。对比前后的构建输入及生成目录摘要，外部工程保持原样。成功记录保存在 `bin/reports/framework/<id>/`。其中 `verification.json` 标注当前 Lin 版本、本次结果和实际使用的绑定摘要，`native_test.log` 保存游戏自测日志。验证通过只说明游戏能用当前框架运行，应用更新还需匹配的开发密钥。

Godot 4.8 保存 `project.godot` 时可能省略默认横屏设置。`landscape` 允许省略 `window/handheld/orientation=0`。竖屏和自动转屏须显式配置，出现重复项或方向冲突时会报告差异。

准备写回时，先关闭该游戏和占用 DLL 的编辑器，再执行一条命令。

```text
just update-framework "D:/games/client" --apply
```

- 已有本地包需要原开发密钥，默认路径为框架工作区的 `keys/games/<id>/dev_signing_key.pem`。如果原密钥已单独保存在工作区的 `keys/` 下，可加 `--key-dir keys/clients/my_game` 指定目录。密钥不匹配时停止，保留原包。不要为绕过检查删除原公钥或改写签名。首次构建尚无生成目录的游戏时，可按普通构建规则创建本地开发密钥。
- 命令重新编译和自测，只替换 `godot/addons/godot_lin/`。不改游戏源码、场景、资源、存档和 SDK 版本锁。原有生成目录要有 `.lin_generated` 标记。遇到目录链接、构建期间的输入变更、签名或自测失败时停止。
- 原生成包备份在游戏目录的 `bin/framework_updates/<批次>/previous/`。每个批次带独立的 `.gitignore`，避免误提交备份。目录切换失败时尝试恢复原包。若需手动回退，请关闭编辑器，保留现有文件，将该批次的 `previous/addons/godot_lin/` 完整恢复至 `godot/addons/godot_lin/`，避免混用不同版本的 DLL 与资源清单。

## 已有游戏的画布和输入迁移

1. 运行 `just migrate my_game` 查看差异，在 `project.godot` 的 `[display]` 中设置 `window/stretch/mode="canvas_items"`、`window/stretch/aspect="expand"`。已声明 `display.orientation` 的游戏构建时会核对配置。缺少整个 `display` 字段的旧工程保留自身的项目设置。
2. 在 `game.json` 的 `features` 中加入 `ui_mount`。直接实例化 `res://addons/godot_lin/ui/mount/ui_root.tscn`，或像 [Tower HUD](../examples/tower/godot/features/battle/ui_hud.tscn) 那样继承这个场景。保留[六层名称与顺序](framework.md#挂载位置)。
3. 移除手工根缩放。`Input.px/py` 已转换为设计坐标，禁止重复除以 `Screen().scale`。用 `SceneInputAllowed()` 保护场景信号和未处理输入，按同一份 `FitWorld` 结果反算局部位置。参见[适配说明](plans/adaptive_ui.md)。
4. 旧 Web 与微信自编译模板需要更新 LinHost 的输入回调。按使用的引擎配置执行 `just web-engine full` 或 `just web-engine compact_2d`，再重新导出。Windows 和 Android 重新构建游戏库即可。
5. 运行 `just validate my_game`、`just test my_game`。自有测试应从实际控件读取坐标，覆盖窗口变化、弹窗拦截和拖动取消。

## 最小调用约定

[工程生成器](../tools/workspace/src/new_game.lin)写入三个基本入口，宿主在 Godot 主线程调用。操作和快照由游戏定义，保持双端一致。

```lin
fun NewGame(root: godot.Node, tables: ^cfg.Tables) -> ^Game
fun OnCommand(g: ^Game, op: I64, a: I64, b: I64) -> I64
fun ReadView(g: ^Game, kind: I64) -> List[I32]
```

- `NewGame` 接收 `LinHost` 和当前会话已校验的 `cfg.Tables`，默认将快照保存到 `Game.tables`。用 `game/bootstrap/main.lin` 中的 `ValidateTables` 添加业务约束。
- `OnCommand` 接受操作码和两个整数参数。启动时 `op=0` 要求返回非负数。页面使用生成的命名常量。框架保留 2100000000 以上的命令编号。
- `ReadView` 返回按 `kind` 区分的快照。空项目先提供当前档位和规则版本，添加玩法后同步更新 `game.json` 的 `debug_view` 和测试断言。
- 给需要导出的节点加 `@lin` 分组，在同名页面或控制器中定义回调。`just gen-view my_game` 检查生成结果。[Tower](../examples/tower/game/features/bag/controller.lin) 示范点击和详情传参。按下与松开分开的拖动手势见 [HudOnWindButtonDown 和 HudOnWindButtonUp](../examples/tower/game/features/battle/controller.lin)。
- [Tower 场景同步](../examples/tower/game/features/battle/view_actor.lin)用 `services.RentScene` 租借敌人和投射物，通过 `lease.Node()` 获取节点，离场时调用 `lease.Return()`。自行加载的资源需要配对释放引用。树上的节点可调用 `QueueFree()`，立即回收时先 `RemoveChild` 再 `FreeDetached`。
- 原生端使用 GDExtension C API，Web 和微信通过 Godot 模块调用 Lin WASM。强类型方法与动态调用共享节点 ID。`godot.V` 只在本次回调内借用。需要跨帧保存时调用 `Keep()`，用完后对返回的 `godot.Retained` 调用一次 `Release()`。

**旧项目迁移**　保留节点操作的 `import godot`，在使用服务的 Lin 文件中添加 `import services`。把 `godot.Log`、`godot.Emit`、`godot.PlaySound`、`godot.ReplyBytes` 等[服务方法](../framework/game/services/services.lin)的前缀改为 `services.`。绑定层独立使用无 GC 包，服务和热更新继续由宿主管理。运行 `just build <id>` 重建固定包，再生成匹配的新补丁。

## 生命周期

在 `godot/main.tscn` 中保留一个 `LinHost`。原生扩展与 Web 引擎都将节点回调送到[游戏会话入口](../framework/host/session.lin)。从 `game/bootstrap/main.lin` 实现 `OnReady`、`OnTick`、`OnInput`、`OnPause` 与 `OnStop`。

## 管理服务

迁移项目后先用 `just services <id>` 检查实际容量，再用 `just services <id> --stress` 验证高压下的拒绝、退订和归还。列表、分页、红点与单指手势可直接复用[通用组件](framework.md#虚拟列表分页红点和手势)，按钮与业务事件仍由项目定义。

[框架服务](../framework/game/services/services.lin)和[绑定](../framework/bindings/)使用 `@file:NoGC`，用固定容量队列和句柄跨帧保存数据。游戏源代码和 VM 边界可使用受管对象。每个游戏会话各自拥有事件、资源、音频、存档和更新状态。

在 Lin 文件中 `import services`。下表的函数均使用 `services.` 前缀。

| 功能 | 入口 | 约定 |
|---|---|---|
| 日志、诊断、事件 | `Log`、`LogPolicy`、`Emit`、`Listen`、`Unlisten`、`Schedule`、`CancelTimer` | 区分排队请求与立即调用，停止时释放监听。 |
| UI、流程、场景 | `ui.Open`、`ui.Close`、`ui.Back`、`services.EnterFlow`、`services.ShowScene` | 业务页面见 [UI 接入](ui.md)。 |
| 实体与声音 | `RentScene`、`PoolStats`、`TrimPool`、`PlaySound`、`Chime` | 通过 `entity.Node()` 访问实例，归还时调用 `entity.Return()`。再次租用时由游戏重置业务状态。对象池默认最多 64 项，可按项目配置。 |
| HTTP、下载、WebSocket | `Fetch`、`Download`、`Enqueue`、`CancelTransfer`、`ConnectChannel`、`SendText`、`DisconnectChannel` | 可排队 8 个下载，按优先级和先后顺序处理。下载校验 SHA-256，再以临时文件替换。 |
| 资源、配置、语言 | `ReadConfig`、`Translate`、`AcquireAsset`、`CacheStats`、`SetCacheLimit`、`TrimAssets` | 资源使用如 `textures/star` 的逻辑 ID，依赖和缓存见下文。 |
| 偏好和存档 | `WriteSetting`、`ReadSetting`、`Save`、`Load`、`SaveState`、`LoadRecord`、`Migrate` | 根值为 JSON 对象。`_lin_` 开头的槽位留给框架。主档校验失败时自动尝试备份。 |
| 版本与恢复 | `PullUpdate`、`CancelUpdate`、`RestoreUpdate`、`UpdateStatus` | 详见[签发和恢复](updates.md)。 |

**异步请求**　带 `reply` 参数时填正数操作码。返回 `true` 只表示请求已入队。每个会话默认最多排队 32 条，每条的三个字符串参数合计不超过 8192 字节。宿主后续调用 `OnCommand(g, reply, status, source)`。在回调内用 `services.ReplyValue()` 读取 Variant，或用 `services.ReplyBytes()` 读取字节，跨帧使用需单独持有并释放。普通服务成功为 1、失败为 0。HTTP 请求完成时返回状态码，本地错误可为负数。WebSocket 的 1、2、3 分别表示连接、数据、关闭。

**资源依赖**　在 `game.json` 中增加 `"asset_dependencies": {"config/level": ["textures/star"]}`。资源 ID 要与实际文件对应。构建和加载时检查缺失、重复、循环以及深度，单项最多 8 个直接依赖，链最长 16 层。缓存默认 24 MiB、32 个条目和 64 个持有句柄。用 [capacity 配置](framework.md#按项目设置-nogc-容量)调整定长数组，用 [PreloadAsync](framework.md#分帧加载与成组释放)分帧读取整组依赖。`AcquireAsset` 成功后通过 `lease.Read()` 取值，用完调用 `lease.Release()`。仍在使用的条目及依赖不能被淘汰。可参考[资源缓存](../framework/game/resources/cache.lin)和[服务测试](../tests/runtime/services.lin)。

## 规则和资源如何升级

1. 在 `game.json` 中按递增的整数版本声明 `profiles`。版本 0 对应固定包，`"data": "plain"` 对应 `resources/config/plain.json`。配置与语言使用 JSON，纹理使用 PNG、JPG、WebP，音频使用 WAV。资源 ID 为组名和不带扩展名的相对路径。
2. 六个规则模块是 `game_logic`、`game_battle`、`game_ui`、`game_skill`、`game_ai`、`game_hot_fix`。例如基线 `game/rules/game_ui.lin` 提供 `Radius`。在 `hot/game_ui/v0001.lin` 放入更新后的完整模块。版本 2 只改 AI 时会沿用版本 1 的 UI。原生补丁始终相对基线生成，版本 0 能直接升级到 2。内容一致的版本可以共用同一个补丁。
3. 为了同一套规则能生成预置版本，公开接口使用显式类型的普通函数，如 `pub fun Radius(streak: I64) -> I64 { ... }`。可用标量为 `I32`、`I64`、`U32`、`U64`、`Bool`、`F32`、`F64`。避免公开同名函数、`SelectProfile`、泛型或对象引用。状态布局、绑定、场景、启动层、初始规则变更需要重新构建固定包。
4. 调用 `ApplyProfile(g,2)` 切换内置版本并在 `OnProfile` 更新视图。状态结构与规则分离。切换规则时保留正在进行的游戏，重开游戏与清除存档另行处理。场景替换或升级安装需要由游戏实现存档迁移。

开发时用 `just dev <id>` 自动预览，或用 `just run <id> --watch` 手动监听。以下在另一个终端操作已有 v1 和 v2 的 Tower。新项目需先添加匹配的版本配置和实际改动。

```text
just patch tower --version 2
just patch tower --version 2 --resources-only
just patch tower --version 0
```

保留每次投放对应的固定二进制、`game.linmeta`（原生 LBC 目标）、`identity.json`、`fixed.sha256`、源码提交、编译器和签名材料。不同路径下从相同源码重编的二进制摘要可能不同。补丁应在匹配原版的构建目录内生成，避免在该目录直接覆盖正在维护的基线。私钥另行安全备份，不能放入源码包。

原生平台先构建相应目标，再用 `-p linux`、`-p android` 或 `-p android-arm64` 指定匹配的更新目录。Web、微信和 Apple 使用固定包内预置规则，只允许 `--resources-only` 生成更新。修改预置规则或版本集合后需重建该平台固定包。不应把 Windows 的 LBC 或清单交给其他目标。

本机测试密钥在 `keys/games/<id>/`。备份固定包及基线时单独保管相应密钥。

在 `game.json` 配置 `update_origin` 后，宿主先恢复本地缓存，再按游戏、目标、渠道与固定包摘要自动拼接下载目录。手动模式调用 `services.RestoreUpdate(100)`，收到回复后用 `services.PullUpdate(feedUrl,101)`，传入包含 `current.json` 的完整目录地址。部署及回滚顺序见[签发和恢复](updates.md)。

验证失败时保留现有版本。回滚也要签发更高序号的新指令。开发签名、`local` 渠道、下载域名、缓存配额和平台审核要求见[计划](plans/godot_lin_hot_update.md)。`just updates <id>` 使用本地回环测试缓存和回滚，`live` 使用临时规则测试运行中更新。接入自己的玩法后要同步维护测试所需的版本、规则函数和数据断言。

## 用 Tower 作为可选参考

[战斗代码](../examples/tower/game/features/battle/)与[地图](../examples/tower/game/features/battle/model_map.lin)直接保存在示例中。同一模块中的 `model.lin` 和 `model_*.lin` 保持纯 Lin。`controller.lin` 协调操作，`ui_*.lin` 和 `view_*.lin` 负责页面和场景。[地图编辑器约定](tower_maps.md)说明如何用 Godot 场景或 Lin 保存的数据提供关卡。`just verify-tower` 校验本地所有已存在的八波演示记录。需要单独复核本次验证的平台时，可运行 `just verify-tower -p windows,web,web-2d,wechat`。指定平台必须有日志，缺少日志、结果不完整或逐波数值不符都会失败。

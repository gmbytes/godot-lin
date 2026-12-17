# 用同一框架接入自己的游戏

在工作区根目录操作。先执行 `just setup`，再用 `just check --api --starter` 检查临时建项、编译和启动。临时目录在测试后清理。以下用 `forest_run` 表示新项目，按[命名约定](naming.md)换成自己的 ID。

```powershell
just new forest_run
just build forest_run
just test forest_run
just run forest_run
```

新项目只复制 [starter](../framework/templates/starter)，起始玩法是点击移动的星星。和 Tower 共用框架与平台目录，各自拥有源码、场景、包名、签名密钥、导出物和存档。可用 `just paths forest_run` 核对路径。新建后先确认能得分，再逐步换掉下列文件。

| 顺序 | 相对于 `games/forest_run/` 的位置 | 需要提供的内容 |
|---|---|---|
| 1 | `game.json`、`godot/project.godot` | 保持 ID 不变，填写标题、唯一 Android 包名、画布尺寸和预置版本。需要联网的 Android 项目在 `game.json` 设置 `"internet": true` 后重新导出。 |
| 2 | `godot/main.tscn`、`godot/main.gd` | 根场景、视图和输入，连接控制器与服务事件。同步修改 Lin 中的节点相对路径。 |
| 3 | `fixed/game_state/state.lin` | 定义 `Game`、长期不变的状态结构和 Godot 节点句柄。场景中存在的对象只保留运行时引用，落盘时写业务 ID。 |
| 4 | `fixed/game_bootstrap/main.lin` | 初始化、操作码、快照和数据迁移。其他固定 Lin 文件可放在对应的两个固定目录中，构建时合并到同一源码树，相对路径不能重名。 |
| 5 | `fixed/game_rules_base/`、`hot/` | 初始规则和各版本覆盖。公共规则函数的名称、参数、类型、返回值在一个基线内保持兼容。 |
| 6 | `resources/` | 配置、纹理、音频、语言。保持配置结构符合游戏的 `valid` 校验函数。 |
| 7 | `godot/tests/smoke.gd`、`tests/` | 替换起步游戏的断言、触摸坐标、WASM 操作和可选的热更用例。 |

`godot/framework`、`godot/packages` 与 `godot/addons/godot_lin` 是构建工具同步的目录。修改源文件应在 `framework/fixed/`、游戏源码目录和 `framework/platforms/` 进行。工具只替换带 `.lin_generated` 标记的同步目录，避免覆盖手工内容。先关闭使用该游戏 DLL 的 Godot 编辑器，再重建固定包。

## 最小调用约定

[Lin 示例](../framework/templates/starter/fixed/game_bootstrap/main.lin)定义三个入口，宿主在 Godot 主线程调用。操作码和快照由游戏自己定义，保持双端一致。

```lin
fun NewGame(root: godot.Node) -> ^Game
fun OnCommand(g: ^Game, op: I64, a: I64, b: I64) -> I64
fun ReadView(g: ^Game, kind: I64) -> List[I32]
```

- `NewGame` 接收挂在场景根节点下的 `LinHost`。例如 `root.GetLabel("../Score")` 获取同级 Label。`root.GetNode2D("../Target")` 获取移动节点。`SetText`、`SetPosition` 等返回成功标志。已经释放的对象需要重新绑定。实际接口见[生成的场景绑定](../plugins/godot-lin-binding/src/scene.lin)。
- `app.host.dispatch(0)` 重建实例状态并传入 `op=0` 刷新画面。首次启动要求返回非负数。`dispatch(1, x, y)`、`dispatch(2)` 在模板中分别表示点击和推进一帧。自定义操作和服务回复使用不同的正数区间，负数留给宿主。避免每个精灵每帧跨语言调用，优先批量传入操作和取回快照。
- `app.host.snapshot()` 返回默认 `PackedInt32Array`。可用非负 `kind` 区分界面、战斗和调试数据。模板中默认数组是横坐标、纵坐标、命中半径、得分、连击、逻辑帧号。负数通道供服务队列使用。
- 模板在 [NewGame](../framework/templates/starter/fixed/game_bootstrap/main.lin) 中将 `../Target/Hit` 的 `Pressed()` 连接到 `godot.Callable.New(root, 3)`。`op=3` 用 `GetPosition()` 读取实际坐标并复用计分逻辑。宿主重开会清理旧连接。用 `Disconnect` 可提前解除。信号有节点参数时，首个参数是本次会话的节点句柄。
- [Tower 敌人管理](../examples/tower/fixed/game_bootstrap/enemies.lin)展示了 `ResourceLoader.LoadPackedScene`、`Instantiate`、`Release` 和 `AddChild`。一次成功加载对应一次引用释放。树上的节点可调用 `QueueFree()`，立即回收时先 `RemoveChild` 再 `FreeDetached`。
- 原生端使用 GDExtension C API。Web 与微信每个页面一个 Lin 主实例。整数移动、可见性、禁用和 Label 文本写入可以批处理，返回成功表示已入队。同步读取会先执行先前写入。读取失败返回 `.None` 或零句柄，文本读取失败返回 `-1`。
- [生成的场景绑定](../plugins/godot-lin-binding/src/scene.lin)自身无 GC，裸构建使用 `*Utf8` 和字节数。字符串便利方法放在单独的 [hosted.lin](../plugins/godot-lin-binding/src/hosted.lin)。添加方法先改[配置](../plugins/godot-lin-binding/tools/bindgen/profile.lin)，补齐原生、WASM 调用和失效测试。运行 `just generate`、`just check --api`、`just binding-all` 和 `just binding-scenes`。

**旧项目迁移**　保留节点操作的 `import godot`，在使用服务的 Lin 文件中添加 `import services`。把 `godot.Log`、`godot.Emit`、`godot.PlaySound`、`godot.ReplyBytes` 等[服务方法](../framework/fixed/lin_services/services.lin)的前缀改为 `services.`。绑定层独立使用无 GC 包，服务和热更新继续由宿主管理。运行 `just build <id>` 重建固定包，再生成匹配的新补丁。

Godot 的启动代码可以从[完整场景](../framework/templates/starter/godot/main.gd)缩减。以下节选展示顺序，`valid` 和 `on_release` 的实现在该场景中。

```gdscript
const Runtime = preload("res://framework/game_bootstrap/runtime.gd")
var app := Runtime.new()

func _ready():
    if not app.start(self, valid):
        push_error("GAME_INIT_FAILED")
        return
    app.releases.changed.connect(on_release)
    on_release(app.releases.active)

func _physics_process(_delta):
    if app.started and not app.testing:
        app.host.dispatch(2)
```

## 管理服务

[Runtime](../framework/fixed/game_bootstrap/runtime.gd) 统一管理生命周期。Lin 通过[服务接口](../framework/fixed/lin_services/services.lin)提交请求，Godot 通过[消息桥](../framework/fixed/game_bootstrap/service_bridge.gd)执行。先在场景中注册游戏自有的面板、流程、场景和资源键。可参考[服务测试](../tests/runtime/services.gd)的注册方式。

| 功能 | Godot 入口 | Lin 入口或接入方式 |
|---|---|---|
| 日志、诊断、事件 | `app.log`、`app.diagnostics`、`app.events` | `services.Log`、`services.Emit`，开发面板 F3 |
| UI、流程、场景 | `app.ui`、`app.flow`、`app.scenes` | `OpenUI`、`CloseUI`、`EnterFlow`、`ShowScene` |
| 实体、对象复用、声音 | `app.entities`、`app.sound` | `PlaySound("point","effects")`。实体池由 Godot 视图根据快照管理。 |
| URL 请求、下载、WebSocket | `app.transfers`、`app.network` | `Fetch`、`Download`、`ConnectChannel`、`SendText`、`DisconnectChannel` |
| 资源、配置、语言 | `app.releases.catalog`、`app.data` | `ReadConfig`、`Translate`，纹理从 `catalog.texture("textures/star")` 读取 |
| 偏好和存档 | `app.settings`、`app.state` | `WriteSetting`、`ReadSetting`、`Save`、`Load`。存档根值为 JSON 对象，`_lin_release` 是内部保留槽位。 |
| 版本、下载与恢复 | `app.releases`、`app.updates` | `PullUpdate`、`CancelUpdate`、`RestoreUpdate` |

带 `reply` 参数的请求填写正数操作码。返回的布尔值表示入队情况。宿主在后续轮询时回调 `OnCommand(g, reply, status, token)`，回调内用 `services.ReplyBytes()` 读取消息。普通服务成功返回 1，失败为负数。HTTP 返回状态码，WebSocket 的 1、2、3 分别代表连接、文本和二进制。单条回复最多 8192 字节，超出收到 -2。大文件使用 `Download`，按摘要验证后返回本地路径。累计请求队列和回复队列均有上限，调用方要处理拒绝和超时。

## 规则和资源如何升级

1. 在 `game.json` 中按递增的整数版本声明 `profiles`。版本 0 对应固定包，`"data": "plain"` 对应 `resources/config/plain.json`。配置与语言使用 JSON，纹理使用 PNG、JPG、WebP，音频使用 WAV。资源 ID 为组名和不带扩展名的相对路径。
2. 六个规则模块是 `game_logic`、`game_battle`、`game_ui`、`game_skill`、`game_ai`、`game_hot_fix`。例如基线 `fixed/game_rules_base/game_ui.lin` 提供 `Radius`。在 `hot/game_ui/v0001.lin` 放入更新后的完整模块。版本 2 只改 AI 时会沿用版本 1 的 UI。原生补丁始终相对基线生成，版本 0 能直接升级到 2。内容一致的版本可以共用同一个补丁。
3. 为了同一套规则能生成预置版本，公开接口使用显式类型的普通函数，如 `pub fun Radius(streak: I64) -> I64 { ... }`。可用标量为 `I32`、`I64`、`U32`、`U64`、`Bool`、`F32`、`F64`。避免公开同名函数、`SelectProfile`、泛型或对象引用。状态布局、绑定、场景、启动层、初始规则变更需要重新构建固定包。
4. 调用 `app.releases.select(2)` 切换内置版本并处理 `changed` 信号。状态结构与规则分离。切换规则时保留正在进行的游戏，重开游戏与清除存档另行处理。场景替换或升级安装需要由游戏实现存档迁移。

在第一个终端执行 `just run forest_run --watch`。在另一个终端中修改热更模块后按需执行下列命令。测试配置不触发公网发布。

```powershell
just patch forest_run --version 2
just patch forest_run --version 2 --resources-only
just patch forest_run --version 0
```

保留每次投放对应的固定二进制、`game.linmeta`（原生 LBC 目标）、`identity.json`、`fixed.sha256`、源码提交、编译器和签名材料。不同路径下从相同源码重编的二进制摘要可能不同。补丁应在匹配原版的构建目录内生成，避免在该目录直接覆盖正在维护的基线。私钥另行安全备份，不能放入源码包。

原生平台先构建相应目标，再用 `-p linux`、`-p android` 或 `-p android-arm64` 指定匹配的更新目录。Web、微信和 Apple 使用固定包内预置规则，只允许 `--resources-only` 生成更新。修改预置规则或版本集合后需重建该平台固定包。不应把 Windows 的 LBC 或清单交给其他目标。

本机测试密钥在 `keys/games/<id>/`。备份固定包及基线时单独保管相应密钥。

下载入口应指向 `bin/games/<id>/<target>/feed/` 对应的 HTTPS 根 URL。开发时允许回环 HTTP。服务器先提供 `updates/<清单摘要>/`，最后替换 `current.json`。只分发 `feed/` 内容，禁止公开 `bin/`、私钥或开发签名文件。客户端启动默认用随包基线。需要恢复或拉取时在 `app.start` 成功且连接完游戏事件后调用以下代码，地址由游戏配置提供。

```gdscript
func sync_content(feed_url: String):
    app.updates.restore()
    if not await app.updates.sync(feed_url):
        app.log.info("Update", app.updates.failure)
```

验证失败时保留现有版本。回滚也要签发更高序号的新指令。开发签名、`local` 渠道、下载域名、缓存配额和平台审核要求见[计划](plans/godot_lin_hot_update.md)。`just updates forest_run` 使用本地回环测试缓存和回滚，`live` 使用临时规则测试运行中更新。接入自己的玩法后要同步维护测试所需的版本、规则函数和数据断言。

## 用 Tower 作为可选参考

[战斗代码](../examples/tower/fixed/game_bootstrap/game/)与[地图](../examples/tower/fixed/game_bootstrap/field/)直接保存在示例中。新项目可在自己的 `fixed/game_bootstrap/` 下添加 Lin 子模块。`just verify-tower` 校验本地示例的八波演示记录。

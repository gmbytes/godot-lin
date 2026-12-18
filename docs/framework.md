# 共享游戏框架使用手册

## 同一份框架，两类入口

从仓库根目录运行 `just setup`。要体验现有功能，执行 `just run tower`。打开设置并关闭音效，回到战场再打开设置，随后重启核对保存结果。按 F2 可以观看八波演示。要开发新游戏，按[建项指南](porting.md)执行 `just new <id>`。不要从 Tower 复制项目。

| 需要改什么 | 共享能力 | 游戏自己的文件 |
|---|---|---|
| 页面、弹窗、返回与焦点 | [页面](../framework/fixed/ui/pages/)和[导航](../framework/fixed/ui/navigation/) | `godot/ui/` 中编辑原生控件和主题，`fixed/game_bootstrap/ui/` 中连接信号和同步状态 |
| 屏幕适配、触控、拖动 | [布局](../framework/fixed/ui/layout/)和[输入](../framework/fixed/game_services/input/) | `game.json` 选择方向，`fixed/game_bootstrap/input/` 解释未被控件处理的战场触点 |
| 游戏规则、地图、战斗和背包 | 框架只提供运行和更新机制 | `fixed/gameplay/` 按玩法划分纯 Lin 模块，背包使用 `bag/`。首版可替换规则放在 `fixed/game_rules_base/` |
| 节点、角色和特效 | [引擎绑定](../framework/bindings/)和[节点池](../framework/fixed/game_services/pool/) | `fixed/game_bootstrap/view/` 根据状态更新场景。`godot/` 保存游戏拥有的场景、字体和主题 |
| 状态和存档 | [存储、校验、备份及设置](../framework/fixed/game_state/) | `fixed/game_state/` 保存业务结构、存档版本、迁移函数和写入时机 |
| 事件、计时、网络、音频、数据 | [会话和队列](../framework/fixed/lin_services/)及[各项服务](../framework/fixed/game_services/) | `fixed/game_bootstrap/` 负责组装和生命周期，业务消息、服务器地址和重试策略归游戏 |
| 资源与版本 | [资源清单、依赖、缓存和更新事务](../framework/fixed/game_resources/) | `resources/` 放配置、图片、音频和语言。`hot/` 放确实需要发布的规则增量 |

**游戏逻辑只处理状态。** Tower 从[战场场景](../examples/tower/godot/view/battlefield.tscn)或 [Lin 整图存档](../examples/tower/fixed/game_state/map.lin)读取道路、建造位和边界，统一为经过校验的 `field.Lane`。详见[地图编辑器输出约定](tower_maps.md)。Lin 计算命中、费用、移动和弹道。[场景同步](../examples/tower/fixed/game_bootstrap/view/actors.lin)根据实体编号租借和归还节点，写回位置、精灵帧和血量。Godot 场景管理纹理、动画和绘制。修改外观不需要调整战斗规则。

## 添加 HUD 按钮

以 Tower 的背包入口为例。下面是扩展步骤，示例游戏当前未内置背包玩法。

1. 打开 [hud.tscn](../examples/tower/godot/ui/hud.tscn)，在 `Header/Row` 中添加 `Button`，命名为 `Bag`，启用场景唯一名称。在编辑器里设置文字、图标、主题和焦点，容器负责排版。用[窄屏和宽屏](plans/adaptive_ui.md)检查顶栏空间。
2. 在 [battle_hud.lin](../examples/tower/fixed/game_bootstrap/ui/battle_hud.lin) 定义 `pub const BAG = 2007`，在 `Bind` 中调用 `if !Press(hud.GetButton("%Bag"),BAG) { return false }`。这里的 `Press` 连接原生 `pressed` 信号。不要再添加按钮的绘制代码、坐标表或按位置判断的分支。
3. 将自己的背包 `Control` 场景挂在 `Interface` 下，在 [screen.lin](../examples/tower/fixed/game_bootstrap/screen.lin) 的 `OnReady` 中用 `services.RegisterUI("bag",node)` 注册。在 `HudAction` 中处理 `ui.BAG`，调用 `services.OpenUI("bag")`，返回按钮调用 `services.CloseUI("bag")`。如需暂停战斗，在游戏的更新入口根据页面状态决定是否推进。
4. 物品数量、消耗规则放在 `fixed/gameplay/`。在页面打开和物品变化时刷新控件。用 `TestButton` 点击真实按钮并检查页面状态，同时验证背包覆盖的地块不会被点击。

## 接入页面

在 `game.json` 添加下面两个字段。新模板已经包含这些设置。

```json
{
  "display": {"orientation": "landscape"},
  "features": ["settings", "confirm", "loading", "retry"]
}
```

[清单](../framework/fixed/features.json)声明版本、依赖、场景、事件和对应的服务测试。构建拒绝重复事件、重复页面、缺失依赖和依赖环。构建先解析依赖与场景引用，生成注册入口，再把选中页面及其引用的场景和主题同步到 `godot/framework/`。此目录由工具管理。服务源码统一编译为 `services` 包。选择页面控制注册与场景资源，未开启的服务代码是否进入二进制还取决于编译器。

```lin
import services

pub fun OpenSettings() -> Bool {
    if !services.HasPage("settings") { return false }
    return services.ShowPage("settings")
}
```

- `ShowPage` 成功表示已排队，会立即拦截下层操作。页面真正打开后，`PageOwner` 才返回正数。可用 `PageActive` 驱动游戏的暂停策略。
- `PageTheme` 和 `PageText` 可覆盖风格及文案。`SetEffects` 先持久化，再切换效果音组。只有实际变化才发布 `effects_changed`。失败时保持原状态。参考 [Tower 设置入口](../examples/tower/fixed/game_bootstrap/ui/settings_entry.lin)。
- `ListenPage`、`SchedulePage`、`FetchPageGet`、`PreloadPage` 绑定本次打开。`BackUI` 会释放监听、计时器、下载与资源占用，丢弃属于旧页面的待处理回复。重新打开分配新标识。自定义 Control 可用 `RegisterUI`、`OpenUI`、`CloseUI`、`UnregisterUI`。
- `confirm`、`loading` 和 `retry` 触发 `confirmed`、`cancelled`、`retry_requested`。需要在关闭之后接收的结果应由上级页面或会话监听，不能依赖已退出页面的监听。
- 项目有自己的主题与文案时，编辑 `godot/ui/` 和 `resources/localization/`。共用功能的修正只改 `framework/`。重新构建后，在 `bin/games/<id>/<目标>/features.json` 查看注册顺序、启用的功能，并对照共享源文件和资源的 SHA-256。

## 一套坐标用于显示和输入

Godot 使用 `canvas_items` 和 `expand`。默认横屏至少显示 1920 × 1080 的设计区域，竖屏基准为 1080 × 1920。3200 × 1440 的横屏对应 2400 × 1080 的画布。窗口像素只用于平台数据转换和外部测试，`Input.px/py` 已是画布坐标。

1. 在 `services.Screen()` 读取布局快照。`ready` 为假时停止分发玩法输入，窗口尺寸或方向恢复后重新布局。
2. 状态栏使用 `header`，操作区使用 `dock`，弹窗使用 `dialog`。宽屏可以改用侧栏，紧凑屏或竖屏可使用双排。`SetTextScale(130)` 表示 130% 的弹窗文字比例，支持 100 至 160。
3. 在场景中用 `ReferenceRect` 标出 `WorldBounds`。加载已存地图时一并更新该边界。用 `FitWorld` 将当前地图映射到 `field`，`PlaceWorld` 设置战场根节点。只有战场需要把画布触点反算到关卡坐标。布局版本变化时撤销未完成的手势。密集建造位的消歧选择属于 Tower。
4. 用 `just test-layout` 比对原生与 WASM，`just test-layout tower` 额外检查示例的建造位。`just test tower` 验证 Godot 容器中的实际控件边界、模态遮挡和拖动。用 `just debug tower` 配合 VS Code 的 F3 查看布局和触点。实机还要检查刘海、胶囊、软键盘及文字。测试注入的铰链区域不能证明设备已上报折叠信息。

## 服务寿命与容量

`services` 每个会话独立，服务层使用 `@file:NoGC`。绑定返回的 `godot.V` 在当前回调内借用。跨帧持有需配对 `Keep` 和 `Release`。游戏宿主、规则 VM、初始游戏对象以及 Godot 的节点与 Variant 有自己的内存生命周期。NoGC 编译检查只约束相应 Lin 源码。

| 能力 | 入口与容量 | 失败时怎么处理 |
|---|---|---|
| 请求与完成通知 | 每会话 32 条排队请求、64 个通知位置。带正数回复 ID 的请求先预留终态位置 | 拒绝时返回 false 或 0，调用方可稍后重试。普通事件不挤占预留空间。用 `Diagnostics` 查看 `inbox_peak`、`replies_reserved`、`replies_rejected` 和 `events_dropped` |
| 监听与计时器 | 各 32 项。`Listen` 支持一次性订阅，`Schedule` 使用逻辑帧 | 短生命期优先使用 `Page` 或 `Scene` 作用域。停止后不复用旧令牌 |
| HTTP、下载和 WebSocket | 8 个下载任务、8 个连接。`EnqueueGet` 只对显式选择的 GET 重试，最多 3 次 | `CancelTransfer` 只接受一次有效取消。超时为 -2，取消为 -4，摘要不符为 -5，落盘失败为 -6，回复内容无法保留为 -7。交易类请求由游戏处理幂等性 |
| 资源 | `Preload` 一次最多 8 个根，依赖共享缓存。默认 24 MiB、32 个条目、64 个租约 | 先检查 `Ready()`，读完 `Release()`。`SceneAssets` 在切换前取得整组依赖，失败保留旧场景 |
| 池、配置与数据 | `RentScene` 管理最多 64 个实体槽，`IndexRows` 验证并建立索引，`PutValue` 写入会话数据 | 重用前由业务重置对象。重复主键拒绝整批新数据，旧表仍可读 |

详细接口和版本约束见[移植指南](porting.md)及[服务回归用例](../tests/runtime/services.lin)。使用 `just dev tower` 后按 F4，可在开发预览执行本机网络检查。无需外部服务器。生产启动不依赖这个检查。

## 配置表如何更换

独立表用 `IndexRows`，有关联的表放进一个配置文件。可参考模板的[关卡配置](../framework/templates/starter/resources/config/levels.json)。`table_version` 是游戏定义的结构版本，`key` 指定主键，`references` 将本表字段映射到同一文件里的目标表。主键可用非空字符串或安全整数，数字和同名字符串分开处理。

```lin
let config = services.Config(godot.Str("config/levels"))
if !services.InstallTables(config,1) { return false }
let chapter = services.Row("chapters",godot.Int(1))
```

`just validate <id>` 和签名前会检查配置结构、重复主键和外键。运行时还比较游戏指定的结构版本。每个会话可切换一组关联表，一次最多 32 张表、共 10,000 行、每表 8 个外键，单文件仍受资源大小限制。框架先为全部表建索引，验证全部引用后才替换旧组。失败保留旧表。独立表不能与关联表同名。`Row` 返回深拷贝，频繁读取的数值建议在载入时转为游戏自己的结构。

## 复用和升级

**同仓**　游戏只有一份业务代码和一份服务配置。`just new` 只复制一次起步模板。共享源码、平台绑定与通用页面随构建接入。已有项目先执行 `just migrate <id>`，根据只读报告补齐配置和接入点。升级前后用 `just validate <id>`、`just test <id>` 和 `just services <id>` 检查。更改模板只影响以后建项的项目。

**发布给玩家**　模板首版没有演示补丁。Windows、Linux 和支持 LBC 的 Android 目标可使用匹配基线的累计规则补丁。Web、微信和 Apple 使用预置规则，更新通道仅接受兼容资源。升级固定层、场景、绑定或运行时需要重建固定包。详见[签发与恢复](updates.md)。

## 独立仓库

新游戏直接用 `just new my_game --orientation portrait --output ../my_game` 创建。进入 `../my_game` 后依次运行 `just setup`、`just test`、`just run`。该目录可以单独纳入版本控制。命令不会初始化 Git、配置远端或复制原仓库的密钥。

工程按当前工作区的框架源码生成 SDK，使用 `0.0.0-local` 加压缩包 SHA-256 的前 12 位作为快照版本。锁文件校验完整摘要。请将 `framework.lock.json`、`vendor/` 内的 ZIP 与 JSON、`bootstrap/`、`justfile` 和游戏源码一起提交。首次运行 `just setup` 会恢复受管目录，准备编译器、Godot 和编辑索引。

工作区根目录可使用以下命令生成本地 SDK 和单个游戏的源码归档。示例版本号用于标记框架交付物，与 Lin 版本和游戏补丁版本各自独立。

```powershell
just sdk 0.1.0-preview
just standalone tower 0.1.0-preview
just test-sdk tower
just test-sdk tower --wechat
```

`bin/dist/framework-<版本>.zip` 和同名 JSON 描述一个版本。`bin/dist/<id>_source_<版本>.zip` 只携带指定游戏、引导工具、`framework.lock.json` 和 `vendor/` 中的 SDK。将游戏源码归档解压到独立目录。首次运行 `just setup` 恢复框架并安装依赖，然后使用 `just test`、`just run`。应用层的命令默认使用导出时的游戏 ID。可以用 `just editor` 生成 VS Code 工作区，`just vscode` 安装语言和帧调试扩展。主仓的 `just bundle` 源码归档始终跳过整个 `games/`。

升级时把**来自可信来源**的下一版 ZIP 和 JSON 一起放到独立仓库的 `vendor/`，保留原版本。摘要用于一致性检查，不证明分发者身份。

```powershell
just upgrade-framework 0.1.1
just upgrade-framework 0.1.1 --apply
just rollback-framework
just rollback-framework --apply
```

默认仅列文件差异。`--apply` 先检查本地冲突，隔离解包并执行工具准备、验证与 Windows 测试，通过后切换受管目录和锁文件。失败时按日志处理，保留旧包。成功后运行 `just setup` 刷新编辑索引。`just test-sdk tower` 用 Tower 的隔离副本实测恢复、升级、回退和拒绝损坏包，测试会更换共享设置场景，再核对重建和回退后的生成文件，确保游戏自有主题和源码摘要不变。加 `--wechat` 会用本机已有的精简 Web 引擎模板，在独立副本导出 QA 包并通过 Chrome 验证，主仓导入工程不变。

## 回归入口

| 命令 | 覆盖内容 |
|---|---|
| `just unit`、`just check --api` | 参数、路径、工具、API 生成、NoGC 正反例 |
| `just check --starter` | 模板首版、共用服务、临时首次更新与回退。追加 `--orientation portrait` 或 `--orientation landscape` 只检查按对应方向生成的首版。两种入口均不在 `games/` 建项 |
| `just test-layout`、`just test-layout tower`、`just replay tower` | 屏幕布局、命中反算和八波回放。Tower 先在隔离的无窗口场景中提取输入，再由原生和 WASM 分别验证纯 Lin 逻辑 |
| `just services tower` | 页面和场景各 100 次开关或替换，资源预算、队列过载、取消和重试 |
| `just live tower`、`just updates tower` | 活动对局更新、签名、故障注入、离线恢复与回退 |
| `just test-editor tower`、`just dev tower --check`、`just bench-editor tower` | 真实语言服务和帧调试、进程内预览、预热后各 50 次测量。详见[编辑手册](editor.md) |
| `just test tower -p <平台>` | 分平台回归。模拟、链接和真机验收的区分见[验证手册](validation.md) |

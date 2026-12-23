# Godot-Lin 游戏客户端架构与 P0 实施计划

**实施范围**　新游戏直接引用框架，初始场景无玩法。框架只维护通用运行时。Tower 是唯一公开游戏示例，负责验证页面、场景绑定、数据刷新和业务模型。原始目标的验收方法与边界如下，当前用法见[新建工程](README.md)和[接入 UI](docs/ui.md)。

## 一、目录与依赖

```text
framework/
├── bindings/                 Godot 引擎接入，与绑定插件共同组装
├── game/
│   ├── bootstrap/            生命周期、前后台与时钟
│   ├── resources/            清单、加载、缓存和租约
│   │   └── updates/          版本选择、验签、暂存、提交和恢复
│   ├── rules/                rules 包编译清单
│   ├── services/             服务上下文、队列、所有者和各项通用功能
│   ├── state/                存档校验、备份、迁移和偏好
│   └── ui/
│       ├── ui_base.lin       页面请求、事件与快照
│       ├── ui_manager.lin    统一导航、返回和焦点策略
│       ├── ui_hud.lin        常驻 HUD 与信号输入保护
│       ├── ui_settings.lin   设置
│       ├── ui_confirm.lin    确认
│       ├── ui_loading.lin    加载
│       ├── ui_retry.lin      重试
│       ├── internal/         挂载、布局、投影、导航、生命周期等文件直接平铺
│       ├── components/       通用控件
│       └── assets/           Godot 场景与默认主题
├── host/                    会话、游戏回调、配置、平台入口与规则切换
├── platforms/               平台宿主、引擎模块与导出配置
├── features.json             共享能力、依赖与资源清单
└── lin.toml                  宿主编译清单

games/<id>/                  正式游戏，示例位于 examples/tower/
├── game.json                方向、框架能力、容量和版本
├── game/
│   ├── bootstrap/           游戏入口、会话组装、命令路由
│   ├── common/              游戏内公共能力，如共享设置页的样式与文案
│   ├── features/
│   │   ├── bag/             model.lin、controller.lin、ui_bag.lin、ui_item_detail.lin
│   │   ├── battle/          model*.lin、controller.lin、ui_*.lin、view_*.lin
│   │   └── shop/、mail/、task/ 预留业务目录
│   ├── rules/               首包规则和热更签名
│   └── state/               会话数据、存档字段及业务迁移
├── godot/
│   ├── main.tscn            场景入口
│   ├── project.godot
│   ├── features/            与 Lin 同名的业务模块，场景与专用美术就近维护
│   ├── common/              跨模块字体、主题与通用素材
│   └── addons/godot_lin/    自动同步的运行库、共享 UI 和签名资源
├── hot/                     规则版本源码
├── resources/               配置、多语言与可更新资源
├── tests/                   host/ 随客户端编译，回放与布局单独执行
├── tools/                   游戏专属工具
└── bin/                     忽略提交的本地生成内容
```

- 共享能力放在 `framework/game/`。`services/` 按音频、网络、事件、对象池等能力分组。管理器只在需要统一调度时作为具体入口，例如 `ui_manager.lin`。游戏的战斗、背包、计费和存档字段由游戏持有。
- [源码收集器](tools/workspace/src/sources.lin)把功能目录映射为编译包。模型进入 `src.gameplay.<模块>`，禁止依赖 Godot、宿主、网络、时钟与文件系统。控制器与入口共享游戏上下文。页面表现和战场适配分别进入 `src.ui_<模块>` 和 `src.view_<模块>`。框架服务编入 `services`，禁止反向导入游戏。
- [UI 生成器](tools/workspace/src/view_spec.lin)按模块和场景名排序，配对 `ui_*.tscn` 与 `ui_*.lin`，提取 `@lin` 节点及具名回调。页面请求与数据通知共用 `src.ui`，每个模块在自己的包内取得强类型节点。跨模块发出打开请求或提交数据并通知订阅者。编译时拒绝重复页面、重复事件和跨模块导入表现代码。
- [背包](examples/tower/game/features/bag/)和[战斗](examples/tower/game/features/battle/)是两种规模的示例。小模块按需放文件，战斗按敌人、防御塔、弹道等拆分模型。具体约定见[目录设计](docs/plans/framework_directories.md)。
- Godot 在编辑器里定义界面、主题、动画与信号，运行时负责布局和点击命中。Lin 维护状态和规则，通过强类型节点写入结果。战场支持[场景或 Lin 地图数据](docs/tower_maps.md)，场景节点仍由 Godot 呈现。
- `framework/` 和游戏 `game/` 默认随客户端构建。`packages/fixed/` 是发布产物中的首包路径。`hot/` 存放规则版本，`resources/updates/` 是框架接收并应用更新的实现。三者职责分开。

## 二、直接从框架建项

```text
just new my_game --orientation portrait
just run my_game
```

[建项生成器](tools/workspace/src/new_game.lin)只生成可编辑入口、空场景、清单、v0 规则和最小测试。`godot/main.tscn` 直接实例化 `res://addons/godot_lin/ui/mount/ui_root.tscn` 并挂接 `SceneRoot` 与 `LinHost`。初始 `game/features/` 与 `godot/features/` 仅保留目录标记，添加页面时再创建同名场景和 Lin 文件。没有初始游戏、得分目标、声音或内置业务按钮。改动共享服务后重新构建即可使用新实现。

`just new my_game --orientation portrait --output ../my_game` 创建独立工程。相对路径以框架根目录为准，支持多级目录和带空格的路径。工程使用自己的版本锁。`just update-framework ../my_game` 从框架目录隔离验证这款游戏，保留锁文件和业务源码。已有项目不要再次执行建项覆盖源代码。Excel 读表和重载统一在 [Tower](examples/tower/game/bootstrap/main.lin) 验证，空工程默认不需要工作簿。工作区默认横屏，可选 `portrait`、`landscape`、`auto`。

## 三、P0 实施与验收

| 阶段 | 交付 | 验收依据 |
| --- | --- | --- |
| P0-0 页面入口 | `ui.Open`、`ui.Close`、`ui.Back` 同一队列和栈。`ui.Top`、`ui.Exists`、`ui.IsOpen`、`ui.IsVisible` 查询状态 | 共享设置、战报、背包相互覆盖与返回。空栈不吞返回。独占层和待提交模态保护输入 |
| P0-1 页面生命周期 | 常驻 HUD、借用节点、动态创建、缓存、焦点与按次分配的所有者 | 复用实例后旧代次失效。创建失败不隐藏原页面。清理计时器、订阅、信号和租约 |
| P0-2 场景绑定 | [声明解析](tools/workspace/src/view_spec.lin)与[生成器](tools/viewgen/src/generate.lin)从 `.tscn` 的 `@lin` 分组和 Lin 函数签名生成 NoGC 代码与只读清单 | 解析继承场景，嵌套实例保持独立。检查回调、类型、参数、重复连接和命名冲突 |
| P0-3 信号 | 按函数签名连接 `pressed`、`button_down`、`button_up`、`toggled`、输入框与滑条等信号 | 连接失败撤销本次连接。实例复用不重复连接，隐藏或过期页面不可操作 |
| P0-4 模型与刷新 | 纯 Lin 库存提交、主题订阅、按显示帧合并刷新 | 详情、背包和 HUD 使用同一份库存与金币。隐藏页面延后刷新，配置和规则成功提交才触发更新 |
| P0-5 集成 | Tower、空项目、独立 SDK 和平台测试 | 见下方命令。设备、浏览器模拟和本机验证分别记录 |

### 三种生命周期

```text
首次打开背包    CREATE → OPEN → SHOW → LAYOUT → REFRESH
打开物品详情    详情 CREATE → OPEN → 背包 HIDE → 详情 SHOW
从详情返回      详情 HIDE → CLOSE → DESTROY → 背包 SHOW
关闭缓存背包    HIDE → CLOSE
复用缓存背包    OPEN → SHOW → REFRESH
清理缓存        DESTROY
```

实例持有节点与信号，每次打开分配新所有者，可见期间才刷新。`ui.Open(ui.ItemDetailPage(itemId))` 按值携带参数。重复打开不替换同一单例的参数。返回成功只表示已入队，回调提交的新导航在下一轮执行。宿主按阶段调用已声明的页面函数，读取 `services.CurrentUIEvent().page` 获取当次快照。异步响应必须检查原快照的 `Owner()`。场景挂载和手工控件仍可用底层 `MountUI`，通过 `Hide()` 隐藏、`Release()` 释放。

支持无参或单个 `I64` 参数的单例页面，节点引用由 Godot 类型决定。回调可接收布尔值、整数、浮点数或文本。[页面指南](docs/ui.md)给出完整声明、约束和示例。

### Tower 业务验收

从 [HUD](examples/tower/godot/features/battle/ui_hud.tscn) 打开[背包](examples/tower/godot/features/bag/ui_bag.tscn)，选择物品并查看[详情](examples/tower/godot/features/bag/ui_item_detail.tscn)。展示层读取 `cfg.Tables.items`，[命令处理](examples/tower/game/features/bag/controller.lin)调用[库存模型](examples/tower/game/features/bag/model.lin)。演示按局初始化铁剑两把、银剑一把，使用时按价格的十分之一增加金币。数量与金币一次提交，非法操作不发奖励。此演示没有新增永久背包存档。

- [场景回归](examples/tower/tests/host/inventory_smoke.lin)检查真实按钮、选中项、滚动位置、焦点恢复、队列满、绑定失败、节点销毁、旧计时器、数据合并与 100 次开关。清缓存后核对连接、订阅、挂载和租约。
- [预览回归](tests/editor/config.mjs)在隔离副本中修改导出表，验证已打开的详情页使用新名称、拒绝无效价格、恢复原数据。保持库存、运行进程与固定二进制不变。
- [触控脚本](examples/tower/tests/touch.json)使用实际控件位置，覆盖设置、建造、规则切换、旋转、暂停、物品使用和逐层返回。
- 零库存时 `BagUseVisible` 在 v0 显示禁用按钮，在 v1、v2 隐藏，回到 v0 恢复禁用。库存校验独立执行。八波离线回放应保持 7,726 tick、11 生命、247 金币、119 击杀和 1 漏怪。

## 四、交付与回退

| 我要改什么 | 改在哪里 | 怎么生效 |
|---|---|---|
| 所有游戏共用的返回栈、焦点、生命周期、信号清理 | `framework/game/ui/` | 重新构建使用它的游戏固定包 |
| 某个游戏的背包场景、按钮、信号签名或页面参数 | 游戏的 `godot/features/`、`game/features/<模块>/ui_*.lin`，以及可选的 `controller.lin` | 重新生成绑定并构建固定包 |
| 让一条展示规则今后可被替换 | 游戏的 `game/rules/game_ui.lin` | 首次定义函数和调用点时重建固定包，离线也能执行默认规则 |
| 调整已有展示规则的判断逻辑，参数和返回类型保持不变 | 游戏的 `hot/game_ui/vNNNN.lin`，版本在 `game.json` 的 `profiles` 中声明 | 支持字节码的目标可生成累计补丁，预置目标需将新增代码编入固定包 |
| 改物品名称、提示文案、已有配置数值或清单内的图片 | Excel 导出的表数据或游戏的 `resources/` | 读取接口和资源类型不变时可签发资源更新。表类型或生成读取器改变时重建固定包 |
| 调整下载、版本选择、验签、故障恢复 | `framework/game/resources/updates/` 与 `framework/host/` | 更新机制本身随固定包升级，所有页面共用 |

### 用 Tower 现有规则核对

Tower 的 [UI 基线](examples/tower/game/rules/game_ui.lin)让 `TouchRadius(61)` 返回 61。[v0001](examples/tower/hot/game_ui/v0001.lin) 将半径加 4。[页面控制器](examples/tower/game/features/battle/controller.lin) 始终调用同一个函数。版本 2 没有新的 UI 规则文件，继续得到 65。切回版本 0 恢复为 61。

**版本文件按模块完整替换。** [规则构建器](tools/workspace/src/rules.lin)为每个模块选取截至目标版本的最后一份源码，再与基线比较。新增一版 `game_ui` 时要保留该模块仍需使用的函数。生成的 `packages/hot/vNNNN/game.lbc` 是构建产物，不手工编辑。

- **Windows、Linux 和 Android 开发包**使用[字节码宿主](framework/host/bytecode.lin)，可在匹配的固定包基线上加载已签名的累计补丁。
- **Web、微信小游戏和当前 Apple 目标**使用[预置规则宿主](framework/host/preset.lin)，可切换包内已有规则并更新允许的资源。新增规则代码需发布新固定包。

当前资源清单支持的类型见[发布校验](tools/workspace/src/feed.lin)。Godot 的 `.tscn`、`.tres` 和生成的 Lin 代码不在该资源更新范围内。详细发布流程见[更新手册](docs/updates.md)。


| 事件 | 页面行为 |
|---|---|
| 切换包内档位，或成功提交新规则 | 重新计算展示决定。即使表的 `release` 没有变化，规则依赖的控件也要刷新 |
| 仅表数据变化 | 沿用 `NotifyTables` 与 `OnConfigChanged`，按物品 ID 重新查询。不重载同一份规则 |
| 规则与数据一起改变 | 两者都成功后，合并为一次界面刷新，保留选中项和滚动位置 |
| 候选校验失败或提交中止 | 丢弃候选变化。若已暂时应用，恢复旧规则与表后按旧状态刷新。不得重放使用物品、扣款或奖励命令 |
| 主动回退到已验证的版本 | 重算展示结果，保留当前库存与金币。旧页面实例的回调继续失效 |

## 五、复测命令

```text
just check
just check --api
just unit
just check --blank
just check --blank --orientation portrait -p web
just check --blank --orientation auto -p wechat
just gen-view tower
just validate tower
just test tower -p windows
just test tower -p web
just test tower -p web-2d
just test tower -p wechat
just verify-tower -p windows,web,web-2d,wechat
just test-layout tower
just replay tower
just services tower
just services tower --stress
just dev tower --check
just test-editor tower
just test-sdk tower --wechat
```

[验证手册](docs/validation.md)说明其他平台。微信浏览器回放仅覆盖模拟环境，发布前仍需在真实设备验证系统返回、安全区、重进、性能和存档。开发密钥保留在忽略的 `keys/`，临时工程、日志、截图、生成物与最终包在 `bin/`。

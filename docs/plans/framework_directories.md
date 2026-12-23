# 框架能力目录与 Tower 迁移计划

2026-12-18 · 目录迁移与验收 · [客户端框架主计划](new_game_framework.md) · [现有工作区](../layout.md) · [屏幕适配](adaptive_ui.md)

**框架维护一份通用实现，Tower 升级后全面使用它。** 游戏项目拥有玩法、页面入口、主题、协议和数据。`examples/tower/` 是唯一示例。正式游戏使用 `games/<id>/`，与 Tower 遵守相同的目录和接口约定。下文保留目录规划和迁移对照，具体入口见[框架手册](../framework.md)。目录按需建立。

## 1. 改一项功能，应该去哪里

表中框架路径相对 `framework/`，游戏路径相对 `examples/tower/` 或 `games/<id>/`。游戏入口决定何时使用服务。

| 能力 | 框架维护，升级时共享 | 游戏维护，升级时保留 |
|---|---|---|
| 游戏逻辑 | 提供时钟、输入和服务接口，框架不依赖具体玩法 | `game/features/<模块>/` 执行命令、校验条件、改变状态和结算。初始可替换规则放在 `game/rules/` |
| UI 管理入口 | `game/ui/ui_manager.lin` 统一导航，`game/ui/internal/` 管理挂载、页面栈、返回、焦点和清理 | `godot/features/<模块>/ui_*.tscn` 标记 `@lin` 节点，同名 Lin 文件维护显示逻辑 |
| 屏幕与输入 | `game/ui/internal/` 计算设计坐标和安全区，并转换对象标记，`game/services/input/` 管理触点捕获与取消 | `game.json` 声明方向，`game/features/battle/view_input.lin` 将手势解释为玩法命令 |
| 通用页面 | `game/ui/ui_*.lin` 提供设置、确认、加载、重试，`game/ui/assets/` 提供场景与主题 | `godot/features/` 专属场景与主题，`game/features/<模块>/ui_*.lin` 控制器 |
| 事件与计时 | `game/services/events/` 排队、订阅、一次性监听、取消、计时器 | 各模块 `controller.lin` 处理业务事件和参数 |
| 存档与设置 | `game/state/` 读写、校验、备份、迁移执行、通用偏好 | `game/state/` 业务槽位、版本字段、迁移规则和保存时机 |
| 网络与下载 | `game/services/network/` HTTP、WebSocket、超时及连接，`game/services/download/` 排队、校验、取消、原子写入 | `game/common/` 放通用协议，各模块负责登录和重试条件，`resources/config/` 非敏感服务配置 |
| 流程与场景 | `game/services/scenes/` 流程转换、切换、失败恢复 | `game/bootstrap/main.lin` 负责加载、进场和离场，`game/features/` 决定回合推进和胜负，`godot/` 存放场景 |
| 资源与版本 | `game/resources/` 清单、依赖、缓存、签名验证、灰度选择、回退 | `resources/` 内容、`game.json` 版本映射、`game/rules/` 首版、`hot/` 后续变更 |
| 日志与调试 | `game/services/diagnostics/` 日志、过滤、性能与服务状态 | `game.json` 的 `debug_view`、`tests/` 的操作与预期快照 |
| 数据与本地化 | `game/services/data/` 配置索引和会话数据，`game/services/localization/` 语言选择与回退 | `resources/config/` 业务表、`resources/localization/` 文案 |
| 对象池与音频 | `game/services/pool/` 租借、代次和回收，`game/services/audio/` 播放、分组、音量与恢复 | `game/features/battle/view_*.lin` 节点重置与表现，`resources/audio/` 音效 |
| 生命周期与平台 | `game/bootstrap/` 启动及暂停恢复，`game/services/ports/` 平台调用入口 | `game/bootstrap/main.lin` 和各模块 `controller.lin` 接收回调，按游戏需求响应 |

**判断边界**　“关闭弹窗后恢复焦点”属于框架。“关闭设置后是否继续本局”属于游戏。“一次有效设置变化只通知一次”属于框架。“第八波结束后写入最高击杀数”属于 Tower。

### 游戏逻辑放在哪里

程序从 `game/features/<模块>/` 进入，场景和专属美术从 `godot/features/<模块>/` 进入。背包的[使用操作](../../examples/tower/game/features/bag/controller.lin)先查表、校验页面所有者，再调用[库存模型](../../examples/tower/game/features/bag/model.lin)。一次提交库存与金币后，通知所有订阅者。隐藏的页面等重新显示时才刷新。

模型只接收计算需要的输入。[防御塔](../../examples/tower/game/features/battle/model_tower.lin)在校验余额、塔位和等级后返回结果。战斗接受合法结果才提交。金币不足时不扣款，已售出的塔不能再次返还金币。兼容表数据可以独立更新，修改模型布局或函数签名需重建客户端。

## 2. 共享源码目录

`framework/bindings/` 保留唯一一套 Godot.Lin 绑定。平台实现和导出配置继续归 `framework/platforms/`。业务层通过同一个 `import services` 入口使用固定层能力，公共 Lin 代码保持 `@file:NoGC`。下面的树列出主要文件，不要求一次创建全部模块。
```text
framework/
├── bindings/                         引擎接入
├── game/
│   ├── bootstrap/                    启动、暂停和恢复
│   ├── resources/                    缓存、清单和 updates/ 版本切换
│   ├── rules/                        规则包定义
│   ├── services/                     会话、调度与通用服务
│   ├── state/                        存储和偏好
│   └── ui/
│       ├── ui_base.lin、ui_manager.lin、ui_hud.lin
│       ├── ui_settings.lin、ui_confirm.lin、ui_loading.lin、ui_retry.lin
│       ├── internal/                 挂载、导航、布局、投影、绑定等平铺
│       ├── components/               通用控件
│       └── assets/                   共享场景和主题
├── host/                             会话、配置、平台入口与规则切换
├── platforms/                        平台适配
├── features.json                     共享能力依赖
└── lin.toml                          宿主编译清单
```

### 通用页面如何交付

设置页在 `ui_settings.lin` 维护行为，在 Godot 编辑器中调整 `settings.tscn`。公共修复进入 `framework/game/ui/`，游戏只维护入口、主题和扩展。

| 阶段 | 文件和行为 |
|---|---|
| 源码 | `framework/game/ui/ui_settings.lin` 和 `framework/game/ui/assets/pages/settings/` 分别保存控制器与场景 |
| 编译 | 控制器随 `services` 编译。场景、主题和显式依赖按资源清单同步，禁止整目录复制 Lin 源码到 Godot 工程 |
| 运行 | 游戏打开 `res://addons/godot_lin/ui/pages/settings/settings.tscn` 对应的已注册页面。按游戏会话实例化，公共层只持有受控句柄 |
| 定制 | 游戏可从 `godot/common/themes/` 提供自己的主题，或从 `game/features/<模块>/ui_*.lin` 注册额外操作。框架升级不会写入这些目录 |
| 验收 | 在 Tower 修改主题，单独修复共享控制器。重新构建后所有已接入项目获得修复，Tower 自有主题及存档保持不变 |

**页面栈与场景切换分开。** 弹窗挂在 UI 层，不能用 `ShowScene` 替换当前关卡。游戏在打开时记录原暂停状态，捕获输入，待 `UI_SHOW` 确认后交互。关闭时撤销页面订阅和请求，恢复焦点与原暂停状态。来迟的回调通过页面代次校验。失败时恢复原界面，禁止把本来就暂停的对局强制恢复。

**屏幕和输入共享同一个结果。** 默认横屏 1920 × 1080，可选竖屏 1080 × 1920。Godot 以 `canvas_items` 和 `expand` 保留设计区，扩展可见画布。`game/ui/internal/` 产生布局快照，页面、场景显示、触控和调试层都读取它。平台差异在后端消化，游戏只解释已经变换好的坐标。详细计算见[自适应规范](adaptive_ui.md)。

## 3. Tower 的业务模块

| 文件 | 编译位置 | 允许的职责 |
|---|---|---|
| `model.lin`、`model_*.lin` | `src.gameplay.<模块>` | 纯计算与状态。仅依赖模型、规则和允许的确定性标准库 |
| `controller.lin` | 宿主的 `src/feature_<模块>_controller.lin` | 协调数据与本模块页面。控制器函数按业务命名，避免在宿主内重名 |
| `ui_*.lin` | `src.ui_<模块>` | 读取本模块的强类型节点并刷新控件 |
| `view_*.lin` | `src.view_<模块>` | 同步场景实例、动画、位置和对象池租约 |
| `ui_*.tscn` 与同名 `ui_*.lin` | 生成 `src.ui`、`services` 与各模块的节点访问器 | 页面、节点、信号、生命周期和数据订阅 |

每个文件按需要创建。模块内平铺，未知文件在校验阶段报错。公共能力放 `game/common/`，与框架能力 `framework/features.json` 分开。构建、编辑器、诊断和纯逻辑回放共用[源码映射](../../tools/workspace/src/sources.lin)。

- [背包代码](../../examples/tower/game/features/bag/)和[背包场景](../../examples/tower/godot/features/bag/)展示如何把两个页面、控件与物品规则放到同一功能下。
- [战斗代码](../../examples/tower/game/features/battle/)和[战斗场景](../../examples/tower/godot/features/battle/)展示了独立回放与节点同步。弹道在 `model_projectile.lin` 计算，`view_actor.lin` 写回 Godot 的投射物实例。
- 业务不能导入其他模块的节点和场景适配包。跨模块导航使用 `src.ui`，数据变更由控制器提交后通知。共享服务禁止反向引用游戏代码。

## 4. 迁移现有服务和构建工具

共享服务编入 `services`。游戏导入 `src.ui`，通过生成的 `ui.Open`、`ui.Close` 和 `ui.Back` 管理页面。底层 `services.RegisterUI` 用于框架内部动态挂载。原生和 WASM 使用相同的业务入口。

| 迁移前的源文件，相对 `framework/` | 目标位置或拆分方式 |
|---|---|
| `game/services/services.lin`、`game/services/pump.lin` | `game/services/` 下分为入口、会话上下文和主线程分发 |
| `game/bootstrap/lifecycle.lin` | 保留生命周期，输入结构与归一化移至 `game/services/input/pointer.lin` |
| `game/services/views.lin` | 窗口栈归 `game/ui/internal/`，流程转换与场景装载归 `game/services/scenes/` |
| `game/services/events.lin` | `game/services/events/` 中拆分订阅队列与计时器，共用会话时钟 |
| `game/services/data.lin` | 会话数据与表归 `game/services/data/`，语言归 `game/services/localization/`，偏好归 `game/state/preferences.lin` |
| `game/services/http.lin`、`network.lin` | 协议和连接归 `game/services/network/`，传输队列和落盘归 `game/services/download/` |
| `game/services/diagnostics.lin`、`sound.lin`、`pool.lin`、`ports_*.lin` | 分别移到 `game/services/` 下的 `diagnostics/`、`audio/`、`pool/`、`ports/` |
| `game/state/store.lin`、`game/resources/catalog.lin`、`game/resources/cache.lin` | 保持路径及已有数据格式 |
| `game/resources/selection.lin`、`updates.lin` | 统一归 `game/resources/updates/`。签名决策和运行时激活分开维护 |

### 工具必须同时满足的条件

**源码目录与构建。** [源码映射](../../tools/workspace/src/sources.lin)统一供构建与编辑器使用。入口、控制器和全局状态共享宿主包。游戏公共代码编入 `src.common`。模型、页面和场景适配器按上表分包，规则独立编译。只有 `tests/host/` 中平铺的 Lin 文件随宿主编译，供整包冒烟和触控检测使用。回放、布局及其他独立测试不会进入宿主。

1. **编译和编辑器读同一份清单。** [StageServices](../../tools/workspace/src/pipeline.lin) 与[编辑器映射](../../tools/workspace/src/editor.lin)递归收集允许目录中的 Lin 文件，按稳定路径排序。公共服务仍组装到单一 `services` 包，按文件名落入 `source/services/`。同包重名、大小写冲突和生成名冲突均在写入前报出原路径。编辑器断点按映射回到原文件及行号。
2. **按资源清单同步。** [Materialize](../../tools/workspace/src/pipeline.lin)创建带标记的 `godot/addons/godot_lin/`，同步已启用场景及其依赖，保留相对路径，在编辑器与平台导出前均完成。未标记目录拒绝覆盖，项目自有主题和页面不得放入生成目录。同步前检查依赖闭包、文件大小写、资源引用和缺失项。
3. **固定包边界清楚。** 通用 Lin、默认场景和绑定随固定包发布。构建和校验采用同一份输入摘要。变更共享固定层后重新构建，旧基线继续保留。兼容业务补丁和资源变化使用现有版本系统。单个服务的代码同步与玩家客户端热更新分别验收。
4. **本地项目与公开仓库分开。** 共享框架、公开文档和自动化只依赖 Tower 与通用测试数据。仅本机使用的项目不进入 Git 索引、示例、公开路径清单或源码归档。[源码归档器](../../tools/workspace/src/bundle.lin)使用公开路径清单，整个 `games/` 都不进入 `just bundle`。独立项目由 `just standalone <id> <版本>` 显式选择并导出，SDK 与项目文件单独验收。

### 验收文件放在哪里

| 位置 | 维护内容 |
|---|---|
| `tests/runtime/` | 界面栈、事件、偏好、存档恢复、请求取消和资源释放。以现有 `services.lin` 为入口，扩展通用断言 |
| `tests/platforms/` | 窗口与安全区样本、触控坐标、微信胶囊、后台恢复和平台导出验证 |
| `tests/editor/` | 从公共入口跳到嵌套源码，诊断与断点返回正确文件，切换项目后映射互不覆盖 |
| `examples/tower/tests/` 与 `examples/tower/tools/` | 建造位、波次、战报、收益、存档兼容及回放基准 |
| `bin/reports/` | 本地日志、截图、性能数据和差异报告，不纳入项目源码 |

## 5. 实施顺序与验收

当前以 Tower 为唯一示例，已有正式项目仅在本机按需接入。不额外创建测试游戏，不要求公开构建环境拥有私有项目。

| 顺序 | 前置和交付 | 验收后才进入下一项 |
|---|---|---|
| P0.1 目录与工具 | 记录 Tower 旧存档和八波基准。落实私有项目隔离、服务清单、编辑器映射与页面依赖同步 | 无私有项目也能检查和构建 Tower。嵌套 Lin 文件可跳转到原文件，重名被拒绝，源码归档不含私有内容 |
| P0.2 共享界面 | 接入 UI 栈、通用设置、事件、音量和偏好，优先完成横屏布局 | Tower 在同一战场打开及关闭设置，音量重复提交只通知一次。切回前台布局正确，重启能读档。用同一布局测试数据校验竖屏 |
| P0.3 Tower 完整迁移 | 拆分输入、界面、表现、流程与存档，移除旧路径和重复实现 | 八波结果逐项一致。第八波基准为 7,726 tick、11 生命、247 金币、119 击杀、1 漏怪。重开后无额外监听或残留节点 |
| P1.1 战斗与 P1.2 基础服务 | 逐项接入网络、下载、资源缓存、对象池、本地化、诊断与版本回退 | 超时取消后不更新已关页面，缓存释放可观测，旧句柄被拒绝，离线能启动，更新失败可回退 |
| 跨平台与同步验收 | 对 Tower 进行平台回归，对已授权的本地游戏验证共享升级 | 同一处修复重新构建即可生效，游戏自有文件摘要不变。Windows、Web、Android、微信与 Apple 的编译、模拟器和真机结果分开记录 |

**完成标准**　Tower 的公开入口和普通项目一致，专用代码只剩塔防相关行为。公共能力有唯一源码、测试位置和明确的游戏扩展点。一次共享修复不需要手工向每个游戏复制文件。

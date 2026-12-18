# 框架能力目录与 Tower 迁移计划

2026-12-18 · 目录迁移与验收 · [客户端框架主计划](new_game_framework.md) · [现有工作区](../layout.md) · [屏幕适配](adaptive_ui.md)

**框架维护一份通用实现，Tower 升级后全面使用它。** 游戏项目拥有玩法、页面入口、主题、协议和数据。`examples/tower/` 是唯一示例。正式游戏使用 `games/<id>/`，与 Tower 遵守相同的目录和接口约定。下文保留目录规划和迁移对照，具体入口见[框架手册](../framework.md)。目录按需建立。

## 1. 改一项功能，应该去哪里

表中框架路径相对 `framework/fixed/`，游戏路径相对 `examples/tower/` 或 `games/<id>/`。游戏入口决定何时使用服务。

| 能力 | 框架维护，升级时共享 | 游戏维护，升级时保留 |
|---|---|---|
| 游戏逻辑 | 提供时钟、输入和服务接口，框架不依赖具体玩法 | `fixed/gameplay/<玩法>/` 执行命令、校验条件、改变状态和结算。初始可替换规则放在 `fixed/game_rules_base/` |
| UI 管理入口 | `ui/mount/` 提供根场景、层与动态实例，`ui/navigation/` 处理页面栈、返回、焦点和关闭清理 | `fixed/game_bootstrap/ui/` 菜单入口、访问条件、暂停策略 |
| 屏幕与输入 | `ui/layout/` 计算设计坐标和安全区，`ui/projection/` 转换对象标记，`game_services/input/` 管理触点捕获与取消 | `game.json` 声明方向，`fixed/game_bootstrap/input/` 将手势解释为玩法命令 |
| 通用页面 | `ui/pages/` 设置、确认、加载、重试。`ui/themes/` 默认外观 | `godot/ui/` 专属场景与主题，`fixed/game_bootstrap/ui/` 专属控制器和通用页扩展 |
| 事件与计时 | `game_services/events/` 排队、订阅、一次性监听、取消、计时器 | `fixed/game_bootstrap/events/` 业务事件、参数、处理函数 |
| 存档与设置 | `game_state/` 读写、校验、备份、迁移执行、通用偏好 | `fixed/game_state/` 业务槽位、版本字段、迁移规则和保存时机 |
| 网络与下载 | `game_services/network/` HTTP、WebSocket、超时及连接，`game_services/download/` 排队、校验、取消、原子写入 | `fixed/game_bootstrap/network/` 协议、登录和重试条件，`resources/config/` 非敏感服务配置 |
| 流程与场景 | `game_services/scenes/` 流程转换、切换、失败恢复 | `fixed/game_bootstrap/flow/` 负责加载、进场和离场，`fixed/gameplay/` 决定回合推进和胜负，`godot/` 存放场景 |
| 资源与版本 | `game_resources/` 清单、依赖、缓存、签名验证、灰度选择、回退 | `resources/` 内容、`game.json` 版本映射、`fixed/game_rules_base/` 首版、`hot/` 后续变更 |
| 日志与调试 | `game_services/diagnostics/` 日志、过滤、性能与服务状态，`ui/debug/` 开发叠层 | `game.json` 的 `debug_view`、`tests/` 的操作与预期快照 |
| 数据与本地化 | `game_services/data/` 配置索引和会话数据，`game_services/localization/` 语言选择与回退 | `resources/config/` 业务表、`resources/localization/` 文案 |
| 对象池与音频 | `game_services/pool/` 租借、代次和回收，`game_services/audio/` 播放、分组、音量与恢复 | `fixed/game_bootstrap/view/` 节点重置与表现，`resources/audio/` 音效 |
| 生命周期与平台 | `game_bootstrap/` 启动及暂停恢复，`game_services/ports/` 平台调用入口 | `fixed/game_bootstrap/main.lin` 和 `screen.lin` 接收回调，按游戏需求响应 |

**判断边界**　“关闭弹窗后恢复焦点”属于框架。“关闭设置后是否继续本局”属于游戏。“一次有效设置变化只通知一次”属于框架。“第八波结束后写入最高击杀数”属于 Tower。

### 游戏逻辑放在哪里

**新的玩法从游戏自己的 `fixed/gameplay/<玩法>/` 开始写。** 它和 `game_bootstrap/` 同级，属于固定包内的 Lin 业务源码。按业务命名目录，例如建造用 `building/`，战斗用 `battle/`，背包用 `bag/`。一个功能从一个文件开始，职责增多时再拆分。不在各游戏预建相同的一组空目录。

**背包模块统一使用 `bag`。** `fixed/gameplay/bag/` 负责物品增减、堆叠和容量校验，`fixed/game_bootstrap/ui/bag/` 负责背包界面交互，`godot/ui/bag/` 存放背包场景。各层遵循同一套[命名规范](../naming.md)。

| 要实现的行为 | 目标位置，相对游戏根目录 |
|---|---|
| 点击升级、选择目标、读取输入 | `fixed/game_bootstrap/input/` 或 `ui/` 发出一次升级命令，参数使用业务 ID |
| 检查等级和余额、扣费、提升等级、产生结果 | `fixed/gameplay/building/upgrade.lin`。校验失败保持原状态，成功只提交一次 |
| 各等级的基础造价和时间 | `resources/config/`，加载校验后将所需数值传给玩法 |
| 预期需要独立替换的费用算法 | `fixed/game_rules_base/game_logic.lin` 定义首版纯函数。玩法调用该函数取得费用，再决定能否执行 |
| 当前等级和余额的保存、恢复及版本迁移 | `fixed/game_state/` 管理状态根、持久字段和存档适配。玩法修改同一份运行状态，UI 只读快照 |
| 已发布后首次修改上述函数 | `hot/game_logic/v0001.lin` 保存该模块的完整变更版，并在 `game.json` 声明版本。没有补丁时保持空目录 |

**一次操作的调用顺序**　界面或回放发送命令 → `main.lin` 的 `OnCommand` 分派 → 玩法读取状态、配置和版本规则 → 返回结果及业务事件 → 接入层按需存档、播放音效、刷新 UI。鼠标、触控和回放共用同一个业务入口。UI 不直接扣费，存档恢复不重新执行消费命令。

**依赖和验证**　玩法只接收所需的业务数据、命令、步长和可重放的外部输入。状态根可以组合玩法模块定义的状态类型，玩法模块不反向引用宿主 `^Game`、Godot 节点、平台 API 或网络连接。固定层框架保持 Lin NoGC，新增玩法的高频计算单独验证分配情况。用同一条命令分别验证成功、资源不足、已达上限以及重复结算，在没有场景树时也能检查结果。

**更新边界**　修改 `gameplay/`、状态布局或规则签名需要重建固定包。只调兼容数值表走资源更新。现有[规则收集器](../../tools/workspace/src/rules.lin)只接受六类已有基线模块的版本覆盖。兼容函数的 LBC 仅用于支持该能力的目标，Web、微信和 Apple 新增代码随新固定包交付。

## 2. 共享源码目录

`framework/bindings/` 保留唯一一套 Godot.Lin 绑定。平台实现和导出配置继续归 `framework/platforms/`。业务层通过同一个 `import services` 入口使用固定层能力，公共 Lin 代码保持 `@file:NoGC`。下面的树列出主要文件，不要求一次创建全部模块。

```text
framework/fixed/
├── lin_services/
│   ├── lin.toml                       services 包定义
│   ├── services.lin                   游戏调用入口
│   ├── context.lin                    会话、队列、句柄及释放
│   └── pump.lin                       主线程分发和异步完成
├── game_bootstrap/
│   └── lifecycle.lin                  启动、时钟推进、前后台和退出
├── ui/
│   ├── mount/                         ui_root.tscn、registry.lin、instances.lin
│   ├── navigation/                    stack.lin、focus.lin、input_guard.lin
│   ├── layout/                        metrics.lin、viewport.lin、tracks.lin、transform.lin、nine_slice.lin
│   ├── projection/                    anchor.lin
│   ├── pages/
│   │   ├── settings/                  settings_page.lin、settings.tscn
│   │   ├── confirm/                   confirm_page.lin、confirm.tscn
│   │   ├── loading/                   loading_page.lin、loading.tscn
│   │   └── retry/                     retry_page.lin、retry.tscn
│   ├── themes/                        default.tres
│   └── debug/                         layout_overlay.lin、layout_overlay.tscn
├── game_services/
│   ├── input/                         pointer.lin、capture.lin
│   ├── events/                        events.lin、timers.lin
│   ├── scenes/                        flow.lin、scenes.lin
│   ├── network/                       network.lin、http.lin、socket.lin、messages.lin
│   ├── download/                      download.lin
│   ├── diagnostics/                   log.lin、diagnostics.lin
│   ├── data/                          session_data.lin、tables.lin、values.lin
│   ├── localization/                  language.lin
│   ├── pool/                          pool.lin
│   ├── audio/                         sound.lin
│   └── ports/                         ports_native.lin、ports_web.lin
├── game_state/                        store.lin、preferences.lin
├── game_resources/
│   ├── catalog.lin                    资源清单、读取、兼容性
│   ├── cache.lin                      依赖、缓存、租约
│   └── updates/                       selection.lin、updates.lin
└── game_rules_base/                   lin.toml，仅定义规则包
```

### 通用页面如何交付

以设置页为例。场景和控制器放在同一目录，设计师在 `settings.tscn` 调整控件，程序员在 `settings_page.lin` 维护行为。应用主题优先于共享默认主题。公共修复进 `framework/fixed/ui/`，游戏只保存自己的入口、主题和扩展。完整替换的页面由游戏维护，升级检查要列出替换项。

| 阶段 | 文件和行为 |
|---|---|
| 源码 | `framework/fixed/ui/pages/settings/` 持有唯一控制器和默认场景，引用 `ui/themes/default.tres` |
| 编译 | 控制器随 `services` 编译。场景、主题和显式依赖按资源清单同步，禁止整目录复制 Lin 源码到 Godot 工程 |
| 运行 | 游戏打开 `res://framework/ui/pages/settings/settings.tscn` 对应的已注册页面。按游戏会话实例化，公共层只持有受控句柄 |
| 定制 | 游戏可从 `godot/ui/themes/` 提供自己的主题，或从 `fixed/game_bootstrap/ui/` 注册额外操作。框架升级不会写入这些目录 |
| 验收 | 在 Tower 修改主题，单独修复共享控制器。重新构建后所有已接入项目获得修复，Tower 自有主题及存档保持不变 |

**页面栈与场景切换分开。** 弹窗挂在 UI 层，不能用 `ShowScene` 替换当前关卡。游戏在打开时记录原暂停状态，捕获输入，待 `ui_open` 确认后交互。关闭时撤销页面订阅和请求，恢复焦点与原暂停状态。来迟的回调通过页面代次校验。失败时恢复原界面，禁止把本来就暂停的对局强制恢复。

**屏幕和输入共享同一个结果。** 默认横屏 1920 × 1080，可选竖屏 1080 × 1920。Godot 以 `canvas_items` 和 `expand` 保留设计区，扩展可见画布。`ui/layout/` 产生布局快照，页面、场景显示、触控和调试层都读取它。平台差异在后端消化，游戏只解释已经变换好的坐标。详细计算见[自适应规范](adaptive_ui.md)。

## 3. Tower 升级后采用标准游戏结构

Tower 作为第一个完整使用新版框架的游戏。保留塔防玩法、资源、身份、历史存档和演示规则。通用页面栈、事件队列、读写器、网络客户端和更新器全部使用共享实现。构建工具、框架和起步模板不得按 `tower` 这个 ID 选择特殊逻辑。

```text
examples/tower/
├── game.json                          方向、能力、资源依赖、版本和调试配置
├── fixed/
│   ├── game_bootstrap/
│   │   ├── main.lin                   组装游戏、接收命令、导出快照
│   │   ├── screen.lin                 对接宿主生命周期和输入
│   │   ├── smoke.lin                  对局回归入口
│   │   ├── ui/                        battle_hud.lin、battle_report.lin、arrange.lin、settings_entry.lin
│   │   ├── input/                     plot_hit.lin，仅处理战场地块
│   │   ├── view/                      battlefield.lin、map.lin、actors.lin、effects.lin
│   │   ├── events/                    battle_events.lin
│   │   └── flow/                      scene_flow.lin，进场与离场
│   ├── gameplay/
│   │   ├── battle/                    round.lin、action.lin，波次、攻击和胜负
│   │   ├── building/                  build.lin、upgrade.lin，建造、升级与出售
│   │   └── field/                     meadow.lin，统一校验场景与存档的关卡数据
│   ├── game_state/                    state.lin、progress.lin、map.lin
│   └── game_rules_base/               game_logic.lin、game_battle.lin、game_ui.lin
├── godot/
│   ├── main.tscn                      挂载 Runtime、战场和 UI 层
│   ├── project.godot                  与 game.json 的横屏配置保持一致
│   ├── ui/                            Tower 专有场景及 themes/ 主题
│   ├── view/                          battlefield.tscn、plot.tscn、enemy.tscn、projectile.tscn、effect.tscn
│   └── fonts/                         游戏字体及其许可
├── hot/                               保留已有演示版本和约定的六个模块目录
├── resources/                         config/、textures/、audio/、localization/
├── tests/                             场景快照入口、八波期望、触控、设备和版本兼容样本
└── tools/                             Tower 专用字体与回放检查
```

`games/<id>/` 使用同样的项目边界，业务目录按实际玩法命名。不继承塔防地图、战报、造塔或演示补丁。首版只声明 v0，未使用的热更模块只保留目录标记。网络未启用时不生成游戏协议、不依赖远端登录。已有项目升级时保留原目录、ID、包名、用户数据路径和密钥，使用迁移清单接入，不重跑建项命令覆盖。

### Tower 旧代码怎么处理

源码路径相对 [Tower 启动目录](../../examples/tower/fixed/game_bootstrap/)。测试数据仍放在示例根目录的 `tests/`。

| 迁移前位置 | 迁移后的职责 | 移除旧路径前必须确认 |
|---|---|---|
| `main.lin` 的 `OnCommand`、`ReadView` | 保留命令分派与快照，局内推进和结算交给 `../gameplay/battle/` | 业务命令编号、快照字段和八波结果一致。玩法计算不访问 Godot 节点、文件和网络 |
| [game/round.lin](../../examples/tower/fixed/gameplay/battle/round.lin) 和 [game/action.lin](../../examples/tower/fixed/gameplay/battle/action.lin) | 战斗迁至 `../gameplay/battle/`。建造、升级、出售迁至 `../gameplay/building/`，只接收操作所需的塔位与经济数据 | 战斗调用建造，建造不反向依赖整局战斗。金币不足不扣费，满级升级失败，出售只返还一次 |
| `screen.lin` 的 `Popup`、`OnInput`、`Pointer` | 卡牌和操作由 Godot 按钮信号处理，`input/` 判定战场塔位 | 删除手工弹窗栈和重复点击坐标。弹窗内点击不造塔，旋转或后台切换取消拖动 |
| `hud.lin` 的 `Header`、`Footer`、`Dialog` | HUD 和战报归 `ui/`，通用设置与确认交给框架 | 清除重复绘制的通用对话框。HUD 的排版和点击取自同一批控件，战报只显示本局数据 |
| 关卡几何与角色绘制 | [地图](../tower_maps.md)来自 `godot/view/battlefield.tscn` 或 Lin 存档。`gameplay/field/` 保存数值快照，`view/` 同步状态和场景池 | Godot 绘制与播放动画，重开后无重复敌人或失效句柄 |
| `../game_state/progress.lin` | 继续维护 `results` 槽、胜场和最高击杀，存储与迁移执行交给共享服务 | v1 的 `best` 可迁移至 v2 的 `best_kills`。同一场胜利只结算一次，设备测试数据单独存放 |
| `smoke.lin` 和 `tests/` | 保存 Tower 的业务断言。公共 UI、事件、存档及网络断言归 `tests/runtime/` | 删除重复的公共服务测试，保留平台真实触控、音频、存档与后台恢复验收 |

**依赖方向。** `main.lin`、`screen.lin` 是宿主和游戏的连接处。`ui/` 和 `view/` 接收状态，更新原生控件和战场实例，`input/` 产生命令，`gameplay/` 处理游戏逻辑。共享服务不得导入玩法模块、读取塔位或持有 `^Game`。

## 4. 迁移现有服务和构建工具

先调整组装和源码定位，再移动文件。保留 `services.RegisterUI`、`OpenUI`、`CloseUI`、`Listen`、`SaveState` 等公开接口，原生端与 WASM 使用相同的业务入口。一个能力只有一个实现来源，迁移时删除被替代的旧文件或旧函数。

| 迁移前的源文件，相对 `framework/fixed/` | 目标位置或拆分方式 |
|---|---|
| `lin_services/services.lin`、`game_services/pump.lin` | `lin_services/` 下分为入口、会话上下文和主线程分发 |
| `game_bootstrap/lifecycle.lin` | 保留生命周期，输入结构与归一化移至 `game_services/input/pointer.lin` |
| `game_services/views.lin` | 窗口栈归 `ui/navigation/`，流程转换与场景装载归 `game_services/scenes/` |
| `game_services/events.lin` | `game_services/events/` 中拆分订阅队列与计时器，共用会话时钟 |
| `game_services/data.lin` | 会话数据与表归 `game_services/data/`，语言归 `game_services/localization/`，偏好归 `game_state/preferences.lin` |
| `game_services/http.lin`、`network.lin` | 协议和连接归 `game_services/network/`，传输队列和落盘归 `game_services/download/` |
| `game_services/diagnostics.lin`、`sound.lin`、`pool.lin`、`ports_*.lin` | 分别移到 `game_services/` 下的 `diagnostics/`、`audio/`、`pool/`、`ports/` |
| `game_state/store.lin`、`game_resources/catalog.lin`、`game_resources/cache.lin` | 保持路径及已有数据格式 |
| `game_resources/selection.lin`、`updates.lin` | 统一归 `game_resources/updates/`。签名决策和运行时激活分开维护 |

### 工具必须同时满足的条件

**源码目录与构建。** [源码映射](../../tools/workspace/src/sources.lin)统一供构建与编辑器使用。`fixed/game_bootstrap/` 和 `fixed/game_state/` 合并到 `source/src/`，`fixed/gameplay/` 映射到 `source/src/gameplay/`，规则包单独处理。目录层级和原文件行号均保留。没有 `fixed/gameplay/` 的旧项目仍可构建。玩法模块仅可直接导入规则、同层子包与允许的标准库，不直接调用宿主或原生接口。

1. **编译和编辑器读同一份清单。** [StageServices](../../tools/workspace/src/pipeline.lin) 与[编辑器映射](../../tools/workspace/src/editor.lin)递归收集允许目录中的 Lin 文件，按稳定路径排序。公共服务仍组装到单一 `services` 包，按文件名落入 `source/services/`。同包重名、大小写冲突和生成名冲突均在写入前报出原路径。游戏侧保留 `src/ui/`、`src/view/` 等真实子模块，禁止将所有游戏文件压到同一层。
2. **按资源清单同步。** [Materialize](../../tools/workspace/src/pipeline.lin)创建带标记的 `godot/framework/`，同步已启用场景及其依赖，保留相对路径，在编辑器与平台导出前均完成。未标记目录拒绝覆盖，项目自有主题和页面不得放入生成目录。同步前检查依赖闭包、文件大小写、资源引用和缺失项。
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

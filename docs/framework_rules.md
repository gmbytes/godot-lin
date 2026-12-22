# Godot-Lin 游戏开发规范

本规范随 `just new` 写入游戏目录，与 `game.json` 同级。下文路径均相对该目录，命令在包含 `justfile` 的工程根目录运行。团队可以在文末补充本项目的约定。框架升级保留这份文件，升级时可与 SDK 中的 `docs/framework_rules.md` 对照。

## 1. 从哪里开始

先看 `game.json` 中的 `product`、`display.orientation` 和 `features`。`product` 是游戏 ID，必须与游戏目录名一致。`features` 选择共享框架能力，业务模块按目录发现。空工程只提供入口、场景根、共享 UI 和规则基线，不预装玩法。

| 任务 | 工作区，`<id>` 取自 `product` | 独立工程 |
| --- | --- | --- |
| 首次准备 | `just setup` | `just setup` |
| 编辑器验证 | `just test-editor <id>` | `just test-editor` |
| 刷新源码索引 | `just index <id>` | `just index` |
| 检查页面绑定 | `just gen-view <id>` | `just gen-view` |
| 检查配置和资源 | `just validate <id>` | `just validate` |
| 本地运行 | `just run <id>` | `just run` |

日常改动默认只做编辑器验证。按需使用索引、绑定和配置检查。明确需要平台验收时再执行指定平台的任务。

## 2. 按功能组织代码与资源

同一功能沿用一个英文模块名。以背包为例，程序在 `game/features/bag/` 工作，美术和场景在 `godot/features/bag/` 工作。模块内的 Lin 文件直接平铺，按实际需要创建。

```text
game/
  bootstrap/main.lin        初始化、宿主回调、命令路由
  common/                   游戏内跨模块共享的能力
  features/bag/
    model.lin               库存数据、使用条件与结算
    controller.lin          校验请求、提交变更、通知页面
    ui_bag.lin              背包列表与选中状态
    ui_detail.lin           详情与可用状态
    ui.json                 页面、节点、信号与订阅
  rules/                    规则基线
  state/                    会话、持久状态与存档迁移
godot/
  main.tscn                 游戏主场景
  project.godot             Godot 工程设置
  common/                   共用字体、主题、音频与组件
  features/bag/
    ui_bag.tscn             背包场景
    ui_detail.tscn          详情场景
    textures/               背包专用美术
  addons/godot_lin/         框架生成，禁止手改
hot/                        后续规则版本
resources/                  可独立更新的配置、语言与资源
tests/                      游戏测试与预期数据
tools/                      可选的游戏专属工具
bin/                        本地生成物
```

- 自建目录和文件主名使用 `lower_snake_case`，以英文字母开头。路径大小写必须和磁盘一致。Lin 类型、公开函数和 Godot 节点用 `PascalCase`，变量和字段用 `camelCase`。
- 只在同一职责的代码较多时拆文件，如 `model_enemy.lin`、`model_projectile.lin`、`view_actor.lin`。模块内不再套 `gameplay/`、`ui/` 子目录，也不为未开发的功能建立空实现。
- 专属场景、动画、特效和音频跟随所属模块。多个功能实际共用的内容再移到 `common/`。跨游戏通用能力通过框架复用，游戏中不复制框架实现。

## 3. 依赖与数据流

| 文件 | 编译归属 | 约束 |
| --- | --- | --- |
| `model.lin`、`model_*.lin` | `src.gameplay.<模块>` | 纯 Lin 计算。只依赖规则、确定性模型及允许的标准库。时间步、输入和配置值由调用方传入 |
| `controller.lin` | 与入口和全局状态同属 `src` | 协调本模块操作，函数用业务名区分，如 `BagAction`。避免多个模块都定义 `Handle` |
| `ui_*.lin` | `src.ui_<模块>` | 从模型刷新 Godot 控件，管理本页临时状态 |
| `view_*.lin` | `src.view_<模块>` | 同步场景节点、位置、动画和实例租约 |
| `game/common/` | `src.common` | 游戏内共享的适配和工具，避免依赖具体页面 |

模型不得读取控件、引擎、系统时间、网络、文件或原生接口。跨模块通过命令、页面请求和数据通知协作，不能导入其他模块的 `src.ui_*`、`src.view_*` 或查找对方的私有节点。框架不得引用具体游戏代码。

一次使用物品的处理顺序为「读取物品 ID → 按最新配置和库存校验 → 计算结果 → 一次提交库存和奖励 → 通知受影响的页面」。校验失败保持原状态。按钮文字、可见性和点击次数不能作为结算依据。

## 4. 场景与 UI

1. 保留 `godot/main.tscn` 中的 `SceneRoot`、`UIRoot` 和 `Runtime`。战场放在 `SceneRoot`，屏幕界面走 `UIRoot`，`Runtime` 连接 LinHost。子弹用 Godot 场景实例，Lin 计算弹道，`view_*.lin` 将位置写回节点。
2. 在 Godot 中用 `Control`、`Container`、`Button`、`Label`、主题和动画编辑界面。普通按钮使用 `pressed`，交给 Godot 处理命中、焦点和绘制。Lin 业务层不手绘按钮，也不另算按钮点击矩形。
3. 在模块的 `ui.json` 声明页面。`scene` 必须落在 `res://features/<模块>/` 下。页面名、命令名、挂载点在游戏内唯一。一个游戏最多一个 `Main` 常驻 HUD，普通页面用 `Page`，浮层用 `Popup`，阻挡交互的弹窗用 `Modal`。
4. 生成器按模块生成强类型节点访问器和命令路由。使用 `src.ui` 的 `ui.Open`、`ui.Close`、`ui.Back` 管理页面。已经由声明绑定的信号不再手动连接。页面只传业务 ID，当前最多一个 `I64` 参数。

例如，若 `ui_detail.tscn` 是一个 `Control`，并已将 `Title` 和 `Back` 设为唯一名称，可在 `game/features/bag/ui.json` 声明详情页。

```json
{
  "pages": {
    "item_detail": {
      "scene": "res://features/bag/ui_detail.tscn",
      "layer": "Modal",
      "args": { "itemId": "I64" },
      "nodes": { "Title": "Label", "Back": "Button" },
      "signals": { "%Back.pressed": "back" },
      "events": "DetailLifecycle",
      "watch": ["inventory", "config"]
    }
  }
}
```

调用 `ui.Open(ui.ItemDetailPage(1002))` 后，请求成功入队才返回真。入口用 `ui.IsBagCommand(op)` 分派给背包控制器。收到 `ui.DetailLifecycle` 时，第一参数是生命周期阶段，第二参数是物品 ID。`UI_REFRESH` 时从当前模型查值，`ui_detail.lin` 可直接使用 `ItemDetailView().title`。库存成功提交后调用 `ui.Invalidate(ui.WATCH_INVENTORY)`，可见页面合并刷新，隐藏页再次展示时读取最新值。

- `UI_CREATE` 负责实例级初始化，`UI_OPEN` 重置本次参数和临时状态，`UI_SHOW` 恢复展示，`UI_LAYOUT` 调整布局。`UI_HIDE` 只表示不可见，`UI_CLOSE` 结束本次打开周期，`UI_DESTROY` 释放实例资源。缓存页可多次打开，`UI_FAILED` 时恢复原交互状态。
- 计时器、订阅和租约绑定当前页面的 `Owner()`。异步回调保留发起时的页面快照，写回前确认该快照仍有效。关闭后重开的页面不能接收上一次操作的结果。
- 横竖屏、安全区和缩放使用框架布局快照与 Godot 锚点、容器。方向变化后重新布局并取消失效的手势。处理场景点击前检查 `ui.SceneInputAllowed()`。

## 5. 配置、存档与热更新

- 新游戏默认无需 Excel。启用表格时用 `lin-xlsx-config` 将客户端输出指向游戏目录，通过 `cfg.Tables` 读取。`ValidateTables` 校验业务约束，`OnConfigChanged` 在成功切换后重算派生值。禁止手改 `bin/config/` 或在换表时重置玩家进度。
- 存档写入稳定业务 ID、数据和版本。不要保存 Godot 句柄、页面编号、生成的命令编号或内存地址。升级先校验和迁移，失败保留原档。恢复状态时不重放发奖、扣款等命令。
- `game/rules/` 放版本 0 的规则基线，后续版本按 `hot/game_logic/v0001.lin` 的形式存放，并与 `game.json` 的 `profiles` 对齐。更改结构、宿主接口、页面绑定或随包场景需要重建客户端。Web、微信和当前 Apple 目标使用包内预置规则。

## 6. 构建与提交

- 构建、安装、打包和发布从根目录 `justfile` 进入。复杂处理编译为 Lin 工具。项目不新增或内嵌 Python、Shell、PowerShell、批处理或 Node.js 构建脚本。运行时 JS、编辑器、自动化测试和第三方上游工具链遵循各自约定。
- 使用锁定的 Lin 版本与项目的 `godot-lin-binding`。绑定和生成的 UI 胶水保持 `@file:NoGC`。优先使用强类型接口，在热点中复用有效句柄。对象释放或租约结束后停止访问。
- 提交游戏源码、场景、资源、配置、测试和本规范。独立仓库保留 `framework.lock.json` 和配套 `vendor/` 版本包。不要提交 `bin/`、`.godot/`、`godot/addons/godot_lin/` 或密钥。开发私钥仅留在工程根目录受忽略的 `keys/`。
- `tests/host/` 中的 Lin 回调随宿主编译。独立回放、布局样本和测试数据放在其他测试目录。业务入口或调试观察点改名时同步更新 `tests/editor.json`。

## 7. 本项目补充约定

在这里记录团队决定、适用模块和例外原因。改变框架通用约定时，先核对当前版本的实现与文档。

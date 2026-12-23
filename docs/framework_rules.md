# Godot-Lin 游戏开发规范

工作区游戏的本规范与 `game.json` 同级。独立工程将本规范放在 `thirdparty/godot-lin/framework_rules.md`。下文的游戏路径均相对 `game.json` 所在目录，命令在包含 `justfile` 的工程根目录运行。团队可以在文末补充本项目的约定。框架升级保留这份文件，升级时可与 SDK 中的 `docs/framework_rules.md` 对照。

## 1. 从哪里开始

先看 `game.json` 中的 `product`、`display.orientation` 和 `features`。`product` 是游戏 ID。工作区游戏的目录名必须与 ID 一致，独立工程的根目录可以另取名。`features` 选择共享框架能力，业务模块按目录发现。空工程只提供入口、场景根、共享 UI 和规则基线，不预装玩法。

| 任务 | 工作区，`<id>` 取自 `product` | 独立工程 |
| --- | --- | --- |
| 首次准备 | `just setup` | `just setup` |
| 编辑器验证 | `just test-editor <id>` | `just test-editor` |
| 刷新源码索引和 UI 绑定 | `just index <id>` | `just index` |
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
    ui_item_detail.lin      详情、订阅与回调
  rules/                    规则基线
  state/                    会话、持久状态与存档迁移
godot/
  main.tscn                 游戏主场景
  project.godot             Godot 工程设置
  common/                   共用字体、主题、音频与组件
  features/bag/
    ui_bag.tscn             背包场景
    ui_item_detail.tscn     详情场景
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

### AI 和人工都能直接编辑的页面

工作区新游戏在首次建立编辑器索引时生成 `bin/games/<id>/generated/ui/manifest.json`。独立工程在根目录运行 `just setup` 后可直接读取。空工程的 `pages` 为空，`sharedPages` 列出已启用的共享页，`signals` 可查支持的节点类型和信号参数，`lifecycle` 列出生命周期回调。添加页面只需编辑下方的场景和 Lin 源码，无需 `ui.json` 或 Unique Name。

页面由同一模块下同名的两个文件组成。场景放在 `godot/features/<模块>/ui_<页面>.tscn`，回调放在 `game/features/<模块>/ui_<页面>.lin`。页面名在游戏内唯一。普通组件用 `card.tscn` 这样的文件名。只有需要注册到页面栈或作为常驻 HUD 的场景使用 `ui_` 前缀。

以下两个文件可以直接放进空工程。在 `godot/features/bag/ui_item_detail.tscn` 创建详情弹窗。

```tscn
[gd_scene format=3]

[node name="ItemDetail" type="CenterContainer"]
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
grow_horizontal = 2
grow_vertical = 2

[node name="Card" type="VBoxContainer" parent="."]
layout_mode = 2
custom_minimum_size = Vector2(320, 0)

[node name="Title" type="Label" parent="Card" groups=["@lin"]]
layout_mode = 2
horizontal_alignment = 1

[node name="Back" type="Button" parent="Card" groups=["@lin"]]
layout_mode = 2
text = "Back"
```

在 `game/features/bag/ui_item_detail.lin` 声明策略和回调。

```lin
import src.ui

pub fun ItemDetailConfig() -> ui.Config {
    ui.Config{layer:.Modal; focus:"Back"; watch:ui.WATCH_INVENTORY}
}

pub fun ItemDetailOnRefresh(itemId: I64) {
    _ = ItemDetailView().title.SetText("Item " + I64ToString(itemId))
}

pub fun ItemDetailOnBackPressed() { _ = ui.Back() }
```

在 `game/bootstrap/main.lin` 加上 `import src.ui`，将已有的 `OnReady` 改为 `fun OnReady(g: ^Game) -> Bool { ui.Open(ui.ItemDetailPage(1002)) }`。运行后标题应为 `Item 1002`，点击 Back 返回。库存更新后调用 `ui.Invalidate(ui.WATCH_INVENTORY)`，可见页面会合并刷新。

**编辑规约**

- 只给 Lin 要访问的节点添加 Godot 分组 `@lin`。例如已有 `groups=["qa"]` 就追加成 `groups=["qa", "@lin"]`。保留正常的节点名、其他分组、资源 ID、主题、锚点和布局。节点移动后，更新场景内受影响的 `parent` 和连接路径。
- 页面内导出的节点名唯一。字段和类型来自节点名与 Godot 类型，例如 `Title` 对应 `title: godot.Label`。改名时同步修改 Lin 引用、回调、`focus` 和 `content`。不要手写节点路径、命令编号或重复连接。
- 信号回调用 `页面名On节点名信号名`，例如 `ItemDetailOnBackPressed`。无业务状态的回调放在页面文件并加 `pub`。需要游戏状态时把该回调写到同模块的 `controller.lin`，第一个参数用 `g: ^Game`。同名回调只定义一次。
- 默认页面不需要 `Config`。若需要策略，返回一个静态 `ui.Config{...}` 字面量。普通页面用 `.Page`，弹窗用 `.Modal`，浮层用 `.Popup`，常驻 HUD 用 `.Main`。生命周期方法可接收一个同名的 `I64` 业务 ID，生成器据此生成打开函数。
- 标记必须位于 `[node ...]` 的 `groups` 数组内。清单里用节点的 `scene` 和 `line` 定位继承的定义。未提供节点 `scene` 时使用页面的 `scene`。用字段的 `prefix` 加上 `signals` 表里对应信号的 `suffix` 得到函数名，参数类型看 `payload`。
- 修改前读取清单，缺失或过期时用 `just gen-view <id>` 单独生成。修改后刷新清单并对比差异。`just index <id>` 和编辑器验证也会刷新清单。核对页面、节点、类型、回调签名和 `connections`，确认没有丢失旧连接或意外导出装饰节点。生成文件只读。最后运行 `just test-editor <id>`。独立工程省略命令里的游戏 ID。
- 导航提交后执行打开和关闭回调，`OnTick` 后合并布局和刷新。
- 生命周期按 `OnCreate`、`OnOpen`、`OnShow`、`OnLayout`、`OnRefresh`、`OnHide`、`OnClose`、`OnDestroy` 组织，函数名加页面前缀。缓存页可多次打开，`OnFailed` 处理创建或绑定失败，`OnBack` 接管系统返回。
- 计时器、订阅和租约绑定当前页面的 `Owner()`。异步回调保留发起时的页面快照，写回前确认该快照仍有效。关闭后重开的页面不能接收上一次操作的结果。
- 横竖屏、安全区和缩放使用框架布局快照与 Godot 锚点、容器。方向变化后重新布局并取消失效的手势。处理场景点击前检查 `ui.SceneInputAllowed()`。

## 5. 配置、存档与热更新

- 新游戏默认无需 Excel。启用表格时用 `lin-xlsx-config` 将客户端输出指向游戏目录，通过 `cfg.Tables` 读取。`ValidateTables` 校验业务约束，`OnConfigChanged` 在成功切换后重算派生值。禁止手改 `bin/config/` 或在换表时重置玩家进度。
- 存档写入稳定业务 ID、数据和版本。不要保存 Godot 句柄、页面编号、生成的命令编号或内存地址。升级先校验和迁移，失败保留原档。恢复状态时不重放发奖、扣款等命令。
- `game/rules/` 放版本 0 的规则基线，后续版本按 `hot/game_logic/v0001.lin` 的形式存放，并与 `game.json` 的 `profiles` 对齐。更改结构、宿主接口、页面绑定或随包场景需要重建客户端。Web、微信和当前 Apple 目标使用包内预置规则。

## 6. 构建与提交

- 构建、安装、打包和发布从根目录 `justfile` 进入。复杂处理编译为 Lin 工具。项目不新增或内嵌 Python、Shell、PowerShell、批处理或 Node.js 构建脚本。运行时 JS、编辑器、自动化测试和第三方上游工具链遵循各自约定。
- 使用锁定的 Lin 版本与项目的 `godot-lin-binding`。绑定和生成的 UI 胶水保持 `@file:NoGC`。优先使用强类型接口，在热点中复用有效句柄。对象释放或租约结束后停止访问。
- 提交游戏源码、场景、资源、配置、测试和本规范。独立仓库同时提交 `thirdparty/godot-lin/` 下的 `framework.lock.json`、`bootstrap/` 和 `vendor/` 版本包。不要提交 `bin/`、`.godot/`、`godot/addons/godot_lin/` 或密钥。开发私钥仅留在工程根目录受忽略的 `keys/`。
- 可以在 `tests/host/editor_ui.lin` 编写 `fun CheckEditorUI(g: ^Game, tick: I64) -> ?Bool`。`just test-editor` 在每帧导航完成后、`OnTick` 前运行检查。用生成的节点引用触发信号，断言业务数据和控件状态。`.None` 继续等待，`.Some(true)` 通过，`.Some(false)` 失败。调试器断开前需报告结果。此文件只用于编辑器索引和调试构建，不进入发布包。无窗口验证不检查视觉遮挡和实际点击坐标。
- `tests/host/` 中的其他 Lin 回调随宿主编译。独立回放、布局样本和测试数据放在其他测试目录。业务入口或调试观察点改名时同步更新 `tests/editor.json`。

## 7. 本项目补充约定

在这里记录团队决定、适用模块和例外原因。改变框架通用约定时，先核对当前版本的实现与文档。

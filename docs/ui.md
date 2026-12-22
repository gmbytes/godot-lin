# 在游戏里接入 Godot 页面

`just new my_game --orientation portrait` 创建一个空场景。默认的 `godot/main.tscn` 已挂载共享 UI 根节点和 LinHost，`game/features/` 和 `godot/features/` 尚无业务模块。运行时看见深色背景是预期结果。无需复制 UI 服务、主题或宿主代码。

如果游戏在工作区外，可用 `just new my_game --orientation portrait --output ../my_game`。在 `../my_game/games/my_game/` 编辑下文的文件。命令在 `../my_game/` 执行，首次运行先执行 `just setup`，其余命令省略游戏 ID。

## 先试共享页面

在新游戏的 `game/bootstrap/main.lin` 加上 `import src.ui`，在 `OnReady` 里调用 `ui.Open(ui.SettingsPage())`，重新运行 `just run my_game`。框架从 `game.json` 的 `features` 选取共享设置页、加载页、确认页和重试页。测试完可删掉这次调用。默认不主动打开任何页面。

想看完整业务流程可执行 `just run tower`，点击 HUD 的「背包」，选择一件物品，点使用，再逐层返回。Tower 的物品、价格和结算规则都在示例工程里。

## Tower 如何使用 Godot 控件

[HUD 的背包按钮](../examples/tower/godot/features/battle/ui_hud.tscn)是 Godot `Button`。Godot 处理点击，发出 `pressed` 信号。[战斗页面声明](../examples/tower/game/features/battle/ui.json) 将信号映射为 `OpenBag`，[Lin 页面逻辑](../examples/tower/game/features/battle/controller.lin) 调用 `ui.Open(ui.BagPage())` 打开[背包场景](../examples/tower/godot/features/bag/ui_bag.tscn)。Godot 负责绘制、容器排版、焦点和滚动。Lin 的[布局适配](../examples/tower/game/features/battle/ui_layout.lin)根据屏幕空间调整排列方向、字号和部分控件尺寸。

- `just test tower -p windows` 启动 Godot，向视口发送触控事件，检查按钮响应、页面开关和焦点恢复。
- `just test-layout tower` 用 31 组屏幕宽高分别组合 3 档密度、2 个设计方向、安全区开关和胶囊开关，得到 744 个输入。先从 Godot 场景提取地图数据，再由 Windows x64 和 WASM 分别执行纯 Lin 计算，逐项比对坐标与布局结果。控件数量与此计数无关。

## 做一个自己的弹窗

1. 在游戏的 `godot/features/info/ui_info.tscn` 创建铺满父节点的 `Control`。添加两个子节点 `Title`（Label）和 `Back`（Button），在 Godot 编辑器中为两者启用「作为唯一名称访问」。用容器和锚点排版，为按钮设置返回文字。保留 `pressed` 给生成器连接。
2. 创建 `game/features/info/ui.json`，让 `scene` 指向同名 Godot 功能目录中的场景。`focus` 指向首次展示时的按钮，`back` 走框架返回流程。

```json
{
  "pages": {
    "info": {
      "scene": "res://features/info/ui_info.tscn",
      "layer": "Modal",
      "args": { "itemId": "I64" },
      "events": "InfoLifecycle",
      "watch": ["inventory", "config"],
      "focus": "%Back",
      "nodes": { "Title": "Label", "Back": "Button" },
      "signals": { "%Back.pressed": "back" }
    }
  }
}
```

3. 创建 `game/features/info/ui_info.lin`。生成器会把本模块的 `InfoView()` 写进同一编译包，页面可以直接调用。

```lin
pub fun Refresh(itemId: I64) {
    _ = InfoView().title.SetText("Item " + itemId.ToString())
}
```

4. 在 `game/bootstrap/main.lin` 导入 `src.ui` 和 `src.ui_info`，修改已有的两个函数。这里直接从入口转发刷新事件。业务操作变多时，可以像 [Tower 背包](../examples/tower/game/features/bag/controller.lin)一样在本模块的 `controller.lin` 里处理。

```lin
import src.ui
import src.ui_info

fun OnReady(g: ^Game) -> Bool {
    ui.Open(ui.InfoPage(1002))
}

fun OnCommand(g: ^Game, op: I64, first: I64, second: I64) -> I64 {
    if DebugBuild() { EditorCommand(op) }
    if op == ui.InfoLifecycle {
        if first == services.UI_REFRESH { ui_info.Refresh(second) }
        return 0
    }
    if op == 0 { return 0 }
    -1
}
```

5. 从框架根目录运行以下命令。独立 SDK 在游戏项目根目录执行相同命令，省略游戏 ID。

```text
just validate my_game
just gen-view my_game
just index my_game
just run my_game
```

构建和索引都会自动生成绑定。`just gen-view` 将检查用的副本写入 `bin/games/my_game/generated/ui/`。所有生成的 Lin 文件均使用 `@file:NoGC`，无需手改或提交。

| 生成文件 | 使用方式 |
|---|---|
| `src/ui/_views.lin` | 共享导航、页面请求、命令和订阅常量，使用 `ui.Open(ui.InfoPage(1002))` 请求打开 |
| `src/ui_info/_views.lin` | `info` 模块专属的节点类型和 `InfoView()`。仅为有控件声明的模块生成 |
| `services/_views.lin` | 页面策略、信号路由与挂载时节点校验 |

`game/features/<模块>/ui.json` 按模块名排序后一起验证。页面名、命令名、挂载点和唯一 HUD 在全游戏内检查，节点名在各自场景内检查。不同模块订阅同一个 `watch` 主题只占一位。修改声明、场景或 Lin 代码后需重建固定包，在 `just dev` 中按 `r`。

在 [Tower 游戏入口](../examples/tower/game/bootstrap/main.lin)中，`ui.IsBagCommand(op)` 将背包页面的生命周期和按钮信号统一交给 [背包控制器](../examples/tower/game/features/bag/controller.lin)。每个声明页面的模块都会生成 `Is<模块名>Command`。新增同一模块内的按钮只需修改该模块的场景、声明和处理函数。命令编号由生成器分配，禁止写入存档。

## 声明和边界

| 选项 | 行为 |
| --- | --- |
| `Main` | 常驻 HUD，声明对应的 CanvasLayer 场景，由框架借用 `UIMain`，不进入返回栈。每个游戏最多一个。 |
| `Page`、`Popup`、`Modal` | 分别用于普通页面、浮层和阻挡场景操作的弹窗。普通页面设置 `modal: true` 后挂在模态层。 |
| `mount` | 借用已挂在 `UIPanel/`、`UIPopup/` 或 `UIModal/` 下的节点，路径相对 UI 根。其他页面首次打开时从场景实例化。 |
| `cache` | 动态页面默认关闭后销毁。开启缓存后保留实例和一次性信号连接，每次打开分配新的所有者。`ui.ClearCache()` 只回收已关闭的动态页面。 |
| `content` | 指向已声明、固定设计尺寸且左上角锚定的 Control。框架在安全区内缩放、居中它，背景仍铺满。已自行用安全区布局的页面请省略。 |
| `nodes` | 支持 Control、Label、Button、TextureRect、ScrollContainer。短写 `"Title": "Label"` 查找 `%Title`。跨实例写 `"Title": {"path":"Card/%Title","type":"Label"}`。 |
| `signals` | 支持 Button 的 `pressed`。写 `"UseItem"` 生成 `ui.UseItem` 命令，写 `"back"` 触发返回。拖拽等特殊输入仍由游戏处理。 |
| `args` | 每页零个或一个 I64 参数。传入业务 ID，用当前数据重新查询。页面 ID 和命令编号仅在本次构建内有效。 |
| `events`、`onBack` | 指定独立、合法且不冲突的 Lin 名称，生成命令常量。自定义返回回调返回正数表示已处理，返回 0 走默认关闭。 |
| `watch` | 列出需要订阅的主题。`config` 和 `rules` 在对应版本成功切换后通知。游戏通过 `ui.Invalidate(ui.WATCH_INVENTORY)` 通知自有数据变化。 |

当前支持单例页面。一个工程最多 128 个声明页（含启用的共享页），每页最多 128 个字段，合计最多 62 个主题。生成器按场景所有者校验唯一名和类型，拒绝重复连接、命名冲突与无效参数。声明中的节点名和生成的符号使用英文标识符，页面名、主题名用小写下划线命名。

## 生命周期和数据

- `ui.Open(req)`、`ui.Close(id)`、`ui.Back()` 返回请求是否入队。模态请求入队成功即阻止场景输入。游戏在 `ui.SceneInputAllowed()` 通过后再处理场景交互。`ui.Top()` 返回栈顶声明页 ID，空栈返回 0，HUD 始终在栈外。
- 初次创建时通知 `UI_CREATE`，每次打开通知 `UI_OPEN`、`UI_SHOW`。布局有效后按需通知 `UI_LAYOUT` 和 `UI_REFRESH`。页面覆盖时收到 `UI_HIDE`，返回时再次 `UI_SHOW`。关闭会通知 `UI_CLOSE`，销毁时通知 `UI_DESTROY`。创建或绑定失败会回滚并通知 `UI_FAILED`。
- 生命周期回调的 `first` 是阶段，`second` 是页面参数。`services.CurrentUIEvent().page` 提供当次快照。计时器、订阅和租约使用 `ui.Page(id).Owner()` 归属当前打开周期。异步请求要保存原快照，回调前检查它的 `Owner() > 0`，防止旧请求操作重开的页面。
- 业务层先验证，再一次性提交数据，最后发送变化通知。可见页面每帧合并刷新，隐藏期间只记录待刷新，关闭后停止订阅。重新显示时从最新模型读数。配置切换不应重置玩家数据。
- 布局、控件、焦点和输入由 Godot 与框架处理。Lin 的业务模型不读控件文本来结算，也不手算按钮命中范围。

## 参考代码

从 [Tower 声明](../examples/tower/game/features/bag/ui.json) 跟到 [背包场景](../examples/tower/godot/features/bag/ui_bag.tscn)、[页面显示](../examples/tower/game/features/bag/ui_bag.lin)、[命令处理](../examples/tower/game/features/bag/controller.lin) 和 [库存模型](../examples/tower/game/features/bag/model.lin)。[场景回归](../examples/tower/tests/host/inventory_smoke.lin) 使用真实 Godot 控件。框架的 [页面入口](../framework/game/ui/ui_manager.lin) 和 [生命周期](../framework/game/ui/internal/page_lifecycle.lin) 不包含 Tower 的物品定义。

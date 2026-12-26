# 用 Godot 场景和 Lin 回调创建页面

每个业务页面有两个源文件。Godot 场景决定控件、层级、布局和类型，Lin 文件定义显示逻辑和回调。涉及库存、战斗或存档时，同模块的 `controller.lin` 读取或提交游戏状态。生成器只读取这几份源文件。

| 要改什么 | 在哪里改 |
| --- | --- |
| 按钮、文案、布局、主题、动画 | `godot/features/bag/ui_item_detail.tscn` |
| 页面策略、订阅、控件刷新、纯界面回调 | `game/features/bag/ui_item_detail.lin` |
| 需要访问 `^Game` 的信号或生命周期 | `game/features/bag/controller.lin` |
| 库存结算和校验 | `game/features/bag/model.lin` |

`just new my_game --orientation portrait` 创建空场景，已挂载 `UIRoot`、`SceneRoot` 和 `Runtime`。初次启动只有背景。独立工程可用 `just new my_game --orientation portrait --output ../my_game`。在新目录运行 `just setup`，直接编辑根目录下的 `game/` 和 `godot/`。独立工程的命令省略游戏 ID。

工作区新游戏首次建立编辑器索引时就会生成 `bin/games/my_game/generated/ui/manifest.json`，独立工程在运行 `just setup` 后生成。`just setup --core` 跳过编辑器索引。空工程的 `pages` 是空数组，可以先从 `signals.Button` 查按钮回调，或从 `sharedPages` 选择共享页面。无需创建 `ui.json` 或配置 Unique Name。

## 从空项目接入第一个弹窗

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

如果只需要共享设置页，直接调用 `ui.Open(ui.SettingsPage())`。在 `game.json` 的 `features` 中选择 `ui_mount` 和需要的共享页。业务页由目录发现，不需要登记到游戏清单。

## AI 编辑流程

1. 先读游戏的 `framework_rules.md`。打开工程根目录下的 `bin/games/my_game/generated/ui/manifest.json`。文件缺失或过期时运行 `just gen-view my_game`。修改已有页面时，按 `feature` 和 `page` 找到目标。点开节点的 `scene`（省略时取页面的 `scene`）和 `line` 可定位到实际定义。这个文件只用于核对。
2. 在 Godot 的节点分组中加入 `@lin`，或直接修改文本场景的节点头。例如 `groups=["qa", "@lin"]`。保留原有分组、资源 ID、节点名、主题和其他页面。不要把标记写进节点名、属性行或注释。无需设置 Unique Name，也不按控件种类添加前缀。
3. 只标记 Lin 需要访问的节点。用正常的语义名，例如 `Confirm`、`Title`、`Volume`。同一页的导出名不能重复。生成器把 `Title` 转为 `title: godot.Label`，把 `Confirm` 转为 `confirm: godot.Button`。移动节点时更新场景内的 `parent`、连接和动画路径，保持节点名即可保留 Lin 访问方式。
4. 重新生成。在 `signals` 中按控件类型查找信号，把节点的 `prefix` 与信号的 `suffix` 连起来就是回调名，`payload` 给出参数类型。纯界面回调写在同名 Lin 文件，使用 `pub`。需要状态时，改写到同模块的 `controller.lin` 并把 `g: ^Game` 放在首位。每个回调只写一次。
5. 再次生成并检查差异。在对应节点的 `connections` 中确认预期的信号和回调，未涉及的节点和回调仍在。重命名节点时还要检查 Lin 引用、`focus` 和 `content`。最后运行 `just test-editor my_game`。生成器检查声明，编译器检查方法调用和类型。视觉效果仍需在 Godot 里查看。

可以把下面这一段作为编辑要求交给 AI。

> 给背包详情页添加一个使用按钮。先读取游戏规范并核对现有页面清单。在原有容器里加入名为 UseButton 的 Godot Button，添加 @lin 分组。复用原来的主题、排版和库存结算函数。让按钮的 pressed 信号只处理一次。不要改生成物、其他页面或框架代码。重新生成并核对字段、类型和回调，再运行编辑器验证，说明实际检查了哪些交互。

### 输出在哪里

`just index <id>` 和 `just test-editor <id>` 都会更新工程根目录下的 `bin/games/<id>/generated/ui/`。只想刷新这份输出时运行 `just gen-view <id>`。生成器拒绝覆盖没有管理标记的目录。页面校验失败时会清理上一次受管理的结果，避免误读旧清单。编译时直接读取场景和 Lin 源码，生成的 Lin 文件使用 `@file:NoGC`。无需复制、编辑或提交它们。

| 文件 | 用途 |
| --- | --- |
| `manifest.json` | 页面与源码位置、策略、生命周期、导出字段、可用信号、签名和连接状态 |
| `src/ui/generated_views.lin` | 共享页面 ID、请求构造函数、订阅常量和导航 API |
| `src/ui_bag/ui_item_detail.generated.lin` | 模块内的 `ItemDetailNodes` 和 `ItemDetailView()`，有导出节点时生成 |
| `src/generated_ui_dispatch.generated.lin` | 将连接和生命周期匹配到已声明的函数 |
| `services/generated_views.lin` | 挂载、路径解析、类型校验、连接和清理策略 |

清单中的 `sharedPages[].request` 是共享页面的请求函数名，例如 `SettingsPage`。`lifecycle[].suffix` 要加在页面名后，`acceptsPageArgument` 表示回调能否接收页面 ID。`signals` 的键是可导出的节点类型，值为空数组表示可获取引用但没有自动连接的信号。`pages[].nodes[].connections` 只列出已声明并匹配的连接。未使用的信号不会引入额外的运行时绑定。

页面文件名使用小写下划线，例如 `ui_item_detail` 生成 `ItemDetail`。同一游戏内页面名唯一，业务模块之间可以复用控件名。场景的继承基类参与解析。嵌套实例只导出显式标记的实例根，内部节点由子场景管理。普通组件使用 `card.tscn` 这样的名字。布局辅助文件如 `ui_layout.lin` 不需要同名场景。

## 回调和参数

命名规则是 `页面名On节点名信号名`，信号名转成 PascalCase。空参数写成 `()`。函数返回 `Unit`。只声明需要处理的信号，标记控件本身不会自动触发游戏操作。不要再给同一节点的同一信号添加场景连接或手动调用 `Connect`。

| 控件例子 | Godot 信号 | 页面名为 Options 时的函数 |
| --- | --- | --- |
| Button / TextureButton | pressed | `OptionsOnSavePressed()` |
| Button | button_down、button_up | `OptionsOnCardButtonDown()`、`OptionsOnCardButtonUp()` |
| CheckBox / CheckButton | toggled | `OptionsOnMusicToggled(enabled: Bool)` |
| HSlider / VSlider | value_changed | `OptionsOnVolumeValueChanged(value: F64)` |
| OptionButton | item_selected | `OptionsOnLanguageItemSelected(index: I64)` |
| LineEdit | text_changed、text_submitted | `OptionsOnNameTextChanged(text: String)`、`OptionsOnNameTextSubmitted(text: String)` |
| TextEdit | text_changed | `OptionsOnMemoTextChanged()` |
| AnimationPlayer | animation_finished | `OptionsOnPlayerAnimationFinished(name: String)` |
| Control | focus_entered、focus_exited、mouse_entered、mouse_exited、resized | `OptionsOnCardFocusEntered()` 等 |
| Timer | timeout | `OptionsOnCountdownTimeout()` |

框架只向可见、仍有有效所有者且允许交互的页面分派控件信号。蒙层、暂停、导航等待及页面离场可能阻止分派。用生命周期处理必要的初始化与清理。写回滑条或按钮状态时，可用 `SetValueNoSignal`、`SetPressedNoSignal` 避免反馈循环。原生调用和 Web 宿主对带参数的信号使用同步传参，文本在业务回调边界转换成 Lin 字符串。

## 策略和生命周期

默认值是单例 `.Page`。需要额外策略时，在页面 Lin 文件里声明 `pub fun 页面名Config() -> ui.Config`，只返回静态的 `ui.Config{...}` 字面量。生成时不会执行游戏代码。配置中的 `focus` 和 `content` 都使用节点原名。

| 字段 | 写法与作用 |
| --- | --- |
| `layer` | `.Page` 为普通页面，`.Popup` 为浮层，`.Modal` 自动阻断下层交互。`.Main` 是唯一的常驻 HUD，继承共享 UI 根并挂在主场景里 |
| `modal`、`cache` | 普通页可指定 `modal:true`。默认关闭时销毁，`cache:true` 保留节点和一组连接 |
| `focus` | 首次显示时尝试聚焦的控件，例如 `"Back"` |
| `content` | 在安全区里按场景尺寸居中的内容节点。使用有明确尺寸的 Control，避免其位置再由父容器控制 |
| `watch` | 用 `ui.WATCH_INVENTORY \| ui.WATCH_COINS` 订阅。规则或配置成功切换会通知 `WATCH_RULES`、`WATCH_CONFIG` |
| `mount` | 复用已在 UI 根下放置的页面，例如战报使用 `"UIModal/Report"`。常驻 HUD 自动使用 `UIHUD` |

常驻页在布局回调中可用 `services.FitEdgeRows(services.Screen(), rows)` 预估顶栏和底栏，再调用 `services.ArrangeEdgeRows(rows)` 应用。参数 `services.EdgeRows` 的 `header`、`dock`、`side`、`margin` 使用场景测得的设计尺寸，受中央最小尺寸约束。`joinTopRight`、`joinBottomLeft`、`joinBottomRight` 可将空角槽并入本行中槽。角槽节点保留，宽度归零且不响应输入。重新测量窗口后按需再次应用。默认九槽和竖屏分行保持原样。

页面最多接收一个 `I64` 业务 ID。生成器从生命周期的参数推断请求签名。有多个生命周期接收 ID 时，参数名要相同。控制器可以额外接收首位的 `^Game`。信号参数与页面参数独立，按钮操作可以用 `ui.Page(ui.ITEM_DETAIL).arg` 读取本次打开的 ID。初次创建和最终销毁回调不接收业务 ID。

- 导航提交后先处理打开和关闭回调，再进入本帧游戏逻辑。布局与数据刷新在 `OnTick` 后按需合并。
- `OnCreate` 按实例初始化。`OnOpen` 重置本次临时状态。`OnShow` 在首次展示或重新露出时执行。布局可用后按需调用 `OnLayout`、`OnRefresh`。
- `OnHide` 表示当前不可见。`OnClose` 结束本次打开周期。`OnDestroy` 清理实例资源。缓存页重新打开会获得新的所有者。创建或连接失败时回滚并通知 `OnFailed`。
- `ui.Open`、`ui.Close` 和 `ui.Back` 返回请求是否入队。没有 `OnBack` 时返回会关闭栈顶。声明 `OnBack` 后由回调决定下一步，需要关闭时调用 `ui.Close`。避免在 `OnBack` 里再次调用 `ui.Back`。名为 Back 的按钮对应 `OnBackPressed`，由按钮回调发起返回请求。
- 输入前检查 `ui.SceneInputAllowed()`。当前页快照由 `services.CurrentUIEvent().page` 提供。计时器和租约使用 `ui.Page(id).Owner()`。异步结果写回前，检查发起时保存的快照仍有有效所有者。
- 数据提交后调用 `ui.Invalidate(mask)`。可见页每帧合并刷新，隐藏时记录变化，关闭后停止订阅。单个游戏最多 128 页（含共享页），每页最多 128 个导出字段，最多 62 个订阅主题。宿主的 256 个信号连接由页面和其他系统共同使用。

## 让编辑器验证操作结果

`just test-editor <id>` 会检查生成规则，再启动 Godot 调试进程。游戏可以在 `tests/host/editor_ui.lin` 中提供 `CheckEditorUI(g: ^Game, tick: I64) -> ?Bool`。编辑器在每次物理更新的导航提交后、`OnTick` 前调用它。返回 `.None` 等待下一步，`.Some(true)` 表示通过，`.Some(false)` 表示失败。测试断开前必须给出结果。普通调试会话不执行这些操作，发布构建不编译这个文件。

假设前面的空工程在 `OnReady` 打开详情页，可以用以下回归检查文案、返回信号和页面释放。

```lin
import godot
import src.ui
import src.ui_bag

fun CheckEditorUI(g: ^Game, tick: I64) -> ?Bool {
    if tick < 2 { return .None }
    if tick == 2 {
        let page = ui_bag.ItemDetailView()
        if !godot.Obj(page.title.id).Call("get_text").Is("Item 1002") { return .Some(false) }
        if godot.Obj(page.back.id).EmitSignal("pressed") != 0 { return .Some(false) }
        return .None
    }
    .Some(ui.Top() == 0 && ui.Page(ui.ITEM_DETAIL).root == 0)
}
```

测试在无窗口模式触发真实 Godot 信号，可验证生成的连接、业务结果和生命周期。按钮是否被遮挡、触控位置和视觉效果需要额外的界面检查。

## Tower 中的完整流程

运行 `just run tower`，从 [HUD](../examples/tower/godot/features/battle/ui_hud.tscn) 的背包按钮进入 [背包](../examples/tower/godot/features/bag/ui_bag.tscn)，选择物品并打开 [详情](../examples/tower/godot/features/bag/ui_item_detail.tscn)。[战斗控制器](../examples/tower/game/features/battle/controller.lin) 处理按下、抬起和页面打开。[背包控制器](../examples/tower/game/features/bag/controller.lin) 从当前页面读物品 ID，交给 [库存模型](../examples/tower/game/features/bag/model.lin) 校验并结算。控件文本只负责显示。

[编辑器回归](../examples/tower/tests/host/editor_ui.lin) 验证使用物品、数据刷新、选中状态、返回、战报与缓存重开。[场景回归](../examples/tower/tests/host/inventory_smoke.lin) 检查真实控件、焦点、缓存和所有者。框架的 [导航入口](../framework/game/ui/ui_manager.lin) 与 [生命周期](../framework/game/ui/internal/page_lifecycle.lin) 在所有游戏间共享。

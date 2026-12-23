# 共享游戏框架使用手册

## 同一份框架，两类入口

从仓库根目录运行 `just setup`。要体验现有功能，执行 `just run tower`。打开设置并关闭音效，回到战场再打开设置，随后重启核对保存结果。按 F2 可以观看八波演示。要开发新游戏，按[建项指南](porting.md)执行 `just new <id>`。不要从 Tower 复制项目。

| 需要改什么 | 共享能力 | 游戏自己的文件 |
|---|---|---|
| 页面、弹窗、返回与焦点 | [页面](../framework/game/ui/assets/pages/)和[导航](../framework/game/ui/internal/) | `godot/features/` 中编辑原生控件和主题，`game/features/<模块>/ui_*.lin` 中连接信号和同步状态 |
| 屏幕适配、触控、拖动 | [布局](../framework/game/ui/internal/)和[输入](../framework/game/services/input/) | `game.json` 选择方向，`game/features/battle/view_input.lin` 解释未被控件处理的战场触点 |
| 游戏规则、地图、战斗和背包 | 框架只提供运行和更新机制 | `game/features/<模块>/model.lin` 和 `model_*.lin` 维护纯 Lin 玩法。首版可替换规则放在 `game/rules/` |
| 节点、角色和特效 | [引擎绑定](../framework/bindings/)和[节点池](../framework/game/services/pool/) | `game/features/battle/view_*.lin` 根据状态更新场景。`godot/` 保存游戏拥有的场景、字体和主题 |
| 状态和存档 | [存储、校验、备份及设置](../framework/game/state/) | `game/state/` 保存业务结构、存档版本、迁移函数和写入时机 |
| 事件、计时、网络、音频、数据 | [会话和队列](../framework/game/services/)及[各项服务](../framework/game/services/) | `game/bootstrap/` 负责组装和生命周期，业务消息、服务器地址和重试策略归游戏 |
| 资源与版本 | [资源清单、依赖、缓存和更新事务](../framework/game/resources/) | `resources/` 放配置、图片、音频和语言。`hot/` 放确实需要发布的规则增量 |

**游戏逻辑只处理状态。** Tower 从[战场场景](../examples/tower/godot/features/battle/battlefield.tscn)或 [Lin 整图存档](../examples/tower/game/state/map.lin)读取道路、建造位和边界，统一为经过校验的 `battle.Lane`。详见[地图编辑器输出约定](tower_maps.md)。Lin 计算命中、费用、移动和弹道。[场景同步](../examples/tower/game/features/battle/view_actor.lin)根据实体编号租借和归还节点，写回位置、精灵帧和血量。Godot 场景管理纹理、动画和绘制。修改外观不需要调整战斗规则。

## 挂载位置

新建工程在 `godot/main.tscn` 直接实例化[共享 UIRoot](../framework/game/ui/assets/mount/ui_root.tscn)。需要自己的 HUD 时，在 Godot 中新建继承该场景的 `godot/features/battle/ui_hud.tscn`，替换主场景的 `UIRoot` 实例，保留 `SceneRoot` 和 `Runtime` 两个同级节点。`ui_mount` 在 `NewGame` 前绑定根和槽位。`godot/addons/godot_lin/` 由工具组装，编辑共享实现请修改 `framework/game/ui/`。

| 从后到前 | Lin 常量 | 适用内容与输入行为 |
|---|---|---|
| `UIMain` | `UI_MAIN` | 常驻 HUD，指定 `Full`、`Projected` 或安全区九个槽位之一 |
| `UIPanel` | `UI_PANEL` | 普通面板，如物品详情。仅操作区接收点击 |
| `UIPopup` | `UI_POPUP` | 高级浮层，如下拉菜单。允许点击空白处的下层控件 |
| `UIModal` | `UI_MODAL` | 模态弹窗，沿用页面栈、遮罩和返回操作 |
| `UIFeedback` | `UI_FEEDBACK` | 只读提示，不占焦点，点击透传 |
| `UIExclusive` | `UI_EXCLUSIVE` | 独占界面，只允许一个活动实例，释放后恢复下层输入 |

例如，用 `services.UISlot(services.BOTTOM_RIGHT)` 找到常驻主界面右下角。动态实例使用 [MountUI](../framework/game/ui/internal/instances.lin)。假设 `node` 是已实例化且还没有父节点的 `godot.Node`，其对应的 Godot 类型为 `Control`。

```lin
let panel = services.MountUI("marker",node,services.MountSpec{layer:services.UI_FEEDBACK})
if !panel.Valid() { return false }
_ = panel.Show()
_ = panel.Hide()
_ = panel.Show()
panel.Release()
_ = node.FreeDetached()
```

退出时对挂载句柄调用 `Release()`，再按原归属释放借用节点。重复调用安全，旧句柄无法操作后续同名实例。挂载失败时检查 `panel.error`。只有 `UI_MAIN` 需要指定 `slot`。默认每个宿主最多 32 个动态挂载。

## 添加 HUD 按钮

`just new` 默认生成空场景。下面以 [Tower](../examples/tower/game/features/bag/ui_bag.lin) 的背包为例，按钮与交互范围都在 Godot 中编辑。

1. 在 [HUD](../examples/tower/godot/features/battle/ui_hud.tscn) 的 `UIMain/SafeArea/TopRight/System` 下添加 `Button`，命名为 `Bag`，在分组中加入 `@lin`。由 Godot 布局、命中和绘制。
2. 在[战斗控制器](../examples/tower/game/features/battle/controller.lin)中定义 `HudOnBagPressed(g: ^Game)`，调用 `ui.Open(ui.BagPage())`。[背包页面](../examples/tower/game/features/bag/ui_bag.lin)通过 `BagConfig` 选择缓存、焦点和订阅。选择物品后用 `ui.Open(ui.ItemDetailPage(1002))` 传递 ID。
3. 运行 `just gen-view tower`。在 `bin/games/tower/generated/ui/manifest.json` 中确认 `Bag` 的 `pressed` 已连接。编译与编辑器索引自动调用同一生成器。
4. [库存模型](../examples/tower/game/features/bag/model.lin)只验证和结算数据。[背包控制器](../examples/tower/game/features/bag/controller.lin)在提交库存与金币后调用 `ui.Invalidate(ui.WATCH_INVENTORY | ui.WATCH_COINS)`，由[页面控制器](../examples/tower/game/features/bag/ui_bag.lin)使用 `BagView()` 和 `ItemDetailView()` 刷新控件。
5. `just test-editor tower` 检查页面生成和编辑器调试。场景格式、回调和缓存约定见[UI 接入](ui.md)。

## 接入页面

`just new` 已在 `game.json` 启用挂载和共享页面。按需选择功能。

```json
{
  "display": {"orientation": "landscape"},
  "features": ["ui_mount", "settings", "confirm", "loading", "retry"]
}
```

[清单](../framework/features.json)声明版本、依赖、场景、事件和对应的服务测试。构建拒绝重复事件、重复页面、缺失依赖和依赖环。构建先解析依赖与场景引用，生成注册入口，再把选中页面及其引用的场景和主题同步到 `godot/addons/godot_lin/`。此目录由工具管理。服务源码统一编译为 `services` 包。选择页面控制注册与场景资源，未开启的服务代码是否进入二进制还取决于编译器。

```lin
import src.ui

pub fun OpenSettings() -> Bool {
    ui.Open(ui.SettingsPage())
}
```

- `ui.Open`、`ui.Close`、`ui.Back` 按请求顺序提交。模态页面入队即拦截下层输入。`ui.Top()` 返回已提交的栈顶，`ui.HasModal()` 包含待打开模态，`ui.SceneInputAllowed()` 用于战场输入。
- `PageTheme` 和 `PageText` 可覆盖风格及文案。`SetEffects` 先持久化，再切换效果音组。只有实际变化才发布 `effects_changed`。失败时保持原状态。参考 [Tower 设置入口](../examples/tower/game/common/settings.lin)。
- `ListenPage`、`SchedulePage`、`FetchPage` 和 `PreloadPage` 绑定本次打开。关闭时自动释放对应监听、计时器、下载与资源租约。`ui.Page(ui.BAG).Owner()` 在关闭后返回 0，重新打开会分配新标识。
- `confirm`、`loading` 和 `retry` 触发 `confirmed`、`cancelled`、`retry_requested`。需要在关闭之后接收的结果应由上级页面或会话监听，不能依赖已退出页面的监听。
- 项目有自己的主题与文案时，编辑 `godot/features/` 和 `resources/localization/`。共用功能的修正只改 `framework/`。重新构建后，在 `bin/games/<id>/<目标>/features.json` 查看注册顺序、启用的功能，并对照共享源文件和资源的 SHA-256。

## 一套坐标用于显示和输入

`canvas_items + expand` 保留 Godot 画布。共享布局在此基础上按横屏宽度或竖屏高度确定设计单位。3200 × 1440 的横屏对应 2400 × 1080 的 Godot 画布、1920 × 864 的设计范围。使用 `ui_mount` 时，`Input.px/py` 已转换为设计坐标。旧项目继续使用画布坐标。

1. 用 `services.Screen()` 读取布局快照。`ready` 为假时停止玩法输入。`version` 变化时重排并撤销未完成的手势。
2. `SlotRect` 返回槽位的设计矩形，`SlotRow` 返回整行。弹窗使用 `dialog` 或 `FitPopup`。`SetTextScale(130)` 表示 130% 的文字比例，支持 100 至 160。
3. 用 `ReferenceRect` 标出 `WorldBounds`，加载地图时同步边界。需要合并中行时先调用 `SpanMiddleRow(true)`，重新读取 `Screen().field` 再用 `FitWorld` 和 `PlaceWorld` 设置世界节点。按相同变换反算地块位置。密集建造位的消歧选择由 Tower 负责。
4. `just test-layout` 将 31 组屏幕宽高各配 24 组参数，Windows x64 和 WASM 分别执行相同的 744 个纯 Lin 计算用例。`just test-layout tower` 额外从 Godot 场景读取建造位并校验坐标。`just test tower` 验证 Godot 容器中的实际控件边界、模态遮挡和拖动。用 `just debug tower` 配合 VS Code 的 F3 查看布局和触点。实机还要检查刘海、胶囊、软键盘及文字。测试注入的铰链区域不能证明设备已上报折叠信息。

### 自动横竖屏

创建时使用 `just new my_game --orientation auto`。也可以加 `--output ../my_game` 创建独立工程。已有项目先运行 `just migrate my_game --orientation auto` 查看差异。自动模式依赖 `ui_mount`，沿用 `SceneRoot`、`UIRoot` 和九个槽位。默认建项仍为固定横屏，`--orientation portrait` 为固定竖屏。

| 环境 | 方向来源与适配方式 |
|---|---|
| Android、iOS | 生成的 Godot 项目启用传感器方向、重力和加速度计。[原生端口](../framework/game/services/ports/screen_native.lin)先读重力，缺少读数时尝试加速度计。系统已旋转窗口时清除旧的画布旋转，避免重复旋转。iOS 验证范围见[回归记录](validation.md#自动横竖屏验收)。 |
| 微信小游戏 | [微信宿主](../framework/platforms/web/lin_host.js)保持竖屏容器，按需监听加速度，后台取消监听。首个有效读数前按窗口方向显示。机顶朝左时系统胶囊在左，朝右时在右。系统弹窗和键盘仍跟随微信容器。 |
| 桌面和普通 Web | 按当前窗口宽高重排。拖动窗口可在电脑预览两种排版。 |

[方向判定](../framework/game/ui/internal/orientation.lin)要求同一候选方向有至少 240 毫秒的新读数，采样中断超过 650 毫秒则重新计时。平放、斜握和剧烈晃动保持上次稳定方向。横屏以 1920 × 1080 为基准按宽适配，竖屏以 1080 × 1920 为基准按高适配。1080 × 2400 的手机竖握可见 864 × 1920 设计单位，横握可见 1920 × 864。

页面按 `services.Screen().version` 变化重排。用 `portrait` 选排版，`turn` 只描述相对当前窗口的画布旋转。旋转时框架撤销未完成的触控，重新计算安全区和系统遮挡。同一局的玩法状态、页面栈和已选内容由游戏保留。Godot 控件与玩法输入已经共用变换，只有输出给外部测试驱动的点才调用 `services.ToWindow`。

如需让竖屏的中部区域占满宽度，布局变化后、摆放控件前可调用以下 Lin 代码。

```lin
let before = services.Screen()
if before.ready && before.portrait {
    _ = services.StackPortraitRows()
}
let layout = services.Screen()
```

当 `layout.grid.stacked` 为真时，`Left` 和 `Right` 分别变成中间区域上、下方的横排，`Bottom` 占一整行，两个底角动作放在最下方。容器内控件由游戏按可用空间排列。安全区小于 272 × 512 逻辑单位或空间不足时，函数返回 `false` 并保留原有布局，游戏仍可用 `SpanMiddleRow`。示例见 [Tower 重排](../examples/tower/game/features/battle/controller.lin)和[控件排列](../examples/tower/game/features/battle/ui_layout.lin)。

### 虚拟列表、分页、红点和手势

[通用组件](../framework/game/ui/components/)随 `services` 提供，数据、主题和按钮命令留在游戏中。列表父节点使用普通 `Control`，行节点左上锚定。不要用会自动重排孩子的 `Container`。例如可视区高 200、行高 50、上下各预留一行时，提前创建 7 个行节点即可覆盖任意滚动位置。

```lin
let window = services.VirtualRows(100000,scroll,200,50,1)
if !services.ArrangeRows(root,window,600.0) { return false }
let index = window.Index(0,7)
```

- `scroll` 和宽高均为设计单位。内容总高用 `window.extent`，实际滚动量用 `window.scroll`。依次用 `Index(slot,slots)` 得到各物理行对应的数据下标，返回 -1 表示隐藏。只在下标或数据改变时重绑内容。行池放不下整个窗口时排版返回失败。
- `Paginate(total,page,size)` 使用从 0 开始的页号和左闭右开的 `[first,end)`，自动夹紧越界页。检查 `valid` 后传给 `BindPager(prev,next,caption,page)`，显示从 1 开始的页号，空表显示 `0 / 0`。翻页操作由游戏处理。
- `BindBadge(node,unread,limit)` 在未读数为 0 时隐藏。正上限使用 Label 显示数字和超限加号，上限 0 可使用带样式的 Control 作为红点。组件会设置鼠标穿透。
- 主指按下时保存 `g = services.StartGesture(event,layout.version,now,12.0,500)`，阈值单位是设计单位和毫秒。后续每个输入都要接收返回值 `g = g.Step(event,layout.version,now)`。无输入的帧传 `services.Input{}` 推进长按计时。用单调时钟，按 `g.change` 处理点击、拖动、放下和长按。布局版本改变自动取消，失焦、遮罩出现或页面退出时主动执行 `g = g.Cancel()`。参考 [Tower 手势接入](../examples/tower/game/features/battle/controller.lin)。

## 调用 Godot API

在场景就绪或租到实例时取得节点，把句柄保存在游戏对象里。更新时调用实例方法。下面的四个方法随基础绑定一起生成，游戏无需额外配置 `api_classes`。

```lin
import godot

struct Actor {
    node: godot.Node2D
    body: godot.Sprite2D
    hp: godot.ProgressBar
}

@NoGC
fun Sync(actor: Actor, button: godot.Button, x: I32, y: I32, frame: I64, health: F64, visible: Bool) -> Bool {
    if !actor.node.SetPosition(x,y) { return false }
    if !actor.body.SetFrame(frame) { return false }
    if !actor.hp.SetValue(health) { return false }
    button.SetVisible(visible)
}
```

坐标有小数时用 `SetPositionV`。帧索引应在精灵图的范围内，血量要换算到该进度条的取值范围。实际的 [Tower 同步逻辑](../examples/tower/game/features/battle/view_actor.lin) 只在帧或血量变化时才写对应控件。归还池中实例后需丢弃本次租约的句柄。节点仍存活时，旧句柄无法代替租约校验。

窗口与控件也可以使用实例方法。生成器保留节点返回值的具体类型。`host.GetWindow().GetSize()` 返回可选的 `Vector2i`，而 `host.GetViewport().GuiGetFocusOwner()` 返回 `Control`。没有焦点时检查 `control.id == 0`。需要改变同一父节点下的顺序时使用 `parent.MoveChild(child,index)`，负索引从末尾算起。参考[屏幕测量](../framework/game/ui/internal/metrics.lin)、[挂载与排序](../framework/game/ui/internal/instances.lin)和[焦点恢复](../framework/game/ui/internal/input_guard.lin)。

批量更新也可以用实例方法。在 `game.json` 的 `api_classes` 中加入 `Line2D` 后，用 `road.SetPoints(points.AsSlice()[0..count])` 一次写入道路。参数是道路局部坐标，空切片会清空道路。调用返回时，临时数组和槽位已释放。参见 [Tower 换图](../examples/tower/game/features/battle/view_map.lin)。

对基础场景方法尚未覆盖的调用，在 `game.json` 的 `api_classes` 数组中增加声明类，重新生成编辑工程以查看签名和补全。以下示例只需包含 `Engine`。

```lin
import godot

@NoGC
fun Configure(root: godot.Node) -> Bool {
    let mark = godot.Mark()
    let ok = root.SetProcessPriority(10) && (root.GetProcessPriority() ?? -1) == 10
    var supported = false
    if let .Some(info) = godot.EngineApi.GetVersionInfo().AsDictionary() {
        supported = (info.GetInt("minor") ?? -1) == 8
    }
    godot.ReleaseTo(mark)
    ok && supported
}
```

| API | 原生 | Web、微信小游戏 |
|---|---|---|
| 布尔、整数、浮点数、向量、颜色、变换和四元数 | 按 Godot ABI 在栈上读写，调用 `ptrcall` | 同一 Lin 签名，`gd_typed` 校验类型和字节数后复制 |
| 节点、对象、引用计数资源 | 场景句柄核对实例 ID 和类标签，释放时由引擎通知清除记录。按需接口从 Variant 取 ID 后解析。资源结果转入借用槽后释放临时 `Ref` | 由宿主校验句柄和类型。跨 WASM 实例只传数据和槽号 |
| 字符串、`StringName`、`NodePath` | 借用 Lin 文本，构造和销毁临时 Godot 值 | 在同步调用期间复制 UTF-8 字节 |
| `Array` 和 `Dictionary` | 借用视图，调用内置类型的函数地址 | 使用同一视图和类型化调用协议 |
| 动态方法、Godot 变参方法 | `V.Call` 走 Variant | `V.Call` 走 `gd_callv` |

`NodeApi.GetChildren(node,false).AsArray()` 返回可选的 `ArrayView`，支持 `Size()`、`At(i)`、`IntAt(i)` 和 `NodeAt(i)`。`AsDictionary()` 返回可选的 `DictionaryView`，支持 `Size()`、`Get(key)`、`GetInt(key)` 和 `GetNode(key)`。当前字典视图使用字符串键。整数类型不符或缺失时返回 `.None`，节点失效时返回零句柄。容器视图与原始 `V` 共享作用域。跨帧先对 `V` 执行 `Keep()`，下次从 `Read()` 重新取视图，最后配对 `Release()`。

已知类型的控件优先用实例方法。`V` 还提供 `Get`、`Set`、`HasSignal` 和 `SetDeferred`。预先创建的 `godot.Key(...)` 可传给 `GetKey`、`SetKey`、`HasSignalKey`、`CallKey` 和 `EmitSignalKey`，其槽位只在借用期内有效。`V.Call`、`CallDeferred` 和 `EmitSignal` 由 Godot 解析变参。固定签名里有 `Variant` 参数时，可直接借用其地址或槽号。原生绑定找不到方法、哈希不匹配、必填对象为空或接收者失效时直接返回失败，避免同一动作执行两次。修改绑定和宿主后，需要重新构建固定包。

### 3D 场景绑定

[基础 3D 配置](../plugins/godot-lin-binding/tools/bindgen/spatial.lin)选取 56 个场景和资源类，可直接调用实例方法。更多接口由 `api_classes` 按声明类生成。`just check --api` 对照 Godot 4.8 原始描述，核对类名含 `3D` 的 171 个运行时类及其 2,912 个固定签名方法。此计数按名称筛选，未计入 `BoxMesh` 等名称不含 `3D` 的资源类。运行覆盖范围见[场景验收](validation.md)。

使用完整的 Godot 4.8 模板。导出 Web 时选 `-p web`。共用逻辑可在启动时调用 `godot.ClassExists("Node3D")` 判断是否加载 3D 场景。精简 Web 和当前微信模板会返回 `false`。加载含 3D 节点的场景前就要判断，避免引擎解析未注册的节点类型。

基础场景类可直接使用。以下函数给当前实例设置独立材质，不会改动其他实例共用的网格。示例中的 `Sun` 和 `Cube` 对应[测试场景](../plugins/godot-lin-binding/tests/project/stage_3d.tscn)。

```lin
import godot

@NoGC
fun LightAndTint(root: godot.Node) -> Bool {
    let sun = root.GetNode("Sun").AsDirectionalLight3D()
    let cube = root.GetNode("Cube").AsMeshInstance3D()
    if !sun.SetLightEnergy(1.25) || !cube.IsValid() { return false }
    let mat = godot.StandardMaterial3D.New()
    if !mat.IsValid() { return false }
    let ok = mat.SetAlbedo(godot.Color.New(1.0,0.5,0.125,1.0)) &&
        cube.SetMaterialOverride(mat.AsMaterial())
    mat.Release() && ok
}
```

| 需求 | 入口与约定 |
|---|---|
| 相机与拾取 | 用 `Camera3D.ProjectRayOrigin` 和 `ProjectRayNormal` 从视口坐标构造射线，`UnprojectPosition` 将世界坐标转回屏幕 |
| 网格与材质 | `BoxMesh.New()`、`MeshInstance3D.SetMesh`、`GetActiveMaterial`、`SetAlbedoTexture`。大量实例可使用 `MultiMesh.SetInstanceTransform` |
| 移动与命中 | 物理帧内使用 `CharacterBody3D.MoveAndSlide`、`IsOnFloor` 和 `GetFloorNormal`。射线和形状投射的 `GetCollider` 返回经校验的节点。先判断命中，形状投射还需检查索引 |
| 动画和导航 | `Skeleton3D.SetBonePosePosition`、`AnimationPlayer.Advance`、`Curve3D.AddPoint`。导航区入树后等物理服务器同步再查询路径 |

基础绑定的资源构造、加载和读取每次成功都持有一份引用，最多同时持有 128 份。一个有效的 `GetMesh()` 需要一次 `Release()`。复制句柄、`AsMesh()` 或 `AsBoxMesh()` 共用同一次释放权。转换可能失败，保留原句柄到释放为止。节点由场景树管理，已挂载的节点可用 `QueueFree()`。参见 [Lin 3D 场景测试](../plugins/godot-lin-binding/tests/probe/src/spatial.lin)。

高级空间查询可将 `Node3D`、`World3D`、`PhysicsRayQueryParameters3D` 和 `PhysicsDirectSpaceState3D` 追加到 `game.json` 的 `api_classes`。按需 API 返回的 `V` 按 `Mark()` 和 `ReleaseTo(mark)` 管理，读取命中字典后再还原栈。参考[空间查询和滑动碰撞](../tests/runtime/bindings.lin)中的 `SpatialApi`。运行 `just binding-scenes` 可复测完整流程，WebGL 的实际画面保存在 `bin/reports/bindings/stage_3d.png`。

## 服务寿命与容量

`services` 每个会话独立，服务层使用 `@file:NoGC`。绑定返回的 `godot.V` 在当前回调内借用。跨帧持有需配对 `Keep` 和 `Release`。游戏宿主、规则 VM、初始游戏对象以及 Godot 的节点与 Variant 有自己的内存生命周期。NoGC 编译检查只约束相应 Lin 源码。

| 能力 | 入口与容量 | 失败时怎么处理 |
|---|---|---|
| 请求与完成通知 | 每会话默认 32 条排队请求、64 个通知位置。带正数回复 ID 的请求先预留终态位置 | 拒绝时返回 false 或 0，调用方可稍后重试。普通事件不挤占预留空间。用 `Diagnostics` 查看 `inbox_peak`、`replies_reserved`、`replies_rejected` 和 `events_dropped` |
| 监听与计时器 | 默认各 32 项。`Listen` 支持一次性订阅，`Schedule` 使用逻辑帧 | 短生命期优先使用 `Page` 或 `Scene` 作用域。停止后不复用旧令牌 |
| HTTP、下载和 WebSocket | 8 个下载任务、8 个连接。`EnqueueGet` 只对显式选择的 GET 重试，最多 3 次 | `CancelTransfer` 只接受一次有效取消。超时为 -2，取消为 -4，摘要不符为 -5，落盘失败为 -6，回复内容无法保留为 -7。交易类请求由游戏处理幂等性 |
| 资源 | `Preload` 一次最多 8 个根，依赖共享缓存。默认 24 MiB、32 个条目、64 个租约 | 先检查 `Ready()`，读完 `Release()`。`SceneAssets` 在切换前取得整组依赖，失败保留旧场景 |
| 池、配置与数据 | `RentScene` 默认管理 64 个实体槽，`game.tables` 提供已建索引的配置表，`PutValue` 写入会话数据 | 重用前由业务重置实体。配置校验失败时保留上一份快照 |

详细接口和版本约束见[移植指南](porting.md)及[服务回归用例](../tests/runtime/services.lin)。使用 `just dev tower` 后按 F4，可在开发预览执行本机网络检查。无需外部服务器。生产启动不依赖这个检查。

### 按项目设置 NoGC 容量

在项目 `game.json` 中按需写入 `capacity`。省略字段使用表中默认值。构建时生成定长数组和对应的 `services.CAP_*` 常量，修改后要重建固定包。以下示例只扩大实体池、计时器和通知队列。

```json
{
  "capacity": { "entities": 128, "timers": 64, "notices": 96 }
}
```

| 字段 | 默认 | 范围 | 用途 |
|---|---:|---:|---|
| `entities` | 64 | 8–1024 | 包含忙碌与闲置节点的实体槽 |
| `mounts` | 32 | 8–128 | 动态 UI 实例 |
| `listeners` | 32 | 8–128 | 事件监听 |
| `timers` | 32 | 8–256 | 逻辑帧计时器 |
| `requests` | 32 | 8–64 | 待执行请求 |
| `notices` | 64 | 16–256 | 待投递事件及预留回复 |
| `assets` | 32 | 8–128 | 缓存条目，含依赖 |
| `leases` | 64 | 8–256 | 同时持有的资源租约 |
| `cache_mib` | 24 | 1–256 | 初始资源字节预算，单位 MiB |

只接受不重复的已知字段和整数值。`notices >= requests`，并且 `mounts + listeners + 3 × requests + notices + 2 × assets <= 448`。进程的 512 个跨帧 Variant 槽还供其他会话、音频和临时工作共用。满足公式仍要检查申请结果，避免把每个值都调到上限。

用 `CapacityReport()` 查看每项的 `used`、`peak`、`limit` 和累计 `rejected`。当前占用达到 90% 或发生过拒绝时 `warning` 为真。`notices` 包含预留回复。用 `just services <id>` 检查实际配置，再用 `just services <id> --stress` 验证独立高压配置，输出在 `bin/games/<id>/stress/`。独立工程运行 `just services --stress`。高压配置会替换本次测试的容量参数，不会写回游戏清单。

两种服务测试都生成 `capacity.json`。普通测试的路径为 `bin/games/<id>/suites/windows_x86_64/capacity.json`，压力测试把 `suites` 换成 `stress`。在 `loaded` 下查看同一时刻的实体、通知和 UI 挂载占用，`memory` 记录当时的内存数据，`recovered` 记录清理后占用。重点核对 `used` 是否回到游戏已有的占用值。拒绝次数和峰值会保留。没有启用 `ui_mount` 的工程只进行实体和通知联合满载。

### 分帧加载与成组释放

[预加载队列](../framework/game/resources/preload.lin)按提交顺序推进，最多同时持有 4 个任务，包含尚未领取的终态。每个任务接收一个 Godot 数组，包含 1 至 8 个互不重复的资源 ID。先按依赖顺序去重，条目总数不得超过 `assets`。

1. 用 `PreloadAsync(keys)` 提交并保存返回的 `AssetJob`。页面和场景优先使用 `PreloadPageAsync(page,keys)`、`PreloadSceneAsync(keys)`。在对应作用域生效后提交，退出时自动回收。
2. 在后续帧查询 `job.Progress()`。状态 0 表示提交未成功或句柄已失效。`PRELOAD_PENDING` 时由宿主的 `Pump` 继续推进，`done/total` 统计含依赖的条目，`read` 只统计实际读取字节。不要在游戏回调中忙等。
3. `PRELOAD_READY` 后用 `let group = job.Take()` 领取一次。检查 `group.Ready()`，按提交时根资源顺序用 `group.Read(0)` 等读取，用完执行 `group.Release()`。中途放弃或遇到 `PRELOAD_BUDGET`、`PRELOAD_IO`、`PRELOAD_INVALID`、`PRELOAD_FULL` 时调用 `job.Cancel()` 释放任务。资源清单切换后要重新提交旧任务。
4. 每次推进处理一个缓存命中或一个文件块，默认 64 KiB，`SetPreloadChunk(bytes)` 可设置 1 至 1,048,576 字节。这是协作式分帧读取，文件打开、校验及完成回调仍会消耗当前帧时间。微信私有目录的更新文件按偏移和长度分块读取，包内文件走 Godot 文件接口。长度或摘要不符时拒绝入缓存。

`CacheStats()` 分开报告缓存字节和在读文件的预留字节。`SetCacheLimit(bytes)` 运行时调整预算，`TrimAssets(target)` 按最近最少使用顺序淘汰空闲条目。若受租约、依赖或预留保护的字节过多，缩减失败，原预算仍有效。字节预算只计算原始资源数据，不涵盖解码纹理、Godot 对象、瞬时副本或进程全部内存。

## 配置表如何更换

`just new` 已接入[配置宿主](../framework/host/config.lin)。没有导出表时，游戏持有一份空快照。把 [lin-xlsx-config](https://github.com/gmbytes/lin-xlsx-config) 的 `client` 指向本游戏的 `game.json` 所在目录，在工具目录运行 `just export`。下次构建会自动引入游戏自己的 `bin/config`。例如，导出含 `id` 和 `price` 的 `items.xlsx` 后可以直接同步查询。

```lin
if let .Some(item) = game.tables.items.Get(1002) {
    let price = item.price
}
```

`just validate <id>` 校验清单、生成的 Lin 包和数据摘要。启动时框架解码签名资源，建立主键索引并校验外键，在 `NewGame(root, tables)` 前调用 `ValidateTables`。游戏可在 [main.lin](../examples/tower/game/bootstrap/main.lin) 补充业务约束。只改数值时，`just dev <id>` 在原进程内替换整份快照。提交成功且版本变化时才调用 `OnConfigChanged`。失败时保留旧表。详见[导出、重载及回退](plans/config_runtime.md)。

`resources/config/*.json` 仍用于主题和规则档位，由 `ValidateProfile` 和 `OnProfile` 处理。它们和 Excel 表各有独立的读取路径。

## 复用和升级

**同仓**　`just new` 创建游戏自己的入口、空场景与清单。共享源码、平台绑定与通用页面随构建接入。已有项目先执行 `just migrate <id>` 读取配置差异。升级前后用 `just validate <id>`、`just test <id>` 和 `just services <id>` 检查。

**发布给玩家**　新建项目的首版没有演示补丁。Windows、Linux 和支持 LBC 的 Android 目标可使用匹配基线的累计规则补丁。Web、微信和 Apple 使用预置规则，更新通道仅接受兼容资源。升级固定层、场景、绑定或运行时需要重建固定包。详见[签发与恢复](updates.md)。

## 独立仓库

这里的 SDK 是 Godot-Lin 框架的版本快照，包含运行时、绑定、模板和构建工具。游戏留在当前仓库的 `games/my_game/` 下时直接使用工作区源码，运行 `just test my_game` 即可。只有希望游戏单独管理代码和框架版本时才需要独立 SDK。

新游戏直接用 `just new my_game --orientation portrait --output ../my_game` 创建。进入 `../my_game` 后依次运行 `just setup`、`just test-editor`、`just run`。该目录可以单独纳入版本控制。命令不会初始化 Git、配置远端或复制原仓库的密钥。

`--output` 相对框架根目录解析。可以用 `../projects/mobile/client` 或 `"../../我的游戏/client app"`，最后一级目录必须尚未存在，游戏 ID 仍取自 `just new` 的第一个参数。独立工程恢复版本时读取自己目录下的文件，不依赖创建它的仓库位置。搬家时带上整个独立仓库，在新目录执行 `just setup` 恢复依赖和索引，再运行 `just test-editor`。开发密钥存放于忽略的 `keys/`，需要沿用签名时单独安全保管。

独立游戏直接放在工程根目录。以 `my_game` 为例，首次运行 `just setup` 后的主要目录如下。

```text
my_game/
  game.json
  justfile
  game/                       Lin 入口、模块、状态和基线规则
  godot/                      主场景和 Godot 项目设置
  hot/                        可更新的规则
  resources/                  配置、语言和资源
  tests/                      游戏测试
  thirdparty/godot-lin/
    framework_rules.md        团队维护的规范，升级与回退保留
    framework.lock.json       当前 SDK 版本及摘要
    bootstrap/                还原和校验 SDK 的工具
    vendor/                   原始版本包和清单
    framework/                以下由 just setup 恢复
    plugins/
    tools/
    tests/                    框架测试
    docs/
    sdk.just
    godot_lin.code-workspace
```

工程使用 `0.0.0-local` 加压缩包 SHA-256 的前 12 位标记当前工作区快照，锁文件校验完整摘要。将游戏源码、根目录的 `justfile`、`thirdparty/godot-lin/` 下的规范、版本锁、引导工具和 `vendor/` 包一起提交。Git 忽略自动恢复的框架文件。编译器、Godot、索引及构建产物仍在根目录的 `bin/`。

若要试用当前工作区的改动，在框架根目录执行 `just update-framework ../my_game`。工具读取工程根目录的 `game.json`，在临时副本中验证。带版本锁的工程拒绝 `--apply`，请在独立工程内按下方流程升级。

Windows 使用发行版的 Lin 编译器。升级和回滚在临时目录中校验发行包，复用本机已下载的编译器和 Godot 压缩包，无需克隆 Lin 源码。测试密钥、存档和游戏副本各自独立。

工作区根目录可使用以下命令生成本地 SDK 和单个游戏的源码归档。示例版本号用于标记框架交付物，与 Lin 版本和游戏补丁版本各自独立。

```powershell
just sdk 0.2.0-preview
just standalone tower 0.2.0-preview
just test-sdk tower
just test-sdk tower --wechat
```

`bin/dist/framework-<版本>.zip` 和同名 JSON 描述一个版本。`bin/dist/<id>_source_<版本>.zip` 采用与 `just new --output` 相同的布局，携带指定游戏、引导工具、版本锁和 SDK 快照。将游戏源码归档解压到独立目录。首次运行 `just setup` 恢复框架并安装依赖，然后使用 `just test-editor`、`just run`。应用层的命令默认使用导出时的游戏 ID。用 `just editor` 刷新索引，打开 `thirdparty/godot-lin/godot_lin.code-workspace` 编辑项目。用 `just vscode` 安装语言和帧调试扩展。主仓的 `just bundle` 源码归档始终跳过整个 `games/`。

升级时把**来自可信来源**的下一版 ZIP 和 JSON 一起放到独立仓库的 `thirdparty/godot-lin/vendor/`，保留原版本。摘要用于一致性检查，不证明分发者身份。

```powershell
just upgrade-framework 0.2.0-preview
just upgrade-framework 0.2.0-preview --apply
just rollback-framework
just rollback-framework --apply
```

默认仅列文件差异。`--apply` 先检查本地冲突，隔离解包并执行工具准备、验证与 Windows 测试，通过后切换受管目录和锁文件。失败时按日志处理，保留旧包。成功后运行 `just setup` 刷新编辑索引。`just test-sdk tower` 用 Tower 的隔离副本实测恢复、升级、回退和拒绝损坏包，测试会更换共享设置场景，再核对重建和回退后的生成文件，确保游戏自有主题和源码摘要不变。加 `--wechat` 会用本机已有的精简 Web 引擎模板，在独立副本导出 QA 包并通过 Chrome 验证，主仓导入工程不变。

## 回归入口

| 命令 | 覆盖内容 |
|---|---|
| `just unit`、`just check --api` | 参数、路径、工具、API 生成、NoGC 正反例 |
| `just check --blank` | 创建并运行无玩法工程，覆盖默认容量、最小容量、首次更新和回退。加 `--orientation portrait`、`landscape` 或 `auto` 可单独检查该方向 |
| `just test-layout`、`just test-layout tower`、`just replay tower` | 屏幕布局、命中反算和八波回放。Tower 先在隔离的无窗口场景中提取输入，再由 Windows x64 和 WASM 分别验证纯 Lin 逻辑 |
| `just services tower` | 页面和场景各 100 次开关或替换，资源预算、队列过载、取消和重试 |
| `just services tower --stress` | 用 1,024 个实体槽、127 个挂载位和非二次幂队列检查满载拒绝与回收 |
| `just live tower`、`just updates tower` | 活动对局更新、签名、故障注入、离线恢复与回退 |
| `just test-editor tower`、`just dev tower --check`、`just bench-editor tower` | 真实语言服务和帧调试、进程内预览、预热后各 50 次测量。详见[编辑手册](editor.md) |
| `just test tower -p <平台>` | 分平台回归。模拟、链接和真机验收的区分见[验证手册](validation.md) |

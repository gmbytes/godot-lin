# UI 屏幕自适应设计与验证

Tower 和 `just new` 共用[屏幕根场景](../../framework/game/ui/assets/mount/ui_root.tscn)和[挂载规则](ui_map_mount.md)。Godot 负责原生控件、焦点和命中。共享 Lin 模块处理设计尺度、安全区和九槽。游戏在 `SceneRoot` 下实现玩法，在 `UIRoot` 下实现自己的界面。见[Tower 与空项目验证](ui_mount_validation.md)。

## 建项与缩放规则

默认执行 `just new my_game` 创建横屏游戏。固定竖屏用 `just new my_game --orientation portrait`，自动切换用 `just new my_game --orientation auto`。三种模式共用一份模板，方向记录在 `game.json`。自动模式的[重力检测、窗口旋转和重排接口](../framework.md#自动横竖屏)放在框架内。三种模式共用下列 Godot 拉伸设置。

```ini
[display]

window/stretch/mode="canvas_items"
window/stretch/aspect="expand"
```

横屏固定设计宽度 1920，竖屏固定设计高度 1920。Godot 的画布可以扩展，两个根共用一次从设计空间到画布的变换。窗口比例和设备密度分别参与计算。

| 方向 | 窗口像素 | Godot 画布 | 两根可见的设计范围 | 每设计单位的像素 |
|---|---|---|---|---|
| 横屏 | 960 × 540 | 1920 × 1080 | 1920 × 1080 | 0.5 |
| 横屏 | 3200 × 1440 | 2400 × 1080 | 1920 × 864 | 1.667 |
| 横屏 | 2048 × 1536 | 1920 × 1440 | 1920 × 1440 | 1.067 |
| 竖屏 | 1080 × 2400 | 1080 × 2400 | 864 × 1920 | 1.25 |

[测量](../../framework/game/ui/internal/metrics.lin)读取实际窗口像素和视口画布。[布局](../../framework/game/ui/internal/viewport.lin)计算横屏 `k = 窗口宽 / 1920` 或竖屏 `k = 窗口高 / 1920`。窗口尺寸除以 `k` 得到设计范围，实际画布尺寸除以设计范围得到 `rootX/rootY`。例如 3200 × 1440 两根缩放均为 1.25。在密度为 4 且无系统遮挡的情况下，逻辑区域为 800 × 360，最小 44 dp 热区占 176 个物理像素。

## 在 Godot 中排版

- 建项生成的根场景直接实例化 [UIRoot](../../framework/game/ui/assets/mount/ui_root.tscn)。需要常驻 HUD 时可参考 [Tower HUD](../../examples/tower/godot/features/battle/ui_hud.tscn) 继承它。控件放在 `UIMain/SafeArea` 下的九个槽位中。`Full` 给全屏装饰，`Projected` 给世界对象的只读标记。
- 五个叠加层从后到前为 `UIPanel` 普通面板、`UIPopup` 高级浮层、`UIModal` 模态弹窗、`UIFeedback` 透传提示、`UIExclusive` 独占界面。它们都与 `UIMain` 平级。层根放行点击，模态页用遮罩拦截其他操作。
- [九槽算法](../../framework/game/ui/internal/tracks.lin)以安全区的逻辑宽高选择轨道。先处理系统边距、键盘和铰链，再避开相交的微信胶囊。用 `SlotRect` 读全局设计坐标，在槽内按局部坐标和锚点排版。可操作控件按 44 dp 最小热区规划。
- [Tower 排版](../../examples/tower/game/features/battle/ui_layout.lin)在竖屏时把侧栏改成战场上、下的横排，卡片与开波按钮分行。紧凑窗口可缩短顶栏文字、合并中行，把两侧操作移入“更多”。显示区域太小时暂停交互，保留对局。

## 战场与输入

1. 在 [battlefield.tscn](../../examples/tower/godot/features/battle/battlefield.tscn) 中用直接子节点 `WorldBounds` 框出要完整显示的范围。它是仅编辑器显示的 `ReferenceRect`，保持左上锚点、无旋转和缩放。装饰可以延伸到框外。起步模板的 `Field` 使用相同约定。
2. `WorldBounds`、`FitWorld` 和 `PlaceWorld` 负责将关卡等比居中到 `field`。只移动和缩放战场根节点。敌人和子弹直接使用 Lin 的关卡局部坐标，HUD 保持独立。
3. Tower 的[地图适配层](../../examples/tower/game/features/battle/view_map.lin)读取 Godot 场景或写入 Lin 保存的完整地图，统一使用 `Battlefield` 局部坐标。运行中换图会重新适配屏幕并撤销手势。布局和回放测试从实际场景导出临时快照，八波期望独立校验。节点、采样、存档格式见[地图编辑器约定](../tower_maps.md)。
4. LinHost 的 `_input` 在 GUI 之前记录主指并拦截第二指。按钮用 `pressed`、`button_down` 和 `button_up` 触发命令。只有剩余事件经 `_unhandled_input` 进入游戏 `OnInput`。输入的 `px`、`py` 是带小数的设计坐标。不要再次除以屏幕比例。
5. 选择地块时用 `world.LocalX` 和 `world.LocalY` 转回关卡坐标。卡片拖放用 Godot 的按钮捕获和释放快照，检查指针编号、取消状态和布局版本。地块过密时由原生候选按钮消歧。

## 实际运行画面

以下是 Tower 的 Godot 运行截图。宽屏使用左右操作区，紧凑窗口把等级提示放到守卫上方。两种布局共用同一份 HUD 场景和同一份战斗数据。

![1200 × 540 横屏侧栏](../images/tower_windows.png)

![480 × 320 合并中行](../images/tower_compact.png)

## 迁移与验证

已有游戏先按[迁移步骤](../porting.md)核对项目拉伸设置、原生控件和事件坐标。编辑 HUD 按钮可参考[背包入口示例](../framework.md#添加-hud-按钮)。

| 命令 | 检查内容 |
|---|---|
| `just test-layout` | 原生与 WASM 分别验证 744 组固定方向、1,116 组自动方向和 15 项变化检查。自动方向覆盖 372 组物理窗口、密度与遮挡组合，每组检查原方向及两个侧转方向，把所有九槽的边界映射回原窗口，检查系统遮挡和触控尺寸 |
| `just test-layout tower` | 另外检查合并中行、地块坐标往返和触控消歧 |
| `just test tower` | 从 Godot 实际控件读取矩形，验证按钮覆盖地块、弹窗、拖动取消、建造、敌人和子弹 |
| `just check --blank --orientation portrait` | 在隔离目录验证竖屏空项目 |
| `just check --blank --orientation auto -p wechat` | 生成自动方向的小游戏，模拟三种拿法，核对视口变化与背景 |
| `just test-device tower <USB设备序列号> --rotation` | 使用 `just device tower -p android-arm64` 生成的 QA 包，手动转动手机，检查游戏进程和方向往返 |
| `just test tower -p wechat` | Chrome 模拟微信 API，覆盖窗口变化、DPR、安全区、胶囊和触控 |
| `just test tower -p android --index 0` | 在已授权的雷电实例中安装并测试，实际使用时替换为目标实例号 |

设备自动化在容器完成排版后从 `get_global_rect()` 取得按钮中心，输出 `UI_TARGET` 时才换算为设备像素。诊断数据中 `press_x` 和 `press_y` 在新版中为设计坐标，`press_x_px` 和 `press_y_px` 保留按下当时的窗口像素。需要在目标设备另测真实刘海、折叠态上报、软键盘、输入法、系统缩放和多指交互。

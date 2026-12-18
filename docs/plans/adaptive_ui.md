# UI 屏幕自适应设计与验证

Godot 负责画布缩放、控件排版、焦点和 GUI 命中。框架把安全区域分给顶栏、战场、操作栏和弹窗。Lin 玩法层在关卡坐标中计算战斗，窗口尺寸变化不会修改敌人、子弹或建造位的逻辑坐标。

## 建项与缩放规则

默认执行 `just new my_game` 创建横屏游戏。创建竖屏游戏用 `just new my_game --orientation portrait`。两个方向共用一份模板，方向记录在 `game.json`。在 Godot 的项目设置中，两个方向都使用下列配置。

```ini
[display]

window/stretch/mode="canvas_items"
window/stretch/aspect="expand"
```

Godot 等比缩放整个设计区域，沿剩余空间扩展画布。下表为无系统遮挡时的示例。

| 游戏方向 | 设计尺寸 | 窗口像素 | 可见画布 | 布局示例 |
|---|---|---|---|---|
| 横屏 | 1920 × 1080 | 960 × 540 | 1920 × 1080 | 底栏 |
| 横屏 | 1920 × 1080 | 3200 × 1440 | 2400 × 1080 | 右侧栏 |
| 横屏 | 1920 × 1080 | 2048 × 1536 | 1920 × 1440 | 增加纵向空间 |
| 竖屏 | 1080 × 1920 | 1080 × 2400 | 1080 × 2400 | 双排操作区 |

运行时由 [metrics.lin](../../framework/fixed/ui/layout/metrics.lin) 读取 `get_viewport_rect()` 的画布尺寸和 `get_window().get_size()` 的窗口像素。离线测试或无可用视口的测试进程按 `min(窗口宽 / 设计宽, 窗口高 / 设计高)` 估计比例。实际视口可能取整，外部像素转换分别使用 `scale` 和 `scaleY`。

## 在 Godot 中排版

- 从 [起步模板 HUD](../../framework/templates/starter/godot/ui/hud.tscn) 或 [Tower HUD](../../examples/tower/godot/ui/hud.tscn) 开始。独立 `CanvasLayer` 承载全屏 `Control`。空白背景和装饰节点用 `MOUSE_FILTER_IGNORE` 让出点击。按钮由 Godot 判断命中，弹窗遮罩拦截下层输入。
- [布局快照](../../framework/fixed/ui/layout/layout.lin) 中的 `header`、`dock`、`dialog` 和 `field` 都是画布矩形。对左上角零锚点的顶层区块调用 `PlaceControl`。区块内部使用锚点、`BoxContainer`、尺寸标志和主题。父容器负责子控件的最终位置。
- [Tower 排版](../../examples/tower/fixed/game_bootstrap/ui/arrange.lin) 按可用空间切换底栏、右侧栏和双排。顶栏在紧凑模式下显示摘要。安全区域先扣除系统边距和键盘占用，折叠屏有铰链数据时取较大的连续区域。微信胶囊限制顶栏宽度。触控目标按 44 dp 规划。
- 布局版本变化会取消未完成的拖动。方向不匹配或空间不足时，`ready` 为假，交互区隐藏，保留现有对局。恢复方向和尺寸后重新排版。

## 战场与输入

1. 在 [battlefield.tscn](../../examples/tower/godot/view/battlefield.tscn) 中用直接子节点 `WorldBounds` 框出要完整显示的范围。它是仅编辑器显示的 `ReferenceRect`，保持左上锚点、无旋转和缩放。装饰可以延伸到框外。起步模板的 `Field` 使用相同约定。
2. `WorldBounds`、`FitWorld` 和 `PlaceWorld` 负责将关卡等比居中到 `field`。只移动和缩放战场根节点。敌人和子弹直接使用 Lin 的关卡局部坐标，HUD 保持独立。
3. [开局读取](../../examples/tower/fixed/game_bootstrap/view/battlefield.lin) 将 `Road` 的采样点和 `Plots/Plot0` 到 `Plot7` 的位置转换到关卡局部坐标。道路当前支持 2 到 541 个点，模拟距离按每段 10 单位累计。编辑时应保持采样间距均匀。改动地图后需复核[离线回放基准](../../examples/tower/tests/replay/gameplay/field/fixture.lin)、[布局测试地块](../../examples/tower/tests/layout/check.lin)和波次结果。
4. LinHost 的 `_input` 在 GUI 之前只记录输入快照。按钮用 `pressed`、`button_down` 和 `button_up` 触发命令。只有剩余事件经 `_unhandled_input` 进入游戏 `OnInput`。输入的 `px`、`py` 是带小数的画布坐标。不要再次除以屏幕比例。
5. 选择地块时用 `world.LocalX` 和 `world.LocalY` 转回关卡坐标。卡片拖放用 Godot 的按钮捕获和释放快照，检查指针编号、取消状态和布局版本。地块过密时由原生候选按钮消歧。

## 实际运行画面

以下是 Tower 的 Godot 运行截图。宽屏使用侧栏，紧凑窗口使用两排操作区。两种布局共用同一份 HUD 场景和同一份战斗数据。

![1200 × 540 横屏侧栏](../images/tower_windows.png)

![480 × 320 紧凑双排](../images/tower_compact.png)

## 迁移与验证

已有游戏先按[迁移步骤](../porting.md)核对项目拉伸设置、原生控件和事件坐标。编辑 HUD 按钮可参考[背包入口示例](../framework.md#添加-hud-按钮)。

| 命令 | 检查内容 |
|---|---|
| `just test-layout` | 原生与 WASM 各 744 组屏幕及 15 项变化检查，含实测视口优先、横纵取整、安全区和非零原点 |
| `just test-layout tower` | 另外检查地块坐标往返和触控消歧 |
| `just test tower` | 从 Godot 实际控件读取矩形，验证按钮覆盖地块、弹窗、拖动取消、建造、敌人和子弹 |
| `just check --starter --orientation portrait` | 在隔离目录验证竖屏起步模板 |
| `just test tower -p wechat` | Chrome 模拟微信 API，覆盖窗口变化、DPR、安全区、胶囊和触控 |
| `just test tower -p android --index 0` | 在已授权的雷电实例中安装并测试，实际使用时替换为目标实例号 |

设备自动化在容器完成排版后从 `get_global_rect()` 取得按钮中心，输出 `UI_TARGET` 时才换算为设备像素。诊断数据中 `press_x` 和 `press_y` 为画布坐标，`press_x_px` 和 `press_y_px` 保留按下当时的窗口像素。需要在目标设备另测真实刘海、折叠态上报、软键盘、输入法、系统缩放和多指交互。

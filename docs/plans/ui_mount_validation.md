# Tower 与建项模板验收

本轮验证针对 [UI 挂载与地图架构](ui_map_mount.md) 正式接入后的工作区。Windows x64、Godot 4.8、Lin 0.13.1，2026-12-18 至 19。先用 Tower 覆盖真实交互，再从 `just new` 创建独立横屏和竖屏工程。测试工程位于忽略的 `bin/qa/`，示例目录仅保留 Tower。

升级后的 [Lin 0.14.0 真机验收](../validation.md#lin-0140-真机验收)覆盖 Android 和微信小游戏的开波、双音、后台恢复与冷启动读档。下文中的多指手势、系统文字缩放和软键盘仍需专项验证。

## 1. 实测结果

| 目标 | 功能回归 | 证据范围 |
|---|---|---|
| Tower · Windows | 连续两次各 146 项，0 失败 | 真实 Godot 控件、建造、手势、设置、战报、快捷菜单、切图、规则切换和八波回放 |
| Tower · Linux | 打包版 146 项，0 失败 | x86_64 环境运行，退出时 Lin 句柄与上下文计数均为 0 |
| iOS、macOS | ARM64 Mach-O 入口和静态链接检查通过 | 本轮未在 Apple 设备或模拟器运行 |
| Tower · Web、Web 2D、微信模拟 | 各 144 项，0 失败 | 浏览器载入 Godot 和 Lin WASM。微信另有 18 个场景，验证 WebGL 首帧、胶囊和安全区、DPR 2、10 项交互预期及后台恢复 |
| Tower · 雷电实例 0 | x86_64、ARM64 各 146 项，均通过触控回放 | 两个 ABI 均检查 APK 与 ELF 对齐，并实测设置、建造、升级、开波、切规则和暂停。见[运行截图](../images/tower_android.png) |
| 起步模板 | 横竖屏分别验证 Windows、Web、Web 2D 和微信模拟。8 组各 36 项 | 默认点击目标和设置页。无背景的模态页也能阻止世界按钮计分 |
| 独立新项目 | 两个方向分别通过 `setup --core`、`validate`、36 项游戏、224 项服务和 744 组布局 | 使用 `just new --output` 独立生成、锁定和还原 SDK，游戏没有示例按钮和专属命令 |
| 共享模块 | Tower 服务 224 项，活动对局更新 33 项，本地下载与故障注入 125 项 | 另用不声明 `ui_mount` 的旧游戏副本验证 132 项游戏和 112 项服务 |
| 独立 SDK | 初始还原、升级、拒绝本地变更与损坏归档、回退、重建后源码摘要一致 | 校验共享设置与 UI 根场景的内容真实更新并恢复。另跑微信 QA 模拟，含四次启动、两轮触摸、PCM、存档与备份恢复 |
| 编译与纯逻辑 | NoGC 编译检查覆盖 107 份 Lin 文件，4 个分配反例均被拒绝。布局模块可 `--bare` 链接，WASM 宿主导入为 0 | 约束共享框架的托管分配。没有测量 Godot 原生内存、GPU 峰值、帧耗时或启动收益 |

### 复现

```text
just check
just check --api
just unit
just validate tower
just validate --starter
just test-layout
just test-layout tower
just replay tower
just test tower --repeat 2
just services tower
just live tower
just updates tower
just test tower -p web
just test tower -p web-2d
just test tower -p wechat
just test tower -p linux
just probe tower -p ios
just probe tower -p macos
just test-sdk tower --wechat
```

横竖屏模板使用 `just check --starter --orientation landscape -p windows` 和 `just check --starter --orientation portrait -p windows`。平台可换为 `web`、`web-2d`、`wechat`。独立工程可以按下列命令在未使用的目录复现，横屏去掉 `--orientation portrait`。测试数据不进入游戏仓库。

```text
just new qa_portrait --orientation portrait --output bin/qa/ui_mount_live/final/portrait
just --justfile bin/qa/ui_mount_live/final/portrait/justfile setup --core
just --justfile bin/qa/ui_mount_live/final/portrait/justfile validate
just --justfile bin/qa/ui_mount_live/final/portrait/justfile test
just --justfile bin/qa/ui_mount_live/final/portrait/justfile services
just --justfile bin/qa/ui_mount_live/final/portrait/justfile test-layout
```

雷电使用 `just test tower -p android --index 0` 和 `just test tower -p android-arm64 --index 0`。命令会在所选模拟器安装测试包。设备上的[触控步骤](../../examples/tower/tests/touch.json)通过「更多」打开规则菜单，根据运行时打印的控件中心点击。这样既覆盖宽屏也覆盖收起两侧控件的紧凑布局。

### 可视复查

```text
just run tower -- --preview --scene-map --preview-size=1920x1080
just run tower --skip-build -- --preview --scene-map --preview-size=1200x540 --battle
just run tower --skip-build -- --preview --scene-map --preview-size=960x540 --settings
just run tower --skip-build -- --preview --scene-map --preview-size=480x320 --selection
just run tower --skip-build -- --preview --scene-map --preview-size=320x240 --menu
```

窗口保持前台。普通截图写入 `bin/tower.png`，战斗预览写入 `bin/tower_battle.png`。同名文件会覆盖。参考[战斗画面](../images/tower_windows.png)、[设置](../images/tower_settings.png)和[选中守卫](../images/tower_compact.png)。

本机过程记录在 `bin/reports/perf/tower/ui_mount_live/`。`final_*` 是游戏和服务回归，`starter_*_final` 是各端模板，`fresh_*` 是独立建项，`legacy_final_*` 是旧入口，`menu_*` 是菜单路径复测，`sdk_final_03.log` 是最后一次独立 SDK 回归，`unit_contract.log` 包含层名、顺序和模板隔离检查。首次联调的失败日志保留用于对照。SDK 测试严格检查源文件，在测试期间修改示例会触发保护。

## 2. 发现与修复

- 在主场景跨实例声明战报曾导致 Web 找不到节点。现由游戏继承的 HUD 在 `UIModal` 下直接声明，主场景只组合根和宿主。
- 只清 Lin 的手势状态时，原生按钮仍然持有旧手指。弹窗关闭后可能丢掉下一次按下，独占界面短暂出现也可能让旧抬手补发操作。当前先给 Godot 已取消的释放事件，再向游戏投递一次取消。用鼠标、触摸和第二指分别验证。
- 旧的雷电触控步骤直接查找侧栏按钮，紧凑模式下不可见。新路径通过菜单进入，并校验升级、开波、换规则、切回首版和暂停的实际结果。只有 Tower 自己的交互回放需要这些命令。

## 3. 1920 × 1080 与附件样本

两份 Markdown 的 SHA-256 相同，已按一份规范处理。四组参数、九格位置和一个底板样例取自 HTML 内嵌数据，36 个矩形与 Markdown 表格逐项一致。[对照 JSON](ui_mount_reference.json) 另外记录本项目主基准、投影及切片期望。项目标识统一为 `SceneRoot`、`UIRoot`、`UIMain`。`expected` 作为测试的独立参照，运行时不能把答案当布局输入。

**真实地图**　通过 `just test-layout tower` 从 Godot 实例导出。`WorldBounds = (0,100,1440,640)`，541 个路点、8 个建造位。迁移前的基线与本轮正式实现的导出快照 SHA-256 均为 `4fb7b837f723e8285ea6d9c40d4fd0b8f6fd4da33498b3735c586f86bca4188a`。两版最终回放均在第 7726 个逻辑步得到 11 生命、247 金币、119 击杀、1 漏怪。

**早期独立试算**　将安全区逻辑尺寸交给求解器，取中心矩形与合并中行两种战场范围。使用此次导出的真实地图、原版 `FitWorld`、`PlotHit` 和 `NeedsAssist`。将每个建造位中心投影、按像素取整、逆变换再判断。命中本位为直接选中，`-2` 为需要候选按钮，其他结果记失败。固定逻辑范围后测 1、1.25、1.5、2、3、4 六个像素比例和 61、65 两个游戏拾取半径。`touch=44` 逻辑单位。

| 安全区逻辑尺寸 | 中心格 (x, y, w, h) | 仅中心可直接点中 | 合并中行可直接点中 | 取舍 |
|---|---|---:|---:|---|
| **1920 × 1080** | **196, 108, 1528, 864** | **8/8** | **8/8** | 默认首屏，两侧可放功能 |
| 1280 × 720 | 196, 108, 888, 504 | 8/8 | 8/8 | 保留左右轨道 |
| 800 × 360 | 120, 72, 560, 216 | 8/8 | 8/8 | 横屏样本，底部三卡加主按钮 |
| 640 × 360 | 120, 72, 400, 216 | 8/8 | 8/8 | 1920 × 1080 且密度 3 的无边距手机 |
| 480 × 320 | 120, 72, 240, 176 | 1/8 | 8/8 | 收起左右操作，战场扩到 448 宽 |
| 400 × 260 | 80, 58, 240, 144 | 1/8 | 8/8 | 缩小边距与轨道后扩中行 |
| 360 × 720 | 88, 96, 184, 536 | 0/8 | 8/8 | 竖屏策略试验，扩到 336 宽 |
| 320 × 568 | 68, 76, 184, 420 | 0/8 | 3/8 | 扩到 304 宽仍需候选，索引 1、2、3、6、7 |

每端 `8 × 2 × 6 × 2 × 8 = 1536` 次地块中心检测，原生与 WASI 输出相同。只计算几何和命中语义，不等同于用户手指实际触达率。这轮历史测试对竖屏使用隔离工程。Tower 后续已启用[自动横竖屏并通过手机验收](../validation.md#自动横竖屏验收)。固定方向的 744 组测试中，横、竖各 192 组接受输入，360 组方向不匹配，3072 个地块中心，70 **组**需要辅助。两套统计口径独立。

## 4. 对照规范

| 编号 | 已有回归 | 边界 |
|---|---|---|
| H01–H03 | 六层三分区九槽的父级、顺序、隐藏主界面、错误槽位、额外节点和非法透传属性。错误时保留绑定 | 每个宿主有自己的实例表。多屏联机和复杂子视口仍需分别验收 |
| L01–L03 | Godot 回读 5 × 9 个矩形。检查 1024/600、340/660 临界点、400 × 260 缩轨、200 × 100 中心模式、43 宽拒绝和 320 × 240 弹出网格 | 744 组输入中 384 组方向匹配，360 组方向不匹配后停止拾取。每端检查 3,072 个真实建造位，其中 70 组需要候选方案 |
| L04 | 非零原点、物理点 (440,420)、投影点 (200,200)、安全点 (190,160) 往返。移动变换后只改变投影，复用对象或换图后拒绝旧标记 | 以当前 2D 世界和纯变换样本为准 |
| I01 | 按住卡片时开设置、重排或短暂进入独占层。抬手不建造、不触发开波。设置按钮的鼠标与触摸都只取消一次，下一次点击有效 | 回放使用 Godot 原生输入。手机多指切换与系统手势仍需真机复测 |
| I02–I03 | 提示层放一个覆盖设置按钮的原生 Button，点击只有下层响应。独占期间不能返回，解除后先恢复模态，再恢复浮层焦点 | 还需外接键盘、手柄与读屏设备检查 |
| R01 | 20 次同名节点回收、重复关闭、跨宿主拒绝、队列中通知撤销、计时器与订阅清理、注册表满载、注销后重挂 | 迟到的网络响应还要按业务 ID 和请求版本复核 |
| R02 | 1 倍与 2 倍底板得到相同的逻辑伸缩区 208 × 40 和内容区 200 × 36。2 倍采样 96 × 96，打包预留 104 × 104。拒绝裁切、旋转和非法边框 | 未纳入实际图集编码、透明边缘、全语言资源回退和峰值测量 |
| R03 | 原生和 WASM 验证同一 Godot 场景，纯 Lin 测试对照两端布局和回放 | 不代表第二种渲染引擎的验证 |

核心用例在[运行时服务](../../tests/runtime/services.lin)、[纯布局](../../tests/layout/mount.lin)、[战斗检查](../../examples/tower/fixed/game_bootstrap/smoke.lin)、[模板检查](../../framework/templates/starter/fixed/game_bootstrap/smoke.lin)与[建项隔离](../../tests/workspace.mjs)。SDK 的版本样本由[独立验收](../../tests/sdk/upgrade.mjs)在临时目录中生成，不发布到远端。

## 5. 设备复查

本轮以模拟器和 Chrome 验证移动端。真机复测时用新包检查刘海、微信胶囊、系统文字缩放、软键盘和后台恢复。拖卡时打开设置或切到后台，返回后先松手，确认金币不变。再正常拖一次，确认只扣一次费用。之后在战斗中点“更多”切换规则，检查投影标记和操作位置。历史版本的扫码、听音与手机读档结果只对应当时的包。

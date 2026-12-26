# Godot Lin

用 [Lin](https://linlang-dev.github.io/lin/) 写游戏逻辑，用 Godot 4.8 Standard 做场景、输入和渲染。通过同一套 Godot.Lin 接口连接原生 C API 或 WebAssembly 宿主，无需 .NET。

仓库只带一个可玩示例 [Tower · 苔光防线](examples/tower/)。在同一场战斗中切换「初始」「花期」「盛放」，可以观察伤害、奖励与界面的变化，同时保留当前波次、金币和场上单位。

## 如何使用

### 1. 在 Windows 上运行 Tower

在 Windows x64 上准备 Git、[just](https://github.com/casey/just) 和 [Node.js 24](https://nodejs.org/dist/latest-v24.x/)。根目录使用 just 1.46.0 引入的[命名选项](https://just.systems/man/en/attributes.html)，请使用该版本或更新版本。使用 WinGet 安装 Git 和 just 后，重新打开终端。Node.js 用于编辑器集成与自动化测试。

```text
winget install --exact --id Git.Git
winget install --exact --id Casey.Just
```

首次获取源码时执行下面两条命令。已有源码时，直接进入包含 `justfile` 的工程根目录。

```text
git clone https://github.com/gmbytes/godot-lin.git
cd godot-lin
```

**准备 Tower 的 Excel 表。** 将 [lin-xlsx-config](https://github.com/gmbytes/lin-xlsx-config) 放在 `godot-lin` 同级。Tower 使用 `comm/xlsx` 中的 `items.xlsx`、`towers.xlsx` 和 `upgrades.xlsx`。全新工作区还没有这些表和 `comm/export.json` 时，先在导表工具目录执行一次 `just sample`。已有策划表时直接使用原表。

首次运行 Tower、升级 Lin 或清理 `examples/tower/bin/config` 后，先同步到使用同一版 Lin 的导表工具，再从 `godot-lin` 根目录重新导出。导出的 `cfg` 包锁定编译器版本，源码和数据由同一份清单校验。

```text
just --justfile ../lin-xlsx-config/justfile export --client ../godot-lin/examples/tower
```

在根目录初始化并启动游戏。

```text
just setup
just run tower
```

`just setup` 会在缺少源码时初始化 [godot-lin-binding](https://github.com/gmbytes/godot-lin-binding) 子模块，下载并校验 Lin **0.21.3** 和 Godot **4.8 Standard**，放入 `bin/deps/`。请保留系统自带的 `curl.exe`、`tar.exe` 和 `certutil.exe`。默认还会生成 VS Code 的 Lin 编辑工程和调试扩展。只准备核心工具时可用 `just setup --core`，此命令不启动 Node.js 或编辑器诊断。Windows 版直接使用 Godot Standard，Lin 编译器由仓库管理。各个 Lin 包用 `lin = "=0.21.3"` 锁定版本。

**构建约定**　项目脚本统一使用 Just，复杂逻辑使用编译后的 Lin。项目不引入 Python 或 Shell 构建脚本。第三方库和 Godot 源码构建可使用上游自己的工具链。详见[工程约定](AGENTS.md)和[工具目录](tools/readme.md)。

**升级 Lin**　源码、插件和独立 SDK 只支持[依赖清单](plugins/third-party/dependencies.json)锁定的版本。升级时直接迁移源码，移除旧版适配。执行 `just setup` 和 `just lin version`，再为各目标重新构建固定包和更新包。不要把旧版 `game.lbc` 投放到新版运行时。Windows、WASM 和语言服务使用官方 SDK。Linux、Android 和 Apple 静态链接首次构建时从锁定的上游源码生成项目专用的宿主链接工具，Linux 和 Android 还需要 LLVM。平台差异与验证方法见[工具链说明](docs/validation.md#lin-工具链)。

从旧版本更新 Git 工作区时用 `git pull --recurse-submodules` 同步锁定的子模块。源码 ZIP 由 `just bundle` 生成，已包含绑定源码。原有游戏的服务调用迁移见[移植指南](docs/porting.md)。

看到「苔光防线」后，把守卫卡片拖到空地，或依次点击卡片和地块。地块过密时会弹出选位面板。点击「开始第 1 波」手动游玩，或按 **F2** 自动演示 8 波。战斗中按 **F5** 切到「花期」，按 **F6** 回到「初始」。按 **F1** 查看帮助、**P** 暂停或继续、**H** 查看战报。点「背包」打开物品详情，使用道具后核对背包和 HUD 金币。

### 用 Tower 验证 Excel 改表

关闭普通运行的游戏，在根目录执行 `just dev tower`。另开一个终端，在同一目录运行以下命令。

```text
just --justfile ../lin-xlsx-config/justfile watch --client ../godot-lin/examples/tower
```

打开背包中 ID 为 `1002` 的物品详情，修改 `items.xlsx` 的 `Item` 页中该行的 `name` 并保存。导出成功后，打开的详情页应显示新名字，库存保持不变。试完后还原原值并保存。也可运行 `just dev tower --check`，在隔离副本检查改表、刷新及错误回退。

参见 [战斗表校验](examples/tower/game/features/battle/controller.lin)、[背包表校验](examples/tower/game/features/bag/controller.lin)、[背包刷新](examples/tower/game/features/bag/ui_bag.lin)和[配置接入指南](docs/plans/config_runtime.md)。`just new` 创建的空工程可直接启动，接入自己的表时将 `--client` 指向游戏的 `game.json` 所在目录。

<details>
<summary>查看 Windows 和 Android 运行截图</summary>

![Tower 横屏战场，顶部显示波次与资源，底部放置卡片与开波按钮](docs/images/tower_windows.png)

宽屏提供左右操作区，选中守卫后可看到右侧详情。窗口缩到 480 × 320 时，两侧功能收进「更多」，等级标记跟随守卫。设置页使用共享弹窗和游戏自己的主题。

![小窗口合并中行，等级提示显示在守卫旁](docs/images/tower_compact.png)

![共用设置页在 Tower 中使用游戏自有主题](docs/images/tower_settings.png)

雷电模拟器的 1920 × 1080 窗口采用紧凑布局。下图是在战斗中通过「更多」切换规则后的画面。详见[分平台记录](docs/plans/ui_mount_validation.md)。

![雷电 Android x86_64 显示规则切换提示和选中守卫的等级](docs/images/tower_android.png)

</details>

### 2. 修改、测试和导出

以下命令都在工程根目录执行。把 `tower` 换成自己的游戏 ID 即可操作对应工程。

| 需要做什么 | 命令 | 结果 |
|---|---|---|
| 查看游戏和命令 | `just list`、`just --list` | 分别列出游戏 ID 和可用命令 |
| 查看编译器版本 | `just lin version` | 显示项目使用的 Lin 版本 |
| 用 Godot 编辑场景 | `just build tower` | 编译 Lin 并同步 Godot 工程 |
| 运行修改后的游戏 | `just run tower` | 重新构建并打开游戏窗口 |
| 忽略本次地图存档 | `just run tower -- --scene-map` | 直接预览 Godot 编辑场景，保留 Lin 保存的地图 |
| 直接启动上次构建 | `just run tower --skip-build` | 跳过编译，适合源码未变更时使用 |
| 运行自动测试 | `just test tower` | 检查战斗、规则切换和结算，成功时输出 `TOWER_RESULT PASS` |
| 导出 Windows 版 | `just export tower` | 直接运行 `bin/dist/tower_windows_x86_64/tower.exe` |
| 打包已导出的 Windows 版 | `just bundle tower` | 生成 `bin/dist/tower_windows_x86_64.zip`，需要 Node.js 24 |
| 准备 VS Code | `just editor tower`、`just vscode` | 前者生成编辑工程，后者向当前 VS Code 安装语言和游戏帧调试扩展 |
| 调试与验证 | `just test-editor` | 启动真实 Lin 语言服务和 Godot，验证补全、跳转、断点与逐帧调试 |
| 查看当前项目的路径 | `just paths tower` | 列出源码、密钥目录和构建产物位置 |

编辑场景时，先执行 `just build tower`，用 `bin/deps/godot/` 下的 Godot 编辑器导入 [project.godot](examples/tower/godot/project.godot)。修改玩法从 [Lin 入口](examples/tower/game/bootstrap/main.lin) 开始。重新编译前先关闭占用 `game.dll` 的游戏和编辑器。分发 Windows 版时保留整个导出目录，解压后运行 `tower.exe`。

各平台的成品统一放在 **`bin/dist/`**。执行 `just export tower -p <平台>` 生成下表中的目录。桌面、Web 和微信还可执行 `just bundle tower -p <平台>` 生成同名 ZIP 和 SHA-256。Android 直接使用 APK。测试、日志和构建中间文件留在 `bin/games/`。Web、Web 2D 和微信构建会自动用 `--opt=size` 减小 `lin.wasm`。升级 Lin 后请先重建固定包，再生成更新包。

| 平台参数 | 成品路径（相对于 `bin/dist/`） |
|---|---|
| `windows`、`linux` | `tower_windows_x86_64/`、`tower_linux_x86_64/` |
| `web`、`web-2d` | `tower_web_wasm32/`、`tower_web_2d_wasm32/`，分别使用 `full` 和 `compact_2d` 引擎 |
| `wechat` | `tower_wechat_wasm32/`，可直接导入微信开发者工具 |
| `android` | `tower_android_x86_64/tower_x86_64.apk` |
| `android-arm64` | `tower_android_aarch64/tower_arm64_v8a.apk` |

### 3. 在微信开发者工具里运行

完成 `just setup` 后，准备微信开发者工具和带 LinHost 的 Web 引擎。首次构建直接在 Windows 上运行 `just web-engine compact_2d`，也可使用[构建手册](docs/validation.md)指定的已编译模板。

```text
just plugin
just web-engine compact_2d
just device tower -p wechat
just wechat-targets tower
```

1. 在开发者工具选择 **小游戏 → 导入**，打开 **`bin/dist/tower_wechat_wasm32/`**。检查 `game.js`、`game.json`、`project.config.json` 和 `compileType=game`。
2. 编译后确认战场及 QA 状态栏可见。电脑端从「微信开发者工具 → 切换账号」登录有项目开发权限的微信号。点「预览」后用同一微信号扫码。点击「开始第 1 波」，检查声音、后台恢复和重新启动后读档。
3. `just wechat-targets tower --simulate` 在本地 Chrome 回放 QA 包。`just test tower -p wechat` 回归普通包。`just bundle tower -p wechat` 打包普通版并保留 QA 工程。`just preview tower -p wechat` 可以切回普通版。

账号权限、切换版本和 `querySelector` 启动错误见[微信小游戏指南](docs/wechat.md)。

## 创建自己的游戏

`just new` 会复制一份[游戏开发规范](docs/framework_rules.md)。工作区游戏放在 `games/<id>/framework_rules.md`，独立工程放在 `thirdparty/godot-lin/framework_rules.md`。规范涵盖模块划分、Godot 场景与 Lin 的职责、页面生命周期、存档、热更新和提交检查。可在文末补充团队约定，框架升级会保留这份文件。

**独立游戏**　在框架根目录执行第一条命令，直接在同级目录创建 1080 × 1920 的竖屏工程。进入新目录后，Just 命令自动使用该游戏的 ID。

```text
just new my_game --orientation portrait --output ../my_game
cd ../my_game
just setup
just test-editor
just run
```

`--output` 指定独立工程的根目录。相对路径以框架仓库根目录为准，也可指定本地盘符绝对路径。请使用尚不存在的目录，含空格的路径加双引号。在新工程根目录编辑 `game.json`、`game/`、`godot/` 和游戏自己的 `tests/`。根目录的 `justfile` 从 `thirdparty/godot-lin/` 读取版本锁和 SDK 快照，`just setup` 将框架还原到该目录。原仓库不会新增游戏。详见[独立仓库与升级](docs/framework.md#独立仓库)。

目录名可以与游戏 ID 不同。例如 `just new my_game --orientation portrait --output "../我的游戏/client app"`。从框架目录运行 `just update-framework "../我的游戏/client app"` 可用当前框架隔离试跑，保留游戏代码和原有版本锁。平时从游戏自己的目录执行 `just run`，使用锁定的版本。

**同仓游戏**　省略 `--output` 时在 `games/my_game/` 建项，后续命令带上游戏 ID。按[命名规范](docs/naming.md)使用小写字母、数字和下划线。两种方式默认横屏 1920 × 1080，按宽度适配。指定 `--orientation portrait` 时使用竖屏 1080 × 1920，按高度适配。

**自动横竖屏**　用 `just new my_game --orientation auto` 启用[框架方向适配](docs/framework.md#自动横竖屏)。Tower 使用这套接口将两侧按钮移到竖屏战场的上方和下方。用 `just check --blank --orientation auto -p wechat` 单独验证空工程。

```text
just new my_game
just validate my_game
just test-editor my_game
just run my_game
```

**新建项目默认是空场景。** 首次执行 `just run` 后看到深色背景是预期结果。打开游戏的 `godot/main.tscn`，在 `SceneRoot` 下编辑世界。场景中的 `UIRoot` 直接实例化[框架根场景](framework/game/ui/assets/mount/ui_root.tscn)。`Runtime` 连接 Lin 宿主。启动逻辑写在 `game/bootstrap/main.lin`，玩法、状态和界面代码由游戏自己添加。无需复制框架源码或维护起步游戏。

**添加界面**　配对创建 `godot/features/<模块>/ui_<页面>.tscn` 和 `game/features/<模块>/ui_<页面>.lin`。把需要访问的节点加入 `@lin` 分组，按约定命名信号回调。构建、预览和编辑器索引都会自动生成 NoGC 绑定。首次索引后就能在 `bin/games/my_game/generated/ui/manifest.json` 查到支持的控件、信号和共享页面。只刷新绑定时运行 `just gen-view my_game`，独立工程运行 `just gen-view`。从 Lin 导入 `src.ui` 后，调用 `ui.Open(ui.SettingsPage())` 即可打开框架设置页。详见[从空项目接入第一个弹窗](docs/ui.md)。

**查看可玩的示例**　用 `just run tower`，点击右上角的“背包”，选择道具并使用。参考[背包页面](examples/tower/game/features/bag/ui_bag.lin)、[原生场景](examples/tower/godot/features/bag/)、[库存结算](examples/tower/game/features/bag/model.lin)和[页面接入指南](docs/framework.md#添加-hud-按钮)。

游戏写入 `games/<id>/`，每个功能的模型、控制器和 UI 代码放在 `game/features/<模块>/`，场景和专属美术放在 `godot/features/<模块>/`。初始版本为 v0，六个 `hot/` 目录仅有占位文件。已有游戏先运行 `just migrate <id>` 查看差异，保留原工程与存档。

Tower 和新游戏通过同一份[共享框架](docs/framework.md)接入设置、弹窗、输入、事件、存档、资源和网络。修改共享源码后重新构建即可同步。游戏自己的主题、页面和规则保留在项目内。独立仓库可以[锁定版本并验证升级](docs/framework.md#独立仓库)。

**已移出的游戏目录**　如果把整个 `games/<id>/` 移到了工作区外，在框架根目录运行 `just update-framework "D:/games/client"`，路径指向含 `game.json` 的目录。默认隔离编译并运行 Windows 自测。确认后加 `--apply` 更新该游戏的三个生成目录。详见[更新外部游戏](docs/porting.md#更新外部游戏)。

| 日常任务 | 入口 |
|---|---|
| 运行时预览配置或规则修改 | `just dev tower`，详见[编辑与调试](docs/editor.md) |
| 验证 [UI 组件](docs/framework.md#虚拟列表分页红点和手势)和[资源加载](docs/framework.md#分帧加载与成组释放) | `just test-layout tower`、`just validate tower`、`just services tower` |
| 检查 [NoGC 容量](docs/framework.md#按项目设置-nogc-容量)及[调试面板](docs/editor.md#调试面板与监视) | `just services tower --stress`，在 `just debug tower` 中按 F4 |
| 对比 Lin、官方 GDScript 与 C# 的 API 调用耗时 | 阅读[性能分析与优化方案](docs/godot_api_performance.md)。用 `just bench-api --dotnet` 运行 [46 项基准](docs/validation.md#godot-api-调用性能)，在 `bin/reports/perf/bindings/index.html` 查看，`just bench-api --verify` 复核结果 |
| 拆分调用开销和实战耗时 | `just bench-api --profile` 单测实例方法和类型转换，`just bench-api --tower` 测试窗口查询、地图切换、八波战斗的逻辑与节点同步 |
| 回放八波并核对每一波 | `just replay tower` |
| 核对 Tower 八波战斗结果 | `just verify-tower -p windows,web,web-2d,wechat` 只检查指定平台的现有日志，省略 `-p` 检查所有已有日志 |
| 验证空工程、最小容量及首次更新 | `just check --blank` |
| 接入自己的玩法 | [移植指南](docs/porting.md) · [目录规划](docs/plans/framework_directories.md) · [适配策略](docs/plans/adaptive_ui.md) |
| 编辑唯一的 120 × 120 本地六边形地图 | `just map-edit E:/hygd/work/client`，client 只提供配置和贴图。详见[插件操作说明](plugins/godot-lin-map-edit/README.md)和[迁移进度](docs/plans/map_editor.md) |

## 目录说明

| 目录 | 用途 |
|---|---|
| [examples/tower/](examples/tower/) | 独立示例的 Lin 战斗和路径、场景、资源与测试 |
| [framework/](framework/) | 共享运行时默认随固定包发布，包含[界面](framework/game/ui/)、[状态](framework/game/state/)、[资源与更新](framework/game/resources/)和[通用服务](framework/game/services/) |
| [framework/bindings/](framework/bindings/) | Lin NoGC 跨平台 Godot 调用与绘制 |
| [framework/host/](framework/host/) | 随游戏编译的生命周期、原生 / WASM 入口和规则切换 |
| [new_game.lin](tools/workspace/src/new_game.lin) · [viewgen/](tools/viewgen/) | 生成最小工程和声明式页面绑定 |
| [plugins/godot-lin-binding/](https://github.com/gmbytes/godot-lin-binding) | 无 GC 的 Lin 绑定、API 生成器和独立验证工程，所有目标共用 |
| [plugins/godot-lin-map-edit/](https://github.com/gmbytes/godot-lin-map-edit) | 纯 Lin 地图编辑器子模块，按需初始化。运行 `just test-map-edit` 或 `just test-map-edit-data <client 根目录>` 验证 |
| [framework/platforms/](framework/platforms/) | 原生、Web、微信等运行后端和导出配置 |
| [plugins/third-party/](plugins/third-party/README.md) | 随工程提交的第三方库源码、许可证与依赖清单 |
| [tools/](tools/readme.md) · [tests/](tests/) | 编译、导出、发布和回归测试 |
| [plugins/godot-lin-for-mini-game/](https://github.com/gmbytes/godot-lin-for-mini-game) | 独立维护的微信导出器子模块，微信任务前运行 `just plugin` |
| `bin/` | 本机产物、验证工程、导出包和报告，下载内容放在 `bin/deps/`，Git 忽略 |
| `keys/` | 本机签名私钥和 Android 测试密钥库，Git 忽略，需单独备份 |
| `data/` | 本机参考资料，Git 忽略，构建不依赖此目录 |

## 用 Godot 编辑界面和战场

执行 `just build tower`，在 Godot 中导入 [Tower 工程](examples/tower/godot/project.godot)，打开 [主场景](examples/tower/godot/main.tscn)。运行游戏可按 F5 或执行 `just run tower`。修改 Lin 后重新构建。

| 要改的内容 | 打开的位置 |
|---|---|
| 状态栏、卡片、设置按钮、战报 | [HUD](examples/tower/godot/features/battle/ui_hud.tscn)、[战报](examples/tower/godot/features/battle/ui_report.tscn) 和 [主题](examples/tower/godot/common/themes/meadow.tres) |
| 道路、建造位、战场可见范围 | 编辑[默认战场](examples/tower/godot/features/battle/battlefield.tscn)的 `Road`、`Plots`、`WorldBounds`，或从 [Lin 存档](examples/tower/game/state/map.lin)加载整张地图 |
| 敌人、投射物、飘字动画 | [敌人](examples/tower/godot/features/battle/enemy.tscn)、[投射物](examples/tower/godot/features/battle/projectile.tscn)、[飘字](examples/tower/godot/features/battle/effects/hit.tscn) |
| 伤害、弹道、建造费用 | [战斗](examples/tower/game/features/battle/) 和 [建造](examples/tower/game/features/battle/model_tower.lin) 中的纯 Lin 规则 |

Tower 默认优先读取已保存的地图，没有有效存档时使用场景。`SaveMap` 保存关卡，`OpenSavedMap` 在运行中换图并开始新局，沿用同一套 Godot 节点。详见[地图编辑器输出约定和验收命令](docs/tower_maps.md)。

新游戏默认使用 Godot 原生 `Control`、容器和按钮信号。Godot 管理绘制、排版和控件命中，Lin 计算玩法状态并同步到节点。详见[添加 HUD 按钮](docs/framework.md#添加-hud-按钮)和[分辨率适配](docs/plans/adaptive_ui.md)。

## Godot API 绑定

游戏通过 `import godot` 操作节点和资源，通过 `import services` 调用宿主服务。基础绑定覆盖 115 个类、1,138 个 MethodBind 签名、411 组属性和 50 个信号。常用操作直接写 `actor.node.SetPosition(x,y)`、`actor.body.SetFrame(frame)`、`actor.hp.SetValue(health)` 和 `button.SetVisible(visible)`。可参考[带类型的节点示例](docs/framework.md#调用-godot-api)。需要更多固定签名时，在游戏的 `game.json` 中把声明类加入 `api_classes`，例如 `["Node", "Engine", "Image"]`，即可使用 `godot.NodeApi`、`godot.EngineApi` 和 `godot.ImageApi`。保留游戏已有的类名。

[3D 场景接口](docs/framework.md#3d-场景绑定)覆盖相机、灯光、网格、材质、碰撞、角色移动、骨骼动画和导航等常用操作。运行 `just binding-scenes` 后可查看 `bin/reports/bindings/stage_3d.png`。3D 项目导出 Web 时用 `-p web`。精简 Web 和当前微信模板只提供 2D 引擎。

[同一个生成器](plugins/godot-lin-binding/tools/bindgen/)读取 Godot 4.8 的 `extension_api.json`，为原生和 WASM 生成签名一致的 Lin 接口。原生端默认使用 `ptrcall`，Web 和微信使用 `gd_typed` 宿主协议。动态方法与变参继续使用 Variant，原生端复用短名称。详见[调用方式与容器访问](docs/framework.md#调用-godot-api)。

`just check --api` 会核对 985 个运行时类、15,214 个固定签名方法。15,211 个可走类型化路径，3 个不透明指针接口保留 Variant 入口。具体功能取决于目标模板。生成的 Lin 胶水使用 `@file:NoGC`，按需生成的接口可借用已有字符串。`just binding-all` 单独验证基础场景绑定可脱离 Lin 托管运行时链接。离线生成器、游戏状态、Godot 和 JS 宿主有各自的内存管理。详见[绑定使用说明](plugins/godot-lin-binding/README.md)。

[Tower 的原生按钮](examples/tower/godot/features/battle/ui_hud.tscn)由生成器连接 `pressed` 信号。[战场表现](examples/tower/game/features/battle/view_actor.lin)从场景池租借敌人和投射物，用 `SetPosition` 同步坐标，离场时归还节点。[场景测试](tests/runtime/bindings.lin)涵盖节点与信号、资源管理、数学类型和频繁调用。

```text
just binding                 # 检查绑定包，编译 Windows 和 WASM 验证程序
just check --api             # 核对原生和 WASM 的方法签名、调用路径与 NoGC
just binding-nogc            # 移除测试副本中的字符串适配，裸链接全部生成入口
just binding-all             # 七个目标的裸绑定和按需 API 交叉编译，检查 ELF 对齐
just binding-scenes          # Windows、完整 WebGL 2、精简 Web、微信模拟，保存 3D 实帧
just check --blank -p web  # 隔离验证空工程，另支持 windows、web-2d、wechat
```

修改绑定时在 `plugins/godot-lin-binding/` 开发，回主目录运行 `just generate` 和 `just unit`。先提交并推送子模块，再在主仓库提交新的子模块指针。更改固定绑定后需要重新构建游戏和热更新基线。

## 平台与更新能力

| 平台 | 验证范围 | 规则更新 |
|---|---|---|
| Windows x86_64、Linux x86_64 | Windows 已验证，Linux 使用 WSL | 累计 Lin 字节码补丁 |
| Android x86_64、ARM64 | 雷电两种 ABI 通过。上一版的 [ARM64 手机](docs/validation.md#lin-0161-框架与端侧复测)通过触控、双音、转屏、后台恢复和冷启动读档 | 开发包支持字节码补丁 |
| Web、Web 2D | 两种引擎均通过 Chrome WebGL 2 测试 | 包内预置规则 |
| 微信小游戏 | Chrome 回放已验证。上一版有[微信普通预览真机记录](docs/wechat.md#lin-0161-验证记录) | 包内预置规则 |
| iOS、macOS ARM64 | 已交叉链接，未完成 Xcode 导出和设备验证 | 包内预置规则 |

原生开发包可以在运行中应用签名的 `game.lbc`。Web、微信和 Apple 目标只接收资源更新，新增规则需重新导出固定包。平台工具、实测范围和限制见[验证手册](docs/validation.md)。

```text
just live tower
just updates tower
just web-engine full
just preview tower -p web
```

Web 预览、微信模拟与网络测试使用 Node.js 24 内置模块。Web 预览会打印本地网址，用 HTTP 访问页面，直接双击 `index.html` 会导致 WASM 加载失败。按 Ctrl+C 结束服务。其他平台的额外工具和命令见[构建和验证](docs/validation.md)。

## 工程文档

[目录规划](docs/layout.md) · [移植指南](docs/porting.md) · [编辑与调试](docs/editor.md) · [签发和恢复](docs/updates.md) · [热更新设计](docs/plans/godot_lin_hot_update.md) · [命名规范](docs/naming.md) · [微信小游戏](docs/wechat.md) · [空包测量](tests/empty_sizes/readme.md)

执行 `just --list` 查看命令，使用 `just paths tower -p wechat` 定位产物。可用 [VS Code 工作区](godot_lin.code-workspace) 隐藏缓存和生成副本。

## 许可证

本仓库原创代码采用 [Apache License 2.0](LICENSE)。Godot、Lin、微信导出插件及字体的来源见[第三方声明](docs/third_party.md)。

# Godot Lin

用 [Lin](https://github.com/mogud/lin) 写游戏逻辑，用 Godot 4.8 Standard 做场景、输入和渲染。通过同一套 Godot.Lin 接口连接原生 C API 或 WebAssembly 宿主，无需 .NET。

仓库只带一个可玩示例 [Tower · 苔光防线](examples/tower/)。在同一场战斗中切换「初始」「花期」「盛放」，可以观察伤害、奖励与界面的变化，同时保留当前波次、金币和场上单位。

## 如何使用

### 1. 在 Windows 上运行 Tower

使用 Windows x64 和 PowerShell。已安装 Git 和 [just](https://github.com/casey/just) 的用户可以直接克隆仓库。使用 WinGet 安装时，在下面两条命令执行完后重新打开 PowerShell。

```powershell
winget install --exact --id Git.Git
winget install --exact --id Casey.Just
```

首次获取源码时执行下面两条命令。已有源码时，直接进入包含 `justfile` 的工程根目录。

```powershell
git clone https://github.com/gmbytes/godot-lin.git
cd godot-lin
```

在根目录初始化并启动游戏。

```powershell
just setup
just run tower
```

`just setup` 会在缺少源码时初始化 [godot-lin-binding](https://github.com/gmbytes/godot-lin-binding) 子模块，下载并校验 Lin **0.11.1** 和 Godot **4.8 Standard**，放入 `bin/deps/`。请保留系统自带的 `curl.exe`、`tar.exe` 和 `certutil.exe`。运行 Windows 示例无需修改 Godot 源码、安装 Python、Node.js 或全局 Lin，也无需初始化微信插件。

从旧版本更新 Git 工作区时用 `git pull --recurse-submodules` 同步锁定的子模块。源码 ZIP 由 `just bundle` 生成，已包含绑定源码。原有游戏的服务调用迁移见[移植指南](docs/porting.md)。

看到「苔光防线」后，点击「开始第 1 波」手动游玩，或按 **F2** 自动演示 8 波。战斗中按 **F5** 切到「花期」，按 **F6** 回到「初始」。按 **F1** 查看帮助、**F3** 打开调试面板、**H** 查看战报。

<details>
<summary>查看 Windows 和 Android 运行截图</summary>

![Tower 在 Windows 上运行，第一波战斗中切换至花期规则](docs/images/tower_windows.png)

*历史版本的 Windows 截图，当前示例的路线和波次节奏已更新。切换至「花期」后，风羽枭的伤害变为 18。*

![Tower 在雷电 Android x86_64 模拟器中切换至盛放规则](docs/images/tower_android.png)

</details>

### 2. 修改、测试和导出

以下命令都在工程根目录执行。把 `tower` 换成自己的游戏 ID 即可操作对应工程。

| 需要做什么 | 命令 | 结果 |
|---|---|---|
| 查看游戏和命令 | `just list`、`just --list` | 分别列出游戏 ID 和可用命令 |
| 查看编译器版本 | `just lin version` | 显示项目使用的 Lin 版本 |
| 用 Godot 编辑场景 | `just build tower` | 编译 Lin 并同步 Godot 工程 |
| 运行修改后的游戏 | `just run tower` | 重新构建并打开游戏窗口 |
| 直接启动上次构建 | `just run tower --skip-build` | 跳过编译，适合源码未变更时使用 |
| 运行自动测试 | `just test tower` | 检查战斗、规则切换和结算，成功时输出 `TOWER_RESULT PASS` |
| 导出 Windows 版 | `just export tower` | 直接运行 `bin/dist/tower_windows_x86_64/tower.exe` |
| 打包已导出的 Windows 版 | `just bundle tower` | 生成 `bin/dist/tower_windows_x86_64.zip`，需要 Node.js 24 |
| 查看当前项目的路径 | `just paths tower` | 列出源码、密钥目录和构建产物位置 |

编辑场景时，先执行 `just build tower`，用 `bin/deps/godot/` 下的 Godot 编辑器导入 [project.godot](examples/tower/godot/project.godot)。修改玩法从 [Lin 入口](examples/tower/fixed/game_bootstrap/main.lin) 开始。重新编译前先关闭占用 `game.dll` 的游戏和编辑器。分发 Windows 版时保留整个导出目录，解压后运行 `tower.exe`。

各平台的成品统一放在 **`bin/dist/`**。执行 `just export tower -p <平台>` 生成下表中的目录。桌面、Web 和微信还可执行 `just bundle tower -p <平台>` 生成同名 ZIP 和 SHA-256。Android 直接使用 APK。测试、日志和构建中间文件留在 `bin/games/`。

| 平台参数 | 成品路径（相对于 `bin/dist/`） |
|---|---|
| `windows`、`linux` | `tower_windows_x86_64/`、`tower_linux_x86_64/` |
| `web`、`web-2d` | `tower_web_wasm32/`、`tower_web_2d_wasm32/`，后者需额外的精简模板 |
| `wechat` | `tower_wechat_wasm32/`，可直接导入微信开发者工具 |
| `android` | `tower_android_x86_64/tower_x86_64.apk` |
| `android-arm64` | `tower_android_aarch64/tower_arm64_v8a.apk` |

### 3. 在微信开发者工具里运行

准备 Git、Node.js 24 和微信开发者工具。在完成 `just setup` 后执行下面两条命令。

```powershell
just plugin
just preview tower -p wechat
```

1. `just plugin` 首次获取并测试[微信导出插件](https://github.com/gmbytes/godot-lin-for-mini-game)。只在使用微信平台时需要。
2. 在微信开发者工具选择 **小游戏 → 导入**，打开 **`bin/dist/tower_wechat_wasm32/`**。确认目录中有 `game.js`、`game.json` 和 `project.config.json`。首次可选择小游戏测试号和「不使用云服务」。提示找不到 `app.json` 时，请回到项目列表按小游戏重新导入这个目录。
3. 点击「编译」。看到战场后点击「演示」，检查八波结算。修改源码后重新执行 `just preview tower -p wechat`，再在同一工程中编译。本机 AppID 和开发者工具设置会保留。

如需本地自动检查，安装 Chrome 后运行 `just test tower -p wechat`。该命令在 Node.js 和 Chrome 中模拟微信环境。开发者工具、手机验收和打包步骤见[微信小游戏指南](docs/wechat.md)。

## 创建自己的游戏

```powershell
just new forest_run
just test forest_run
just run forest_run
```

新项目来自[起步模板](framework/templates/starter/)，写入 `games/forest_run/`。点击移动的星星即可得分。按[移植指南](docs/porting.md)修改 `game.json` 中的标题和包名，在 `fixed/game_bootstrap/main.lin` 写游戏逻辑，在 `godot/main.tscn` 编辑场景。项目拥有独立的状态、资源、测试和签名密钥。

## 目录说明

| 目录 | 用途 |
|---|---|
| [examples/tower/](examples/tower/) | 独立示例的 Lin 战斗和路径、场景、资源与测试 |
| [framework/fixed/](framework/fixed/) | 启动、状态、资源和通用服务 |
| [plugins/godot-lin-binding/](https://github.com/gmbytes/godot-lin-binding) | 无 GC 的 Lin 绑定、API 生成器和独立验证工程，所有目标共用 |
| [framework/platforms/](framework/platforms/) | 原生、Web、微信等运行后端和导出配置 |
| [plugins/third-party/](plugins/third-party/README.md) | 随工程提交的第三方库源码、许可证与依赖清单 |
| [tools/](tools/readme.md) · [tests/](tests/) | 编译、导出、发布和回归测试 |
| [plugins/godot-lin-for-mini-game/](https://github.com/gmbytes/godot-lin-for-mini-game) | 独立维护的微信导出器子模块，微信任务前运行 `just plugin` |
| `bin/` | 本机产物、验证工程、导出包和报告，下载内容放在 `bin/deps/`，Git 忽略 |
| `keys/` | 本机签名私钥和 Android 测试密钥库，Git 忽略，需单独备份 |
| `data/` | 本机参考资料，Git 忽略，构建不依赖此目录 |

## Godot API 绑定

游戏通过 `import godot` 操作节点和资源，通过 `import services` 调用宿主服务。绑定当前选取 39 个类、296 个 Godot 方法签名、86 组读写属性和 26 个信号。六份生成的 Lin 源码全部使用 `@file:NoGC`。`just unit` 会移除测试副本中的手写字符串适配，强制用 `--bare` 链接每个生成的场景入口和数学类型构造器。离线生成器、游戏状态、Godot 和 JS 宿主有各自的内存管理。详见[绑定使用说明](plugins/godot-lin-binding/README.md)。

[起步模板](framework/templates/starter/fixed/game_bootstrap/main.lin)通过 `Pressed().Connect(...)` 接收点击，用 `GetPosition()` 读取移动目标的位置。[Tower](examples/tower/fixed/game_bootstrap/enemies.lin)加载 `PackedScene`、生成敌人、逐帧移动，并移除和释放离场的节点。[独立 3D 场景](plugins/godot-lin-binding/tests/project/stage_3d.tscn)验证角色、网格、相机和变换。

```powershell
just binding                 # 检查绑定包，编译 Windows 和 WASM 验证程序
just check --api             # 对照 Godot 4.8 检查生成物，不修改绑定源码
just binding-nogc            # 移除测试副本中的字符串适配，裸链接全部生成入口
just binding-all             # 七个目标的独立场景和全部生成入口裸构建
just binding-scenes          # Windows、Chrome WebGL 2、微信小游戏浏览器模拟
just check --starter -p web  # 隔离验证起步模板，另支持 windows、wechat
```

修改绑定时在 `plugins/godot-lin-binding/` 开发，回主目录运行 `just generate` 和 `just unit`。先提交并推送子模块，再在主仓库提交新的子模块指针。更改固定绑定后需要重新构建游戏和热更新基线。

## 平台与更新能力

| 平台 | 验证范围 | 规则更新 |
|---|---|---|
| Windows x86_64、Linux x86_64 | Windows 已验证，Linux 使用 WSL | 累计 Lin 字节码补丁 |
| Android x86_64、ARM64 | 提供雷电测试命令，迁移后待复测 | 开发包支持字节码补丁 |
| Web、Web 2D | 标准 Web 已验证，2D 版需预制模板 | 包内预置规则 |
| 微信小游戏 | Node、Chrome 本地验证，待微信客户端复测 | 包内预置规则 |
| iOS、macOS ARM64 | 提供交叉链接探测，未在设备验证 | 包内预置规则 |

原生开发包可以在运行中应用签名的 `game.lbc`。Web、微信和 Apple 目标只接收资源更新，新增规则需重新导出固定包。平台工具、实测范围和限制见[验证手册](docs/validation.md)。

```powershell
just live tower
just updates tower
just preview tower -p web
```

Web 预览、微信任务、打包和网络测试使用 Node.js 24 内置模块。Web 预览会打印本地网址，按 Ctrl+C 结束服务。其他平台的额外工具和命令见[构建和验证](docs/validation.md)。

## 工程文档

[目录规划](docs/layout.md) · [移植指南](docs/porting.md) · [热更新设计](docs/plans/godot_lin_hot_update.md) · [命名规范](docs/naming.md) · [微信小游戏](docs/wechat.md) · [空包测量](tests/empty_sizes/readme.md)

执行 `just --list` 查看命令，使用 `just paths tower -p wechat` 定位产物。可用 [VS Code 工作区](godot_lin.code-workspace) 隐藏缓存和生成副本。

## 许可证

本仓库原创代码采用 [Apache License 2.0](LICENSE)。Godot、Lin、微信导出插件及字体的来源见[第三方声明](docs/third_party.md)。

# 构建和验证

本版以 Windows x64、Godot 4.8 Standard（`6b1d9928d`）和 Lin 0.12.0 为基准。先按[快速运行](../README.md)执行 `just setup`。在 [justfile](../justfile) 中查看命令，或运行 `just --list`。

## Lin 工具链

版本和摘要统一读取[依赖清单](../plugins/third-party/dependencies.json)。`just install` 校验官方压缩包、`lin.exe` 和 VS Code 语言扩展。`just lin version` 应输出 `lin 0.12.0 (x86_64-windows)`。运行 `just setup` 重建工作区工具和[编辑工程](editor.md)。版本变更后重建每个目标的固定包，再按[发布步骤](updates.md)生成新指令。原有存档按游戏自身的 schema 读取与迁移。

| 目标 | 实际编译器 | 为什么需要这一步 |
|---|---|---|
| Windows 和 WASM | 官方 `lin.exe` | 直接生成 DLL 或 WASM。微信复用同一份 WASM 和 API 绑定。 |
| Linux 和 Android | `lin_elf.exe` | Godot 动态加载 `libgame.so`。项目的[ELF 适配](../framework/platforms/native/lin_0_12_0_elf.patch)处理初始化和退出、线程本地状态、热更基线注册、重定位保护与 Android 对齐。 |
| iOS 和 macOS | `lin_apple.exe` | [Apple 适配](../framework/platforms/apple/lin_0_12_0_apple.patch)让 Godot 持有程序入口，为静态库和动态库准备 Lin 运行时。当前仅验证链接。 |

[构建工具](../tools/workspace/src/dependencies.lin)从固定提交 `2250d5207d443b5311087327c4f53885afb73577` 导出临时源码，只应用与当前版本和目标匹配的补丁。官方编译器保持原样。工具链补丁只在构建机使用，与运行时下载的游戏规则分开。升级时先检查官方输出，再逐项移除已合入上游的改动。

### 防止 ARM64 启动停在 OpenGL

对这次 Tower 构建，官方 Lin 0.12.0 生成的 ARM64 动态库仍引用 `__libc_start_main`，缺少本项目需要的初始化与清理入口。适配初版把 `hasInit` 限制在计算动态表大小的分支内，导致写表时没有发出入口。修正后计数和写入共用同一条件。`just unit` 会验证缺失、错位和不可执行的入口。签名前、安装 QA 包前和 `just packages` 审计时，[ELF 检查](../tools/shared/elf.mjs)读取程序头和动态表，校验架构、可执行段内的 `DT_INIT` 与 `DT_FINI`、重定位保护及 Android 的 16 KiB 对齐。`--bare` 的无运行时探针单独验证。

各 Android 导出共享 Godot 编辑器设置与临时 APK 目录。看到 `Waiting for android_editor` 时，构建正在等待另一个导出释放文件句柄。构建进程退出即释放，不需要删除锁文件。

## 工作区和 Windows

```powershell
just lin version
just plugin
just web-engine full
just web-engine compact_2d
just test-editor tower
just native-debug tower --check
just dev tower --check
just test-sdk tower --wechat
just test-layout
just test-layout tower
just replay tower
just binding
just binding-nogc
just check --api --starter
just check --starter --orientation landscape
just check --starter --orientation portrait
just check --starter --orientation portrait -p web
just check --starter --orientation portrait -p wechat
just check --starter -p web
just check --starter -p wechat
just binding-scenes
just unit
just test tower --repeat 2
just test tower --packaged
just live tower
just updates tower
just updates tower -p web
just updates tower -p web-2d
just updates tower -p wechat
just services tower
just verify-tower
```

- `just unit` 用热更记录验证 Lin 的嵌套泛型字段布局、复制后追加列表、列表扩容和下标函数调用。还会检查源码包只带当前版本的工具链补丁。
- `just binding` 运行生成器单测，检查无 GC 包并编译 Windows 与 WASM 独立验证工程。`just unit` 还会运行 WASM 测试，并从独立副本移除 `hosted.lin`，强制引用全部生成的场景入口和数学构造器进行 `--bare` 链接。
- `just check` 校验目录、命名、资源引用、文档链接和同步目录的生成标记。`--api` 对照 Godot 4.8 核对 69 个 ABI 字段偏移、32 个 C 接口、296 个 MethodBind 哈希、2 个内置数组方法、39 个类、86 组属性和 26 个信号。它还会检查扩展绑定的 985 个类和 15,214 个方法，编译 4 个故意违反 NoGC 的用例，要求编译器拒绝。`--starter` 直接使用模板在隔离输出中运行 34 项首版检查，覆盖设计坐标、关联表、点击、读回、计分与重开。追加 `--orientation` 可运行与建项共用的生成流程，仅验证对应方向的首包。完整的 Windows 服务、第一次更新和回退回归由不带方向的命令执行。默认 Windows，也支持 `-p web` 和 `-p wechat`。
- `just binding-scenes` 需要 `just setup`、Node.js 24、Chrome、微信导出插件和两种 LinHost 引擎。实测 Windows 63 项、Web 62 项、微信模拟 61 项。覆盖 Windows Godot、WebGL 2 和微信入口浏览器模拟，检查 UI、节点与资源释放、信号、物理、动画、3D、输入、音频及一万次移动。还会以 11 份故意破坏的引擎接口描述和托管分配反例验证检查能拦截错误。浏览器日志保存在 `bin/reports/bindings/`。
- Tower 的 Windows 测试共 108 项，WASM 版 106 项，包含敌人实例化、移动、离场和重开清理。输入回归覆盖按下卡片、中途取消、布局变化后松手、关闭建造选择框以及重复松手只结算一次。演示在第 7726 帧完成八波，生命 11、金币 247、击败 119、漏怪 1。每波守恒条件由示例自行断言。
- `just live tower` 用 33 项检查覆盖接口兼容、累计代码更新、资源更新、损坏拒绝和回滚。`just updates tower` 用本地回环服务模拟 CDN，检查签名、灰度、过期、缓存复用、异常中断、恢复和降级。`just services tower` 覆盖 112 项服务断言，包含资源依赖、对象池、存档、弹窗结果、固定容量队列、运行耗时、HTTP 和 WebSocket。
- 本机验证日志位于 `bin/games/<id>/<目标>/`。使用 `just paths tower -p windows` 定位。测试的用户数据写入独立目录。

### 共享框架的验收方法

| 范围 | 实际检查 | 不覆盖的部分 |
|---|---|---|
| 编译边界 | `just check --api` 检查 99 份 Lin 源文件和 4 个应当失败的分配用例。`just unit` 用 `--bare` 链接场景绑定 | Godot 节点、Variant、游戏 VM 和脚本回调的总体内存分配 |
| 自适应 | 原生和 WASM 各 744 组布局输入，横、竖各 192 组可布局、360 组方向不匹配。Tower 专项另测每端 3,072 个建造位坐标及 HUD | 异形屏实物、系统字体与软键盘行为 |
| 服务与版本 | Windows 实测弹窗、100 次页面和场景开关、监听与资源释放，活动对局更新 33 项，回环下载和故障注入 125 项 | 公网 CDN、商店审核及真实流量 |
| 编辑和预览 | 入口与帧断点、命令命中、只读监视、LLDB 函数调用栈、配置与规则更新、失败保留原对局 | 原生逐行单步、LBC 单步、WASM 源码断点 |

`just test-layout` 用 `--bare` 链接 Windows 动态库，执行没有宿主导入的 WASM，再把每个样本与 Windows 命令行程序的结果比对。`just test-layout tower` 追加示例断言，包含 192 组横屏布局的 1,536 个候选按钮中心。按物理像素取整后，每个点都只命中目标按钮。`just replay tower` 直接编译游戏逻辑，不启动 Godot。`just verify-tower` 则读取各平台的运行日志，需先完成对应平台的测试。已有手机记录只对当时的包有效。

### 共享框架回归记录

2026-12-18 本机执行。Tower 是唯一示例，横屏和竖屏模板分别使用隔离目录。

| 目标 | 结果 |
|---|---|
| Windows、Linux | Windows 开发版两轮、打包版一轮，WSL2 中的 Linux 打包版一轮，每轮 108 项 |
| 雷电模拟器 | Android x86_64 和 ARM64 各 108 项及实际触控输入 |
| 标准 Web、2D Web | 每端 106 项，另测签名资源安装、连续两次离线重启及 IDBFS 恢复 |
| 微信小游戏模拟 | 106 项、18 个 WASM 场景、10 个触控检查、窗口变化与前后台。独立 QA 包另测四次启动、两轮触控、PCM 数据与坏档恢复 |
| 预置规则与 Apple | Windows 预置规则回归通过。iOS、macOS 完成 ARM64 静态链接检查，未在 Apple 设备上运行 |
| 起步模板 | 横竖屏在 Windows、Web 和微信模拟入口均通过 34 项。默认 Windows 测试另跑服务、活动更新、首次补丁及故障恢复 |
| 独立仓库与开发工具 | 验证本地 SDK、升级冲突和回退。四种操作各 50 次的结果见[编辑器测量](editor.md#本机实测) |

`just verify-tower` 汇总九次运行的 72 个逐波检查点。纯 Lin 回放在原生和 WASM 另各执行三次，最终均为 `7726 / 11 / 247 / 119 / 1`。新版的 Android 和微信真机验收仍待补充。

## 示例字体

游戏附带已裁剪的字体。新增或改动显示文本后运行 `just font`。脚本提取 `examples/tower/fixed/` 和 `hot/` 中的 Lin 字符串，从 `bin/deps/downloads/` 读取并校验原始字体，生成 `examples/tower/godot/fonts/meadow.ttf`。优先使用 HarfBuzz 的 `hb-subset`，也可用 `LIN_GAME_HB_SUBSET` 指定路径。未安装且未显式指定时使用 FontTools 的 `fonttools` 命令。`just unit` 会核对字形覆盖。

## 可选平台

`just binding-all` 为 Windows x64、Linux x64、Android x86_64 与 ARM64、macOS ARM64、iOS ARM64 和 WASM 编译独立无 GC 验证工程，并逐个目标检查移除 `hosted.lin` 的生成代码。iOS 为静态库，其他原生平台为动态库。Windows 和 WASM 产物在 `plugins/godot-lin-binding/bin/`，额外的 ELF、Apple 产物在 `bin/reports/bindings/`。首次交叉编译需要 Git 和 Lin 编译器源码。该命令不安装应用、不签名，也不代表设备通过。原生节点、WASM 导入和独立验证环境见[绑定说明](../plugins/godot-lin-binding/README.md)。

微信、浏览器、集成测试、归档和体积测量使用 Node.js 24 内置模块。无需安装额外软件包。Chrome 可通过 `CHROME` 指定路径。导出模板按范围下载并校验 SHA-256。

```powershell
just test tower -p web
just preview tower -p web --skip-build --port 8060
just plugin
just test tower -p wechat
just preview tower -p wechat --skip-build
just bench tower -p web --repeat 3
just probe tower -p preset
```

标准 Web 与微信的本地浏览器用例均运行实际 WASM。微信另测 Node 加载器和画布，详见[微信指南](wechat.md)。手机、开发者工具和各目标系统需要分别验收。

### Web 与微信的引擎模板

两个目标都需要注册了 `LinHost` 的 Godot 4.8 单线程引擎。`just web-engine full` 生成含 3D 的 `bin/deps/templates/lin_full/`。`just web-engine compact_2d` 生成供 `web-2d` 和微信复用的 `bin/deps/templates/lin_compact_2d/`。已有匹配的归档时，命令只校验模板并准备导出输入。普通 Godot Web 模板缺少该宿主模块。

首次编译使用 WSL 的 Ubuntu 24.04 x64、Git、curl、Python 3、apt 软件包索引和基础编译工具，需要访问 GitHub、PyPI 和 Ubuntu 镜像。默认发行版名为 `Ubuntu-24.04`。可用 `LIN_GAME_WSL` 选择同环境的发行版。[构建脚本](../framework/platforms/web/build_engine.sh) 使用独立的 `~/.cache/lin_game/godot_48_wasm/` 缓存，固定 Godot 提交、Emscripten 6.0.12 和 SCons 4.10.1，静态链接 LinHost，关闭线程、SIMD 和 GDScript。只有引擎或宿主模块发生变化时才需要重新编译引擎。

也可将 `LIN_GAME_WEB_FULL_TEMPLATE` 和 `LIN_GAME_WEB_TEMPLATE` 分别指向完整与精简模板的目录。目录应包含 `godot.zip`、`engine.json` 和 `godot_copyright.txt`。构建工具按版本类型、源文件摘要和归档 SHA-256 校验，拒绝过期的外部模板。

```powershell
just test tower -p web-2d
just bench tower -p compare --repeat 5
just web-sizes tower
just test tower -p linux
just build-empty linux
just test tower -p android --index 0
just test tower -p android-arm64 --index 0
just probe tower -p ios
just probe tower -p macos
```

| 目标 | 额外环境 |
|---|---|
| Linux | 使用 WSL 运行产物，默认发行版为 `Ubuntu-24.04`。用 `wsl.exe -l -q` 查看已安装的名称，按需设置 `$env:LIN_GAME_WSL = 'Debian'`。名称可含英文字母、数字、点、下划线和连字符，不能以连字符开头。 |
| Android | `LIN_GAME_JAVA` 指向 JDK，`LIN_GAME_SDK` 指向 SDK，`LIN_GAME_BUILD_TOOLS` 默认 36.1.0。测试需用 `LDPLAYER_HOME` 指定雷电的专用实例所在目录。会安装并操作测试包，可选 `--mode smoke` 或 `--mode play`。 |
| Apple | `LIN_GAME_LLVM` 指向 llvm-ar、llvm-nm、llvm-objdump，`LIN_GAME_LLD` 指向支持 Darwin 的链接器。只做交叉链接探测，无 Xcode 导出和真机验证。 |

## 手机与模拟器

- 微信见[权限与验收步骤](wechat.md)。开发者工具的模拟器、本地 Chrome 的微信 API 回放和手机扫码分别记录。
- Android 普通包按设备使用兼容渲染，雷电验收包使用模拟器专用渲染配置。真实手机和雷电 ARM64 QA 分开构建，包名末尾为 `.device`。测试会安装对应 QA 包，开始第一波，检查音频通道和存档，切到桌面再返回，冷启动复查读档。运行前让目标设备保持解锁并留在测试状态，按屏幕提示确认安装权限。播放状态需要配合实际听音。
- `just device tower -p android-arm64` 后执行 `just test-device tower <USB设备序列号>`。雷电使用 `just device tower -p android-arm64 --emulator` 和 `just test-device tower emulator-5554 --emulator`，按实例调整序列号。结果存放在对应设备构建目录下的 `qa/result.json`。

### Lin 0.12.0 升级时的实测记录

以下为迁移共享 UI 和玩法目录前的历史结果。新布局改动需要在相同设备上重新验证，模拟器、Chrome 和链接检查分别记账。

| 环境 | 结果 |
|---|---|
| Android ARM64 独立 QA 包 | 手机两次冷启动、两次开波，用户确认双音。暂停和恢复时均为第 103 帧、180 金币。首次读 0，写入 1，冷启动读到 1。系统记录为新装，仅据此确认同版持久化。 |
| 雷电 ARM64 覆盖安装 | 旧版 Lin 0.11.1 写入 9，0.12.0 首次读取 9，再次冷启动读取 10。两种 Android ABI 各通过 98 项战斗断言和触控检查。 |
| 微信普通预览 | 用户确认新版读档大于 0、开波、双音、后台恢复正常。上一版另验证了重启后读档加 1。Chrome 回放补测损坏主档后读备份。 |
| Apple ARM64 | iOS 静态库和 macOS 动态库完成交叉链接。仍需在 Apple 主机签名、运行并验证触控或输入。 |

### 启动时间与空包

使用 `just bench tower -p compare --repeat 3`，在本机 Chrome 独立配置中测量从页面导航到首次 `LIN_GAME_DRAWN` 的中位时间。2026-12-18 的结果为标准 Web 4275 ms、精简 Web 2445 ms、微信入口本机模拟 2607 ms。微信手机预览仅确认功能。三者使用相同摘要的 Lin WASM。浏览器缓存、硬件和网络不同会改变结果。

[空包对照](../tests/empty_sizes/readme.md)单独构建空节点和最小 Lin 工程。实际游戏包包含 Tower 的玩法、资源和字体。

## 发布和审计

```powershell
just export tower
just patch tower --version 2
just stage-update tower -p windows
just packages tower -p windows --require-feed
just bundle
just bundle tower
just bundle tower -p wechat
```

`just packages tower` 核对全部九种目标，使用 `-p` 可只查已导出的一个平台。`just export tower -p <平台>` 生成 `bin/dist/tower_<目标>/`。测试和 Apple 链接探测只写入构建目录。`just bundle` 生成源码包。带游戏名时从已构建的固定包同步成品目录。桌面和 Web 另生成同名 ZIP 和 SHA-256。微信打包只更新 ZIP 和摘要，保留开发者工具当前打开的目录。Windows 整包运行 `tower.exe`，保留同目录的 PCK 与 DLL。Linux ZIP 保留可执行位。Android 目录只含可安装 APK，`_smoke.apk` 留在测试目录。空包体积测试见[测量说明](../tests/empty_sizes/readme.md)。

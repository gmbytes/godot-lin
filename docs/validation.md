# 构建与验证记录

2026-12-17，Windows 主机。Godot Standard 4.8 单精度，版本标识 `4.8.stable.official.6b1d9928d`，Lin 0.11.0。所有结果均来自本机测试。微信分别记录 Node、Chrome 和开发者工具模拟器的结果。Apple 仅验证交叉链接。

## 1. 复现环境

先运行 `python game.py paths` 查看工作区，或用 `python game.py paths tower -p android` 查看单个目标。各目录用途见[工程手册](layout.md)。

参考[根目录说明](../README.md)准备 64 位 Python 3.12、Git、`curl.exe`。运行 `.\setup.cmd` 安装依赖并校验下列 Godot 文件。后文的 `python` 使用 `thirdpart\.venv\Scripts\python.exe`。不需要 .NET SDK、GodotSharp 或 C# 运行时。

```text
thirdpart/godot/Godot_v4.8-stable_win64.exe
thirdpart/godot/Godot_v4.8-stable_win64_console.exe
```

| 环境 | 本机配置与可选环境变量 |
|---|---|
| Lin | [0.11.0 发布包](https://github.com/mogud/lin/releases/tag/0.11.0) 的 Windows x86_64 SDK，[依赖清单](../thirdpart/dependencies.json) 固定压缩包和编译器 SHA-256。构建会自动校验。`tools/build/compiler.py` 使用提交 `de8b07683d1dbd6764d1657db8de50025d1e56e3`，只在临时构建副本上应用 ELF / Apple 修补。 |
| Godot 导出模板 | `tools/exporters/templates.py` 从官方 4.8 模板归档按范围读取 Windows、Linux、Android 和标准 Web 的条目，校验摘要后放在 `thirdpart/templates/`。首次下载需要支持 HTTP Range 的网络。 |
| Linux / 定制 Web | `LIN_GAME_WSL` 默认 `Ubuntu-24.04`。Linux 测试在 WSL 运行导出二进制。`framework/platforms/web/build_engine.sh` 用 Git、Python、SCons 4.10.1 和 Emscripten 6.0.12 自建 2D 模板，依赖缓存放在 WSL 的 `~/.cache/lin_game/godot_48_wasm`。Linux 用户应准备可用的 apt 软件索引和构建工具。 |
| Android | `LIN_GAME_JAVA` 指向包含 `bin/java.exe` 和 `bin/keytool.exe` 的 JDK 根目录。本机默认使用 `C:/Program Files/JetBrains/JetBrains Rider 2025.2.0.1/jbr`。`LIN_GAME_SDK` 默认 `thirdpart/toolchains/android_sdk`，包含 Android 36、platform-tools、cmdline-tools、build-tools。`LIN_GAME_BUILD_TOOLS` 默认 `36.1.0`。 |
| 雷电 | `LDPLAYER_HOME` 默认 `C:/leidian/LDPlayer14`，含 `ld.exe` 和 `ldconsole.exe`。使用 `--index 0` 对应的专用模拟器实例。测试会安装并操作示例包，ADB 保持关闭。 |
| 浏览器 / 微信 | `CHROME` 指向本机 Chrome 可执行文件。微信测试额外使用 Node.js 24、Brotli 和 WSL 中的 `wasm-validate`。`LIN_GAME_WECHAT_APPID` 为空时使用 `touristappid`。 |
| Apple | `LIN_GAME_LLVM` 指向含 `llvm-ar`、`llvm-nm`、`llvm-objdump` 的目录，详见 `tools/exporters/apple.py`。`LIN_GAME_LLD` 指向支持 Darwin 的 lld，或使用 PATH 的 `ld64.lld`、本机 Rust 工具链的 `rust-lld`。没有 Apple SDK 的本机只能执行探测。 |

编辑器与自建模板必须对应同一 Godot 提交。源码包没有带入这些 SDK 和依赖缓存。第一次运行会根据目标获取需要的依赖。常规 Windows 测试无需安装 Android、WSL、Node 或 Apple 工具。重建中文字体子集时才需要 `fonttools`。

## 2. 结果矩阵

工作区结构和微信同步的独立用例使用 `python -B -m unittest tests.test_workspace`。各平台空包体积另见[测量脚本和口径](../tests/empty_sizes/readme.md)。

数字是 Tower 的检查项数。最后两行统计工程级检查。`packages/fixed`、`packages/hot`、`packages/resources`、`feed` 均相对于 `artifacts/games/<id>/<目标目录>/`。

| 验证路径 | Tower | 目标目录与范围 |
|---|---:|---|
| Windows 编辑器无界面运行 | 78 × 20 | `windows_x86_64`，多进程启动与句柄释放 |
| Windows 可执行包 | 78 | `windows_x86_64`，导出的 EXE + PCK + DLL |
| Linux 实际导出包 | 78 | `linux_x86_64`，WSL 无界面 |
| 雷电 Android x86_64 | 78 | `android_x86_64`，另跑可玩包触控 |
| 雷电 Android ARM64 | 78 | `android_aarch64`，转译运行，另跑可玩包触控 |
| Chrome 官方单线程模板 | 76 | `web_wasm32`，真实 WebGL 2 和 Lin WASM |
| Chrome 自建 2D 模板 | 76 | `web_2d_wasm32`，禁用 3D、线程、SIMD 和动态链接 |
| 微信导出包在 Chrome | 76 | `wechat_wasm32`，导出的引擎、JS、游戏包和 Lin WASM |
| 预置规则原生测试 | 76 | `preset_probe/windows_x86_64`，预编译规则，无 LBC |
| Windows 服务测试 | 47 | 本机 HTTP、WebSocket、UI、日志、事件、存档、资源、状态流程等 |
| Windows 同局更新 | 28 | 运行后再编译，更新资源、拒绝坏包、回滚 |
| Windows 下载与重启 | 16 + 7 | 本地回环服务器，分两个进程，验证离线恢复和缓存复用 |
| Apple 交叉编译与链接 | 2 | `ios_aarch64`、`macos_aarch64`，无 Apple 运行结果 |
| 固定包与选中更新核验 | 9 | 9 种目标目录，包括微信工程和 Apple 链接输入 |

`python game.py check --api --starter` 校验命名、路径、58 个 ABI 字段偏移、6 个 MethodBind 哈希与 3 种节点类型。还会独立创建临时项目 `port_check`，验证重名和非法路径拒绝，用真实 Godot 进程执行 13 项测试。脚本按目标差异执行不同的检查集合。

### Tower 行为对照

执行 `python examples/tower/tools/verify_upstream.py`。使用 Lin 0.11.0 编译并运行上游固定提交的 `--simulate`，然后比对已有平台日志中的每一波。当前 9 份日志、28 次运行的 8 波结果完全相符。第 8 波结束于第 10207 帧，生命 7、金币 234、击杀 119、漏怪 1。完整数据在 `artifacts/games/tower/upstream_comparison.json`。

| 同一局的规则 | 击杀帧 | 伤害 | 奖励 | 当时金币 |
|---|---:|---:|---:|---:|
| 初始 0 | 191 | 12 | 6 | 186 |
| 花期 1 | 249 | 18 | 9 | 195 |
| 盛放 2 | 307 | 25 | 12 | 207 |
| 回滚 0 | 394 | 12 | 6 | 213 |

原生目标实际加载 `game.lbc`，也测试了从 0 直接跳到 2。Windows 的 `live` 测试在启动后重新编译一条 UI 规则，观测到 70，DLL 保持不变。函数签名不兼容的补丁在编译阶段被拒绝。`updates` 覆盖指令签名、旧序号、损坏内容、中断或取消、重启恢复及签名回滚。未在公网部署。Web、微信与 Apple 只允许包内规则和纯资源更新。

### Android

```powershell
python game.py test tower -p android-arm64 --index 0
python game.py test tower -p android --index 0
python game.py test tower -p android --mode play --skip-build --index 0
```

模拟器版本为雷电 14，Android 14，1920 × 1080。本机测试包采用 Vulkan Mobile 渲染，临时的 `.smoke` 包独立于可玩包。仅清理本轮新装且摘要匹配的测试包。`--mode play` 校验前台应用后发送触摸，`--mode smoke` 只执行自动逻辑检查。测试结束重新启动可玩包。各平台目录下的 `ldplayer/` 保存首屏、升级、战斗、回滚截图和日志。

Tower 的 x86_64 可玩包为 28,540,803 字节，ARM64 为 27,774,860 字节。最后一轮 `play.log` 和 `ready.log` 的引擎首帧计时分别为 x86_64 的 1603 / 1299 毫秒、ARM64 的 1782 / 1846 毫秒。它们是引擎运行到首帧的两次采样，排除了安装和部分系统启动时间。模拟器转译表现不能推导出手机帧率。两个 APK 均使用本地开发签名，仅供测试。


## 3. Web 包体与启动

```powershell
python game.py test tower -p web
python game.py test tower -p web-2d
python game.py test tower -p wechat
python game.py bench tower -p compare --repeat 5
python tests/web_sizes.py tower
```

| Tower 项目 | 标准 Web | 精简 2D Web |
|---|---:|---:|
| 引擎 WASM 原始大小 | 32,012,415 B | 24,511,186 B |
| 引擎 WASM Brotli 11 | 6,810,862 B | 5,347,492 B |
| 业务和 Lin Runtime 的 WASM | 84,044 B | 84,044 B |
| 导出目录所有文件原始和 | 32,544,067 B | 25,012,984 B |
| 导出目录所有文件分别 Brotli 11 | 7,027,326 B | 5,558,356 B |
| Chrome 导航至首帧中位数 | 4151 ms | 2424 ms |
| 首帧着色程序链接次数 | 23 | 9 |

大小来自各自的 `sizes.json`，包含文件摘要与 Gzip 9 数值。目录总和包括不一定在首屏请求的文件。Brotli 数值是离线逐文件压缩的结果，只有服务器启用匹配编码时才能减少实际传输。Lin 文件单独 Brotli 压缩后是 15,955 B。标准 Web、精简 2D 和微信使用相同 SHA-256 的 Lin WASM。

启动测试使用本机 Chrome 无界面浏览器。每次创建新用户目录，从本机未压缩的 HTTP 响应开始导航，记录 Godot 第一次 `frame_post_draw` 回调。计时不含启动浏览器进程的时间。5 轮交替测试，每轮发送空格、X 和 P 并检查游戏响应。每次测试的原始时间与 WebGL 调用计数保存在各目录的 `startup.json`。数值受本机 GPU、系统负载、浏览器缓存与驱动影响，未模拟手机网络。精简模板关闭 3D 与着色器磁盘缓存，按需编译着色器。其他游戏接入更多材质时需要额外检查首次使用延迟。

运行 `python game.py preview tower -p web-2d`，在支持 WebGL 2 的浏览器打开命令打印的本地 HTTP 地址。已有导出结果时可加 `--skip-build`，固定端口时加 `--port 8060`。按 Ctrl+C 停止服务。双击 HTML 会使浏览器无法正常读取 WASM 或 PCK。使用带 `?smoke=1` 的页面仅供测试程序检查。

## 4. 微信小游戏与 Apple

微信本地验证通过 `python game.py preview tower -p wechat` 生成独立目录 `artifacts/devtools/wechat/tower/`。微信构建使用 [Godot Mini Game 插件](https://github.com/AnranS/godot_for_minigame/tree/7167d4261b5281f75bb4c8006cb7801911e984d0) 和与本机 4.8 提交相符的自建引擎。适配只发生在构建副本。当前 Tower 主包文件 722,271 B，引擎分包 5,490,944 B，计数方式为本地目录文件字节数。最终包大小以微信开发者工具结果为准。参见[导出和导入流程](wechat.md)。

- Node 以两种实例化返回值执行 Lin 规则。Tower 覆盖 18 个步骤。另一个 Node 测试从真实 `game.js` 装载 10 个本地模块，使用模拟的微信 API，验证在申请引擎分包前完成 Lin 初始化。
- Node 运行导出文件中的 Emscripten 画布查询和创建 WebGL 上下文的函数。只读宿主 `document` 缺少 `querySelector` 时，旧包能复现启动异常，新包通过。普通画布与代理画布均验证了单次触摸的派发。
- Chrome 校验微信导出目录摘要，再用导出 JS、解压后的引擎、`engine/godot.zip` 和 `lin.wasm` 实际运行。浏览器测试由独立 HTML 启动，绕过微信宿主。修复后单独测量 5 次，首帧中位数 2379 ms，仅作本机对照。
- 微信开发者工具 2.02.2612010 Stable、基础库 3.18.2。Tower 使用测试号导入，观察到 `LIN_GAME_READY`、`TOWER_READY Web wasm32 lbc=false` 和 `LIN_GAME_DRAWN`。模拟器内演示完成 8 波并显示胜利。重新开局、手动开波、倍速、内置规则 0 → 1 → 2 → 0 均有响应。切换版本 2 后回到 0 时，战斗仍在同一帧，金币和击败数未变。
- 验证范围是微信**小游戏**。尚未验证手机真机、前后台恢复、音频、离线存档、网络行为和微信普通小程序。4.8 模板是本地适配版本，见[插件指引](https://anrans.github.io/godot_for_minigame/guide/)。

Apple 探测生成 `ios_aarch64/packages/fixed/libgame.a` 和 `macos_aarch64/packages/fixed/libgame.dylib`，同时准备各自的 `project/` 和 `link_report.json`。仅核验了 Mach-O ARM64、入口 `lin_godot_init`、归档索引、运行时引用和链接探针。Apple 系统符号留待 SDK 解析，未生成可运行的 IPA 或 Mac App。后续用 macOS、Xcode、对应平台模板完成链接、导出、签名及设备验证，参见 [Godot iOS 导出说明](https://docs.godotengine.org/en/4.8/tutorials/export/exporting_for_ios.html)。

## 5. 包检查与交付

```powershell
python tests/packages.py tower --require-feed
python examples/tower/tools/verify_upstream.py
python tools/bundle.py
python tools/bundle.py tower
python tools/bundle.py tower -p web_2d_wasm32
```

源码包的独立目录检查会先补入 Godot 引擎与已校验 SDK，再在临时目录运行 `new forest_run`、启动、同局更新、下载与服务检查。Tower 构建使用本机缓存的上游 Git 仓库。不同构建路径可能产出不同摘要，已投放的固定包及其构建信息需要单独留存。见[接入指南](porting.md)。

所有目标导出、Apple 探测和更新包生成完成后执行第一条。若还未为每个目标执行 `patch`，可省略 `--require-feed`，此时只验证存在的更新指令。脚本核验固定包的实际二进制、Lin 版本、目标、签名、资源和 LBC 摘要，检查三个 Web 后端的 Lin WASM 一致，报告保存在 `artifacts/games/<id>/package_report.json`。Windows、Linux、Android 上的动态补丁面向开发环境。正式发布需要按[计划](plans/godot_lin_hot_update.md)完成签名和渠道验证。

`tools/bundle.py` 将自有源码或一个目标的可玩包写入 `artifacts/dist/` 并附带 SHA-256。Windows 需将整个压缩包解压到同一目录后运行 `tower.exe`。Linux 使用 `tower.x86_64`，如果解压工具没有保留可执行位，可在目录内运行 `chmod +x tower.x86_64`。Android 安装 `packages/fixed/` 中不带 `_smoke` 的 APK。来源和本地验证范围见[第三方声明](third_party.md)。

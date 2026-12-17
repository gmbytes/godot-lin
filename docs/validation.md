# 构建和验证

本版以 Windows x64、Godot 4.8 Standard（`6b1d9928d`）和 Lin 0.11.1 为基准。先按[快速运行](../README.md)执行 `just setup`。在 [justfile](../justfile) 中查看命令，或运行 `just --list`。

## 工作区和 Windows

```powershell
just lin version
just binding
just binding-nogc
just check --api --starter
just check --starter -p web
just check --starter -p wechat
just binding-scenes
just unit
just test tower --repeat 2
just test tower --packaged
just live tower
just updates tower
just services tower
just verify-tower
```

- `just binding` 运行生成器单测，检查无 GC 包并编译 Windows 与 WASM 独立验证工程。`just unit` 还会运行 WASM 测试，并从独立副本移除 `hosted.lin`，强制引用全部生成的场景入口和数学构造器进行 `--bare` 链接。
- `just check` 校验目录、命名、资源引用、文档链接和同步目录的生成标记。`--api` 对照 Godot 4.8 核对 69 个 ABI 字段偏移、32 个 C 接口、296 个 MethodBind 哈希、2 个内置数组方法、39 个类、86 组属性和 26 个信号。`--starter` 在独立临时路径建项并运行 18 项检查，覆盖点击、读回、计分与重开。默认 Windows，也支持 `-p web` 和 `-p wechat`。
- `just binding-scenes` 要求已执行 `just setup`，并需要 Node.js 24、Chrome 与微信导出插件。覆盖 Windows Godot、WebGL 2 和微信入口浏览器模拟，检查 UI、节点与资源释放、信号、物理、动画、3D、输入、音频及一万次移动。还会以 11 份故意破坏的引擎接口描述和托管分配反例验证检查能拦截错误。浏览器日志保存在 `bin/reports/bindings/`。
- Tower 本地实现的 Windows 测试共 86 项，包含敌人实例化、移动、离场和重开清理。演示在第 7726 帧完成八波，生命 11、金币 247、击败 119、漏怪 1。每波守恒条件由示例自行断言。
- `just live tower` 检查不兼容接口、累计代码更新、资源更新、损坏拒绝和回滚。`just updates tower` 检查下载验签、重启恢复和缓存复用。`just services tower` 在本机回环地址测试 HTTP 和 WebSocket。
- 本机验证日志位于 `bin/games/<id>/<目标>/`。使用 `just paths tower -p windows` 定位。测试的用户数据写入独立目录。

## 示例字体

仓库已经带有游戏字体。只有改动中文字符集时才需要 `just font`，该命令使用 Node.js 和 HarfBuzz 的 `hb-subset`，可通过 `LIN_GAME_HB_SUBSET` 指定可执行文件。原始字体下载到 `bin/deps/downloads/`，校验摘要后生成 `examples/tower/godot/fonts/meadow.ttf`。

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

`web-2d` 使用预制的 Godot 4.8 单线程、无 SIMD、支持 JavaScriptBridge 的精简模板。将 `godot.zip` 放入 `bin/deps/templates/compact_2d/` 或用 `LIN_GAME_WEB_TEMPLATE` 指定存放目录。运行 `just web-engine` 校验和压缩本机模板。微信没有定制模板时使用官方单线程模板做开发验证。项目构建不编译 Godot 引擎源码。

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

## 发布和审计

```powershell
just export tower
just patch tower --version 2
just packages tower -p windows --require-feed
just bundle
just bundle tower
just bundle tower -p wechat
```

`just packages tower` 核对全部九种目标，使用 `-p` 可只查已导出的一个平台。`just export tower -p <平台>` 生成 `bin/dist/tower_<目标>/`。测试和 Apple 链接探测只写入构建目录。`just bundle` 生成源码包。带游戏名时从已构建的固定包同步成品目录，桌面、Web 和微信另生成同名 ZIP 和 SHA-256。Windows 整包运行 `tower.exe`，保留同目录的 PCK 与 DLL。Linux ZIP 保留可执行位。Android 目录只含可安装 APK，`_smoke.apk` 留在测试目录。空包体积测试见[测量说明](../tests/empty_sizes/readme.md)。

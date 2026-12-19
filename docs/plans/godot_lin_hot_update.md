# Godot 4.8 × Lin 跨平台接入与热更新计划

2026-12-19 · Godot 4.8 Standard 单精度 · Lin 0.16.1 · 无 .NET

[工程目录规划](../layout.md)给出游戏、共用框架、平台、工具和产物的对应关系。[命名规范](../naming.md)说明磁盘名称和设计名称的转换。[新项目框架优化计划](new_game_framework.md)说明如何从 `just new` 开始验收架构、玩法独立性、基础服务与开发体验。

## 跨平台游戏开发的五项硬性约束

以下五项适用于所有目标平台、业务模块和后续新增功能。实现方案、代码评审和发布验收都必须遵守。平台能力有差异时，由后端适配并声明支持范围，不能为某个平台复制一套业务或管理系统。

| 编号 | 约束 | 实现边界 | 验收条件 |
|---|---|---|---|
| C1 | **一套 Lin 业务源码。** | 战斗、技能、AI、任务和 UI 行为共用同一份 Lin 源码。业务层只依赖公共接口，不引用平台 SDK，不按操作系统分叉玩法。 | 各端从同一源码版本构建。给定相同的规则版本、配置、随机种子和输入序列，伤害、奖励及最终对局状态一致。 |
| C2 | **一套 Godot API 绑定。** | Lin 生成器读取 Godot 导出的接口描述，生成同一套公共类型和方法。原生端用 Lin FFI 直接调用 GDExtension C API，Web 和微信使用 WASM 宿主。 | 同一段 Lin 场景代码在各游戏后端完成节点查找、移动、文本更新、信号收发和释放。验证实际场景变化、执行时序和错误返回。缺失能力必须在构建检查或运行时明确报告。 |
| C3 | **一套资源管理系统。** | 全端共用资源 ID、清单格式、依赖解析、加载、缓存、释放和版本切换规则。格式转换、包路径、下载和存储由后端适配。 | 同一资源 ID 在各端加载对应资源。验证缓存命中、切场景释放、资源升级、损坏回退和离线重启。业务不拼接平台路径。 |
| C4 | **一套版本与热更新管理系统。** | 共用版本清单、兼容性检查、验签、更新决策、激活记录和故障恢复流程。后端按能力执行 LBC、资源与配置更新或平台发版。 | 同一发布计划在不同渠道选择正确的更新方式。错基线、坏签名和越权代码包均被拒绝。中断后可恢复，支持 LBC 的端额外验证同局替换与回滚。 |
| C5 | **多个平台运行后端。** | 原生、浏览器、微信等后端通过公共接口接入，封装宿主启动、输入、生命周期、文件、网络和平台 SDK。新增平台沿用 C1 至 C4。 | 新增后端无需复制业务、绑定或管理系统。每端独立构建并在目标环境完成同一个可玩场景，记录支持范围和测试结果。 |

**依赖方向**　Lin 业务调用 Godot.Lin、资源管理和版本管理的公共接口。公共接口由各平台后端实现。平台 SDK、原生指针、JS 对象及物理文件路径不得暴露给业务层。

**验收范围**　目标包括 PC、Android、iOS、浏览器和微信小游戏。每个平台分开记录编译、链接、导出、运行、输入和热更新证据。只通过交叉编译或宿主模拟的目标不能标作真机通过。以下为可运行原型及下一阶段计划。

## 1. 固定包、热更新包与资源包

```text
固定包  Native AOT / WASM
├── Godot Engine 4.8
├── Lin Runtime
├── Godot.Lin            由本机 Godot 导出的 API 和 C ABI 生成
├── Lin Core / Std       按目标与编译器实际依赖链接
├── Game.Bootstrap       入口、运行时、服务、校验与回退
├── Game.State           稳定状态布局、存档和恢复
└── Game.Rules.Base      可离线运行的初始规则

热更新包  Lin Bytecode
├── Game.Logic
├── Game.Battle
├── Game.UI
├── Game.Skill
├── Game.AI
└── Game.HotFix
    └── game.lbc         对同一固定包的累计增量

资源更新包
├── Config
├── Textures
├── Audio
└── Localization
```

以上为逻辑分层。磁盘目录和文件见[命名规范](../naming.md)。运行时与基础库编入目标二进制。六个业务模块按版本编译为同一份补丁，文件存放于 `packages/hot/vNNNN/game.lbc`，覆盖该版涉及的全部函数。示例在安装包里附带了几组可离线切换的规则和资源，独立发布使用 `feed/`。

- 初始规则必须可独立启动。固定包拥有存档结构、节点生命周期和业务状态。规则函数只接收稳定的数值参数。新增字段、改签名或改绑定时重建固定包。
- 每个模块的版本文件是该模块的完整替代源码。构建版本 N 时，对每个模块选择不超过 N 的最近版本，再与第 0 版对比。用户可直接从 0 跳到 2。
- Tower 第 1 版改变战斗结算和触控半径。第 2 版替换战斗和变速规则并保留第 1 版触控半径。已经发出的攻击继续使用发出时的数值。回到版本 0 后重新使用内置逻辑。
- Web、微信和当前 Apple 方案将同一组源码预编译进固定包。可以切换已编译版本、更新允许的资源。新增代码必须发布新固定包。通用入口拒绝加载外部 LBC。

## 2. Godot API 绑定计划

**生成的 Lin 代码独立满足无 GC 约束。** [godot-lin-binding](https://github.com/gmbytes/godot-lin-binding) 是独立的 Lin 包。主仓库通过 Git 子模块锁定提交，游戏继续 `import godot`。原生端直接使用 GDExtension C API，Web 和微信共用 WASM 导入。开发和导出都不需要修改或重编译 Godot。

### 调用方式和职责

```lin
let label = root.GetLabel("../Coins")
let ship = root.GetNode2D("../Ship")
let button = root.GetButton("../Action")
_ = label.SetText("180")
_ = ship.SetPosition(215, 290)
_ = ship.SetVisible(true)
_ = button.SetDisabled(false)
```

| 所属仓库 | 职责 |
|---|---|
| [godot-lin-binding](../../plugins/godot-lin-binding/README.md) | [Lin 生成器](../../plugins/godot-lin-binding/tools/bindgen/)、[公共节点方法](../../plugins/godot-lin-binding/src/scene.lin)、原生函数指针、WASM 导入以及独立验证工程。可以单独作为 Lin 依赖。 |
| godot-lin | 初始化、游戏状态、回调、热更新、[服务队列](../../framework/fixed/lin_services/services.lin)和 Web 消息处理。游戏用 `import services` 访问服务。 |
| [godot-lin-for-mini-game](https://github.com/gmbytes/godot-lin-for-mini-game) | 微信环境适配、模板和小游戏导出。复用 Web 的游戏源码和绑定。 |

所有场景操作在主线程执行。以 `SetPosition` 为例，两端的执行时序不同。

- **原生**　Godot 经[扩展入口](../../framework/templates/game_host/native.lin)提供函数地址查询器。[绑定](../../plugins/godot-lin-binding/src/native.lin)在启动时解析并缓存 C 接口，通过 `classdb_get_method_bind` 按声明类、方法名和签名哈希获取 MethodBind。[节点适配](../../plugins/godot-lin-binding/src/nodes.lin)通过引擎释放回调维护节点记录，调用时核对完整实例 ID 和类标签并在栈上构造 `Vector2`，最后调用 `object_method_bind_ptrcall`。`true` 表示对象检查通过且已调用方法。
- **Web 和微信**　[类型化协议](../../framework/bindings/typed_web.lin)传递固定签名的参数与返回类型，[动态调用](../../framework/bindings/variant_web.lin)使用 `gd_callv`。[双 WASM 适配](../../framework/platforms/web/lin_host.js)把值传给 [LinHost](../../framework/platforms/web/lin_host/)。Godot 持有原生 Variant，Lin 侧用整数句柄访问，不能跨实例传裸指针。

### 从 Godot 生成绑定

[工作区工具](../../tools/workspace/src/check.lin)调用同一个 Godot 4.8 Standard 编辑器导出两份 JSON，存放在 Git 忽略的 `bin/godot-api/`。生成代码随子模块提交。主工程将实际使用的绑定源码计入固定包摘要，更新后重新生成固定包和补丁基线。

| 输入 | 生成和检查 |
|---|---|
| `--dump-gdextension-interface-json` | `gdextension_interface.json` 描述 C 类型、句柄、回调与函数签名。生成 `abi.lin` 和 `interface.lin`，核对 8 个结构体、72 个字段偏移、35 个 C 接口。原生 64 位布局在启动时用 `SizeOf` 和 `OffsetOf` 复核。 |
| `--dump-extension-api` | `extension_api.json` 提供精度、类型大小、继承、方法参数和哈希。校验 1,102 个基础 MethodBind 哈希与 6 个内置容器方法。生成 `values.lin`、`codes.lin`、`tables.lin`、`routes.lin`、`scene.lin` 及宿主数据 `schema.json`。选择 93 个类、400 组属性和 50 个信号。 |

按需生成的 `*Api` 与场景绑定使用同一个[生成器](../../plugins/godot-lin-binding/tools/bindgen/)。工作区传入 `api_classes` 和目标平台，输出进入临时构建目录。相同方法的基础绑定与按需接口共用已解析的 MethodBind。原生以临时名称查找其他方法，首次解析后只保留方法地址和类标签。动态和变参调用保留 Variant。

### 无 GC 的边界

整个绑定包声明 `bare = true`，每个绑定源文件使用 `@file:NoGC`。基础绑定的七份生成源码没有托管字符串参数、`fixed` 或 `HAS_GC` 分支。`just unit` 会排除手写的 `hosted.lin` 后单独链接全部生成的场景方法和数学构造器。初始化、节点查找、属性读写、参数转换和错误路径都受约束。新增方法如果需要创建托管对象，应改为借用调用方缓冲区或把分配移到宿主。

- **字符串**　带运行时的游戏可以使用原有的字符串接口。通过 `fixed` 在本次调用期间借用已有 UTF-8 数据。独立 `--bare` 构建使用 `GetLabelUtf8` 等指针和字节长度接口，避免引用 Lin 字符串运行时。字符串格式化由调用方负责。
- **数组**　`BorrowBytes` 检查长度后返回限于当前 Variant 生命周期的视图。跨调用保留的数据由宿主复制。`ReturnWords` 从调用方缓冲区写入 Godot 管理的数组。禁止将借用指针保存到下一帧。
- **生命周期**　原生端保存节点实例 ID，Web 使用会话编号。资源每次成功加载获得一个需 `Release()` 的令牌。`PackedScene` 实例化所得节点可以独立释放。信号以命令号路由到 `LinHost`，重开和销毁宿主时清理连接。原生入口负责每个 `LinHost` 的 `ffi.GcHandle`、服务上下文和释放回调。绑定只传递不透明句柄。Web 命令和回传结果不持有 Lin 的裸指针。
- **测量范围**　离线生成器、游戏运行时、外部回调、Godot 对象和 JS 命令队列可能分配内存。这些开销分别测量。整个游戏仍保留热更新和托管状态。

### P6 的实施顺序

| 阶段 | 交付和验收 | 状态 |
|---|---|---|
| P6.0 生成器 | 迁移到独立 Lin 子模块。两次生成一致，错误签名、版本、布局和过期哈希可检出。 | 已完成 |
| P6.1 全绑定无 GC | 独立构建 Windows、Linux、Android 两种架构、macOS、iOS 和 WASM。检查实际节点移动、中文、数组边界、释放和错误类型。 | 各架构编译通过，运行范围见下文 |
| P6.2 类型、继承与生成 | 16 个数学类型，自动检查继承与默认参数，区分 `Node2D` 和 `Control` 同名方法。 | 已验证 |
| P6.3 跨端读写 | 可选返回值、UTF-8 缓冲区、写后读、协议不匹配、失效对象、过期与缺失回复。 | 已验证 |
| P6.4 信号与释放 | 按钮点击、布尔与节点参数、多连接独立断开、场景重开清理和资源显式释放。 | 已验证 |
| P6.5 场景覆盖与持续回归 | 起步模板、Tower 和独立 3D 场景覆盖常用 2D、UI、资源、输入、物理、动画与 3D 方法。以生成物比对、错误接口反例、裸编译和真实引擎调用做回归。 | 已接入，按实际需求继续扩展 |

### 绑定验收

- `just generate` 更新子模块内的生成源码，`just check --api --starter` 检查生成物和独立新游戏。`just unit` 包含生成器、无 GC 包和 WASM 运行测试。
- `just binding-all` 交叉编译各架构的独立绑定验证工程。WASM 和 macOS 动态库用官方编译器。Windows、Linux、Android 共用原生修正版，iOS 使用 ARM64 静态库修正版。两个修正版均由 Lin 0.16.1 的固定提交构建。
- `just binding-scenes` 在 Windows Godot、Chrome WebGL 2 和微信入口浏览器模拟中运行绑定场景，检查一万次移动、信号、对象回收、道路换点、资源、物理、动画与 3D，另有 18 个不兼容接口反例和无 GC 编译反例。独立场景另有 QEMU Linux x86_64 历史记录。
- `just check --starter` 检查起步模板的点击与重开，`just test tower` 检查敌人生成、移动、离场与战斗结果。可加 `-p web` 或 `-p wechat`。Android 和 Apple 的交叉构建以及浏览器模拟均不代表设备验证，真机结果按[验证手册](../validation.md)和[微信指南](../wechat.md)记录。
- 上层回归使用 `just test tower --repeat 2`、`just live tower`、`just services tower`、`just test tower -p web` 和 `just test tower -p wechat`。

## 3. 平台和编译约束

| 运行目标 | 固定包与后端 | 当前验证范围 |
|---|---|---|
| Windows x86_64 | 4.8 Standard + Lin DLL | 编辑器、导出包、真实字节码、服务、进程内发布和本地 HTTP 更新 |
| Linux x86_64 | 4.8 Linux + Lin SO | Lin 0.16.1 测试包在 WSL 通过 Tower 148 项检查 |
| Android x86_64 / ARM64 | 含 Lin SO 的独立 APK | Lin 0.16.1 双 ABI 均通过雷电 148 项、触控回放及 ELF 和 APK 内 16 KiB 对齐检查。[ARM64 真机](../validation.md#lin-0161-框架与端侧复测)通过触控开波、双音、转屏、后台恢复和冷启动读档 |
| 标准 Web | Godot Web 单线程模板 + Lin WASM | 本机 Chrome WebGL 2，预置规则 |
| 2D Web | 预制的 4.8 单线程精简模板 | Chrome WebGL 2 验证预置规则、签名资源更新和离线恢复 |
| 微信小游戏 | 独立 Lin 导出插件、WXWebAssembly 启动模块 | Lin 0.16.1 在 Chrome 模拟微信接口下通过 146 项检查、签名资源更新和离线恢复。[普通预览真机](../wechat.md#lin-0161-验证记录)通过转屏、长按、拖动、开波双音、后台返回和重启读档 |
| iOS / macOS ARM64 | 含 Lin Runtime 的静态库 / 动态库，编译内置规则 | 交叉链接通过，Xcode 工程、签名打包和设备运行待验证 |

所有目标固定使用 [Lin 0.16.1](https://github.com/linlang-dev/lin/releases/tag/0.16.1)。WASM 和 macOS 动态库使用官方编译器。Windows 游戏与 Linux x64 共用浮点参数修复。Linux 与 Android 沿用上游的初始化、退出数组，补充 ELF 链接、线程清理和 x64 浮点传参适配。Apple 静态库保留宿主入口和运行时符号修复。细节见[工具链说明](../validation.md#lin-工具链)。更换编译器后重新生成基线、签名和补丁。

微信导出使用 [godot-lin-for-mini-game](https://github.com/gmbytes/godot-lin-for-mini-game)，模板和本机验证范围见[微信指南](../wechat.md)。iOS 最终导出需要 [macOS 和 Xcode](https://docs.godotengine.org/en/4.8/tutorials/export/exporting_for_ios.html)。

## 4. 通用管理服务

`framework/fixed/lin_services/services.lin` 持有每个游戏实例的服务，统一初始化、更新和释放。参考本机 `data/GameFramework/GameFramework` 的职责划分和事件驱动设计，独立实现 Godot 版，未引入 C# 运行库。UI、事件、调试、网络、下载等服务的入口见[移植指南](../porting.md)。

框架与游戏隔离。新增项目复制 `framework/templates/starter`，自行提供规则、资源、根场景和测试。Tower 的路径和战斗目前在 `examples/tower/fixed/game_bootstrap/` 内。[新版目录规划](framework_directories.md#游戏逻辑放在哪里)拟将玩法独立到项目的 `fixed/gameplay/`。它仍编入原固定包，不新增补丁类型。微信导出器使用独立的 `godot-lin-for-mini-game` 子模块。

## 5. 发布、激活与回退

1. 建立固定基线。原生目标同时生成 `game.linmeta`，以源码摘要、目标、Lin 版本和二进制摘要标识构建。固定层、入口、初始规则或状态布局改变时拒绝沿用旧基线。
2. 生成累计补丁，或在预编译后端保持固定程序不变并替换资源。清单描述目标、游戏、渠道、ABI、预置版本、每个资源及补丁的字节数和 SHA-256。私钥只留在开发机。
3. 按清单摘要创建不可变目录 `feed/updates/<sha256>/`。按渠道签署清单和版本指令，最后原子替换 `feed/current.json`。显式回滚也签发新指令。禁止直接覆盖已发布的同名目录。
4. 客户端验证签名、目标和版本顺序，按白名单获取文件并校验。下载中途失败保留旧版本和可复用的已验证文件。预编译后端拒绝声明动态代码的清单。资源与代码都符合要求才切换。
5. 激活后记录已验证的指令。启动先加载内置基线，游戏可以显式恢复上次的下载版本。试运行 120 个逻辑帧后写入确认。激活时异常退出会隔离未确认的指令，直到收到更新的签发决策。演示使用本机测试密钥、`local` 渠道和回环服务器。检测重放依赖本地保存的最近签发序号。
6. [签发与恢复手册](../updates.md)说明本地及外部签名、灰度分组、离线组装和回滚。商业发布前应接入自己的密钥管理、监控、实际 HTTPS 分发和渠道验收流程。Android 商店包、iOS 与微信的更新方式逐渠道确认。当前可执行的 LBC 演示面向开发和本地侧载。参考 [Apple 审核指南 2.5.2](https://developer.apple.com/app-store/review/guidelines/#software-requirements) 和 [Google Play 设备与网络滥用政策](https://support.google.com/googleplay/android-developer/answer/9888379)。

## 6. 验收与后续计划

| 阶段 | 交付和验收 | 状态 |
|---|---|---|
| P0 | 确认 4.8 Standard 与 0.12.0，生成并核对 ABI，建立独立游戏目录和命名检查 | 已完成 |
| P1 | Windows 创建、释放 Lin 节点，多实例隔离，运行中替换并回退规则，校验坏包与 ABI 不兼容 | 已验证 |
| P2 | 在 `examples/tower/` 实现战斗与地图，按本地检查点比对各端 8 波输出。用独立新建工程验证可替换性，覆盖六个规则模块、四组资源和通用服务 | 已验证 |
| P3 | Windows / Linux 导出、雷电两种 ABI 验证、Chrome 标准与 2D Web 实测 | 见[验证记录](../validation.md) |
| P4 | 微信生成匹配模板和小游戏工程。Apple 生成固定包输入 | 微信导出和打包已验证，Apple 交叉链接已验证 |
| P5 | 微信开发者工具、微信普通预览和 Android 独立 APK 真机回归。Apple 通过 Xcode 签名、安装和运行 | 微信及 Android 真机已通过。Apple 尚缺设备验收，见[实测记录](../validation.md) |
| P6 | 无 GC 绑定与扩展 API、资源依赖、对象池、编辑器、异常恢复和迁移 | 所选接口和场景、服务、LSP、逐帧调试与本地发布回归通过。真实 CDN 和生产签名待部署验证 |

现有测试覆盖一个游戏会话、规则函数切换和受限格式资源更新。没有把任意场景、任意脚本、动态链接库或整套 Godot API 纳入热更新。跨版本持久化由各游戏定义字段与迁移策略。

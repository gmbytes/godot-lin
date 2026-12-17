# Godot 4.8 × Lin 跨平台接入与热更新计划

2026-12-17 · 实施版 2.1 · Godot 4.8 Standard 单精度 · Lin 0.11.0 · 无 .NET

[工程目录规划](../layout.md)给出游戏、共用框架、平台、工具和产物的对应关系。[命名规范](../naming.md)说明磁盘名称和设计名称的转换。

## 跨平台游戏开发的五项硬性约束

以下五项适用于所有目标平台、业务模块和后续新增功能。实现方案、代码评审和发布验收都必须遵守。平台能力有差异时，由后端适配并声明支持范围，不能为某个平台复制一套业务或管理系统。

| 编号 | 约束 | 实现边界 | 验收条件 |
|---|---|---|---|
| C1 | **一套 Lin 业务源码。** | 战斗、技能、AI、任务和 UI 行为共用同一份 Lin 源码。业务层只依赖公共接口，不引用平台 SDK，不按操作系统分叉玩法。 | 各端从同一源码版本构建。给定相同的规则版本、配置、随机种子和输入序列，伤害、奖励及最终对局状态一致。 |
| C2 | **一套 Godot API 绑定。** | 以同一份 Godot.Lin 接口定义生成公共类型和方法。原生 C FFI 与 Web 桥接分别实现底层调用，业务调用方式保持一致。 | 同一段 Lin 场景代码在各游戏后端完成节点查找、移动、文本更新、信号收发和释放。缺失能力必须在构建检查或运行时明确报告。 |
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

## 2. Lin 直接调用 Godot

`framework/fixed/godot_lin/generator/generate.py` 读取本机编辑器导出的 `extension_api.json` 和 `gdextension_interface.h`。现有生成器检查 6 个 C 结构体、58 个字段偏移、6 个方法签名和哈希，并生成类型化节点访问方法。覆盖的是示例已使用并具备后端实现的子集。扩展 API 时要同步补充参数转换、生命周期与两个后端的验证。

```lin
let label = root.GetLabel("../Coins")
let ship = root.GetNode2D("../Ship")
let button = root.GetButton("../Action")
_ = label.SetText("180")
_ = ship.SetPosition(215, 290)
_ = ship.SetVisible(true)
_ = button.SetDisabled(false)
```

原生端用 Lin FFI 注册 GDExtension 类 `LinHost`，通过 Godot C 接口查找和校验节点，强类型调用使用 MethodBind 和 ptrcall。节点只保留实例 ID。参考本机 `data/lin-godot` 的实例管理思路，用 Lin 0.11.0 的 `ffi.GcHandle` 为每个宿主保活独立状态和服务队列，释放节点时归还句柄。主线程内完成 Godot 调用。

WASM 端将同样的接口编译为导入调用，宿主按批次把命令交给 Godot。当前 Web 会话承载一个 Lin 主实例。涉及信号的交互由 Godot 控件或事件系统转为命令，异步结果通过服务队列返回 Lin。未实现任意 Godot 信号的全自动绑定。

## 3. 平台和编译约束

| 运行目标 | 固定包与后端 | 已验证边界 |
|---|---|---|
| Windows x86_64 | 4.8 Standard + Lin DLL | 编辑器、导出包、真实字节码、服务、进程内发布和本地 HTTP 更新 |
| Linux x86_64 | 4.8 Linux + Lin SO | WSL Ubuntu 无界面执行真实导出包与 LBC |
| Android x86_64 / ARM64 | 含 Lin SO 的独立 APK | 雷电 14 下的 Android 14，安装、完整模拟、触控和 LBC。ARM64 由模拟器转译 |
| 标准 Web | Godot Web 单线程模板 + Lin WASM | 本机 Chrome WebGL 2，预置规则 |
| 2D Web | 同一 4.8 源码，关闭 3D、线程、SIMD 与动态链接，按需编译着色器 | 本机 Chrome WebGL 2，预置规则 |
| 微信小游戏 | 定制 2D 模板、小游戏导出插件、WXWebAssembly 启动模块 | Tower 已通过 Node、Chrome 检查。Tower 在微信开发者工具完成首帧、交互、8 波战斗和包内规则切换。待真机验收 |
| iOS / macOS ARM64 | 含 Lin Runtime 的静态库 / 动态库，编译内置规则 | 交叉编译与 Mach-O 入口、归档链接检查。系统库待 Apple SDK 解析，未签名、未在 Apple 平台运行 |

所有目标固定使用 [Lin 0.11.0](https://github.com/mogud/lin/releases/tag/0.11.0)。Windows 与 WASM 使用发布版编译器。ELF 与 Apple 目标在独立缓存中按同一提交构建带小范围修补的编译器，见 `framework/platforms/native/lin_0_11_0_elf.patch` 和 `framework/platforms/apple/lin_0_11_0_apple.patch`。修补分别处理共享库初始化与链接、Apple 宿主入口和静态库运行时。官方编译器文件和参考项目保留原样。更换编译器后重新生成基线、签名和补丁。

微信插件的[接入指引](https://anrans.github.io/godot_for_minigame/guide/)列出精确模板要求和平台差异。本项目按本地 4.8 源码提交自行构建，模板未经插件作者认证。iOS 最终导出需要 [macOS 和 Xcode](https://docs.godotengine.org/en/4.8/tutorials/export/exporting_for_ios.html)。

## 4. 通用管理服务

`framework/fixed/game_bootstrap/runtime.gd` 持有每个游戏实例的服务，统一初始化、更新和释放。参考本机 `data/GameFramework/GameFramework` 的职责划分和事件驱动设计，独立实现 Godot 版，未引入 C# 运行库。UI、事件、调试、网络、下载等服务的入口见[移植指南](../porting.md)。

框架与游戏隔离。新增项目复制 `framework/templates/starter`，自行提供规则、资源、根场景和测试。只有 Tower 的 `upstream.json` 引用 [Tower 固定提交](https://github.com/mogud/tower/tree/356c547aa85b5740ad656749af01275a463214ba)。上游战斗与路径直接参与编译，画面、平台适配和启动逻辑由当前工程提供。其余游戏无需拉取 Tower。

## 5. 发布、激活与回退

1. 建立固定基线。原生目标同时生成 `game.linmeta`，以源码摘要、目标、Lin 版本和二进制摘要标识构建。固定层、入口、初始规则或状态布局改变时拒绝沿用旧基线。
2. 生成累计补丁，或在预编译后端保持固定程序不变并替换资源。清单描述目标、游戏、渠道、ABI、预置版本、每个资源及补丁的字节数和 SHA-256。私钥只留在开发机。
3. 按清单摘要创建不可变目录 `feed/updates/<sha256>/`。用开发密钥签署清单和版本指令，最后原子替换 `feed/current.json`。显式回滚也签发新指令。禁止直接覆盖已发布的同名目录。
4. 客户端验证签名、目标和版本顺序，按白名单获取文件并校验。下载中途失败保留旧版本和可复用的已验证文件。预编译后端拒绝声明动态代码的清单。资源与代码都符合要求才切换。
5. 激活后记录已验证的指令。启动先加载内置基线，游戏可以显式恢复上次的下载版本。上次激活过程留下未完成标记时跳过恢复。演示使用本机测试密钥、`local` 渠道和回环服务器。检测重放依赖本地保存的最近签发序号。
6. 商业发布前需具备独立签名环境、密钥轮换、分批发布、故障监测、过期缓存清理、兼容性迁移和渠道审核。Android 商店包、iOS 与微信的更新方式逐渠道确认。当前可执行的 LBC 演示面向开发和本地侧载。参考 [Apple 审核指南 2.5.2](https://developer.apple.com/app-store/review/guidelines/#software-requirements) 和 [Google Play 设备与网络滥用政策](https://support.google.com/googleplay/android-developer/answer/9888379)。

## 6. 验收与后续计划

| 阶段 | 交付和验收 | 状态 |
|---|---|---|
| P0 | 确认 4.8 Standard 与 0.11.0，生成并核对 ABI，建立独立游戏目录和命名检查 | 已完成 |
| P1 | Windows 创建、释放 Lin 节点，多实例隔离，运行中替换并回退规则，校验坏包与 ABI 不兼容 | 已验证 |
| P2 | 接入 Tower，按上游 8 波输出对照。用独立新建工程验证可替换性，覆盖六个规则模块、四组资源和通用服务 | 已验证 |
| P3 | Windows / Linux 导出、雷电两种 ABI 验证、Chrome 标准与 2D Web 实测 | 见[验证记录](../validation.md) |
| P4 | 微信生成匹配模板和小游戏工程。Apple 生成固定包输入 | 已完成本地验证，微信导出和打包自动检查 WebGL 画布 |
| P5 | 微信开发者工具和真机触控、后台恢复、音频、离线存档、包大小和首帧。Apple 通过 Xcode 链接、签名并验证真机。Android 补实体 ARM64 设备 | [微信模拟器已验证启动与交互](../wechat.md)，其他项目待验收 |
| P6 | 扩展 Godot API 覆盖面、资源依赖、管理器 API 和跨会话迁移。上线前验证真实 HTTPS 分发、异常断电与生产签名 | 后续工作 |

现有测试覆盖一个游戏会话、规则函数切换和受限格式资源更新。没有把任意场景、任意脚本、动态链接库或整套 Godot API 纳入热更新。跨版本持久化由各游戏定义字段与迁移策略。

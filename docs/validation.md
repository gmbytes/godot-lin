# 构建和验证

本版以 Windows x64、Godot 4.8 Standard（`6b1d9928d`）和 Lin 0.21.3 为基准。先按[快速运行](../README.md)执行 `just setup`。在 [justfile](../justfile) 中查看命令，或运行 `just --list`。

## Godot API 调用性能

参阅 [Lin、GDScript 与 C# 性能分析](godot_api_performance.md)，了解 46 项实测结果、动态调用与强类型绑定的耗时差异，以及后续优化的验证方法。

在 Windows x64 的框架源码工作区运行，需 Node.js 24 执行结果回归。46 项 API 对比和分项诊断无需游戏、密钥或导出模板。`--tower` 在隔离副本中加载 Tower，沿用项目的本机测试签名与临时存档。

| 命令 | 执行范围 |
|---|---|
| `just bench-api` | Godot 4.8 Standard 空场景，比较类型标注的 GDScript 和 Lin |
| `just bench-api --dotnet` | 官方 Godot 4.8 .NET 同进程比较 GDScript、Lin、C#，另在 Standard 用同一 Lin DLL 做双组复测 |
| `just bench-api --dotnet --quick` | 两种宿主各预热一轮、测一轮，仅用于检查 46 项能否跑通 |
| `just bench-api --dotnet --prepare` | 只准备和校验工具链，不采样 |
| `just bench-api --verify` | 复核最近一次正式报告、引擎日志和逐轮数据，不启动 Godot 或 .NET |
| `just bench-api --profile` | 单测原生节点查找、实例方法、数学类型、容器和四种游戏写入。检查实例释放、槽位冲突、解绑和再绑定 |
| `just bench-api --tower` | 在真实 Tower 场景测量屏幕尺寸查询、16 次交替换图与八波自动战斗，分别计量地图读写、战斗逻辑和节点同步 |

默认路径不依赖 .NET。显式加 `--dotnet` 才会下载测试专用的官方引擎和 .NET SDK 10.0.201（CoreCLR 10.0.5）。压缩包校验 SHA-512，解压到 `bin/deps/bench_api/`，NuGet 只使用该引擎随附的包。GDScript 和 C# 文件只在 `bin/cache/bench_api/` 的临时场景生效。源码包、独立 SDK 和游戏导出不包含基准夹具。

正式测试每种宿主启动 3 个独立进程。每进程完整预热 3 轮，计入 6 轮，交替语言顺序并轮换起始项目。每批在同一个离树 Node3D 上测量，计时包含循环、批次入口和返回值累加。延迟操作只计入队，下一帧校验执行次数与结果。信号连接一个共享接收器。各轮按总时间除以操作数，逐项取中位数，分组用耗时比的几何平均。整套耗时先按轮求和再取中位数。

A1 用 `V.Get`、`V.Set`、`V.HasSignal` 访问属性和信号，动态方法使用 `V.Call`。A2 中的 `SetDeferred` 使用固定签名，`EmitSignal` 和 `CallDeferred` 通过 Variant 传递变参。A3 的 9 项都走 `ptrcall`，其中 Translate、Rotation、Visible 和 ProcessPriority 共 7 项直接使用场景句柄，Name 两项通过 `NodeApi`。A4 的 `GetKey`、`SetKey`、`HasSignalKey`、`CallKey` 和 `EmitSignalKey` 复用调用方创建的 `Key`。D1 使用测试专用的名称读写操作，D2 保留 `AsVector2()` 可选值读回，1 MiB 任务包含分配与全量填充。不能据此推断游戏帧率或 GC 停顿。

打开 `bin/reports/perf/bindings/index.html` 查看最近一次校验通过的正式报告。选择宿主后，点击测试项可展开逐轮数据、四分位区间和最小值到最大值，也可导出 46 项中位数。快速校验和失败的运行不会覆盖正式报告。

每次采样按批次保存在 `bin/reports/perf/bindings/object_glue/<批次>/`。报告页脚链接到对应批次的 `data.json` 和 `samples.csv`，其中 `warmup` 不计入排名。批次目录还包含 `report.html`、各进程的日志和原始 JSON，以及 `verify.log`。用 `just bench-api --verify` 单独复核时，会核对首页与归档、用例与引擎版本、每批 CSV 和原始样本，并复算各项中位数、倍率和分组几何平均。比较前请核对硬件和二进制摘要。

### 实例方法与八波战斗

两项诊断各启动 3 个独立的 Godot Standard 进程，每进程预热 3 轮、测量 6 轮，均不会替换 46 项报告。原始数据放在 `bin/reports/perf/bindings/` 下。

- `profile/<批次>/data.json` 保存引擎版本、DLL 与测试源码摘要，以及每批 200,000 次操作的微秒数，除以次数并乘 1,000 得纳秒每次。17 项的顺序按进程与轮次轮换。控制组中的 `fixed_ptr_control` 只针对测试独占的离树节点和不会重入的标量读操作。四种写入每次都改变属性并检查调用结果，计时前后在 Godot 侧核对不同的状态。它们包含引擎属性更新开销。
- 每局先在窗口尺寸不变时调用 `RefreshScreen` 1,024 次，检查布局版本不变。`screen_ns` 除以 `screen_polls` 得这批的平均耗时。随后交替应用镜像图和原图共 16 次，最后回到原图。`map_apply_ns` 与 `map_read_ns` 分别记录一局内换图和回读耗时之和，除以 16 得单次均值。逐点比对、道路节点身份检查和战斗计时都在这两段之外。
- `tower/<批次>/data.json` 保存战场、测试代码和 DLL 摘要，以及每局的 `logic_ns`、`sync_ns`、单步 P50/P95/P99、敌人与投射物峰值、移动写入数、池复用和局末 Godot 静态内存。每局使用初始规则、1 倍速、场景地图和同一自动决策，跑 7,726 步。每步分别计时 `session.Dispatch` 与 HUD 数字及 `view.Present` 同步，包含临时槽清理。测试在无窗口进程内连续推进，不计渲染、帧等待、布局和输入分发。局末内存不包含全部进程开销。退出时检查宿主句柄和服务上下文归零。

### 绑定的内存和调用边界

`just binding` 编译原生和 WASM 探针，并用 Node.js 验证 WASM 协议。`just binding-nogc` 与绑定子模块的 `just nogc` 使用同一个测试。框架命令从源码包清单提取插件输入，在 `bin/cache/` 的临时副本内运行探针、生成器和 NoGC 检查，结束后清理。Windows 短暂占用 DLL 时仅重试清理。`just check` 同时检查已检出的两个插件的独立 Just 配方。

独立工程可以连续执行 `just setup --core`、`just unit` 和 `just check`。SDK 包含微信导出器时也会测试 `just plugin`。`just test-sdk tower` 会验证这些操作没有把编译缓存或探针写到锁定的工具和插件目录，并确认改动插件源码仍会触发 SDK 校验失败。框架源码工作区继续使用 Lin 的工具增量缓存。

- 所有生成的 Lin 胶水使用 `@file:NoGC`。按需生成的 `*Api` 可以借用既有的 Lin 字符串。独立基础绑定另用 `just binding-nogc` 在 Windows 和 WASM 上做 `--bare` 链接。两项检查都不限制 Godot 和 JS 内部的分配。
- 原生场景句柄只保存完整实例 ID。主线程通过引擎释放回调维护至多 4096 条节点记录，每次调用检查 ID 和类标签。槽位冲突时重新查询 ObjectDB。引用计数资源、单例和按需 `*Api` 不使用此表。原生端沿用上游短名称缓存，最多 128 项，每项最多 64 字节，卸载时统一回收。临时 `StringName`、`String`、`NodePath` 在同步调用结束后显式释放。返回的资源先交给 Variant 持有，再释放临时 `Ref<T>`。
- Web 与微信通过 `gd_typed` 传递固定签名。每个参数由三个 32 位字段描述，分别为类型编号、字节偏移或槽号、字节数。长度为 `-1` 时借用已有槽。宿主校验协议版本、内存范围、参数类型、返回类型和临时槽寿命。动态方法与变参使用 `gd_callv`。旧版宿主没有 `gd_typed`，升级时须同时更新 `lin_host.js` 和 `lin.wasm`。
- 调用方用 `Mark()` 和 `ReleaseTo(mark)` 管理返回的 `V` 及容器视图，跨作用域保留需要 `Keep()` 和配对的 `Release()`。示例见[调用 Godot API](framework.md#调用-godot-api)。
- `just binding-scenes` 验证返回值生命周期、保留槽用尽、失效对象、错误参数、节点和纹理释放、容器、数学结构、动态名称与信号重入。Web 的保留槽全部占用时，仍可借用新建节点的返回值，临时参数随调用方的 `ReleaseTo(mark)` 一起释放。`just test tower --repeat 2` 和 `just services tower` 检查实际调用方。

### Lin 0.16.0 的动态调用

动态方法与变参仍走 Variant。原生端直接遍历借用的 `Slice[V]`，校验每个槽号后填写 Godot 参数指针。Web 和微信在 `gd_callv` 边界才写入连续的 32 位槽号。两端最多传 16 个参数，`Static` 要为类名和方法名留两个位置。此处记录的是引入 `b22275c` 之前的测量，当时没有跨调用的动态名称缓存。

`just binding-scenes` 通过真实的 `Callable.bind` 验证 16 个参数的顺序，检查超限、末项无效时的栈高度，并核对带前缀的静态调用。性能复测只把 A1、A2、A4 列为受影响组。A3、D1、D2 及同场 GDScript 作为对照。

静态调用会先以调用前的栈高度检查全部参数，再创建临时类名、方法名和 ClassDB 接收者。返回槽不足时会清理临时值。调用方仍须遵守借用期限，不能在 `ReleaseTo` 后复用旧值。

2026-12-19 在 Windows x64、Core i5-14400 上用同一版 Lin 0.16.0、Godot 4.8 Standard 和场景执行两组交叉复测。先按 A、B、B、A 运行 `just bench-api`，再按 B、A、A、B 运行。A 在进入宿主前复制全部槽号，B 在原生端直接填入指针。两版都包含静态调用的实参检查与失败清理。每版 12 个进程、72 个正式轮次，测试用例和循环一致。

动态组 31 项中有 31 项的耗时中位数降低，各项 B/A 的几何平均为 0.9815。其他 15 项为 1.0001。整套 46 项的 Lin 中位数从 432.41 ms 变为 427.22 ms，同场 GDScript 从 246.52 ms 变为 247.07 ms。四组配对中动态调用的几何平均耗时均下降，降幅为 1.44% 至 2.43%。结论限于这台机器的 API 微基准。

### Lin 0.14.0 原生绑定历史记录

2026-12-19 在 Windows x64、Core i5-14400、Godot 4.8 Standard、Lin 0.14.0 上，用主仓库 `f7f64c3` 和子模块 `0cc195f` 重建基线。按旧、新、新、旧的顺序执行四次 `just bench-api`。每版 6 个进程、36 个计时轮次，场景、用例、循环和引擎版本一致。以下单位为微秒，每项取全部正式轮次的中位数，降幅按未取整值计算。

| NodeApi | 原先 Variant | 现在 ptrcall | 耗时降幅 |
|---|---:|---:|---:|
| 读 Name | 0.17052 | 0.09438 | 44.6% |
| 写 Name | 0.29850 | 0.17368 | 41.8% |
| 读 ProcessPriority | 0.17177 | 0.02783 | 83.8% |
| 写 ProcessPriority | 0.18076 | 0.03114 | 82.8% |

四项耗时比的几何平均下降 69.2%，A3 全部九项下降 40.6%。移除动态名称缓存后，A1、A2、A4 分别增加 14.0%、18.7%、13.9%。46 项整套中位数由 0.4800 秒变为 0.4836 秒，增加 0.8%。两者第 25 到 75 百分位区间分别为 0.4524–0.4834 秒和 0.4747–0.4898 秒，未证实整套提速。

在将信号和生命周期接入改成显式函数之前，另一组独立交叉测量中，四项读写耗时下降 69.2%，整套耗时下降 0.4%。两次测量的直接绑定收益一致，整套变化方向不同。以上两组分开统计，只适用于本机原生微基准。

### 历史记录：类标签和名称缓存

以下为更早的两版对照，包含已移除的动态名称缓存，不能与本次机器的数据混用。

基线为 `e22fd8d`，Windows x64、Ryzen 9 5950X、Godot 4.8 和 Lin 0.14.0。分别在基线和当前版本运行 `just bench-api --dotnet`。测试代码、场景与迭代次数一致，每种宿主各取 18 个正式轮次。下表为整套中位数，括号内为第 25 至第 75 百分位。

| 宿主 | Lin 修复前（秒） | Lin 修复后（秒） | 耗时降幅 | Lin / GDScript |
|---|---:|---:|---:|---:|
| 官方 .NET | 2.306（2.279–2.334） | 0.557（0.547–0.587） | 75.8% | 8.42× → 1.94× |
| Standard | 2.276（2.216–2.351） | 0.570（0.556–0.598） | 75.0% | 8.40× → 2.07× |

原生端以前用一次动态 `is_class` 校验生成接口的接收者，随后才调用目标方法。校验和调用都要构造临时名称，并登记多次 `defer`。现在每次仍验证存活和类型，改用引擎类标签，并在同步调用返回后直接释放临时值。官方 .NET 宿主中，读取 `ProcessPriority` 从 2.537 降至 0.221 微秒，`CallDeferred` 入队从 1.213 降至 0.310 微秒。同期官方 C# 整套为 0.565 秒，四分位区间与新版 Lin 重叠。

为排查负载差异，另在 Standard 里交替启动修复前后的 DLL。四对进程轮换先后顺序，每个版本各计 24 轮，整套中位数从 2.4101 降至 0.5675 秒，降幅 76.5%。同序号配对后，若新版与旧版的耗时比第 75 百分位低于 1，且四对进程各自的比值中位数均小于 1，记为稳定变快。变慢按相反方向判断。46 项中 38 项稳定变快，8 项未分出，没有稳定变慢的项目。两份 DLL 的 SHA-256 前缀分别为 `a0802942e044`、`1236b8112f45`。这些数据只反映这台机器上的引擎 API 调用。游戏帧耗时、真机触控和 WebAssembly 性能需要另测。

## Lin 工具链

版本和摘要统一读取[依赖清单](../plugins/third-party/dependencies.json)。`just install` 核对官方下载地址，首次解压前校验 SDK 压缩包，每次安装时校验 `lin.exe` 和配套 VSIX。运行 `just setup` 重建工具和[编辑工程](editor.md)，再用 `just lin version` 确认输出 `lin 0.21.3 (x86_64-windows)`。

各包的 `[package]` 声明 `lin = "=0.21.3"`。Just 使用 `LIN_TOOLCHAIN=local` 禁止委派到机器上的其他编译器。工作区、插件、独立 SDK、按平台生成的规则和测试使用同一版本。版本变更后重建每个平台的固定包和[累计补丁](updates.md)，存档仍由游戏自己的 schema 管理。

| 目标 | 编译与链接 | 验证要点 |
|---|---|---|
| Windows x64 | 官方 `lin.exe`，默认优化 | [混合浮点传参和托管数组清零](../tests/runtime/bindings.lin)保留 1312、1322 两个回归断言 |
| Web、Web 2D、微信 | 官方 `lin.exe`，`wasm32-none --opt=size` | 三个入口共用同一份 Lin WASM，浏览器与小游戏均不要求 SIMD128 |
| Linux x64 和 Android 双 ABI | [宿主链接工具](../tools/linker/host.lin) 生成可重定位目标，LLVM 链接共享库 | 运行时构造、退出、热更新基线、ELF 重定位和页对齐 |
| iOS、macOS ARM64 | 宿主链接工具生成带运行时的静态库，macOS 动态库由官方编译器生成 | 检查 Mach-O 架构、部署版本、外部符号和引擎入口，未覆盖签名和设备运行 |

### Windows 文件校验

构建工具通过 Windows 10 起提供的 [SHA-256 算法句柄](https://learn.microsoft.com/en-us/windows/win32/seccng/cng-algorithm-pseudo-handles)和 [BCryptHash](https://learn.microsoft.com/en-us/windows/win32/api/bcrypt/nf-bcrypt-bcrypthash) 计算文件内容摘要，覆盖外部工程快照、固定包和 SDK 文件清单。空文件和超过单次接口长度的输入使用标准库。没有省略文件校验，也不更换签名密钥。

`just unit` 的 `TestFileDigest` 把文件与内存摘要逐一对照 Lin 标准库，覆盖内含 NUL 的二进制内容、非 ASCII 文本和边界长度。Windows x64 隔离测试处理 4 MiB 内存数据的中位数从 205.21 ms 降至 2.00 ms，预热 3 对、正式 8 对。此计时未包含扫描目录、复制、编译或 Godot 导入。

### 宿主链接

[工作区入口](../tools/workspace/src/host_link.lin) 从固定提交 `1eaedaca450751fc8761b5465c031ebcb189f95a` 导出编译模块到 `bin/` 临时目录，加入项目自己的入口、模块装配和宿主链接文件，用官方编译器构建。上游 Git 检出和发行 SDK 保持原样。缓存按源码与编译器摘要隔离。首次需要 Git。Windows、Web、微信日常构建无需编译该工具。

Linux 和 Android 使用 `llvm-ar`、`llvm-objcopy`、`clang` 和 `ld.lld`。Windows 主机可设置 `ANDROID_NDK_HOME` 或 `ANDROID_NDK_ROOT` 指向 NDK 根目录，也可用 `LIN_GAME_LLVM` 指向其 `toolchains/llvm/prebuilt/windows-x86_64/bin`。Android 链接需要 NDK 提供的 API 24 库。Apple 交叉验证还需 Darwin 链接器，可用 `LIN_GAME_LLD` 指定。

### 动态库初始化与 Android 页对齐

[ELF 入口表](../tools/linker/elf_entry.s) 通过 `DT_INIT_ARRAY` 和 `DT_FINI_ARRAY` 注册库生命周期，初始化后释放加载线程的运行时状态。带指针的只读数据放在 RELRO 段。Android 将 errno 访问符号链接到 Bionic 的 `__errno`，Linux 保持 `__errno_location`。链接时拒绝未解析的 Android 导入。构建时的 [ELF 检查](../tools/workspace/src/elf.lin) 和[独立加载检查](../tests/platforms/elf_check.mjs)会拒绝共享库引入可执行程序入口 `__libc_start_main`。无托管运行时的 `--bare` 探针单独验证。

Android 15 开始支持 16 KiB 内存页。[Android 官方指南](https://developer.android.com/guide/practices/page-sizes?hl=zh-cn)要求同时检查 `arm64-v8a` 和 `x86_64`。Google Play 要求以 Android 15（API 35）及以上为目标的应用在 64 位设备上支持 16 KiB。根据 2026-12-18 查阅的指南，从 2027-02-01 起，不符合要求的应用更新将无法发布。

项目把这项兼容性要求落实为两道构建检查。先逐个检查 APK 内所有 `.so` 的 `LOAD` 段和 `GNU_RELRO` 尾部，再用 `zipalign -c -P 16 4` 验证签名 APK 中未压缩动态库的偏移。两种 Android ABI 都要通过。

[AOSP 页大小说明](https://source.android.com/docs/core/architecture/16kb-page-size/16kb)指出 16 KiB 对齐可兼容 4 KiB 和 16 KiB 内核。用 `adb shell getconf PAGE_SIZE` 读取运行环境的实际页大小。返回 `4096` 时，4 KiB 对齐本身无法解释启动卡住。发布前还要在返回 `16384` 的设备或模拟环境测试冷启动、首帧与触控。

各 Android 导出共享 Godot 编辑器设置与临时 APK 目录。看到 `Waiting for android_editor` 时，构建正在等待另一个导出释放文件句柄。构建进程退出即释放，不需要删除锁文件。

Windows 在解压工具、生成索引或同步工程时可能短暂占用新目录。工作区发布新目录时只对访问被拒绝、共享冲突和锁冲突重试，最多等待 10 秒。重试前重新校验路径，已有目录不会被覆盖。`just unit` 用真实的目录句柄验证释放后能继续安装，并检查同名目录的文件保持不变。

### 构建工具的性能测试

从根目录执行以下命令。两个 [Lin 基准](../tools/workspace/src/archive_bench.lin) 只参与 `bench` 构建。

```bash
just lin bench tools/workspace --samples 12 --warmup 150ms --time 250ms --format json
```

2026-12-19 在 Windows x64、Core i5-14400、Lin 0.16.0 上分别运行两次。表内是两次独立运行各自的中位数。

| 计时范围 | 修改前 | 修改后 | Lin 每批分配字节 |
|---|---|---|---|
| `ZipHeaders` 生成 256 条 UTF-8 路径的本地头和目录记录 | 4.156 / 4.003 ms | 0.254 / 0.255 ms | 520,096 → 98,336 |
| `PackageFileSize` 查询一个已预热的 5 MiB 文件大小 | 1.797 / 1.774 ms | 0.099 / 0.096 ms | 5,243,088 → 约 200 |

ZIP32 在小端 Windows 构建机上用 `@Packed` 和 `mem.BitCast` 生成 26 字节的共享字段，直接写入两个缓冲区。每批分配次数从 12,821 降至 24。相同夹具包含中文路径、空文件、可执行权限与压缩条目，`just unit` 核对整个归档的固定摘要和解包结果。

资源、热更新文件和微信包的容量检查改用 `fs.Stat`，清单仍核对实际文件大小和摘要。上表不包含压缩、签名、下载、完整构建或游戏帧时间。

## 工作区和 Windows

```text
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
just check --api --blank
just check --blank --orientation landscape
just check --blank --orientation portrait
just check --blank --orientation portrait -p web
just check --blank --orientation portrait -p web-2d
just check --blank --orientation portrait -p wechat
just check --blank -p web
just check --blank --orientation landscape -p web-2d
just check --blank -p wechat
just check --blank --orientation auto -p wechat
just gen-view tower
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
just services tower --stress
just verify-tower
```

- `just unit` 用热更记录验证 Lin 的嵌套泛型字段布局、复制后追加列表、列表扩容和下标函数调用。还会检查源码包只带当前版本的工具链补丁，并在隔离副本执行 `just new my_game --orientation portrait --output ../my_game`，验证新工程、SDK 摘要、目录保护和原工作区隔离。测试会移动含中文和空格的项目目录，调用 `just update-framework` 验证相对路径，并用临时 Git 仓库检查游戏源码可跟踪、密钥和构建结果已忽略。
- `just binding` 运行生成器单测，检查无 GC 包并编译 Windows 与 WASM 独立验证工程。`just unit` 还会运行 WASM 测试，并从独立副本移除 `hosted.lin`，强制引用全部生成的场景入口和数学构造器进行 `--bare` 链接。
- `just check` 校验目录、命名、资源引用、文档链接和同步目录的生成标记。`--api` 对照 Godot 4.8 核对 72 个 ABI 字段偏移、36 个 C 接口、1,138 个基础 MethodBind 哈希、6 个内置容器方法、115 个类、411 组属性和 50 个信号。它还会检查 985 个运行时类的 15,214 个固定签名方法，逐一比对原生与 WASM 的公开签名和哈希，编译实际 WASM 并核对导入。15,211 个原生方法走 `ptrcall`，Web 与微信走 `gd_typed`。`GDExtensionManager.load_extension_from_function`、`OpenXRAPIExtension.transform_from_pose` 和 `OpenXRAPIExtension.set_custom_play_space` 的声明包含不透明指针，继续保留 Variant 入口，不提供从普通 Lin 值构造这些指针的能力。另会编译 15 个故意违反 NoGC 的用例，要求编译器拒绝。`--blank` 使用与 `just new` 相同的流程建项，验证无玩法空场景、视口、共享设置与配置重载。追加 `--orientation` 时只验证指定方向的首包。完整服务、首次更新和回退回归由不带方向的 Windows 命令执行。浏览器支持 `-p web`、`-p web-2d` 和 `-p wechat`。
- `just binding-scenes` 需要 `just setup`、Node.js 24、Chrome、微信导出插件和两种 LinHost 引擎。检查 UI、窗口和视口、子节点排序、节点与资源释放、道路批量换点、延迟属性、失效对象读取、名称表已满时的信号回退、物理、动画、输入、音频及一万次移动。生成器还必须拒绝 24 份故意破坏的引擎接口描述和 7 份生成文件的托管分配反例。临时工程写入 `bin/games/`，成功后清理。交叉编译产物位于 `bin/reports/bindings/`。
  - Windows 无窗口运行和完整 WebGL 2 运行[独立 3D 场景](../plugins/godot-lin-binding/tests/project/stage_3d.tscn)，分别通过 135、133 项检查，计数包含通用和 2D 检查。覆盖相机投影、光照与材质、Lin 构造的网格与碰撞体、128 份资源的容量上限、骨骼动画、曲线、寻路、触发区信号、射线与形状投射、角色滑动接触和场景释放。WebGL 还会校验 MultiMesh 实际变换和画面颜色，保存 `bin/reports/bindings/stage_3d.png`。
  - 精简 Web 和微信浏览器模拟各通过 111 项，检查缺少 3D 类时返回空句柄且无引擎错误。三个 Web 入口共用同一份 Lin WASM，测试要求摘要一致。微信模拟不包含手机 3D 验收。
- Tower 的 Windows 测试共 188 项，WASM 版 186 项，包含分帧加载与成组释放、整图存取、换图后建造和移动、损坏数据回退、敌人和投射物实例化、坐标同步、离场和重开清理。输入回归检查真实控件边界、按钮遮挡地块、弹窗拦截、卡片拖动、取消、重排时松手和候选确认只结算一次。背包回归检查页面通知顺序、带参详情、库存扣减、同帧合并刷新、焦点和非零滚动位置的恢复，循环 100 次后核对信号、计时器和租约。`just dev tower --check` 在隔离副本改动导出表，验证详情标题刷新、无效价格被拒绝以及库存不变。演示在第 7726 帧完成八波，生命 11、金币 247、击败 119、漏怪 1。每波守恒条件由示例自行断言。
- `just live tower` 用 37 项检查覆盖接口兼容、累计代码更新、资源更新、损坏拒绝和回滚。`just updates tower` 用本地回环服务模拟 CDN，检查签名、灰度、过期、缓存复用、异常中断、恢复和降级。`just services tower` 在 Windows 覆盖共享服务断言，包含资源依赖、对象池、存档、弹窗结果、固定容量队列、运行耗时、HTTP 和 WebSocket。
- 本机验证日志位于 `bin/games/<id>/<目标>/`。使用 `just paths tower -p windows` 定位。测试的用户数据写入独立目录。
- `just services tower --stress` 在隔离的固定包中同时占满 1,024 个实体槽、127 个 UI 挂载位和 97 个通知位。分别检查 71 个监听、255 个计时器、31 个请求的边界，另检查资源条目与租约、超限拒绝、复用、资源预留和作用域回收。输出 `bin/games/tower/stress/windows_x86_64/capacity.json`。用 `just services tower` 检验实际游戏容量，报告在相同目录结构的 `suites` 下。两种运行都不改写游戏清单。

### 共享框架的验收方法

| 范围 | 实际检查 | 不覆盖的部分 |
|---|---|---|
| 编译边界 | `just check --api` 检查 185 份 Lin 源文件和 15 个应当失败的分配用例。`just unit` 用 `--bare` 链接场景绑定 | Godot 节点、Variant、游戏 VM 和脚本回调的总体内存分配 |
| 自适应 | Windows x64 和 WASM 各执行 31 × 24 = 744 组纯 Lin 布局输入，横、竖各 192 组可布局、360 组方向不匹配。Tower 专项另测每端 3,072 个建造位坐标，HUD 由运行中的 Godot 检查 | 异形屏实物、系统字体与软键盘行为 |
| 服务与版本 | Windows 实测弹窗、100 次页面和场景开关、监听与资源释放，活动对局更新 37 项，回环下载和故障注入 125 项 | 公网 CDN、商店审核及真实流量 |
| 编辑和预览 | 入口与帧断点、命令命中、只读监视、LLDB 函数调用栈、配置与规则更新、失败保留原对局 | 原生逐行单步、LBC 单步、WASM 源码断点 |

`just test-layout` 用 `--bare` 链接 Windows 动态库，执行没有宿主导入的 WASM，再把每个样本与 Windows 命令行程序的结果比对。`just test-layout tower` 追加地块坐标往返与消歧检查。两套测试还覆盖 15 项布局变化，包含实测视口取整和关卡参考框偏移。`just test tower` 通过 `Viewport.push_input` 注入触控，临时把设置按钮移到地块上验证不会扣费或造塔。`just replay tower` 和 `just test-layout tower` 先用无窗口 Godot 在独立副本中导出同一份[地图输入](tower_maps.md)，然后脱离引擎执行 Windows x64 与 WASM 检查。两次 `scene fixture` 摘要可直接比对，玩家存档不参与。没有定义 `tests/fixture.lin` 的游戏和不带游戏名的 `just test-layout` 跳过场景准备。`just verify-tower` 读取各平台的所有现有日志，需先完成对应平台的测试。用 `just verify-tower -p windows,web,web-2d,wechat` 可以只核对指定平台。每个平台至少要有一份完整记录，重复名称、缺日志、八波结果不一致或任意记录失败均报错。该命令不启动游戏，也不判断日志是否由当前版本生成。已有手机记录只对当时的包有效。

### Lin 0.21.3 编辑器验证

2026-12-23 在 Windows x64、Godot 4.8 Standard 上验证。框架、绑定、导表工具和独立 SDK 直接使用 [Lin 0.21.3](https://github.com/linlang-dev/lin/releases/tag/0.21.3)。升级时请先按[快速运行](../README.md)重新导出 Tower 的配置包，再运行以下编辑器检查。

| 场景 | 命令 | 结果 |
| --- | --- | --- |
| Tower | `just test-editor tower` | 121 个源码映射，跳转到 Excel 生成的 `cfg.Tables`，Godot API 补全与原版 SDK 一致。调试构建生成两版累计补丁。 |
| 独立竖屏工程 | `just new linfresh --orientation portrait --output bin/qa/lin_0202_editor`，进入输出目录依次运行 `just setup`、`just test-editor` | SDK 还原成功，82 个源码映射，跳转到内置空配置。 |

两次语言服务均报告 0.21.3 和零源码错误。未保存编辑、撤销、断点、单步、监视及进程退出通过。本次只验收编辑器。以下各历史记录的结果对应各自的编译器和平台。

### Lin 0.19.0 框架与插件升级

2026-12-20，Godot 4.8 Standard。使用锁定的 Windows SDK 重建工具、框架、绑定、微信导出插件和独立工程。工作区插件与包清单均只使用 Lin 0.19.0。下表按实际运行环境区分验收范围。

| 范围 | 复测命令 | 结果 |
| --- | --- | --- |
| API 与 NoGC | `just check --api`、`just binding-all` | 985 类、15,214 个方法，15,211 个类型化入口和 3 个 Variant 入口。7 个目标构建，179 份 NoGC 源码和 15 个违规探针 |
| 场景 | `just binding-scenes` | Windows、Web、Web 2D、微信模拟。含 128 个引用槽逐个回收、旧句柄失效和非对齐名称边界。完整 Web 保存 3D 实帧 |
| 原生游戏 | `just test tower`、`just test tower -p linux` | Windows 和 WSL 各 148 项。游戏内更新使用当前版本的固定包和字节码基线 |
| Android | `just test tower -p android --mode smoke --index 0`，再换成 `android-arm64` | 雷电 0 号实例分别执行两种 ABI，各 148 项。ELF 和 APK 验证 16 KiB 对齐。未覆盖 16 KiB 真机 |
| 浏览器与小游戏 | `just test tower -p web`，另测 `web-2d`、`wechat` | 三个入口各 146 项，使用预置规则。微信为 Chrome 模拟，覆盖转屏、安全区、输入和前后台 |
| Apple | `just probe tower -p ios`、`just probe tower -p macos` | ARM64 交叉编译与链接，未签名，未运行设备 |
| 工程与工具 | `just unit`、`just test-editor tower`、`just test-sdk tower --wechat` | 编辑器诊断与调试、独立工程恢复、拒绝冲突、共享 UI 更新、回退和微信存档恢复 |
| 服务与更新 | `just services tower --stress`、`just live tower`、`just updates tower`、`just updates tower -p wechat` | 同时活动 1,024 个实体、127 个挂点和 97 条提示。进程内更新、HTTP 重试、篡改拒绝与离线恢复 |

[绑定测试数据](godot_api_performance.md#lin-0190-原生绑定)单独记录了名称查找与资源槽的对照。上次 Android 和微信手机验证的记录保留在下方。

### Lin 0.16.1 框架与端侧复测

2026-12-19，沿用 Godot 4.8 Standard。下表使用修正 Android 导入后的原生固定包。下方的升级记录保留当时的环境和计数，旧版手机结论不计入本轮。

| 测试 | 实测结果 |
|---|---|
| 服务与压力 | Tower 正常容量和压力配置各 264 项。压力报告中实体从 1,024 回到 0，挂载位从 127 回到原有的 1，通知从 97 回到 0。在读文件的预留字节归零。故意超限留下的拒绝计数不会重置。同步读取抢先完成时，预加载复用同一份缓存，两方释放后可回收。 |
| 空项目和独立 SDK | `just check --blank` 额外覆盖默认容量和最小容量的服务测试。最小容量使用 8 个实体槽、8 个 UI 挂载位、16 个通知位和 1 MiB 缓存。独立工程验证版本锁、升级保护、回滚与共享场景同步。 |
| 资源与调试 | 活动对局 37 项，含预加载在更新和回退时失效。Windows 回环下载与故障注入 125 项。VS Code 语言服务、断点和性能、内存、事件、对象池监视通过。 |
| Windows、Linux | Windows 连续两轮、独立导出包和 WSL Linux x86_64 每次 148 项。八波回放与原生、WASM 独立逻辑结果一致。 |
| Android 雷电 | x86_64 和 ARM64 各 148 项并通过触控回放。ARM64 独立 QA 包两次冷启动读档递增，触控开波、音频启动、写档与后台返回通过。ELF 与 APK 均通过 16 KiB 对齐检查。模拟器和本轮手机的系统页大小均为 4 KiB，尚未在 16 KiB 设备上运行。 |
| Android 真机 | 小米 14 Pro，Android 16，ARM64，独立 QA 包 SHA-256 前 12 位 `fef022bd8c22`。覆盖安装后两次冷启动分别读到 1、2，触控开波后分别写入 2、3。两次音频通道均启动，用户确认双音正常。切后台与同进程返回时均为 `tick=113`、180 金币，恢复后点击暂停生效。前两次游戏内首帧计时为 553 ms 和 284 ms。 |
| Android 真机转屏 | 同包第三次启动读到 3。1080 × 2400 窗口内，游戏保持同一进程，布局日志记录 `turn=0 → 1 → -1 → 1 → 0`。竖屏设计范围为 864 × 1920，横屏为 1920 × 864。用户确认竖握和两侧横握的文字、按钮均正常。 |
| Web、精简 Web、微信 | Chrome 中各 146 项，三种入口均验证签名资源安装、重试及离线恢复。微信模拟另有 18 个 WASM 场景、11 项触控、胶囊避让和旋转。开发者工具中实测建造、开波、重启读档。新版[微信普通预览真机测试](wechat.md#lin-0161-验证记录)通过。 |
| iOS、macOS ARM64 | `just probe tower -p ios` 和 `just probe tower -p macos` 通过交叉编译和链接检查。未做 Xcode 打包、签名或设备运行。 |

测试长按时，雷电和微信模拟读取同一份[触控步骤](../examples/tower/tests/touch.json)。按住 800 毫秒并松开，检查金币仍为 180，提示为「拖到空地上松手建造，也可以点选地块」。再次按下并拖到建造位后，金币降到 120。回放保存 `bin/games/tower/android_aarch64/ldplayer/long_press.png` 和 `bin/games/tower/wechat_wasm32/wechat_long_press.png`，用于人工核对提示文字。普通拖动和长按分成两个动作，方便排查重复扣费。

### Lin 0.16.1 升级时的回归记录

2026-12-19，Windows x64，Godot 4.8 Standard。编译器、配套编辑器扩展和源码均按[依赖清单](../plugins/third-party/dependencies.json)锁定。升级后重建固定包和热更新补丁。

| 检查 | 结果 |
|---|---|
| 绑定场景 | `just binding-scenes` 在 Windows、Web、微信入口模拟分别通过 115、113、110 项。新增大结构体和浮点参数混合传递、托管数组初始化、失效对象和信号表占满后的检查。 |
| Tower | Windows 146 项。Linux x86_64 的本机 WSL 未安装，改在 QEMU 的 Debian 里启动同一测试包，通过 146 项，句柄和上下文归零。Linux 旧固定包被拒绝，重建后可以生成第 2 版更新。 |
| Web、2D Web、微信模拟 | 三种入口各通过 144 项。微信入口另通过 18 个 WASM 场景和 10 项触控检查。 |
| Android 与 Apple | 两种 Android APK 的 ELF 和 ZIP 均通过 16 KiB 对齐检查。iOS 与 macOS ARM64 通过静态链接检查。未在对应设备上运行。 |
| 工具与示例 | 竖屏起步模板 36 项。Tower 布局、离线回放、编辑器断点和保存预览通过。独立 SDK 完成恢复、升级保护和回滚。 |

[性能报告](godot_api_performance.md)区分了调用耗时、八波战斗、包体和启动样本。下方条目记录对应的旧版本。

### Lin 0.16.0 升级时的回归记录

2026-12-19，Windows x64、Godot 4.8 Standard 和 [Lin 0.16.0](https://github.com/linlang-dev/lin/releases/tag/0.16.0)。工程直接使用 `fixed`、结构化 I/O 错误和新版诊断位置。升级后需重建编辑索引、各平台固定包和更新包。

| 验证范围 | 结果 |
|---|---|
| `just binding-all` 和 `just check --api` | 七目标裸绑定及托管 API 交叉编译通过。原生与 WASM 的 15,214 个签名一致，171 个 Lin 文件通过 NoGC 检查，7 个分配反例全部拒绝 |
| `just binding-scenes` | Windows 88 项、Web 86 项、微信模拟 83 项。覆盖 16 个不同参数的顺序、上限、无效实参、静态方法前缀和返回槽耗尽时的清理 |
| `just test tower --repeat 2` 和 `just test tower --packaged` | Windows 两轮及独立导出包每次通过 146 项。Linux x86_64 导出包另在 QEMU 内的 Debian 通过 146 项，退出时句柄与上下文归零。本机没有可用的 WSL 发行版 |
| `just test tower` 和 `just updates tower` | 分别加 `-p web`、`-p web-2d`、`-p wechat`。三个入口各通过 144 项、资源更新和离线恢复。微信使用 Chrome 模拟 |
| `just check --blank --orientation portrait` | 在隔离目录验证竖屏空场景。Windows 默认方向另测服务、更新和回退 |
| `just test-editor tower` 和 `just dev tower --check` | 静态补全索引命中并与官方语言服务逐项一致。断点、未保存缓冲区、源码错误位置映射和游戏内更新通过。另用 `just native-debug tower --check` 和 LLDB 21.1.8 核对 `OnCommand` 入口、调用栈及初始参数。延迟见[编辑器实测](editor.md#本机实测) |
| `just test-sdk tower --wechat` | 隔离工程恢复新 SDK 后直接执行 `just binding-nogc`，再验证构建、升级、拒绝覆盖用户修改、回滚和模拟微信冷启动的备份恢复 |

直接用官方编译器生成的 Android x86_64 共享库仍是 4 KiB 对齐，ARM64 是 16 KiB。两种 Android 和 Linux 共享库仍有 `__libc_start_main` 引用并缺少 `GNU_RELRO`。使用本版 ELF 补丁后，`just device tower -p android` 和 `-p android-arm64` 生成的 APK 均通过 ELF 与 ZIP 内的 16 KiB 对齐检查。官方 iOS 静态探针仍缺少 `__arm64_memcpy`、`__arm64_memset`，使用本版 Apple 静态库补丁后，`just probe tower -p ios` 和 `-p macos` 通过链接检查。macOS 动态库直接用官方编译器。

本轮未在手机或 Apple 设备上运行。下方旧版本的设备记录只适用于对应构建。

### Lin 0.14.0 回归记录

2026-12-19 在 Windows x64 上以 Godot 4.8 Standard 和 [Lin 0.14.0](https://github.com/linlang-dev/lin/releases/tag/0.14.0) 验证。工作区、绑定、Tower 和起步模板共用同一版工具链。先用官方 SDK 验证原始输出，再从锁定提交生成平台编译器。

- 官方 x86_64 Android 产物的 `LOAD` 对齐为 4096，ARM64 为 16384。Linux 和两种 Android 动态库均引用了 `__libc_start_main`，缺少 `GNU_RELRO`。应用 ELF 适配后，两种 APK 内的库和归档都通过 16 KiB 对齐检查。雷电验证运行和触控，未验证 16 KiB 内核。
- 官方 `aarch64-ios` 裸静态绑定缺少 `__arm64_memcpy` 和 `__arm64_memset`。应用 Apple 适配后，`just binding-all`、`just probe tower -p ios` 和 `just probe tower -p macos` 通过。Apple 只完成交叉编译和链接。

| 检查 | 实际结果 |
|---|---|
| `just verify-tower` | Windows 原生与导出包、Linux 导出包、雷电 x86_64 和 ARM64 各 146 项。Web、Web 2D 和微信模拟各 144 项。8 份日志的 8 波记录一致 |
| `just replay tower`、`just test-layout tower` | 原生和 WASM 各 3 次回放符合原有 8 个检查点，布局矩阵 744 组。场景输入摘要与 0.13.1 相同 |
| `just check --api`、`just binding-scenes` | NoGC 检查 107 份文件，4 个分配反例被拒绝。绑定场景在 Windows、Web 和微信模拟中分别通过 63、62 和 61 项 |
| `just services tower`、`just live tower`、`just updates tower` | 服务 224 项、对局内热更新 33 项、Windows 下载与故障注入 125 项。Web 两个目标和微信模拟另测资源更新、重试和离线恢复 |
| `just test-editor tower`、`just dev tower --check`、`just native-debug tower --check` | Lin LSP 0.14.0、原始源码零诊断、补全、跳转、帧断点、保存预览和错误恢复通过。LLDB 命中原生 `OnCommand` 并核对调用栈 |
| 独立建项（历史结果） | 当时的项目在横竖屏、Windows、Web、Web 2D 和微信模拟下共 8 组，各 36 项。独立建项通过 36 项游戏检查和 224 项服务检查 |
| `just unit`、`just test-sdk tower --wechat` | 校验下载地址、锁定版本与源码归档。隔离工程用 Lin 0.14.0 恢复 SDK，验证共享 UI 更新、游戏源码保护和微信模拟冷启动读档 |

#### Lin 0.14.0 真机验收

2026-12-19 先使用固定横屏的 Tower 独立 QA 包验证。下表中的读写数字是 QA 存档计数，战斗进度只检查切后台与返回的边界。摘要为各次构建的 SHA-256 前 12 位。

| 环境 | 验证结果 |
|---|---|
| 小米 14 Pro，Android 16，ARM64，APK `b283110a3d9b` | 覆盖安装后首次读到 3，手动触控写入 4。自动复测两次冷启动，分别读到 4 和 5，开波后分别写入 5 和 6。用户确认双音。切后台与同进程恢复时均为 `tick=99`、180 金币，恢复后点击暂停生效。游戏窗口为 2400 × 1080，系统内存页为 4 KiB。 |
| 微信小游戏，普通预览，`lin.wasm` 为 `ad18b53f2a69` | 导入目录与本轮 QA 包一致，开发者工具显示战场。用户扫码确认开波、双音、后台恢复和重启后读档加 1。详见[微信验收记录](wechat.md#lin-0140-验收)。 |

Android 自动复测由 `just test-device` 执行。两次进程启动的 `LIN_GAME_DRAWN` 分别为 573 ms 和 294 ms。这是游戏日志记录的时间，不含安装过程。16 KiB 内核、Apple 设备和远端更新服务仍需独立验证。

#### 自动横竖屏验收

2026-12-19，Tower 使用 `display.orientation = "auto"`。本轮独立 QA 包重新构建，和上表的固定横屏包分开记录。

| 环境 | 证据与范围 |
|---|---|
| 无引擎布局测试 | `just test-layout` 在 Windows x64 和 WASM 各跑 744 组固定方向，以及 372 组物理条件 × 3 个方向的 1,116 组自动布局。逐个检查九槽在原始窗口中的边界、44 dp 最小触控尺寸与胶囊避让。 |
| 小米 14 Pro，Android ARM64，APK `014870b27ca5` | 重装后读档 0，手动触控写入 1。USB 记录同一进程在 1080 × 2400 窗口内完成竖屏 → 横屏 → 竖屏，布局版本 1 → 2 → 3，设计范围在 864 × 1920 和 1920 × 864 间切换。用户另确认左右横握均可继续玩。 |
| 微信普通预览，`lin.wasm` 为 `13c0feffe0e4` | 开发者工具无重力读数时正向竖排。手机扫码确认竖屏正常，机顶向左、向右横握都能切换，操作正常。 |
| Windows、雷电 x86_64 和 ARM64 | 各 146 项游戏检查通过。雷电两种架构另测实际触控。 |
| 微信 Chrome 回放 | 144 项游戏检查、18 个 WASM 场景、10 项触控。注入加速度，验证无读数启动、两侧横握和竖屏重排。空项目当前用 `just check --blank --orientation auto -p wechat` 验证旋转和背景。 |
| iOS ARM64 | `just probe tower -p ios` 通过 Mach-O 入口和静态链接检查。未进行 Xcode 签名、安装或 iPhone 转屏验收。 |

当时的自动方向示例通过 Windows、Web、Web 2D 和微信模拟，每端各 36 项。微信模拟另测固定横屏和固定竖屏。`just test-sdk tower --wechat` 在独立目录验证共享挂载场景与设置页的升级、重建、回滚和游戏源码保护，微信模拟包含 4 次启动、2 轮触控和备份恢复。

### Lin 0.13.1 双根 UI 和挂载层历史记录

Tower 和起步项目都使用 `SceneRoot`、`UIRoot`。横屏按 1920 的宽度、竖屏按 1920 的高度适配。以[本轮验收](plans/ui_mount_validation.md)为准，其中列出 Windows、Web、Web 2D、微信模拟、雷电、独立建项和 SDK 升降级结果。用 [UI 挂载说明](plans/ui_map_mount.md)核对共享场景、六层和九个槽位。Web 与微信模拟覆盖预置规则，不计入 LBC 动态替换。

### Lin 0.13.1 原生 UI 历史记录（双根迁移前）

2026-12-18 在 Windows x64 主机上运行。构建结果按平台分别验收。另在 Godot 实际窗口中检查宽屏、方屏和平板比例，并复测 240 × 220、300 × 240、360 × 260 三档紧凑窗口中的候选地块确认。横竖屏起步模板在 Windows、Web 和微信模拟环境中分别验证。

| 目标 | 本轮验证范围 |
|---|---|
| Windows、Linux | Windows 开发工程和打包游戏、QEMU 内的 Linux 打包游戏各通过 132 项战斗断言 |
| Android | `aapt` 实测两个 APK 的 `minSdkVersion=24`、`targetSdkVersion=36`。每个 APK 内三份动态库和 ZIP 对齐检查通过。雷电实例 0 的内存页为 4096 字节，ARM64、x86_64 分别通过 132 项断言和触控。16 KiB 设备仍待实测 |
| Web、精简 Web、微信 | Chrome 中各通过 130 项断言。微信另测 18 个 WASM 场景、10 项触控和独立 SDK 的 QA 存档恢复。结果只覆盖模拟环境 |
| iOS、macOS | ARM64 静态库通过交叉链接检查，macOS 动态库通过入口检查。另验证 macOS 空场景和含 Lin 的未签名归档。未运行 Xcode、签名或安装到 Apple 设备 |
| 绑定 | 七个目标以 `--bare` 编译 2143 个生成方法及 16 个数学构造器。实际场景在 Windows、完整 Web、微信模拟分别通过 63、62、61 项检查 |
| SDK | 测试首次还原、拒绝本地修改、拒绝损坏归档、升级验证、回退及游戏文件摘要保持一致 |

### Tower 地图切换与冷启动

2026-12-18 的 Windows 打包版使用隔离的用户目录验证了[两种地图来源](tower_maps.md)。以下六次冷启动均未创建或改写主地图文件。每次退出的 Lin 句柄和上下文计数均为零。

| 启动条件 | 实际读取 |
|---|---|
| 无地图存档 | 场景，541 个路点 |
| 有效的 Lin 地图 | 存档，271 个路点 |
| 有效存档并指定 `--scene-map` | 场景，541 个路点 |
| 存档校验和正确，道路缺少一个坐标 | 场景，541 个路点 |
| 主档校验和损坏，无备份 | 场景，541 个路点 |
| 主档校验和损坏，有有效备份 | 恢复备份，271 个路点 |

Windows 实际窗口另在 240 × 220、300 × 240、360 × 260、960 × 540、1400 × 500 和 980 × 900 下各通过 132 项检查。独立 SDK 在布局和八波回放后自动比对两份关卡快照的 SHA-256。

### 共享框架历史回归记录（Lin 0.12.0）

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

`just verify-tower` 汇总九次运行的 72 个逐波检查点。纯 Lin 回放在原生和 WASM 另各执行三次，最终均为 `7726 / 11 / 247 / 119 / 1`。此前的设备记录见 [Lin 0.14.0 真机验收](#lin-0140-真机验收)。

## 示例字体

游戏附带裁剪过的字体。改动游戏文本后运行 `just font`。[Lin 字体工具](../examples/tower/tools/font.lin)提取源码和本地化文本，使用已校验的 HarfBuzz `hb-subset` 裁剪 Noto Sans SC，写入 `examples/tower/godot/common/fonts/meadow.ttf`。可用 `LIN_GAME_HB_SUBSET` 指定本地可执行文件。运行 `just unit` 检查字形覆盖。

## 可选平台

`just binding-all` 为 Windows x64、Linux x64、Android x86_64 与 ARM64、macOS ARM64、iOS ARM64 和 WASM 分别构建独立绑定和按需生成接口。首次交叉编译需要 Git、Lin 编译器源码，以及 `just setup --core` 安装的 Godot 4.8 或已导出的 API 描述。

- 独立场景使用 `--bare`，逐个目标移除 `hosted.lin` 后，强制链接 7,242 个场景入口和 16 个数学类型构造器。入口数含继承转发和默认参数重载。Windows 和 WASM 产物在 `plugins/godot-lin-binding/bin/`，其余产物在 `bin/reports/bindings/`。
- [按需接口验证工程](../tests/runtime/api_check/main.lin) 选择 `Node`、`Node3D`、`Sprite2D`、`Line2D`、`Engine`、`Camera3D`、`MeshInstance3D`、`Skeleton3D`、`World3D`、`PhysicsDirectSpaceState3D` 和 `PhysicsRayQueryParameters3D`，链接类型化与动态调用，包括文本、变换、四元数、节点、资源和容器。产物在 `bin/reports/bindings/api_*`。Linux 和 Android 还检查 ELF 入口和加载段对齐，其中 Android 要求至少 16 KiB。

iOS 使用静态库，其他原生平台使用动态库。该命令不安装应用、不签名，运行验证需在对应平台单独执行。原生节点、WASM 导入和独立验证环境见[绑定说明](../plugins/godot-lin-binding/README.md)。

微信模拟、浏览器、集成测试和体积测量使用 Node.js 24 内置模块。归档、签名和离线发布由编译后的 Lin 工具负责。无需安装额外软件包。Chrome 可通过 `CHROME` 指定路径。导出模板按范围下载并校验 SHA-256。

```text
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

首次构建在 Windows x64 上使用 Git、curl、tar 和 Just，需要访问 GitHub、Godot 源码、Emscripten 镜像与 PyPI。运行 [Web 构建配方](../framework/platforms/web/build_engine.just) 时，[Lin 工具](../tools/workspace/src/web_engine.lin)准备固定提交的 Godot 4.8、Emscripten 6.0.12 和上游 SCons 4.10.1。Godot 和 SCons 自身可以使用 Python。项目只维护 Just、编译后的 Lin 工具和 LinHost 原生模块。下载、源代码快照和工具缓存都放在 `bin/deps/` 下。引擎、构建参数或宿主模块变化后重新运行对应的 `just web-engine` 命令。

也可将 `LIN_GAME_WEB_FULL_TEMPLATE` 和 `LIN_GAME_WEB_TEMPLATE` 分别指向完整与精简模板的目录。目录应包含 `godot.zip`、`engine.json` 和 `godot_copyright.txt`。构建工具按版本类型、源文件摘要和归档 SHA-256 校验，拒绝过期的外部模板。

```text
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
| Linux | 使用 WSL 运行产物，默认发行版为 `Ubuntu-24.04`。用 `wsl.exe -l -q` 查看已安装的名称，按需设置环境变量 `LIN_GAME_WSL` 为 `Debian`。名称可含英文字母、数字、点、下划线和连字符，不能以连字符开头。 |
| Android | 通过 `LIN_GAME_JAVA` 指定 JDK，否则依次查找 `bin/deps/toolchains/jdk-17/` 与 `JAVA_HOME`。`LIN_GAME_SDK` 指向 SDK，`LIN_GAME_BUILD_TOOLS` 默认 36.1.0。测试需用 `LDPLAYER_HOME` 指定雷电的专用实例所在目录。会安装并操作测试包，可选 `--mode smoke` 或 `--mode play`。 |
| Apple | `LIN_GAME_LLVM` 指向 llvm-ar、llvm-nm、llvm-objdump，`LIN_GAME_LLD` 指向支持 Darwin 的链接器。只做交叉链接探测，无 Xcode 导出和真机验证。 |

## 手机与模拟器

- 微信见[权限与验收步骤](wechat.md)。开发者工具的模拟器、本地 Chrome 的微信 API 回放和手机扫码分别记录。
- Android 普通包按设备使用兼容渲染，雷电验收包使用模拟器专用渲染配置。真实手机和雷电 ARM64 QA 分开构建，包名末尾为 `.device`。测试会安装对应 QA 包，开始第一波，检查音频通道和存档，切到桌面再返回，冷启动复查读档。运行前让目标设备保持解锁并留在测试状态，按屏幕提示确认安装权限。播放状态需要配合实际听音。
- `just device tower -p android-arm64` 后执行 `just test-device tower <USB设备序列号>`。雷电使用 `just device tower -p android-arm64 --emulator` 和 `just test-device tower emulator-5554 --emulator`，按实例调整序列号。结果存放在对应设备构建目录下的 `qa/result.json`。
- 自动方向另跑 `just test-device tower <USB设备序列号> --rotation`。它安装并启动独立 QA 包，只监听游戏日志，最长等待 150 秒。保持手机解锁，竖握后横握、再竖握，每次停约两秒。脚本检查同一进程和同一次游戏初始化、布局方向及触点范围，不注入点击、不修改系统设置。报告在 `bin/games/tower/device/android_aarch64/qa/rotation/result.json`。另一侧横握、文字朝向和操作手感由人确认。
- 重新打包后，旧的 `result.json` 可能仍在。分别核对启动和转屏报告，只有 `status` 为 `passed`、`lin` 与本次工具链一致、`apk_sha256` 匹配当前 APK 时才计入本轮。真机报告的 `kind` 为 `usb`，雷电为 `emulator`。设备未连接时保留之前的记录。
- 如果 Android 首帧与系统旋转不同步，测试最多等待 5 秒，直到主屏和当前游戏窗口方向与设计一致。只重读窗口信息，不重复发送触控。失去焦点、点击前窗口切换或等待超时都会停止测试。

### Lin 0.13.1 升级历史记录（原生 UI 迁移前，2026-12-18）

| 环境 | 已验证的范围 |
|---|---|
| Windows x86_64、Linux x86_64 | Tower 各通过 108 项检查。Linux 使用 QEMU 启动隔离的 Debian 环境运行最终包，退出时句柄和上下文计数都归零。 |
| Android x86_64、ARM64 | 雷电实例 0 上各通过 108 项检查和触控测试。系统页大小为 4 KiB。两个本地签名 APK 的目标 API 为 36，均通过 ELF、ZIP 对齐和签名检查。仍需在 16 KiB 环境运行。 |
| Web 完整版、精简 2D | Chrome 中各通过 106 项检查，并验证签名安装、两次重启、离线恢复和重试。 |
| 微信小游戏 | Chrome 回放通过 106 项检查、10 项触控检查、签名安装、篡改拒绝与离线恢复。此轮未在微信开发者工具或手机上复验。 |
| Apple ARM64 | iOS 和 macOS 交叉链接通过。已检查 Lin 运行时和 ARM64 辅助符号，系统库导入留给 Apple SDK。尚未做 Xcode 导出或真机验证。 |
| Godot.Lin 绑定 | 7 个目标通过 `--bare` 编译。Windows、Web 和微信模拟环境分别通过 63、62 和 61 项场景检查。 |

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

```text
just export tower
just patch tower --version 2
just stage-update tower -p windows
just packages tower -p windows --require-feed
just bundle
just bundle tower
just bundle tower -p wechat
```

`just packages tower` 核对全部九种目标，使用 `-p` 可只查已导出的一个平台。`just export tower -p <平台>` 生成 `bin/dist/tower_<目标>/`。测试和 Apple 链接探测只写入构建目录。`just bundle` 生成源码包。带游戏名时从已构建的固定包同步成品目录。桌面和 Web 另生成同名 ZIP 和 SHA-256。微信打包只更新 ZIP 和摘要，保留开发者工具当前打开的目录。Windows 整包运行 `tower.exe`，保留同目录的 PCK 与 DLL。Linux ZIP 保留可执行位。Android 目录只含可安装 APK，`_smoke.apk` 留在测试目录。空包体积测试见[测量说明](../tests/empty_sizes/readme.md)。

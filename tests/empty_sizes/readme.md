# 各平台空包测量

对照组只有空节点。框架组包含最小 Lin 状态、规则、绑定和启动服务。两组使用相同平台、引擎和分辨率，不读取示例游戏素材。结果在 `bin/empty_sizes/report.md`，逐文件摘要在同目录 `measurements.json`。

## 0.13.1 的 macOS 交叉导出

2026-12-18 在 Windows 上连续执行两次 `just build-mac`，两种归档均通过 Mach-O 架构和动态库内容检查。一次测量中，空场景 ZIP 为 27,597,033 字节，含 Lin 的 ZIP 为 28,060,477 字节，增量为 463,444 字节。归档未签名，未在 Mac 上运行。

## 0.12.0 历史结果

Godot 4.8 Standard 与 Lin 0.12.0，单位为字节。下面的 Web 数据是文件总大小，压缩传输量另见本机报告。Android 按 APK、macOS 按未签名 ZIP 计。

| 目标 | 空场景 | 最小 Lin 工程 | 增量 |
|---|---:|---:|---:|
| Windows x64 | 104546736 | 106905809 | 2359073 |
| Linux x64 | 75829944 | 78606492 | 2776548 |
| Android x86_64 | 27027918 | 29834313 | 2806395 |
| Android ARM64 | 25868756 | 29486162 | 3617406 |
| Web | 30354277 | 31275829 | 921552 |
| Web 2D | 24117375 | 25038927 | 921552 |
| 微信小游戏 | 5471471 | 6393714 | 922243 |
| macOS ARM64 | 27597030 | 27980525 | 383495 |

iOS ARM64 的 `libgame.a` 为 2734200 字节。该数值仅代表静态库。Web 2D 按文件用 Brotli 6 压缩后，空场景 6050694 字节，含 Lin 的工程 6249754 字节。

## 复测

在根目录执行，依赖与[平台验证](../../docs/validation.md)相同。完整复测会刷新空包测试输出，`just build-mac` 自动分段获取 Godot 4.8 模板中的 `macos.zip`，校验 SHA-256 后保存在 `bin/deps/templates/`，后续可直接复用。

```text
just build-empty windows
just build-bare windows
just measure
just report
```

`measure` 只统计两组均已导出的平台。完整构建和测量依次执行以下命令。`build-empty` 和 `build-bare` 不带参数时遍历各自支持的平台。`build-mac` 生成未签名的 ARM64 应用归档。iOS 仅计 Lin 静态库，不计作应用包大小。

```text
just build-empty
just build-bare
just build-mac
just measure
just report
```

测试源文件放在 `bin/empty_sizes/authored/empty_probe/`，框架组各目标在 `bin/games/empty_probe/`。`games/` 中存在同名真实项目时，先停止测量并选用隔离工作区。

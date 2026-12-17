# 各平台空包测量

对照组只有空节点。框架组包含最小 Lin 状态、规则、绑定和启动服务。两组使用相同平台、引擎和分辨率，不读取示例游戏素材。结果在 `artifacts/empty_sizes/report.md`，逐文件摘要在同目录 `measurements.json`。

在根目录执行，依赖与[平台验证](../../docs/validation.md)相同。完整复测会刷新空包测试输出，复用本机的 `thirdpart/templates/macos.zip`。此文件是固定版本的 Godot 4.8 macOS 导出模板，脚本会检查 SHA-256。没有该模板时可以先测单个平台。

```powershell
python -B -m tests.empty_sizes.build_empty windows
python -B -m tests.empty_sizes.build_bare windows
```

完整构建和测量依次执行以下命令。`build_empty` 和 `build_bare` 不带参数时遍历各自支持的平台。`build_mac` 生成未签名的 ARM64 应用归档。iOS 仅计 Lin 静态库，不计作应用包大小。

```powershell
python -B -m tests.empty_sizes.build_empty
python -B -m tests.empty_sizes.build_bare
python -B -m tests.empty_sizes.build_mac
python -B -m tests.empty_sizes.measure
python -B -m tests.empty_sizes.report
```

测试源文件放在 `artifacts/empty_sizes/authored/empty_probe/`，框架组各目标在 `artifacts/games/empty_probe/`。`games/` 中存在同名真实项目时，先停止测量并选用隔离工作区。

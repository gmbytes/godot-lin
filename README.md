# Godot Lin

用 [Lin](https://github.com/mogud/lin) 写游戏逻辑，用 Godot 4.8 Standard 做场景、输入和渲染。通过同一套 Godot.Lin 接口连接原生 C API 或 WebAssembly 宿主，无需 .NET。

仓库只带一个可玩示例 [Tower · 苔光防线](examples/tower/)。在同一场战斗中切换「初始」「花期」「盛放」，可以观察伤害、奖励与界面的变化，同时保留当前波次、金币和场上单位。

![Tower 在 Windows 上运行，第一波战斗中切换至花期规则](docs/images/tower_windows.png)

*Windows 实机运行截图。切换至「花期」后，风羽枭的伤害变为 18。*

<details>
<summary>查看 Android 运行截图 · 雷电模拟器</summary>

![Tower 在雷电 Android x86_64 模拟器中切换至盛放规则](docs/images/tower_android.png)

</details>

## 快速运行 Tower

在 Windows x64 上安装 **Python 3.12（64 位）、Git 和 curl.exe**，然后打开 PowerShell。首次初始化需要联网。

```powershell
git clone https://github.com/gmbytes/godot-lin.git
cd godot-lin
.\setup.cmd
.\thirdpart\.venv\Scripts\python.exe game.py test tower
.\thirdpart\.venv\Scripts\python.exe game.py run tower
```

[setup.cmd](setup.cmd) 在 [thirdpart/](thirdpart/README.md) 下建立独立 Python 环境，安装依赖，准备 Godot 4.8 Standard、Lin 0.11.0 和指定版本的 Tower，最后检查工程结构与 API 绑定。重复运行会复用已校验的文件。只开发自己的游戏时用 `.\setup.cmd --core` 跳过 Tower。

后文的 `python` 指项目环境里的解释器。在当前 PowerShell 中运行 `.\thirdpart\.venv\Scripts\Activate.ps1` 即可简写。也可像上面一样直接使用解释器路径，无需激活环境。

| 操作 | 按键 |
|---|---|
| 查看操作说明 | F1 |
| 自动演示 8 波战斗 | F2 |
| 打开调试面板 | F3 |
| 切换规则、回滚 | F5、F6 |
| 查看战报 | H |

要用 Godot 编辑器修改场景，先执行 `python game.py build tower`，再打开 [examples/tower/godot/project.godot](examples/tower/godot/project.godot)。

## 创建自己的游戏

```powershell
python game.py new forest_run
python game.py test forest_run
python game.py run forest_run
```

新项目来自[起步模板](framework/templates/starter/)，写入 `games/forest_run/`。它拥有独立的包名、游戏状态、资源、测试和签名密钥，不依赖 Tower。

| 目录 | 用途 |
|---|---|
| [examples/tower/](examples/tower/) | 示例的 Lin 业务、场景、资源与测试 |
| [framework/fixed/](framework/fixed/) | Godot.Lin 绑定、启动、状态、资源和通用服务 |
| [framework/platforms/](framework/platforms/) | 原生、Web、微信等运行后端和导出配置 |
| [thirdpart/](thirdpart/README.md) | 外部依赖的来源、版本、校验和及本机安装目录 |
| [tools/](tools/) · [tests/](tests/) | 编译、导出、发布和回归测试 |
| `artifacts/` | 本机构建输出、微信导入工程和报告，Git 忽略 |
| `data/` | 本机参考资料，Git 忽略，构建不依赖此目录 |

## 平台与更新能力

| 平台 | 验证范围 | 规则更新 |
|---|---|---|
| Windows x86_64、Linux x86_64 | Windows 和 WSL 运行 | 累计 Lin 字节码补丁 |
| Android x86_64、ARM64 | 雷电模拟器，ARM64 使用转译 | 开发包支持字节码补丁 |
| Web、Web 2D | Chrome 运行 | 包内预置规则 |
| 微信小游戏 | Node、Chrome 和微信开发者工具模拟器 | 包内预置规则 |
| iOS、macOS ARM64 | 交叉编译和链接检查，尚未在 Apple 设备运行 | 包内预置规则 |

原生开发包可以在运行中应用签名的 `game.lbc`。Web、微信和 Apple 目标只接收资源更新，新增规则需重新导出固定包。平台工具、实测范围和限制见[验证手册](docs/validation.md)。

```powershell
python game.py live tower
python game.py updates tower
python game.py preview tower -p web-2d
python game.py preview tower -p wechat
```

Web 预览会打印本地网址。按 Ctrl+C 结束服务。微信开发者工具选择「小游戏 → 导入」，打开 `artifacts/devtools/wechat/tower/`。再次同步会保留本地 AppID 和开发者工具配置。

## 工程文档

[目录规划](docs/layout.md) · [移植指南](docs/porting.md) · [热更新设计](docs/plans/godot_lin_hot_update.md) · [命名规范](docs/naming.md) · [微信小游戏](docs/wechat.md) · [空包测量](tests/empty_sizes/readme.md)

执行 `python game.py --help` 查看命令，使用 `python game.py paths tower -p wechat` 定位产物。可用 [VS Code 工作区](godot_lin.code-workspace) 隐藏缓存和生成副本。

## 许可证

本仓库原创代码采用 [Apache License 2.0](LICENSE)。[Tower 上游](https://github.com/mogud/tower)、Godot、Lin、微信插件和字体各自保留原有权利及许可。仓库没有打包上游 Tower 源码或游戏二进制。详见[第三方声明](docs/third_party.md)。

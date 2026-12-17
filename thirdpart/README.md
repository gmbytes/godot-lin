# 第三方依赖

[dependencies.json](dependencies.json) 集中记录下载地址、版本、Git 提交和摘要。[requirements.txt](requirements.txt) 固定 Python 包版本。它们和本说明一起纳入 Git，本地安装内容、下载缓存和嵌套 Git 仓库全部忽略。

在仓库根目录执行 [`.\setup.cmd`](../setup.cmd) 即可初始化 Windows x64 开发环境并准备 Tower。只准备通用框架用 `.\setup.cmd --core`。脚本同时检查 Python 依赖、目录结构和 Godot.Lin 绑定。按需重复执行，失败时先查看出错的步骤。

```powershell
.\setup.cmd
.\thirdpart\.venv\Scripts\python.exe game.py test tower
```

已有独立 Python 3.12 环境时，也可以在该环境手工安装。第二条命令省略 `tower` 就只获取框架工具。

```powershell
python -m pip install -r requirements.txt
python game.py setup tower
python game.py check --api
```

| 本机子目录 | 由谁准备 |
|---|---|
| `.venv/` | `setup.cmd` 建立的 64 位 Python 3.12 虚拟环境，安装 `requirements.txt` 中的包。 |
| `godot/` | `setup` 获取 Godot 4.8 Standard 的 Windows 编辑器和控制台程序，校验下载包与两个可执行文件。 |
| `toolchains/` | `setup` 解压 Lin 0.11.0。Android SDK 默认放在 `toolchains/android_sdk/`，也可用 `LIN_GAME_SDK` 指定外部安装。 |
| `sources/` | 按需检出 Tower、Lin 编译器源码和 Godot Mini Game 插件。编译器补丁和微信适配应用到临时副本。 |
| `templates/` | 下载并校验 Godot 的各平台标准导出模板。空包实验用的 `macos.zip` 也放在这里。 |
| `downloads/` | SDK 归档和生成中文字体子集时所用的原始字体。 |

首次运行需要 Git、Python 3.12 和 `curl.exe`。Godot 与 Lin 的归档均在通过校验后使用。已有文件摘要不符时，先备份本机改动，再检查归档来源。不要把自己的签名证书或私钥放在依赖目录。

自建 Web 2D 和微信引擎模板是编译产物，放在 `artifacts/templates/compact_2d/`。Android、Web 和 Apple 的额外环境见[平台验证](../docs/validation.md)，有关许可见[第三方声明](../docs/third_party.md)。

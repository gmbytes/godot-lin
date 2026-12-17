# 第三方依赖

[dependencies.json](dependencies.json) 集中记录下载地址、版本、Git 提交和摘要。[requirements.txt](requirements.txt) 固定 Python 包版本。它们和本说明一起纳入 Git，本地安装内容、下载缓存和嵌套 Git 仓库全部忽略。

```powershell
python -m pip install -r requirements.txt
python game.py setup
python game.py setup tower
```

命令从仓库根目录执行。`setup` 准备 Windows x64 开发环境。`setup tower` 另外获取示例的上游仓库，第一次使用可以直接执行这一条。新建的独立游戏无需下载 Tower。

| 本机子目录 | 由谁准备 |
|---|---|
| `godot/` | `setup` 获取 Godot 4.8 Standard 的 Windows 编辑器和控制台程序，校验下载包与两个可执行文件。 |
| `toolchains/` | `setup` 解压 Lin 0.11.0。Android SDK 默认放在 `toolchains/android_sdk/`，也可用 `LIN_GAME_SDK` 指定外部安装。 |
| `sources/` | 按需检出 Tower、Lin 编译器源码和 Godot Mini Game 插件。编译器补丁和微信适配应用到临时副本。 |
| `templates/` | 下载并校验 Godot 的各平台标准导出模板。空包实验用的 `macos.zip` 也放在这里。 |
| `downloads/` | SDK 归档和生成中文字体子集时所用的原始字体。 |

首次运行需要 Git、Python 3.12 和 `curl.exe`。Godot 与 Lin 的归档均在通过校验后使用。已有文件摘要不符时，先备份本机改动，再检查归档来源。不要把自己的签名证书或私钥放在依赖目录。

自建 Web 2D 和微信引擎模板是编译产物，放在 `artifacts/templates/compact_2d/`。Android、Web 和 Apple 的额外环境见[平台验证](../docs/validation.md)，有关许可见[第三方声明](../docs/third_party.md)。

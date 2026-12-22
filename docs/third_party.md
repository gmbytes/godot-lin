# 构建依赖与第三方声明

本仓库原创框架、示例和工具采用 [Apache License 2.0](../LICENSE)。[依赖清单](../plugins/third-party/dependencies.json)记录外部版本和校验值。发布时需随实际使用的组件附带相应的许可及声明。

| 组件 | 用途 | 许可与来源 |
|---|---|---|
| Godot 4.8 Standard | 编辑器、Windows 与各平台导出模板 | [引擎许可](https://github.com/godotengine/godot/blob/4.8-stable/LICENSE.txt) 和 [第三方声明](https://github.com/godotengine/godot/blob/4.8-stable/COPYRIGHT.txt) |
| Lin 0.19.4 | 编译工具和游戏。[宿主链接工具](../tools/linker/host.lin) 使用同一固定提交的后端模块 | [发布包](https://github.com/linlang-dev/lin/releases/tag/0.19.4) 与 [Apache License 2.0](https://github.com/linlang-dev/lin/blob/0.19.4/LICENSE) |
| godot-lin-binding | 全平台共用的无 GC 绑定和 Lin 生成器 | [独立仓库](https://github.com/gmbytes/godot-lin-binding) 与 [许可](../plugins/godot-lin-binding/LICENSE) |
| godot-lin-for-mini-game | 可选微信小游戏导出插件，Lin 编译，包含宿主 JS | [独立仓库](https://github.com/gmbytes/godot-lin-for-mini-game) 与 [许可](https://github.com/gmbytes/godot-lin-for-mini-game/blob/main/LICENSE) |
| Noto Sans SC | [Tower 示例](../examples/tower/)中内置的中文字体子集 | [原始字体](https://github.com/google/fonts/tree/main/ofl/notosanssc) 与[随附 SIL Open Font License](../examples/tower/godot/common/fonts/ofl.txt) |

工具版本与摘要见[依赖清单](../plugins/third-party/dependencies.json)。Web 引擎使用 [Emscripten](https://github.com/emscripten-core/emscripten)、[uv](https://github.com/astral-sh/uv) 和 Godot 上游的 [SCons](https://github.com/SCons/scons)。微信导出使用 [Brotli](https://github.com/google/brotli) 和 [WABT](https://github.com/WebAssembly/wabt)。字体裁剪使用 [HarfBuzz](https://github.com/harfbuzz/harfbuzz)。这些工具留在构建机。

自制游戏和 Tower 均不需要外部玩法仓库。签名私钥、开发证书、下载缓存不进入发布包。

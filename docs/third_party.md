# 构建依赖与第三方声明

本仓库原创框架、示例和工具采用 [Apache License 2.0](../LICENSE)。[依赖清单](../plugins/third-party/dependencies.json)记录外部版本和校验值。发布时需随实际使用的组件附带相应的许可及声明。

| 组件 | 用途 | 许可与来源 |
|---|---|---|
| Godot 4.8 Standard | 编辑器、Windows 与各平台导出模板 | [引擎许可](https://github.com/godotengine/godot/blob/4.8-stable/LICENSE.txt) 和 [第三方声明](https://github.com/godotengine/godot/blob/4.8-stable/COPYRIGHT.txt) |
| Lin 0.12.0 | 编译工具和游戏。ELF、Apple 的编译器补丁在 `framework/platforms/` | [发布包](https://github.com/mogud/lin/releases/tag/0.12.0) 与 [Apache License 2.0](https://github.com/mogud/lin/blob/0.12.0/LICENSE) |
| godot-lin-binding | 全平台共用的无 GC 绑定和 Lin 生成器 | [独立仓库](https://github.com/gmbytes/godot-lin-binding) 与 [许可](../plugins/godot-lin-binding/LICENSE) |
| godot-lin-for-mini-game | 可选微信小游戏导出插件，Lin 编译，包含宿主 JS | [独立仓库](https://github.com/gmbytes/godot-lin-for-mini-game) 与 [许可](https://github.com/gmbytes/godot-lin-for-mini-game/blob/main/LICENSE) |
| Noto Sans SC | [Tower 示例](../examples/tower/)中内置的中文字体子集 | [原始字体](https://github.com/google/fonts/tree/main/ofl/notosanssc) 与[随附 SIL Open Font License](../examples/tower/godot/fonts/ofl.txt) |

自制游戏和 Tower 均不需要外部玩法仓库。签名私钥、开发证书、下载缓存不进入发布包。

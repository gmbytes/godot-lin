# 构建依赖与第三方声明

本仓库原创框架、构建工具和集成代码采用 [Apache License 2.0](../LICENSE)。第三方内容各自保留原有许可。[依赖清单](../thirdpart/dependencies.json)记录外部版本和校验值。本机 SDK、上游仓库、开发证书、私钥和游戏二进制不纳入 Git。

| 组件 | 来源与用途 | 声明 |
|---|---|---|
| Godot 4.8 Standard | [4.8-stable](https://github.com/godotengine/godot/tree/4.8-stable)，官方原生模板与单线程 Web 模板。自建 2D 模板的改动保存在 `framework/platforms/web/build_engine.sh`。 | [引擎许可](https://github.com/godotengine/godot/blob/4.8-stable/LICENSE.txt) 和 [第三方声明](https://github.com/godotengine/godot/blob/4.8-stable/COPYRIGHT.txt) |
| Lin 0.11.0 | [0.11.0](https://github.com/mogud/lin/tree/0.11.0)。原生补丁调整共享库的初始化与链接、Apple 宿主入口和静态库运行时。对应文件放在 `framework/platforms/native` 和 `framework/platforms/apple`。 | [Apache License 2.0](https://github.com/mogud/lin/blob/0.11.0/LICENSE) |
| Tower | [选定提交](https://github.com/mogud/tower/tree/356c547aa85b5740ad656749af01275a463214ba)。只给 Tower 示范项目提供模拟逻辑和测试规则，构建时获取。 | 该提交仓库根目录没有独立 LICENSE 文件。演示产物仅用于本地验证，发布前先确认相关权利。新游戏模板没有引入 Tower。 |
| Godot Mini Game | [选定提交](https://github.com/AnranS/godot_for_minigame/tree/7167d4261b5281f75bb4c8006cb7801911e984d0)。只在微信导出时使用，工程内修改见 `tools/exporters/wechat/adapter.py`、`framework/platforms/wechat/event_targets.js` 和 `tools/exporters/wechat/exporter.py`。 | [插件许可](https://github.com/AnranS/godot_for_minigame/blob/7167d4261b5281f75bb4c8006cb7801911e984d0/LICENSE) 和 [第三方声明](https://github.com/AnranS/godot_for_minigame/blob/7167d4261b5281f75bb4c8006cb7801911e984d0/addons/godot_mini_game/THIRD_PARTY_NOTICES.md) |
| Noto Sans SC | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/notosanssc) 的子集。`examples/tower/tools/font.py` 负责重新生成和校验。 | [SIL Open Font License](https://github.com/google/fonts/blob/main/ofl/notosanssc/OFL.txt)，源码中附有[字体许可证](../examples/tower/godot/fonts/ofl.txt)。 |

`data/GameFramework` 和 `data/lin-godot` 是本机设计参考，不作为运行库或源码包内容。引擎模板、开发密钥和平台工具链保留在本机开发环境中。

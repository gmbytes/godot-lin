# 工作区目录规划

日常只需要先选一个游戏，再选一个目标平台。以 Tower 微信版为例，运行 `just paths tower -p wechat` 查看这台机器上的实际位置。命令会标出还没生成的目录。

```text
godot-lin/
├── justfile                 工作区命令入口
├── plugins/                 扩展与第三方库
│   ├── godot-lin-binding/   Lin 绑定与生成器（Git 子模块）
│   ├── godot-lin-for-mini-game/  独立微信导出插件（Git 子模块）
│   └── third-party/         依赖清单、第三方库源码与许可证
├── examples/tower/          仓库内唯一的游戏示例
├── games/                   自建游戏，首次执行 new 时创建
├── framework/               所有游戏共用
│   ├── bindings/            Godot 调用、绘制与句柄，Lin NoGC
│   ├── game/                随包发布的共享游戏运行时
│   │   ├── bootstrap/       应用生命周期
│   │   ├── resources/       清单、缓存、加载和 updates/ 更新事务
│   │   ├── rules/           规则包编译配置
│   │   ├── services/        会话、队列、输入、网络、音频等
│   │   ├── state/           存档与设置
│   │   └── ui/              公共页面、components/、internal/ 和 assets/
│   ├── host/                原生和 Web 入口、会话、配置与规则切换
│   ├── platforms/           引擎模块、工具链补丁与导出配置
│   ├── features.json        共享能力与依赖清单
│   └── lin.toml             游戏宿主编译配置
├── tools/                   构建、导出和发布
├── tests/                   共用验证程序
├── docs/                    工程手册与架构计划
├── data/                    只供参考的外部工程
├── keys/                    本机签名密钥，单独备份
└── bin/                     本机产物和验证工程
```

[游戏源码指南](porting.md)说明每个游戏的内部结构。示例和自建游戏共享同一套命令，ID 不能重名。根目录的 [justfile](../justfile) 编译本机工具，`godot_lin.code-workspace` 提供可选的精简视图。本机依赖、构建输出和参考资料都不进源码包。[plugins/third-party](../plugins/third-party/README.md) 中直接参与项目的第三方源码也会随源码包分发。引用的第三方仓库保留自己的目录与命名。

### 扩展、依赖和下载目录

- [godot-lin-binding](../plugins/godot-lin-binding/README.md) 是所有游戏使用的 Lin 绑定包。`just setup` 会补齐缺失的子模块。源码 ZIP 包含生成源码和生成器，可以直接构建。
- `plugins/godot-lin-for-mini-game/` 是独立发布的微信导出器。主仓库用 Git 子模块固定提交，运行 `just plugin` 时初始化。
- [plugins/third-party/](../plugins/third-party/README.md) 放依赖清单、直接参与构建且随项目维护的库源码和许可证。当前没有内置第三方库源码。
- `bin/deps/` 放自动下载或解压的 Godot、Lin SDK、导出模板和交叉编译用的源码。普通 Tower 开发执行 `just setup` 即可。

## 文件应该改在哪里

`framework/game/` 放所有游戏共享的随包运行时。游戏根目录指 `examples/tower/` 或 `games/<id>/`。游戏的 `game/` 保存随包代码，`hot/` 保存规则替换版本。`packages/fixed/` 是产物分类。

| 工作 | 源码位置 | 修改后怎么检查 |
|---|---|---|
| 改玩法和局内状态 | `game/features/<模块>/model.lin` 和 `model_*.lin` 写纯 Lin 业务，`game/state/` 定义状态和存档，`game/rules/` 放初始可替换规则 | `just test <id>`，有检查点时运行 `just replay <id>` |
| 替换游戏规则 | 游戏的 `game/rules/` 定义基线，`hot/<模块>/vNNNN.lin` 放该模块的完整替代源码，版本在 `game.json` 声明 | `just live tower`，详见[版本和发布](porting.md) |
| 更新配置、文案或贴图 | 游戏的 `resources/` 或导表工具生成的 `bin/config/data/` | [签发资源与验证恢复](updates.md) |
| 改一个游戏的界面 | `godot/features/<模块>/ui_*.tscn` 用 `@lin` 标记节点，同名 `game/features/<模块>/ui_*.lin` 刷新控件，可在 `controller.lin` 处理业务回调 | `just gen-view <id>`、`just test-editor <id>` |
| 改通用 UI、日志、事件、网络和下载 | [共享 UI](../framework/game/ui/) · [游戏服务](../framework/game/services/) | `just services tower`、`just check --blank` |
| 改启动、版本、资源或存档 | [game/bootstrap/](../framework/game/bootstrap/) · [game/resources/](../framework/game/resources/) · [game/state/](../framework/game/state/) | `just live <id>` 和 `just updates <id>` |
| 添加 Godot API | [生成配置](../plugins/godot-lin-binding/tools/bindgen/profile.lin)、[按需接口](../plugins/godot-lin-binding/tools/bindgen/host_api.lin)、[原生调用](../framework/bindings/ptrcall_native.lin)、[WASM 绑定生成](../plugins/godot-lin-binding/tools/bindgen/host_web.lin)与[宿主协议](../framework/platforms/web/lin_host.js) | `just generate`、`just check --api`、`just binding-all`、`just binding-scenes` |
| 处理微信宿主差异 | [平台脚本](https://github.com/gmbytes/godot-lin-for-mini-game)、[导出适配](../tools/workspace/src/wechat.lin) | `just test <id> -p wechat`，再用[开发者工具](wechat.md)验证 |
| 修改新游戏的最小文件 | [工程生成器](../tools/workspace/src/new_game.lin) | `just check --blank`，只影响之后新建的游戏 |

## 游戏宿主与框架的边界

### UI 哪些部分可以热更

以 Tower 为例，[页面控制器](../examples/tower/game/features/battle/controller.lin)调用 `rules.TouchRadius(61)`。[首版函数](../examples/tower/game/rules/game_ui.lin)返回 61，[版本 1](../examples/tower/hot/game_ui/v0001.lin) 返回 65。调整函数实现可以沿用原有场景和节点。新增按钮、改变节点绑定或修改函数签名都需要重新构建固定包。

框架的 [updates/](../framework/game/resources/updates/) 负责选择和校验发布版本，[游戏宿主](../framework/host/session.lin)协调规则和资源切换。补丁源码归各游戏的 `hot/` 管理。支持字节码的目标从同一基线生成累计 `game.lbc`。Web、微信与当前 Apple 目标只能切换包内已有规则和更新允许的资源。详见[平台与更新边界](updates.md)。

### 宿主和新建工程

[host/](../framework/host/) 随游戏编译，直接引用该游戏的 `Game` 类型与回调。构建时选择一个原生或 Web 入口，一个字节码或预置规则实现，再加上会话、配置与控制入口。[GameModuleSources](../tools/workspace/src/sources.lin) 为编译、诊断和编辑器提供同一份源码映射。结果放到 `bin/games/<游戏>/<目标>/source/src/`，不会复制到每个游戏的源码目录。

`just new` 写入空场景、入口、状态、基线规则和清单。场景直接引用框架 `UIRoot`。共享页面和主题来自 `framework/game/ui/assets/`，生成的 `godot/addons/godot_lin/` 目录由工具维护。[独立项目](framework.md#独立仓库)的游戏文件直接位于根目录，`thirdparty/godot-lin/framework.lock.json` 锁定框架。SDK、插件、工具与框架测试都恢复到 `thirdparty/godot-lin/`。

页面由同名场景和 Lin 文件配对，具体写法见[页面绑定](ui.md)。若构建提示旧生成目录仍在，先确认 `godot/framework/` 与 `godot/packages/` 中的 `.lin_generated` 标记和本地修改，再把标记过的旧目录移出 Godot 工程保留备份。新生成的共享场景在 `addons/godot_lin/ui/`，运行资源在 `addons/godot_lin/packages/`。

日常修改运行 `just test-editor tower`，验证语言服务、源码跳转和 Godot 调试断点。独立工程省略游戏名。游戏的 `tests/host/` 只放需要跟随宿主编译的检查回调，回放、布局和独立用例放在该目录之外。

## 构建过程

[工具目录说明](../tools/readme.md)列出各个工具的入口、用途和测试命令。

1. [项目描述](../tools/workspace/src/project.lin)读取游戏配置并计算目标路径。[构建工具](../tools/workspace/src/pipeline.lin)从游戏、框架和所选平台组装源码。
2. [导出工具](../tools/workspace/src/platforms.lin)按平台准备 Godot 工程。Windows 开发时同步到游戏自己的 `godot/`，其他导出在 `bin/games/<id>/<目标>/project/` 中完成。
3. [构建程序](../tools/workspace/src/catalog.lin)生成清单和累计补丁，再由[签名工具](../tools/workspace/src/release.lin)签署清单与版本指针。[打包入口](../tools/workspace/src/bundle.lin)只收集指定源码或固定包。
4. [运行时测试](../tests/runtime/)负责服务、热更新和恢复。[平台测试](../tests/platforms/)负责桌面、雷电、浏览器和微信。[空包测试](../tests/empty_sizes/readme.md)比较同一平台的空场景和最小框架。每个游戏的断言、操作坐标和输入数据随游戏维护。

共享代码不依赖某个示例的路径或名字。新增平台沿用同一套游戏源码、Godot.Lin、资源清单与版本系统。平台差异放在 `framework/platforms/` 和对应的导出器中。具体能力见[架构计划](plans/godot_lin_hot_update.md)。

## 本地文件按用途分开

| 相对于 `bin/` | 用途与保留规则 |
|---|---|
| `dist/<id>_<目标>/` | 最终的可运行目录、微信小游戏工程或可安装 APK。微信保留本机 AppID 和开发者工具设置。 |
| `dist/` | 桌面、Web 和微信的同名 ZIP、校验和以及源码包。`.state/` 保存目录同步摘要，保留导出目录时也要保留它。 |
| `games/<id>/<目标>/` | 当前基线、编译结果、平台工程和测试日志。发过补丁的基线与 `feed/` 要一起保留。 |
| `tools/` | just 使用 Lin 编译的本机工作区工具和微信导出器。 |
| `deps/` | Godot、Lin SDK、下载缓存、导出模板和交叉编译所需的源码。见[依赖说明](../plugins/third-party/README.md)。 |
| `cache/`、`godot-api/`、`templates/` | 本地校验标记、Godot 导出的接口描述、微信引擎处理结果。 |
| `editor/`、`tools/` | VS Code 编辑工程、源码映射、调试扩展与本机工具。生成副本不作为业务源码维护。 |
| `dist/updates/<游戏>/<架构与系统>/<渠道>/<构建摘要>/` | 离线验证并组装的 CDN 发布目录，按构建摘要区分热更新基线。 |
| `reports/`、`empty_sizes/` | 回归日志与空包对照实验。空包结果见本机 `bin/empty_sizes/report.md`。 |

根目录的 `bin/` 和 `keys/` 都由 Git 忽略。签名私钥保存在 `keys/games/<id>/dev_signing_key.pem`，Android 测试密钥库在 `keys/local-test.keystore`。第一次构建会为游戏生成开发私钥。构建和热更新测试从这里签名，不把私钥复制到验证工程。游戏只携带公钥和签名，已有安装包依赖对应私钥签出的后续更新。Android 密钥库只在首次导出 Android 包时生成。请单独备份 `keys/`。清理 `bin/` 前保留仍需维护的基线、更新源和微信个人配置。

```text
bin/games/<id>/<目标>/
├── packages/
│   ├── fixed/              固定程序、导出工程或 Apple 链接输入
│   ├── hot/v0001/game.lbc  支持字节码的目标生成累计补丁
│   ├── resources/          按逻辑 ID 整理的资源
│   ├── manifest.json       本次构建的内容清单
│   └── manifest.sig        清单签名
├── feed/                   patch 生成的更新源，只对外提供这个目录
├── source/  modules/       临时 Lin 编译输入
└── project/                按目标生成的 Godot 工程
```

原生 Windows、Linux 和 Android 开发包支持 LBC。Web、微信和 Apple 使用预编译规则，外部更新限资源。Apple 当前只验证交叉编译和链接输入。各目标的构建、运行和设备验证分别记录在[验证手册](validation.md)。

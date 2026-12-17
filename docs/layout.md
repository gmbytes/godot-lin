# 工作区目录规划

日常只需要先选一个游戏，再选一个目标平台。以 Tower 微信版为例，运行 `python game.py paths tower -p wechat` 查看这台机器上的实际位置。命令会标出还没生成的目录。

```text
godot-lin/
├── setup.cmd                Windows 首次初始化与依赖检查
├── game.py                  命令入口
├── examples/tower/          仓库内唯一的游戏示例
├── games/                   自建游戏，首次执行 new 时创建
├── framework/               所有游戏共用
│   ├── fixed/               运行时、API 绑定和服务
│   ├── platforms/           各平台启动、宿主和导出配置
│   └── templates/starter/   新项目的初始内容
├── tools/                   构建、导出和发布
├── tests/                   共用验证程序
├── docs/                    工程手册与架构计划
├── thirdpart/               依赖清单和本机 SDK、模板及上游仓库
├── data/                    只供参考的外部工程
└── artifacts/               本机产物、密钥和验证工程
```

[游戏源码指南](porting.md)说明每个游戏的内部结构。示例和自建游戏共享同一套命令，ID 不能重名。根目录的 [setup.cmd](../setup.cmd) 使用 `requirements.txt` 准备 Python 环境，`godot_lin.code-workspace` 提供可选的精简视图。本机依赖、构建输出和参考资料都不进源码包。Git 仅跟踪 [thirdpart](../thirdpart/README.md) 中的清单、依赖版本与说明。引用的第三方仓库保留自己的目录与命名。

## 文件应该改在哪里

下表的游戏根目录指示例 `examples/tower/` 或自建游戏 `games/<id>/`。

| 工作 | 源码位置 | 修改后怎么检查 |
|---|---|---|
| 改游戏初始规则、局内状态 | 游戏目录下的 `fixed/` | `python game.py test <id>` |
| 增加一版规则、配置或贴图 | 游戏目录下的 `hot/`、`resources/` 和 `game.json` | [版本和发布](porting.md) |
| 改一个游戏的界面 | 游戏目录下的 `godot/` 负责场景和输入，`fixed/game_rules_base/game_ui.lin` 负责初始行为 | `python game.py run <id>` |
| 改所有游戏的 UI、日志、事件、网络、下载或调试 | [game_services/](../framework/fixed/game_services/) 与 [Lin 服务接口](../framework/fixed/godot_lin/runtime/services.lin) | `python game.py services <id>` |
| 改启动、版本、资源或存档 | [game_bootstrap/](../framework/fixed/game_bootstrap/) · [game_resources/](../framework/fixed/game_resources/) · [game_state/](../framework/fixed/game_state/) | `python game.py live <id>` 和 `python game.py updates <id>` |
| 添加 Godot API | [生成器](../framework/fixed/godot_lin/generator/generate.py)、[原生后端](../framework/platforms/native/) 与 [Web 后端](../framework/platforms/web/) | 重新生成绑定，再执行 `python game.py check --api` |
| 处理微信宿主差异 | [平台脚本](../framework/platforms/wechat/)、[导出适配](../tools/exporters/wechat/) | `python game.py test <id> -p wechat`，再用[开发者工具](wechat.md)验证 |
| 修改新游戏默认内容 | [starter/](../framework/templates/starter/) | `python game.py check --starter`，只影响之后新建的游戏 |

## 构建过程

1. [项目描述](../tools/project.py)读取游戏配置并计算目标路径。[构建工具](../tools/build/)从游戏、框架和所选平台组装源码，按需读取游戏自己的上游声明。
2. [导出工具](../tools/exporters/)按平台准备 Godot 工程。Windows 开发时同步到游戏自己的 `godot/`，其他导出在 `artifacts/games/<id>/<目标>/project/` 中完成。
3. [发布工具](../tools/release/)签名资源清单、生成累计规则补丁和版本指针。[打包入口](../tools/bundle.py)只收集指定源码或固定包。
4. [运行时测试](../tests/runtime/)负责服务、热更新和恢复。[平台测试](../tests/platforms/)负责桌面、雷电、浏览器和微信。[空包测试](../tests/empty_sizes/readme.md)比较同一平台的空场景和最小框架。每个游戏的断言、操作坐标和输入数据随游戏维护。

共享代码不依赖某个示例的路径或名字。新增平台沿用同一套游戏源码、Godot.Lin、资源清单与版本系统。平台差异放在 `framework/platforms/` 和对应的导出器中。具体能力见[架构计划](plans/godot_lin_hot_update.md)。

## 本地文件按用途分开

| 相对于 `artifacts/` | 用途与保留规则 |
|---|---|
| `dist/` | 可交付 ZIP、APK、校验和与说明。已有解压目录不会自动更新。 |
| `devtools/wechat/<id>/` | 微信开发者工具固定导入位置，保留个人配置。`.state/` 在游戏目录外记录上次同步的文件摘要。 |
| `games/<id>/<目标>/` | 当前基线、编译结果、平台工程和测试日志。发过补丁的基线与 `feed/` 要一起保留。 |
| `keys/` | 本机测试签名材料。`games/<id>/` 下按游戏隔离，Android 测试证书单独存放。单独备份，禁止外发。 |
| `cache/`、`godot-api/`、`templates/` | 本地校验标记、Godot 导出的接口描述、自建 2D 引擎模板。标准导出模板和 SDK 见 [thirdpart/](../thirdpart/README.md)。 |
| `reports/`、`empty_sizes/` | 回归日志与空包对照实验。空包结果见本机 `artifacts/empty_sizes/report.md`。 |
| `archive/` | 历史实验、迁移前快照和旧新路径对照，仅供追溯。 |

```text
artifacts/games/<id>/<目标>/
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

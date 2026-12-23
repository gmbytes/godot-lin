# 工具目录

从工程根目录用 `just --list` 查看命令。构建、导出、打包和发布只通过 [Just](../justfile) 调度。复杂操作用编译后的 Lin 工具实现。游戏专用工具随示例存放，例如 [Tower 波次校验](../examples/tower/tools/verify.lin)。

| 目录 | 职责 | 常用命令 |
|---|---|---|
| [just/](just/lin.just) | 主仓库和独立工程共用的 Lin 安装与摘要校验 | `just install` |
| [viewgen/](viewgen/src/generate.lin) | 从 Godot 场景的 `@lin` 分组和 Lin 回调生成 NoGC 视图、信号、导航入口与只读清单 | `just index tower`、`just gen-view tower`、`just validate tower` |
| [workspace/](workspace/src/main.lin) | 工作区工具入口，编译为 `bin/tools/workspace.exe` | `just setup --core`、`just check --api --blank` |
| [sdk/](sdk/standalone.just) | 独立仓库的 Just 命令和[恢复程序](sdk/bootstrap.lin)，校验锁文件、升级与回退 | `just test-sdk tower` |
| [editor/](editor/) | 源码映射、VS Code、诊断、进程内预览与调试 | `just test-editor tower`、`just dev tower --check` |
| [shared/](shared/) | [原生进程调用](shared/process/src/process.lin)及编辑器与测试共用的 JS 工具 | `just unit` |

## 构建工具内部

| 操作 | Lin 实现 | 输出 |
|---|---|---|
| 下载、校验和安装依赖 | [dependencies.lin](workspace/src/dependencies.lin) | `bin/deps/` |
| 创建独立游戏 | [new_project.lin](workspace/src/new_project.lin)、[sdk.lin](workspace/src/sdk.lin) | `just new <id> --output <目录>` 指定的工程根目录 |
| [验证和更新移出的游戏](../docs/porting.md#更新外部游戏) | [external_game.lin](workspace/src/external_game.lin) | `just update-framework ../my_game` 可指定独立工程根目录或含 `game.json` 的目录，默认隔离验证，报告写入 `bin/reports/framework/<id>/` |
| 选择游戏 API 与编译 | [api.lin](workspace/src/api.lin) 选择类，[统一绑定生成器](../plugins/godot-lin-binding/tools/bindgen/) 输出原生和 WASM 接口，[pipeline.lin](workspace/src/pipeline.lin) 组装固定层 | `bin/godot-api/`、`bin/games/` |
| 绑定性能对照（主仓库） | [调度与采样](workspace/src/bench_api.lin)、[隔离场景、报告与复核程序](https://github.com/gmbytes/godot-lin/tree/main/tests/bench_api) | `just bench-api --dotnet` 写入 `bin/reports/perf/bindings/`，`just bench-api --verify` 复核最近的正式报告 |
| 构建 LinHost 引擎 | [web_engine.lin](workspace/src/web_engine.lin)、[Web 构建配方](../framework/platforms/web/build_engine.just) | `bin/deps/templates/` |
| 导出各平台 | [platforms.lin](workspace/src/platforms.lin)、[mini.lin](workspace/src/mini.lin)、[wechat.lin](workspace/src/wechat.lin)、[dist.lin](workspace/src/dist.lin) | `bin/dist/` 下可运行或可导入的工程 |
| 检查动态库与静态链接 | [elf.lin](workspace/src/elf.lin)、[apple.lin](workspace/src/apple.lin) | ELF 检查和 Apple 链接报告 |
| 归档源码、可玩包和 SDK | [bundle.lin](workspace/src/bundle.lin)、[archive.lin](workspace/src/archive.lin)、[sdk.lin](workspace/src/sdk.lin) | ZIP、SHA-256 和 SDK 锁文件 |
| 生成及验证更新 | [release.lin](workspace/src/release.lin)、[crypto.lin](workspace/src/crypto.lin)、[feed.lin](workspace/src/feed.lin) | 已签名更新和离线发布目录 |

`just export` 准备最终工程，`just bundle` 归档已有产物。微信压缩包从校验过的固定包读取，个人 AppID 和开发者工具设置只保留在导入目录。本地开发密钥保存在 Git 忽略的 `keys/`，其他渠道使用工作区外的私钥。

新增独立工具请放在 `tools/` 下的专用目录，并补充根目录命令与测试。项目脚本约束见 [AGENTS.md](../AGENTS.md)，各平台环境见[验证手册](../docs/validation.md)。

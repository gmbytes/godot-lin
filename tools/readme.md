# 工具目录

在工程根目录运行 `just --list`。每个工具有独立目录，调用方式集中在 [justfile](../justfile)。游戏专用工具随游戏存放，例如 [Tower 的波次校验](../examples/tower/tools/verify.lin)。

| 目录 | 入口与职责 | 验证命令 |
|---|---|---|
| [workspace/](workspace/lin.toml) | [Lin 主程序](workspace/src/main.lin)负责初始化、建项、编译、导出和发布 | `just check --api --starter` |
| [sdk/](sdk/export.mjs) | 导出共享 SDK 与独立仓库，验证升级与回退 | `just test-sdk tower` |
| [editor/](editor/) | 源码映射、VS Code、诊断、进程内预览与延迟测量 | `just test-editor tower`、`just dev tower --check` |
| [bundle/](bundle/main.mjs) | 按清单生成源码包或指定游戏的可玩 ZIP，附带 SHA-256 | `just bundle` |
| [exporters/wechat/](exporters/wechat/exporter.mjs) | 准备模板，调用独立微信插件后检查产物、同步开发者工具目录 | `just plugin`、`just test tower -p wechat` |
| [exporters/apple/](exporters/apple/probe.mjs) | ARM64 链接与符号检查 | `just probe tower -p macos` |
| [release/](release/crypto.mjs) | 使用 Node 内置加密库签名和验证清单、更新指令 | `just updates tower` |
| [shared/](shared/) | Node 工具和测试共用的路径、进程、摘要与 ZIP 操作 | `just unit` |

## 导出和打包有什么区别

以 Tower 微信版为例，`just export tower -p wechat` 由 `workspace/` 组织编译和签名，`exporters/wechat/` 配合独立插件生成 `bin/dist/tower_wechat_wasm32/`。接着运行 `just bundle tower -p wechat`，`bundle/` 会从原始固定包生成同名 ZIP，排除导入工程中的个人配置。`shared/` 提供两者都会用到的文件操作和 ZIP 读写。`release/` 负责签名、验签、灰度发布和离线更新目录组装。本地测试密钥由 `keys/` 保管，其他渠道需要从工作区外提供私钥。

## Lin 构建程序

[workspace/src/](workspace/src/) 下的文件共同编译为 `bin/tools/workspace.exe`。命令行解析在 `main.lin`，项目和路径在 `project.lin`、`files.lin`，SDK 安装在 `dependencies.lin`。`editor.lin` 生成编辑工程，`api.lin` 按游戏配置生成扩展绑定。`pipeline.lin` 组装编译工程，`rules.lin` 处理规则版本，`catalog.lin` 生成更新清单。`platforms.lin` 和 `mini.lin` 负责导出，`dist.lin` 将各平台成品整理到 `bin/dist/`。`check.lin` 与 `empty.lin` 负责工程校验和空包对照构建。

新增独立工具时在 `tools/` 下建同名目录，补充根目录命令和测试。通用工具用游戏 ID 定位项目。每个游戏的玩法、素材和用例放在自己的目录中。工具链和额外环境见[验证手册](../docs/validation.md)。

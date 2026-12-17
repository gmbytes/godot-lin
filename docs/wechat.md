# 微信小游戏导出与验证

## 在本机开发

在项目根目录运行以下命令。把 `tower` 换成其他游戏的目录名即可。

```powershell
just plugin
just preview tower -p wechat
```

`just plugin` 仅首次或子模块更新后需要。它初始化 [godot-lin-for-mini-game](https://github.com/gmbytes/godot-lin-for-mini-game)，用本机 Lin 测试导出器。预览命令会重新导出、检查文件摘要与画布适配，再同步到 **`bin/dist/tower_wechat_wasm32/`**。首次在微信开发者工具中选择「小游戏 → 导入」，打开这个同时包含 `project.config.json`、`game.json` 和 `game.js` 的目录。以后继续使用同一个目录，执行命令后点「编译」即可。

- 首次导出默认用 `touristappid` 占位。在开发者工具里选择测试号和「不使用云服务」。也可在首次导出前通过 `LIN_GAME_WECHAT_APPID` 指定小游戏 AppID。
- 重新同步时保留本机 `project.config.json` 和 `project.private.config.json`，包括 AppID、基础库和开发者工具设置。要更换本地 AppID，请在开发者工具内调整。
- 目录结构相同时只替换有改动的生成文件，可保持工程打开。如果工具锁定了文件，先关闭工程再同步。工具拒绝接管已有的陌生目录，也会检查两份配置以外的本地改动。先备份改动，将有用的业务代码或适配改回源码，再重新同步。
- 首次迁移会从旧的 `bin/devtools/wechat/tower/` 受管工程读取两份配置，旧目录原样保留。请在开发者工具里重新导入一次新目录。另行解压的 ZIP 不会跟随同步。

## 为什么有两个 WASM 文件

| 文件 | 所在位置 | 职责 |
|---|---|---|
| `lin.wasm` | 主包 | Lin 编译的战斗逻辑、状态和预置规则 |
| `engine/godot.wasm.br` | 引擎分包 | Brotli 压缩的 Godot 引擎，负责场景、渲染和输入 |

小游戏入口 `game.js` 先通过 `WXWebAssembly` 初始化 Lin，再加载 `engine` 分包并启动 Godot。Godot 通过 [JavaScriptBridge](../framework/fixed/game_bootstrap/backend.gd) 访问 [Lin 宿主](../framework/platforms/web/lin_host.js)，按批次交换命令和状态。游戏场景和素材单独放在 `engine/godot.zip`。

这样可以复用 Godot 的单线程 Web 模板，修改游戏逻辑时无需重新编译引擎。代价是要初始化两个实例，跨模块调用也会产生数据转换和复制。两个文件都随小游戏一起发布。切换「花期」或「盛放」会选择内置规则，新增代码仍需重新导出和发布。

## 自动检查与打包

```powershell
just test tower -p wechat
just preview tower -p wechat --skip-build
just bundle tower -p wechat
```

第一条重新导出并在 Node、Chrome 检查。第二条直接同步已验证的导出物。第三条从原始构建产物打包，不带入开发者工具里的个人修改。仅需构建时用 `just export tower -p wechat`。依赖见[验证记录](validation.md)。

Chrome 先运行游戏自动测试，再执行导出的 `game.js`，用模拟微信 API 加载两个实际 WASM，等待首帧并回放 [Tower 触控步骤](../examples/tower/tests/touch.json)。这条路径能发现画布缺少 `parentElement` 导致 Godot 初始化输入法时报错等问题。Node 负责解压引擎，微信自身的分包加载、解压和设备兼容性仍需在开发者工具与手机上验证。

| 相对于 `bin/` 的目录 | 用途 |
|---|---|
| `dist/tower_wechat_wasm32/` | 开发者工具直接导入这个目录。 |
| `games/tower/wechat_wasm32/packages/fixed/` | 每次导出重建的原始文件，用来归档，隔离开发者工具的个人配置。 |
| `games/tower/wechat_wasm32/wechat_report.json` | 每个文件的 SHA-256、主包和分包大小。 |
| `games/tower/wechat_wasm32/web_test.log` | 自动战斗和结算断言。 |
| `games/tower/wechat_wasm32/wechat_game.log` | 小游戏入口、首帧、触控和规则切换日志，成功结束时输出 `WX_GAME_DONE`。 |
| `dist/tower_wechat_wasm32.zip` | 给其他人导入的全新工程。接收方解压到独立目录后导入。 |

## 在模拟器验收 Tower

1. 确认项目来源后编译。Tower 控制台应依次出现 `LIN_GAME_READY`、`TOWER_READY Web wasm32 lbc=false` 和 `LIN_GAME_DRAWN`。以实际画出战场和按钮可操作为准，加载进度到 100% 还不能说明首帧成功。
2. 点「演示」检查 8 波战斗和结算，或点「开始第 1 波」手动游玩。在战斗中点「花期」「盛放」「初始」，检查 `TOWER_PROFILE` 中的版本、伤害和奖励。这里切换的是预编译规则，外部更新限资源。

开发者工具从编辑区或工具栏切回模拟器时，首次点击有时没有传到游戏画布。先点一下模拟器空白区域使其获得焦点，再操作游戏。测试号、模拟器和桌面 Chrome 的结果都不能代替手机验收。

## 启动报错

| 报错 | 排查方法 |
|---|---|
| 找不到 `app.json`，环境显示 `mp` | 回到项目列表，选择「小游戏 → 导入」，使用小游戏测试号或小游戏 AppID，导入 `bin/dist/tower_wechat_wasm32/`。确认 `project.config.json` 的 `compileType` 为 `game`。不要导入 `bin/games/` 下的构建目录或补建 `app.json`。 |
| `crypto is not defined` | 更新导出插件，重新导出并编译。插件在启动前通过微信随机数接口准备 Godot 需要的随机字节。 |
| `Blob is not defined`，堆栈有 `_godot_js_display_window_icon_set` | 更新导出插件，重新导出并编译。小游戏适配会跳过浏览器标签图标和自定义鼠标图标。 |

使用 Git 获取更新后，在主仓库运行 `git submodule update --init -- plugins/godot-lin-for-mini-game`，再执行 `just preview tower -p wechat`。重新导出时请省略 `--skip-build`。

## 定位启动时的 querySelector 异常

Emscripten 6.0.12 的 `findEventTarget` 直接调用 `globalThis.document?.querySelector`。微信宿主可能已经提供了一个没有该方法的对象。可选链只会跳过空的 `document`，此时创建 WebGL 上下文仍会抛出异常。

[Lin 入口](../tools/workspace/src/mini.lin) 生成单独的 Godot 资源 ZIP，再将引擎、资源、Lin WASM 交给独立插件。插件内嵌的运行时把事件目标转到 `GameGlobal.__adapter.canvas`。标准模板保持原样。没有定制模板时会使用官方 Web 模板做本地验证。发布前要检查手机的 WASM 支持、Brotli 加载和实际分包大小。

如怀疑导入了旧包，用以下命令检查当前导出目录、项目类型和画布适配，再与开发者工具显示的路径对照。命令只读取文件。

```powershell
just wechat-targets tower
```

导出和打包都会检查同一份引擎 JS。若升级引擎或插件后出现 `Unexpected Godot loader`，检查新版引擎代码、导出脚本和对应测试，再更新版本匹配条件。不要在解压目录中手改 `js/libs/godot.js`。

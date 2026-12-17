# 微信小游戏导出与验证

## 在本机开发

在项目根目录运行以下命令。把 `tower` 换成其他游戏的目录名即可。

```powershell
python game.py preview tower -p wechat
```

命令会重新导出、检查文件摘要与画布适配，再同步到 **`artifacts/devtools/wechat/tower/`**。首次在微信开发者工具中选择「小游戏 → 导入」，打开这个同时包含 `project.config.json`、`game.json` 和 `game.js` 的目录。以后继续使用同一个目录，执行命令后点「编译」即可。

- 首次导出默认用 `touristappid` 占位。在开发者工具里选择测试号和「不使用云服务」。也可在首次导出前通过 `LIN_GAME_WECHAT_APPID` 指定小游戏 AppID。
- 重新同步时保留本机 `project.config.json` 和 `project.private.config.json`，包括 AppID、基础库和开发者工具设置。要更换本地 AppID，请在开发者工具内调整。
- 若开发者工具锁定文件，先关闭这个工程再同步。工具拒绝接管已有的陌生目录，也会检查两份配置以外的本地改动。先备份改动，将有用的业务代码或适配改回源码，再重新同步。
- 从 ZIP 解压的目录不会跟随同步。已经使用旧路径的机器需要重新导入一次新目录。若开发者工具出现信任提示，由使用者确认来源后操作。

## 自动检查与打包

```powershell
python game.py test tower -p wechat
python game.py preview tower -p wechat --skip-build
python tools/bundle.py tower -p wechat_wasm32
```

第一条重新导出并在 Node、Chrome 检查。第二条直接同步已验证的导出物。第三条从原始构建产物打包，不带入开发者工具里的个人修改。仅需构建时用 `python game.py export tower -p wechat`。依赖见[验证记录](validation.md)。

| 相对于 `artifacts/` 的目录 | 用途 |
|---|---|
| `devtools/wechat/tower/` | 本机验证，只导入这里。 |
| `games/tower/wechat_wasm32/packages/fixed/` | 每次导出都会重建。 |
| `games/tower/wechat_wasm32/wechat_report.json` | 每个文件的 SHA-256、主包和分包大小。 |
| `dist/tower_wechat_wasm32.zip` | 给其他人导入的全新工程。接收方解压到独立目录后导入。 |

## 在模拟器验收 Tower

1. 确认项目来源后编译。Tower 控制台应依次出现 `LIN_GAME_READY`、`TOWER_READY Web wasm32 lbc=false` 和 `LIN_GAME_DRAWN`。以实际画出战场和按钮可操作为准，加载进度到 100% 还不能说明首帧成功。
2. 点「演示」检查 8 波战斗和结算，或点「开始第 1 波」手动游玩。在战斗中点「花期」「盛放」「初始」，检查 `TOWER_PROFILE` 中的版本、伤害和奖励。这里切换的是预编译规则，外部更新限资源。

开发者工具从编辑区或工具栏切回模拟器时，首次点击有时没有传到游戏画布。先点一下模拟器空白区域使其获得焦点，再操作游戏。测试号、模拟器和桌面 Chrome 的结果都不能代替手机验收。

## 定位启动时的 querySelector 异常

Emscripten 6.0.12 的 `findEventTarget` 直接调用 `globalThis.document?.querySelector`。微信宿主可能已经提供了一个没有该方法的对象。可选链只会跳过空的 `document`，此时创建 WebGL 上下文仍会抛出异常。

微信导出入口 [tools/exporters/wechat/exporter.py](../tools/exporters/wechat/exporter.py) 在独立的构建副本中调用 [tools/exporters/wechat/adapter.py](../tools/exporters/wechat/adapter.py)。后者在插件写入文件摘要前装入 [framework/platforms/wechat/event_targets.js](../framework/platforms/wechat/event_targets.js)，使 Godot 与加载器使用同一个 `GameGlobal.__adapter.canvas`。特殊事件目标走适配器的 document 和 window，其他选择器仅在查询方法可调用时转交。标准 Web 模板和上游插件检出目录保持原样。

如怀疑导入了旧包，可把下方路径换成开发者工具中显示的工程目录。命令只读取文件。

```powershell
node tests/platforms/wechat_targets.js artifacts/devtools/wechat/tower
```

导出和打包都会检查同一份引擎 JS。若升级引擎或插件后出现 `Unexpected Emscripten event target resolver`，检查新版引擎代码、导出脚本和对应测试，再更新版本匹配条件。不要在解压目录中手改 `js/libs/godot.js`。

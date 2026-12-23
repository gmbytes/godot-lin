# 微信小游戏导出与验收

Tower 使用微信开发者工具的「小游戏」模式。导入 [项目根目录](../) 下的 **`bin/dist/tower_wechat_wasm32/`**，目录内应同时有 `game.js`、`game.json` 和 `project.config.json`。工具里显示的名称可以更改，定位工程以路径为准。其他游戏把命令里的 `tower` 替换为游戏 ID。

## 准备环境

在 Windows x64 安装 Git、just、Node.js 24 和微信开发者工具。在仓库根目录运行以下命令。

```text
just setup
just plugin
just web-engine compact_2d
just preview tower -p wechat
just wechat-targets tower
```

- `just plugin` 获取并验证[微信导出插件](https://github.com/gmbytes/godot-lin-for-mini-game)。使用 Git 更新项目时同步子模块。
- `just web-engine compact_2d` 检查带 LinHost 的 2D 引擎。首次由 Just 在 Windows 上编译引擎，已有匹配模板可以复用。详见[构建环境](validation.md)。
- `just preview` 生成普通包并同步本机目录。它不连接微信预览服务。首次在开发者工具的「小游戏 → 导入」中选择上述目录，以后在同一工程点「编译」。
- `just wechat-targets tower` 输出路径、项目名、Lin WASM 摘要前缀和 QA 包标记，校验游戏类型、受管文件、画布和 WebGL 适配。它无法查询微信账号的项目权限。

第一次可在开发者工具中选择小游戏测试号和「不使用云服务」。`touristappid` 只是占位值。可在首次导出前用 `LIN_GAME_WECHAT_APPID` 设置小游戏 AppID。对于已经导入的工程，请在开发者工具里修改本机 AppID。重新同步时保留 `project.config.json`、`project.private.config.json` 和本地基础库设置。

## 切换账号与处理权限

1. 关闭报错弹窗。点击左上角「微信开发者工具 → 切换账号」，也可从右上角头像打开个人中心。用有本项目开发权限的微信扫码登录。[工具界面说明](https://wdk-docs.github.io/wxadev-docs/devtools/page.html)
2. 再次打开同一目录。核对项目详情中的 AppID 与小游戏后台一致。切换微信登录账号不会自动切换项目 AppID。使用新账号的测试号时，在小游戏导入向导点 AppID 右侧的「测试号」，保持「不使用云服务」。只有 `touristappid` 占位符时无法真机调试。
3. 先用电脑工具栏的「预览」生成新二维码，在有效期内用同一个有权限的微信号扫码。真机调试用于连调控制台，检查触控和声音只需预览。换号后重新生成预览码。

| 现象 | 处理方式 |
|---|---|
| 电脑提示「登录用户不是该小程序的开发者」 | 检查登录账号和 AppID 的归属。请管理员在[微信公众平台](https://mp.weixin.qq.com/)找到对应小游戏的「管理 → 成员管理 → 项目成员」，为该账号配置开发权限。仅有体验权限无法执行真机调试。[小游戏项目说明](https://developer.cloud.tencent.com/article/1624204) |
| 手机扫码提示「暂无体验权限」 | 核对扫码微信和电脑登录微信。团队测试可由管理员配置体验成员，并提供对应的体验版二维码。预览码、体验版和真机调试分别核验。[成员与版本说明](https://wdk-docs.github.io/wxadev-docs/basic/release.html) |
| 手机显示「已连接」和白色「加载失败」页，日志中还有腾讯健康系统的未实名提示 | 先用扫码微信在官方小程序「腾讯健康系统」查询游戏实名认证状态，按页面指引由本人处理。通过后退出旧会话，重新扫普通预览码。[腾讯说明第 5.2 节](https://rule.tencent.com/rule/202605130004) |
| 提示缺少 `app.json`，环境显示 `mp` | 回到「小游戏 → 导入」，检查小游戏 AppID 和 `compileType=game`。导入正确的项目根目录，保留 `game.json`。 |

### 换账号后需要全新导入

如果新账号使用不同的小游戏或测试号，先在开发者工具中关闭旧项目，再运行下列命令。

```text
just device tower -p wechat --fresh
just wechat-targets tower
```

**`--fresh` 会重置该受管工程的本机 AppID 和两份开发者工具配置。** 它跳过历史配置迁移和构建机上的默认 AppID，重建后需要在「小游戏 → 导入」中重新选账号下的小游戏或测试号。未受管的目录、被手改的运行文件仍受保护。日常编译省略此参数，保留本机设置。

## 隔离的本机检查

如需保留开发者工具当前导入的工程，可先运行 `just test-sdk tower --wechat`。它使用 `bin/` 下的独立工程和本机已有的 `lin_compact_2d` 模板生成测试包，校验导出文件并在 Chrome 重放 QA 用例。不会上传文件、登录微信或修改主仓库 `bin/dist` 中的项目。完成后自动回收隔离工程。

## 手机验收

```text
just device tower -p wechat
just wechat-targets tower --simulate
```

第一条生成独立 QA 包并同步到相同的 `bin/dist` 工程。第二条核对导入目录与 QA 包逐文件一致，然后在 Chrome 运行实际的 Lin 和 Godot WASM。模拟 4 次启动、两次触控和声音播放、重复切后台和返回、主存档损坏后读备份。测试数据只在本地临时浏览器中使用。手机验收要在微信中单独完成。

在开发者工具点「编译」，等到战场和顶部 QA 状态栏出现，再点工具栏的「预览」。预览会通过微信服务传送运行文件。仅验证时无需点「上传」或提交审核。

| 操作 | 通过条件 |
|---|---|
| 手机扫码打开 | 看到战场、金币和「开始第 1 波」。在可见控制台中可核对 `LIN_GAME_READY game=tower`、`LIN_GAME_DRAWN game=tower`。 |
| 自动模式竖握启动，开波后向左右各横握两秒，回到竖屏 | 竖屏文字正向，卡片在下方。横屏出现两侧操作区。每次切换后按钮热区正确，同一局继续。 |
| 点「开始第 1 波」 | 第一波运行，触控数增加，音频和写入出现勾，实际听见短促的双音。音频勾只表示播放请求已交给音频通道。 |
| 切后台数秒再回来 | 「恢复」增加一次，同局战斗继续，仍能操作。日志中的两条 `DEVICE_LIFECYCLE` 在切换边界应有相同的 tick 和金币。 |
| 完全退出后重新启动同一版本 | 「读档」比刚才冷启动时增加 1。热返回只会增加「恢复」。QA 存档与通关记录分开。 |

在开发者工具切回模拟器后，若首次点击只让画布获得焦点，再点按钮。需要恢复普通版本时使用 `just preview tower -p wechat`。

### 方向和微信胶囊

Tower 选用[自动横竖屏](framework.md#自动横竖屏)。导出器在 `game.json` 写入 `deviceOrientation: "portrait"`，游戏用[加速度计](https://developers.weixin.qq.com/minigame/dev/api/device/accelerometer/wx.startAccelerometer.html)判断拿法并旋转画布。机顶向左时胶囊在左，机顶向右时在右。微信自己的弹窗和键盘遵循竖屏容器。只要固定横屏时，建项选择 `--orientation landscape`。

验收游戏按钮时先收起胶囊。点击后展开的服务提供方提示由微信绘制。游戏会[读取胶囊位置](https://developers.weixin.qq.com/minigame/dev/api/ui/menu/wx.getMenuButtonBoundingClientRect.html)避让，无法单独移动它。无传感器读数的开发者工具会显示正向竖排。更新验收包后重新编译并生成普通预览码，退出手机上一次预览后再扫新码。

### Lin 0.19.4 历史模拟记录

2026-12-22，`just test tower -p wechat` 在 Chrome 运行 Godot 与 Lin WASM，通过 186 项 Tower 检查、18 个 WASM 场景和 13 项触控检查。覆盖三种握持方向、胶囊、安全区和前后台恢复。打开背包、选择物品、旋转、使用并返回的截图位于 `bin/games/tower/wechat_wasm32/` 下的 `wechat_bag.png`、`wechat_item_detail.png` 和 `wechat_item_used.png`。

`just check --blank --orientation auto -p wechat` 验证无玩法空场景的首帧背景和方向切换。`just updates tower -p wechat` 验证含 Excel 数据表的签名资源更新、篡改拒绝、HTTP 重试和离线恢复。本轮未在微信开发者工具或真机上复验。

### Lin 0.19.0 模拟记录

`0.2.0-preview` 导出器会验证 WASM v1 文件头。工作区核对 `.godot-mini-game-export.json` 里的导出器名称、版本和加载器摘要。更换版本后先运行 `just export tower -p wechat`，旧输出不参与新版验收。

2026-12-20，`just test tower -p wechat` 在 Chrome 执行真实的 Lin 与 Godot WASM，Tower 通过 146 项检查。验证的操作包括竖屏和左右横屏切换、菜单胶囊避让、11 次触控检查及暂停恢复。`just updates tower -p wechat` 已验证签名资源更新和离线恢复。`just test-sdk tower --wechat` 通过 4 次启动、PCM 音频、存档及备份恢复检查。未验证新版手机外放及微信真机。

### Lin 0.16.1 验证记录

2026-12-19，微信与两个 Web 入口共用 `--opt=size`。运行 `just test tower -p wechat`，本机 Chrome 模拟通过 Tower 146 项检查、18 个 WASM 场景和 11 项触控检查，含长按后松开、再拖动建造。独立绑定场景通过 110 项。`just wechat-targets tower --simulate` 覆盖 4 次启动、2 轮触控、PCM 音频数据、前后台和存档备份恢复。另已验证资源更新重试、篡改拒绝和离线恢复。启动阶段需要的音频工作线程仅在浏览器验证目录准备，不加入小游戏包。

在微信开发者工具的竖屏模拟器里，拖动风羽枭到第一个地块，金币从 180 减到 120，建造一次。第一波击败 8 个敌人后，金币增至 192。重新启动后波次、触控归零，QA 读档从 0 增到 1。

在补齐提示文字的普通预览包中，手机测试者确认长按卡片有提示、拖动可建造、左右横握与竖握能切换、开波能听见双音、切后台返回可继续，重启后读档加 1。本次验收使用的 Lin WASM 摘要前缀为 `0c9622f97bc5`。音频外放由手机测试者核实，Chrome 模拟只检查 PCM 数据。

### Lin 0.16.0 模拟记录

2026-12-19，`just test tower -p wechat` 在本机 Chrome 模拟入口通过 144 项检查、18 个 WASM 场景和 10 项触控检查，覆盖安全区、旋转、暂停与恢复。`just updates tower -p wechat` 验证资源更新重试、篡改拒绝和离线恢复。`just test-sdk tower --wechat` 在隔离工程完成 4 次启动、2 次触控循环及存档备份恢复。新建竖屏模板另通过 36 项检查。

这些结果来自浏览器模拟。本轮未使用微信开发者工具或手机预览，实际音频、胶囊和后台切换仍需按上面的步骤验收。

### Lin 0.14.0 验收

2026-12-19，使用 `just device tower -p wechat` 生成验收包。自动版的 `lin.wasm` SHA-256 前 12 位为 `13c0feffe0e4`。开发者工具竖屏启动后，通过新的普通预览码在手机上确认正向竖排、左右横握切换和游戏操作。

同日较早的固定横屏版 `ad18b53f2a69` 在微信开发者工具 2.02.2612010 显示横屏战场并生成普通预览码。**手机扫码实测**确认可以开始第一波、听到双音、切后台后继续游戏，完全重启后 QA 读档计数增加 1。

在**本机 Chrome 模拟环境**中，`just wechat-targets tower --simulate` 覆盖 4 次启动、2 轮触控、PCM 音频数据、前后台切换和坏档恢复。`just test tower -p wechat` 通过 144 项检查、18 个 WASM 场景、WebGL 首帧、10 项触控和尺寸变化。横竖屏起步项目各通过 36 项。`just updates tower -p wechat` 验证 HTTP 重试、篡改拒绝、签名资源安装和离线恢复。

### Lin 0.13.1 模拟历史记录

在 Chrome 中运行 `just test tower -p wechat`，Tower 通过 130 项检查、18 个 WASM 场景、WebGL 首帧、10 项触控、尺寸变化及暂停恢复。触控回放从实际控件获取坐标，包含拖动卡片至空地、升级、切换规则和设置页。窗口变化覆盖 DPR 2、安全区和菜单胶囊。独立工程的 `just test-sdk tower --wechat` 另测四次启动与备份恢复。开发者工具和手机需要分别验收。

### Lin 0.12.0 普通预览历史记录

2026-12-18 在 Android 微信普通预览中，用户确认可以进入战场，读档大于 0，点第一波可听到双音，切后台再返回后继续运行。旧版已确认完全重启后读档加 1。新版 Chrome 回放另测了主档损坏后的备份恢复。`just updates tower -p wechat` 在本机模拟资源下载与持久化，不会上传项目或替换已打开的预览工程。

### 真机调试时区分微信日志和游戏日志

- 局域网模式要求手机能访问电脑选中的网卡。多网卡时先核对手机与电脑的 Wi-Fi 网段。若一直显示「等待进程」，检查调试窗口的网卡选择，或改用普通预览。
- 先查看微信返回的文字提示。若出现 `reportUserBehavior`，查找同一条记录中是否有明确的 `alertMsg`。只凭 `-31001`、红色日志、白页或「已连接」均不能判断原因。遇到实名拦截，先完成账号核验，再检查游戏画面。不要分享、粘贴或打开调试日志中的认证链接。
- 检查游戏日志时，调试台顶部 Filter 可以输入 `-wxapplib -exportkey -ticket -token`，只过滤当前显示。`[Eevee][circlecenter_mixed_circle]` 等信息可能来自微信内置页面。遇到 `getUserGrantInfo`、`gameTransfer:fail` 等提示时，分别核对 Godot 引擎输出、`LIN_GAME_DRAWN` 和手机画面。过滤后会隐藏微信侧的提示，需要查看时清空过滤条件。`LIN_GAME_DRAWN` 只证明绘制回调已执行。后台切换记录有 `tick=0` 时也要在开波后复测，确认战斗进度、金币和后续操作正常。
- 真机调试中勾选「使用工具端的 Storage」时，读写结果只能证明调试环境行为。另用普通预览在相同手机、相同微信和 AppID 下冷启动验收持久化。日志截图应遮住会话票据和登录链接。

## 入口、构建和打包

入口 `game.js` 先用 `WXWebAssembly` 加载主包中的 `lin.wasm`，再加载引擎分包 `engine/godot.wasm.br` 和场景资源 `engine/godot.zip`。Godot [LinHost 模块](../framework/platforms/web/lin_host/)通过 [WASM 宿主](../framework/platforms/web/lin_host.js) 驱动 Lin。Godot 负责场景绘制与控件输入，Lin 计算玩法状态并同步节点属性。微信版通过 `wx.onHide` 和 `wx.onShow` 去重处理暂停和恢复。规则切换选择包内预置版本，外部更新仅限资源。

```text
just test tower -p wechat
just bundle tower -p wechat
just patch tower -p wechat --version 2 --resources-only
just stage-update tower -p wechat
just packages tower -p wechat --require-feed
```

- `just test` 构建普通包，在 Node 和 Chrome 检查加载、战斗、[触控回放](../examples/tower/tests/touch.json)和恢复。Chrome 测试由 Node 解压引擎，微信客户端实际的分包加载和解压仍需实机检查。
- `just bundle tower -p wechat` 从已验证的普通固定包生成 `bin/dist/tower_wechat_wasm32.zip` 和摘要，保留开发者工具当前打开的 QA 目录。压缩包不复制该目录中的个人设置。若导出时显式提供了 AppID，分享前检查包中配置。
- 普通构建在 `bin/games/tower/wechat_wasm32/`，QA 构建在 `bin/games/tower/device/wechat_wasm32/`。目录内 `wechat_report.json` 记录文件摘要和体积，`wechat_game.log` 记录回放。普通包结束标志为 `WX_GAME_DONE`，QA 模拟结束标志为 `WX_QA_DONE`。离线更新目录由 `just stage-update` 生成，不上传 CDN。
- `just export tower -p wechat` 或 `just preview tower -p wechat --skip-build` 会把普通包同步到开发者工具。已有 QA 目录会随之切回普通版。首次迁移可以从 `bin/devtools/wechat/tower/` 的旧受管工程继承配置。构建工具保护未受管目录和个人修改，文件被锁定时先关闭项目。

## 启动报错

- 若看到旧版 `[Loader]`、`[Game] WeChat startup failed` 或 `document.querySelector is not a function`，先用 `just wechat-targets tower` 对照项目目录。旧解压包不会自动同步。Emscripten 的 `findEventTarget` 可能访问缺少选择器的微信宿主对象。当前插件把画布指向 `GameGlobal.__adapter.canvas`，检查用例会覆盖只读宿主和无 DOM 环境。
- 若出现 `crypto is not defined`、`Blob is not defined`，同步插件并重新导出。插件经微信接口准备随机数，跳过浏览器页签图标等操作。
- 若出现 `Unexpected Godot loader`，对照引擎生成代码、插件和 [WebGL 回归](../tests/platforms/wechat_targets.js) 修复源头，重新运行 `just web-engine compact_2d` 和 `just device tower -p wechat`。避免在导出目录里手改 `js/libs/godot.js`。

# 目录与文件命名规范

目录职责见[工作区目录规划](layout.md)。

## 规则

1. 自建目录和文件主名统一使用英文小写下划线 `lower_snake_case`。首字符为字母，其余为字母、数字和分词用的单个下划线。避免空格、连字符、连续下划线、尾部下划线和 Windows 保留名。
2. 游戏 ID 长度为 1 到 48 个字符，取自 `game.json` 中的 `product`。工作区的 ID 与 `examples/` 或 `games/` 下的目录名一致，独立工程的目录名可以自定。标题放在 `title`，可以独立本地化。Android 包名必须唯一。已经发布的 ID、包名和存档目录涉及兼容性，改名要同时准备迁移。
3. 逻辑模块使用 `Game.Battle`、`Godot.Lin` 等设计名。磁盘使用 `game_battle`、`godot_lin`。Lin 类型和公开方法为 PascalCase，局部变量沿用 Lin 惯例。Godot 节点名使用 PascalCase，场景文件使用 snake_case。跨平台资源引用严格匹配实际大小写。
4. 文件扩展名小写，允许复合后缀，如 `game.gdextension`、`project.config.json`。规则版本号十进制，至少补至四位，`v0001.lin` 对应版本 1。基线版本为 0，放在 `game/rules`。补丁产物为 `hot/v0001/game.lbc`。
5. 资源使用相对逻辑 ID，例如 `textures/star`。文件名、目录名跟随同一规范。同组不能以不同扩展名重用同一个 ID。
6. 引擎、SDK、外部仓库和插件保留上游名称。`plugins/`、`data/`、`keys/`、`bin/` 不参加自有源码检查。版本控制元数据、`.keep`、`.godot/`、编译缓存和标记过的同步目录按各自工具约定处理。
7. 工具约定的文件名保留原样，包括开源仓库的 `LICENSE`、`README.md`、`justfile` 和 VS Code 工作区后缀 `.code-workspace`。自有模块名仍遵守小写下划线规则。

背包模块统一使用 `bag`。玩法、界面控制器和场景目录均沿用这个名称。Lin 类型和 Godot 节点名按 PascalCase 写作 `Bag`。

世界根统一为 `SceneRoot`，屏幕根统一为 `UIRoot`。屏幕层使用 `UI` 前缀加用途名，保持从后向前的兄弟顺序。常驻主界面 `UIMain`、普通面板 `UIPanel`、高级浮层 `UIPopup`、模态弹窗 `UIModal`、透传提示 `UIFeedback`、独占界面 `UIExclusive`。业务代码通过[命名常量和挂载入口](framework.md#挂载位置)选择层，按项目定义控件名。

## 标准项目结构

```text
plugins/godot-lin-binding/ 独立子模块，Lin 包名为 godot
framework/bindings/        NoGC 引擎调用、句柄与绘制
framework/
  game/                    跨项目运行时
    bootstrap/             生命周期和暂停恢复
    ui/                    页面文件、components/、internal/、assets/
    rules/                 规则包编译配置
    state/                 存档读写与备份
    resources/             签名清单、缓存与更新事务
    services/              会话、消息队列和通用服务
  features.json            共用页面、事件和依赖清单
framework/platforms/
  native/  web/  android/  apple/  desktop/
framework/host/            按平台编入游戏的宿主源码
examples/tower/            仓库示例
games/<game_id>/           自建游戏，结构与示例相同
  game.json                标题、包名、版本和配置映射
  framework_rules.md       随建项复制的开发规范，可补充团队约定
  game/
    bootstrap/main.lin     游戏入口、命令分派
    common/                可选的模块间通用能力
    features/<模块>/       按业务命名，目录内按文件名区分职责
      model.lin            纯 Lin 规则与数据，可拆为 model_*.lin
      controller.lin       操作分派、数据提交与通知
      view_*.lin           场景同步
      ui_*.lin             同名页面的呈现、回调、订阅和布局辅助代码
    state/state.lin        会话数据
    rules/game_logic.lin   规则基线
  hot/game_battle/          首版只有 .keep，首次更新再增加 v0001.lin
  resources/
    config/  textures/  audio/  localization/
  godot/
    project.godot  main.tscn
    features/<模块>/       页面、场景及其专属美术
    common/                游戏的公共字体和主题
  tests/                   该游戏专用的输入和验证数据
tools/                     按工具划分目录，根目录保留 readme.md
  workspace/               Lin 构建工具，源码在 src/
  editor/                  Lin 语言服务、VS Code 插件和调试适配
  bundle/                  源码和可玩包归档
  sdk/                     独立项目导出、锁定版本与回退
  exporters/               各平台导出辅助工具
  release/                 签名、灰度决策和更新目录组装
  shared/                  共用文件与 ZIP 操作
tests/                     通用测试运行器
```

六个 `hot/` 目录一律保留。首版以 `.keep` 保留空目录。`game/rules/` 只放实际使用的初始函数。Tower 的战斗与地图在示例自己的 `game/features/` 中。背包域统一用 `bag`，如 `game/features/bag/` 与 `godot/features/bag/`。

## 日常检查

```powershell
just check
just check --api
```

第一条检查自有路径、大小写冲突、必需目录、入口文件、热更版本文件名、常见 Godot 资源引用、包名冲突、文档本地链接，以及编辑器同步目录的生成标记。第二条还会用本机引擎核对生成的 ABI 和场景接口。修改生成器后执行 `just generate` 重新生成。

不要在游戏目录下的 `godot/addons/godot_lin/` 编辑源码。构建时会按 `.lin_generated` 标记重新同步。未标记且同名的目录会触发保护性报错。

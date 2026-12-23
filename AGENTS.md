# 构建与发布约定

- 修改游戏前先阅读游戏开发规范及其项目补充约定。工作区游戏读取 `game.json` 同级的 `framework_rules.md`，独立工程读取 `thirdparty/godot-lin/framework_rules.md`。未附带规范的工程参照框架的 `docs/framework_rules.md`。框架升级时保留游戏自己的规范。
- 构建、打包、发布及工具安装统一由根目录 `justfile` 提供命令。拆分流程时使用 `.just`，独立工程生成的命令也遵守此规则。
- 项目自有脚本只使用 Just。禁止新增或内嵌 Shell、PowerShell、批处理、Python、Node.js 等构建或发布脚本。Just 每行直接调用工具，使用依赖、表达式和导出的参数组织任务。
- 文件处理、校验、签名、平台适配等复杂逻辑用编译后的 Lin 工具实现。外部程序按参数调用，禁止拼接命令解释器脚本。
- 升级 Lin 时直接将项目、插件、模板和测试迁移到依赖清单锁定的新版。删除旧版语法、编译器补丁和版本分支，不维护跨版本兼容层。
- 游戏运行时所需 JS、编辑器集成和自动化测试可以保留 JS。第三方库、编译器和游戏引擎可以使用它们自身的 Python 或其他工具链，保持上游文件原样，不在项目中维护这些脚本。
- 修改命令时同步更新使用文档和测试。下载、构建和验证产物放在 Git 忽略的 `bin/`，本地开发密钥保留在忽略的 `keys/`。
- 日常修改默认只验证编辑器。框架改动使用 `just test-editor tower`，工作区游戏使用 `just test-editor <id>`，独立工程使用 `just test-editor`。用户明确要求平台验证时，再运行指定平台的构建和测试。

## AI 编辑 UI

- 先读游戏的 `framework_rules.md` 第 4 节。编辑 `godot/features/<模块>/ui_<页面>.tscn` 和同名 `game/features/<模块>/ui_<页面>.lin`。需要游戏状态时再改该模块的 `controller.lin`。
- 节点保留语义名称，在节点头的 `groups` 数组追加 `"@lin"`。保留已有组、资源 ID、主题、容器和非目标节点。不要写死节点路径、手动重复连接信号或编辑生成物。
- 先读 `bin/games/<id>/generated/ui/manifest.json`。空工程可查 `signals`、`lifecycle` 和 `sharedPages`，已有页面看 `pages` 中的字段、回调和连接。编辑器索引会刷新清单。清单缺失、过期或刚改完源码时，运行 `just gen-view <id>` 核对差异，再运行 `just test-editor <id>`。独立工程的命令省略游戏 ID。
- 修改交互时优先在游戏的 `tests/host/editor_ui.lin` 复现操作，检查状态变化和页面释放。只验证了信号时，说明尚未检查实际触控位置与视觉结果。

# Godot-Lin 配置加载与热更新

**P0–P3 已实现。** Excel、导出器与服务器示例见同级 `godot-lin-config/plan.md`。这里说明游戏如何使用生成的客户端包。默认全量加载，在游戏中同步查表。开发热更新以完整配置版本为单位。P4 的远程增量下载和 P5 的按需加载单独规划。

## 1. 运行 Tower

工作区内的 `comm`、`godot-lin-config` 和 `godot-lin` 是同级目录。`comm/export.json` 可以一次保存目标，下面以测试工程为例。

```json
{
  "xlsx": "./xlsx",
  "client": "../godot-lin/examples/tower",
  "server": "../godot-lin-config/bin/server"
}
```

1. 在 `godot-lin-config` 下执行 `just export`。首次搭建且 `comm/xlsx` 为空、没有 `comm/export.json` 时，可先用 `just sample` 创建演示工作簿。已有策划表时使用自己的路径设置。
2. 在 `godot-lin` 下执行 `just dev tower`。普通运行用 `just run tower`。只有开发预览自动监听导出的配置。
3. 用 Excel 修改 `comm/xlsx/towers.xlsx` 的 D5，把风塔一级基础伤害从 12 调到 16，保存工作簿。在工具目录再次执行 `just export`。确认游戏日志出现 `TOWER_CONFIG damage=16`。手工演练后将 D5 恢复成 12 并再次导出，便于运行固定基线的回放测试。

```text
comm/xlsx/                   策划工作簿，每本一张逻辑表
  towers.xlsx
  upgrades.xlsx
  items.xlsx
godot-lin/examples/tower/    client 指向 game.json 所在目录
  game.json
  fixed/
    game_bootstrap/config_bridge.lin
    gameplay/battle/round.lin
  resources/config/          原有规则档位和主题 JSON
  bin/config/                导出工具管理，忽略提交
    lin.toml
    src/reader.lin
    src/tables.lin
    src/towers.lin
    src/upgrades.lin
    src/items.lin
    data/catalog.json
    data/towers.lcfg
    data/upgrades.lcfg
    data/items.lcfg
godot-lin-config/bin/server/
  config.json                服务器全部可见表，目标可改
```

普通游戏指向 `games/<id>` 或独立游戏的根目录。框架的 `bin/games/` 保存临时构建和平台产物，生成类型和数据归各游戏所有。清理游戏的 `bin/` 或重新检出后需恢复匹配的客户端制品或重新导出。运行中的正式包使用已签名的资源，无需访问开发目录或 Excel。

## 2. 新游戏接入

在 `game.json` 中加入以下配置。也可以写 `"config": {}` 使用全量加载。没有该字段的游戏使用原来的资源路径。

```json
{
  "config": {"load": "all"}
}
```

启用后，构建工具把 Lin 包作为 `cfg` 依赖挂载，宿主需要游戏提供以下接口。可参照 [Tower 启动](../../examples/tower/fixed/game_bootstrap/main.lin)、[游戏状态](../../examples/tower/fixed/game_state/state.lin) 和 [配置适配](../../examples/tower/fixed/game_bootstrap/config_bridge.lin)。

| 接入点 | 要求 |
|---|---|
| `Game.tables: ^cfg.Tables` | 每个游戏实例持有自己的当前快照。场景、界面和战斗共用，退出会话后释放 |
| `NewGame(root: godot.Node, tables: ^cfg.Tables) -> ^Game` | 宿主全量加载成功后调用。保存传入的表并初始化派生数据 |
| `ValidateTables(tables: ^cfg.Tables) -> Bool` | 校验业务必需键和语义。Tower 要求风、火、冰三种塔的 ID 都存在。失败阻止首次进入或拒绝候选更新 |
| `OnProfile(game, id, data)` | 使用当前表和当前档位规则重新计算伤害、奖励等派生值 |
| `OnConfigChanged(game: ^Game, oldRelease: String, newRelease: String)` | 版本提交后收到一次通知，刷新长期持有的 UI、数值副本和派生缓存 |

### 日常业务同步查表

```lin
if let .Some(item) = game.tables.items.Get(1002) {
    let price = item.price
}
if let .Some(tower) = game.tables.towers.Get(0) {
    let damage = tower.damage
}
```

- 类型和方法按 Lin 规范写成 `TowerTable`、`Get`、`Has`、`Count`、`All`。字段和参数使用 `camelCase`，例如 `game.tables.upgrades` 和 `row.towerId`。常量使用大写下划线。
- `Get` 返回可选的只读行，`.None` 只表示记录不存在。整数主键与字符串主键在编译时区分。`Has` 和 `Count` 直接读内存。`All` 复制列表，避免在每帧调用。
- 单行查询不会读盘、解析 JSON、调用 Godot 或等待网络。无需选同步或异步查询。游戏只在进入战斗、档位切换、重开或换表时构造 [Tuning](../../examples/tower/fixed/gameplay/battle/round.lin)。每次开火读取已计算的伤害。

## 3. P0–P2 的数据与运行时边界

| 阶段 | 行为 |
|---|---|
| P0 工作簿 | `##var`、`##type`、`##group` 定义字段。校验标量类型、范围、唯一主键、引用和分端可见性。工作簿名默认对应逻辑表名 |
| P1 生成 | 客户端导出一份 `catalog.json`、每表一个 `.lcfg` 和强类型 Lin 读取器。服务器只有一份汇总 JSON。运行时与生成器均为 Lin |
| P2 构建 | [配置输入检查](../../tools/workspace/src/config.lin) 校验清单、代码和数据的摘要。[Stage](../../tools/workspace/src/pipeline.lin) 引入 `cfg`。代码纳入固定包摘要。数据映射为 `config/generated/<id>`，单独进入签名资源包 |
| P2 启动 | [会话宿主](../../framework/templates/game_host/config.lin) 在挂载后读取已验签资产。每张表检查编码、结构、边界和主键，全部建好索引再验引用，最后执行 `ValidateTables`。失败不向业务发布半成品 |

`catalog.json` 是表清单，包含本端配置组合 `release`、生成包摘要 `reader_hash` 和共享数据标识 `shared_hash`。各表记录文件名、主键与类型、结构摘要、字节数、内容摘要及依赖。现有 `res://packages/manifest.json` 和签名负责保护整个发行包。内置文件由打包流程追加 `.bin` 包装，读取器通过资源服务访问。

## 4. P3 重载与回退

1. `just export` 在写入前运行生成的 Lin 读取器和服务器读取器。失败不发布坏表。客户端最后更新 `catalog.json`。[开发预览](../../tools/editor/preview.mjs) 分开计算代码和数据摘要。只改表数据时，沿用当前规则档位和固定包。生成源码变化时提示重建。
2. [开发会话](../../tools/editor/dev.mjs) 在隔离目录准备候选并签发。过时结果不会替换预览指针。游戏继续使用活动版本。当前实现会重新准备本地资源包，跨版本网络增量属于 P4。
3. [宿主更新](../../framework/templates/game_host/session.lin) 在 `ServiceTick` 的游戏逻辑边界暂存资源目录，验证候选配置后才交给业务。配置清单未变时直接复用快照。变化时同步解码完整候选，旧快照保留到提交成功。大配置的换表帧耗时需要按实际数据测量。
4. 规则和配置经过应用、刷新及 `CommitUpdate` 后再调用 `OnConfigChanged`。失败时撤销候选，恢复旧目录、规则和表引用。若固定代码不能恢复，按原宿主策略终止本次运行。
5. 主动调用 `ReloadConfig(game)` 可同步重新读取当前挂载的已签名配置，返回成功与否。更新进行中会拒绝该请求。它不直接访问 Excel、不请求远端。相同版本不会重复发送通知。

**旧引用处理**　持有的行保留原值。实时界面保存主键，收到变更后重新查询。已发射弹丸使用发射时的伤害，新弹丸使用新值。联网项目需要与服务器协调 `shared_hash` 和对局切换时机，Tower 只演示单机帧边界切换。

## 5. 验收

| 命令 | 覆盖范围 |
|---|---|
| 工具目录 `just test` | 真实 XLSX、主外键、类型范围、Lin 命名冲突、双端隔离、读取器回读、失败保留和重复导出 |
| `just test tower` | 启动、强类型同步查表、主动重载、战斗和规则切换 |
| `just replay tower` | 从实际游戏导出地图与配置伤害值，在原生与 WASM 各回放三次 |
| `just dev tower --check` | 隔离快照模拟 12→16，随后发送已签名的非法值 0，再恢复 12。验证拒绝坏值、旧版本保留、档位和二进制不变 |
| `just live tower` | 真实宿主内的配置更新、规则切换、坏资源拒绝与恢复 |
| `just check`、`just test wgame` | 工程检查和无配置工程回归 |

## 6. 后续计划

- **P4 正式远程热更与增量下载**　沿用 [发布与恢复机制](../updates.md)，按签名摘要和大小复用内置表、旧版表与当前缓存。目标是 R42 到 R43 仅修改 `items/1002` 时，除发布元数据外只下载新清单和 `items.lcfg`。验证离线重启、健康窗口、断点恢复、回滚及联网共享版本。
- **P5 按需加载与性能**　小项目继续默认全量加载。大型项目可声明延后加载的表，由宿主在场景进入前预取依赖、合并请求并保持就绪。以 500 张表中仅 20 张启动表为验收样例。测量冷启动、主键查询、内存峰值与激活帧耗时，再决定分帧准备、文件内分块与缓存策略。业务继续同步取行。

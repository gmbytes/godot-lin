# Godot-Lin 配置加载与热更新

**P0–P3 已实现。** Excel、导出器与服务器示例见 [lin-xlsx-config](https://github.com/gmbytes/lin-xlsx-config)。这里说明游戏如何使用生成的客户端包。默认全量加载，在游戏中同步查表。开发热更新以完整配置版本为单位。P4 的远程增量下载和 P5 的按需加载单独规划。

## 1. 运行 Tower

工作区内的 `comm`、`lin-xlsx-config` 和 `godot-lin` 是同级目录。`comm/export.json` 可以一次保存目标，下面以测试工程为例。

```json
{
  "xlsx": "./xlsx",
  "client": "../godot-lin/examples/tower",
  "server": "../lin-xlsx-config/bin/server"
}
```

1. 在 `lin-xlsx-config` 下执行 `just export`，或用 `just watch` 持续监听。首次搭建且 `comm/xlsx` 为空、没有 `comm/export.json` 时，可先用 `just sample` 创建演示工作簿。已有策划表时使用自己的路径设置。
2. 在 `godot-lin` 下执行 `just dev tower`。普通运行用 `just run tower`。只有开发预览自动监听导出的配置。
3. 用 Excel 修改 `comm/xlsx/towers.xlsx` 的 D5，把风塔一级基础伤害从 12 调到 16，保存工作簿。运行 `just watch` 时等待导出完成，否则在工具目录再次执行 `just export`。确认游戏日志出现 `TOWER_CONFIG damage=16`。手工演练后将 D5 恢复成 12 并再次导出，便于运行固定基线的回放测试。

```text
comm/xlsx/                   策划工作簿，每个数据页一张逻辑表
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
lin-xlsx-config/bin/server/
  config.json                服务器全部可见表，目标可改
```

同仓游戏指向 `godot-lin/games/<id>`。独立工程指向 `<工程目录>/games/<id>`。框架的 `bin/games/` 保存临时构建和平台产物，生成类型和数据归各游戏所有。清理游戏的 `bin/` 或重新检出后需恢复匹配的客户端制品或重新导出。运行中的正式包使用已签名的资源，无需访问开发目录或 Excel。

## 2. 新游戏接入

新游戏已经具备完整的加载和重载流程。下面按同仓工程演示，工作目录为 `godot-lin`，工作簿放在同级 `comm/xlsx`。

```text
just new orchard
just --justfile ../lin-xlsx-config/justfile export --client ../godot-lin/games/orchard
just dev orchard
```

如果已将 `comm/export.json` 的 `client` 指向游戏目录，直接在导表工具目录执行 `just export` 即可。只需为游戏项目设置一次路径。独立建项使用 `just new orchard --output ../orchard`，在独立工程执行 `just setup`，导出目标设为 `../orchard/games/orchard`，在独立工程执行 `just dev`。

- 没有 `bin/config` 时，构建使用[空表包](../../framework/templates/game_host/empty_cfg/src/tables.lin)。`game.tables` 始终可用，`release` 为空字符串。具体表字段在首次导出后生成。
- 一旦有 `bin/config`，构建和索引就采用该游戏的生成包。缺清单、损坏或摘要不符会阻止构建。首版必须有表时可像 Tower 那样在 `game.json` 设置 `"require_tables": true`，目录缺失时会提示导出。
- JSON 档位继续使用 `profiles`。Excel 的整份表快照独立于档位，多个档位共享当前版本。开发预览中首次导出需要重新编译，预览会自动重建并开始新一局。

### 直接运行多页示例

在框架根目录运行 `just new hero_demo --config-demo --orientation portrait`，然后运行 `just test hero_demo`。命令通过同级 `lin-xlsx-config` 的 `demo-sheets` 和 `export` 生成示例。已存在的样表会复用，`comm/export.json` 保持不变。普通 `just new` 无需安装导表工具。

[示例适配层](../../framework/templates/config_demo/config_bridge.lin) 会放到新游戏的 `fixed/game_bootstrap/config_bridge.lin`。启动时先用 `heroes.Get(101)` 获取骑士，再通过 `heroLevel.Get(101,1)` 取一级攻击力。校验用 `CountByHeroId` 和 `ByHeroId` 遍历该英雄的各级记录。缺一级记录、生命或攻击非正时拒绝候选版本。只有校验和读表路径使用 `@NoGC`，拼接界面文字在校验之外完成。

运行 `just dev hero_demo`，在另一个终端执行以下命令。编辑 `../lin-xlsx-config/bin/demo-sheets/xlsx/battle.xlsx` 的 `Hero.hp` 或 `HeroLevel.attack`，保存后观察底部的 Godot Label。可把 `watch` 换成 `export` 做一次导出。

```text
just --justfile ../lin-xlsx-config/justfile watch --config bin/demo-sheets/export.json --client ../godot-lin/games/hero_demo
```

追加 `--output ../hero_demo` 创建独立项目时，导表目标改为 `../hero_demo/games/hero_demo`。示例启用了 `require_tables`，清理游戏的 `bin/config` 后需要重新导出。样表在工具的 `bin/` 里，正式使用前将其与设置文件移到独立策划目录并调整相对路径。

### 模板和已有工程

`just new` 已经写好下列入口。新游戏只需按业务需要填写约束和刷新逻辑。已有工程升级时对照模板一次迁移，重新构建固定包。

| 位置 | 行为 |
|---|---|
| [状态](../../framework/templates/starter/fixed/game_state/state.lin) | 引入 `cfg`，使用 `tables: ^cfg.Tables` 持有本局快照。与场景一起释放 |
| [构造函数](../../framework/templates/starter/fixed/game_bootstrap/main.lin) | `NewGame(root: godot.Node, tables: ^cfg.Tables) -> ^Game` 保存传入的表，业务初始化时已经可以查表 |
| [配置校验与提示](../../framework/templates/starter/fixed/game_bootstrap/config_bridge.lin) | `ValidateTables(tables)` 默认通过。可加入必需键等业务检查。`ConfigHint` 默认返回本地化提示 |
| [刷新界面](../../framework/templates/starter/fixed/game_bootstrap/screen.lin) | `OnReady` 和 `OnConfigChanged` 都同步底部提示，后者只在新版本提交后触发 |
| [档位回调](../../framework/templates/starter/fixed/game_bootstrap/screen.lin) | `ValidateProfile(data)` 校验档位 JSON，`OnProfile(game, id, data)` 应用档位。更新失败回退时也会重新应用原档位 |

已有工程将原来的档位校验函数改名为 `ValidateProfile`，移除 `game.json` 中旧的 `config.load` 设置。使用 Excel 的生成类型替换旧 JSON 数据表和手动建索引的调用。示例见 [Tower 的业务校验与派生值](../../examples/tower/fixed/game_bootstrap/config_bridge.lin)。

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

### 多个 Sheet 和注释

在同级 `lin-xlsx-config` 执行一次 `just demo-sheets`，再执行 `just export --config bin/demo-sheets/export.json`。打开 `bin/demo-sheets/xlsx/battle.xlsx` 可看到两个数据页和两个注释页。

- 每个数据页的名字原样成为 Lin 结构体名。请用英文字母开头，后续使用英文字母、数字或下划线，推荐 `HeroLevel`。同次导出不能有两个同名结构体。
- 名为 `Comment` 或以 `comment_` 开头的页不会导出。A 列用 `##comment` 标记注释行。`##type` 为空或写 `comment` 的列不生成字段，也不参与数据检查。只改备注不会改变发布版本。
- 单数据页仍以文件主名为默认表 ID。多数据页默认将页名转为 camelCase。可在 `export.json` 的 `tables` 里按 `文件名.xlsx#Sheet名` 单独设置 `id`、`key`、`indexes`、`fallback`。给老表增加第二页时显式保留原 ID，外键引用这个 ID。
- 示例 `battle.xlsx#Hero` 设置了 `"id":"heroes"`，结构体是 `Hero`，调用 `tables.heroes.Get(101)`。`battle.xlsx#HeroLevel` 使用默认 ID，调用 `tables.heroLevel.Get(101,1)`。示例 Tower 原有三张表的页名分别是 `Item`、`Tower`、`Upgrade`。

### 枚举、嵌套奖励、组合键与翻译表

在同级 `lin-xlsx-config` 执行一次 `just demo` 创建独立样表，已有 `bin/demo` 时直接复用。执行 `just export --config bin/demo/export.json` 可在该目录查看客户端和服务器输出。演示的 `game` 只是导出目标，接入游戏时另建配置文件并把 `client` 指向真实游戏。详细表头和双端格式见工具仓库的 `plan.md`。

在 `export.json` 中声明 `enums.Quality`、`structs.Reward`、`structs.Bundle`。Excel 的 `##type` 可写 `Quality`、`Reward[]` 和 `Bundle`。下面的查询对应演示工作簿，`levels.xlsx` 的主键顺序为 `["hero_id","level"]`，`hero_id` 另建了二级索引。

```lin
import cfg

@NoGC
fun LevelTitle(tables: ^cfg.Tables, heroId: I64, level: I64, locale: String) -> String {
    if let .Some(row) = tables.levels.Get(heroId,level) {
        return tables.texts.Text(row.title,locale)
    }
    ""
}
```

- `row.title` 保存 `string#loc=texts` 的键。调用时传入目标语言列名，例如 `en`。该列为空或语言不存在时使用 `fallback` 列，找不到键时返回键本身。Excel 翻译表与服务层的 UI 语料各自独立，切换语言时由游戏传入相同的语言标识并刷新页面。
- `row.quality == cfg.Quality.Rare` 比较枚举。`row.rewards.At(0)` 与 `row.bonus.drops.At(0)` 都返回 `?cfg.Reward`。字段 `item_id` 在 Lin 中为 `itemId`。
- `tables.levels.CountByHeroId(101)` 获取行数，`ByHeroId(101,0)` 取第一条，偏移从零开始，顺序与 Excel 相同。行和数组均可用 `Count()`、`At(i)` 遍历。
- 生成的 `Get`、`Has`、`Count`、`At`、索引和翻译查询由 `@NoGC` 检查。表的加载、建索引、重载及 `All()` 仍会分配。旧项目重新导出并重建后即可用这些接口。

## 3. P0–P2 的数据与运行时边界

| 阶段 | 行为 |
|---|---|
| P0 工作簿 | 按 Sheet 读取 `##var`、`##type`、`##group`。过滤注释后校验类型、范围、主键、引用和分端可见性 |
| P1 生成 | 客户端导出一份 `catalog.json`、每表一个 `.lcfg` 和强类型 Lin 读取器。服务器只有一份汇总 JSON。运行时与生成器均为 Lin |
| P2 构建 | [配置输入检查](../../tools/workspace/src/config.lin) 校验清单、代码和数据的摘要。[Stage](../../tools/workspace/src/pipeline.lin) 引入 `cfg`。代码纳入固定包摘要。数据映射为 `config/generated/<id>`，单独进入签名资源包 |
| P2 启动 | [会话宿主](../../framework/templates/game_host/config.lin) 在挂载后读取已验签资产。每张表检查编码、结构、边界和主键，全部建好索引再验引用，最后执行 `ValidateTables`。失败不向业务发布半成品 |

`catalog.json` 是表清单，包含本端配置组合 `release`、生成包摘要 `reader_hash` 和共享数据标识 `shared_hash`。各表记录文件名、主键与类型、结构摘要、字节数、内容摘要及依赖。现有 `res://packages/manifest.json` 和签名负责保护整个发行包。内置文件由打包流程追加 `.bin` 包装，读取器通过资源服务访问。

## 4. P3 重载与回退

1. `just export` 在写入前运行生成的 Lin 读取器和服务器读取器。失败不发布坏表。客户端最后更新 `catalog.json`。[开发预览](../../tools/editor/preview.mjs) 分开计算代码和数据摘要。只改表数据时，沿用当前规则档位和固定包。首次生成 Lin 包时自动重建预览。后续修改表结构时按 `r` 回车重建。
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
| `just check`、`just check --starter` | 工程检查、无表模板启动和配置重载、规则切换与失败恢复 |
| `just unit` | 同仓和独立模板、清单缺失与损坏、预览识别首次导出及数据与类型变化 |

## 6. 后续计划

- **P4 正式远程热更与增量下载**　沿用 [发布与恢复机制](../updates.md)，按签名摘要和大小复用内置表、旧版表与当前缓存。目标是 R42 到 R43 仅修改 `items/1002` 时，除发布元数据外只下载新清单和 `items.lcfg`。验证离线重启、健康窗口、断点恢复、回滚及联网共享版本。
- **P5 按需加载与性能**　小项目继续默认全量加载。大型项目可声明延后加载的表，由宿主在场景进入前预取依赖、合并请求并保持就绪。以 500 张表中仅 20 张启动表为验收样例。测量冷启动、主键查询、内存峰值与激活帧耗时，再决定分帧准备、文件内分块与缓存策略。业务继续同步取行。

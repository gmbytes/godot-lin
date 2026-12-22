# Godot-Lin 配置加载与热更新

**P0–P3 已实现。** Excel、导出器与服务器示例见 [lin-xlsx-config](https://github.com/gmbytes/lin-xlsx-config)。这里说明游戏如何使用生成的客户端包。默认全量加载，在游戏中同步查表。开发热更新以完整配置版本为单位。P4 的远程增量下载和 P5 的按需加载单独规划。

## 1. 运行 Tower

工作区内的 `comm`、`lin-xlsx-config` 和 `godot-lin` 是同级目录。`comm/export.json` 可以一次保存目标，下面的设置直接使用 Tower 的游戏目录。

```json
{
  "xlsx": "./xlsx",
  "client": "../godot-lin/examples/tower",
  "server": "../lin-xlsx-config/bin/server"
}
```

1. 在 `lin-xlsx-config` 下执行 `just export`，或用 `just watch` 持续监听。首次搭建且 `comm/xlsx` 为空、没有 `comm/export.json` 时，可先用 `just sample` 创建演示工作簿。已有策划表时使用自己的路径设置。
2. 在 `godot-lin` 下执行 `just dev tower`。普通运行用 `just run tower`。只有开发预览自动监听导出的配置。
3. 用 Excel 修改 `comm/xlsx/towers.xlsx` 的 D5，在 `Tower` 页核对 ID 为 `0` 的 `damage`，将风塔一级基础伤害从 12 调到 16，保存工作簿。运行 `just watch` 时等待导出完成，否则在工具目录再次执行 `just export`。确认游戏日志出现 `TOWER_CONFIG damage=16`。手工演练后将 D5 恢复成 12 并再次导出，便于运行固定基线的回放测试。

### 在 Tower 观察数据变化

| 工作簿与数据页 | Lin 入口 | 验证方式 |
|---|---|---|
| `items.xlsx#Item` | [背包与详情](../../examples/tower/game/features/bag/ui_bag.lin)通过 `tables.items.Get(1002)` 读名称和价格 | 在背包打开铁剑详情，改名并保存。新名称生效时，物品数量与金币保持不变 |
| `towers.xlsx#Tower` | [配置校验与战斗参数](../../examples/tower/game/features/battle/controller.lin)通过 `tables.towers.Get(kind)` 读基础伤害 | 风塔伤害改动后查看 `TOWER_CONFIG` 日志。非法值会被拒绝 |
| `upgrades.xlsx#Upgrade` | 生成的 `cfg.Load` 校验 `row.towerId` 引用的塔是否存在 | 若外键缺失，导出或加载失败。提交成功前，战斗继续用原配置 |

[库存结算](../../examples/tower/game/features/bag/controller.lin)在使用物品时重新读取生效中的价格，提交库存和金币后通知界面刷新。运行 `just dev tower --check` 可在临时副本中验证名称刷新、错误价格拒绝和伤害回退。工作簿与原始导出不变。

```text
comm/xlsx/                   策划工作簿，每个数据页一张逻辑表
  towers.xlsx
  upgrades.xlsx
  items.xlsx
godot-lin/examples/tower/    client 指向 game.json 所在目录
  game.json
  game/
    bootstrap/main.lin
    features/bag/controller.lin
    features/battle/controller.lin
    features/battle/model.lin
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

`just new` 生成的空工程已经接入加载和重载流程。体验配置直接运行上面的 Tower 即可。接入自己的游戏时，先把导出目标 `client` 设为该游戏的 `game.json` 所在目录。下表路径相对于同级的 `comm/export.json`。

| 游戏位置 | `client` | 开发预览 |
|---|---|---|
| Tower | `../godot-lin/examples/tower` | 在 `godot-lin` 执行 `just dev tower` |
| 同仓游戏 | `../godot-lin/games/<id>` | 在 `godot-lin` 执行 `just dev <id>` |
| 独立游戏 | `../<工程目录>/games/<id>` | 在独立工程根目录执行 `just setup` 后运行 `just dev` |

在 `lin-xlsx-config` 目录执行 `just export`，持续监听则执行 `just watch`。若每款游戏单独保存设置，传入 `--config <设置文件>`，其中的路径相对于该文件。

- 没有 `bin/config` 时，构建使用[空表包](../../framework/host/empty_cfg/src/tables.lin)。`game.tables` 始终可用，`release` 为空字符串。具体表字段在首次导出后生成。
- 一旦有 `bin/config`，构建和索引就采用该游戏的生成包。缺清单、损坏或摘要不符会阻止构建。首版必须有表时可像 Tower 那样在 `game.json` 设置 `"require_tables": true`，目录缺失时会提示导出。
- JSON 档位继续使用 `profiles`。Excel 的整份表快照独立于档位，多个档位共享当前版本。开发预览中首次导出需要重新编译，预览会自动重建并开始新一局。

### 新建游戏和已有工程

[建项工具](../../tools/workspace/src/new_game.lin) 会生成下列文件。新项目按业务需要补充校验和刷新逻辑。已有工程迁移后需要重新构建固定包。

| 位置 | 行为 |
|---|---|
| `game/state/state.lin` | 用 `tables: ^cfg.Tables` 持有本局快照，随游戏会话释放 |
| `game/bootstrap/main.lin` | `NewGame(root, tables)` 保存传入的表，`OnReady` 可以直接查表 |
| `game/bootstrap/main.lin` | `ValidateTables(tables)` 默认通过。可加入必需键、价格范围、外键等约束 |
| `OnConfigChanged` | 只在提交新版本后调用。订阅 `config` 的页面可在 `UI_REFRESH` 中重新按主键读表。Tower 在这里重算战斗参数，背包页重新读取生效中的物品表 |
| `ValidateProfile`、`OnProfile` | 在 `main.lin` 校验并应用档位 JSON。更新失败回退时会重新应用原档位 |

已有工程将原来的档位校验函数改名为 `ValidateProfile`，移除 `game.json` 中旧的 `config.load` 设置。使用 Excel 的生成类型替换旧 JSON 数据表和手动建索引的调用。示例见 [Tower 的校验入口](../../examples/tower/game/bootstrap/main.lin)、[战斗参数](../../examples/tower/game/features/battle/controller.lin)和[背包校验](../../examples/tower/game/features/bag/controller.lin)。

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
- 单行查询不会读盘、解析 JSON、调用 Godot 或等待网络。无需选同步或异步查询。游戏只在进入战斗、档位切换、重开或换表时构造 [Tuning](../../examples/tower/game/features/battle/model.lin)。每次开火读取已计算的伤害。

### 多个 Sheet 和注释

Tower 分别使用 `Item`、`Tower`、`Upgrade` 三个英文页名。多页工作簿也沿用以下规则。

- 每个数据页的名字原样成为 Lin 结构体名。请用英文字母开头，后续使用英文字母、数字或下划线，推荐 `Upgrade`。同次导出不能有两个同名结构体。
- 名为 `Comment` 或以 `comment_` 开头的页不会导出。A 列用 `##comment` 标记注释行。`##type` 为空或写 `comment` 的列不生成字段，也不参与数据检查。只改备注不会改变发布版本。
- 单数据页仍以文件主名为默认表 ID。多数据页默认将页名转为 camelCase。可在 `export.json` 的 `tables` 里按 `文件名.xlsx#Sheet名` 单独设置 `id`、`key`、`indexes`、`fallback`。给老表增加第二页时显式保留原 ID，外键引用这个 ID。
- 例如 `items.xlsx#Item` 使用表 ID `items`，游戏通过 `tables.items.Get(1002)` 读物品。若增加其他数据页，给原页设置 `"id": "items"`，保留原有调用。

### 枚举、嵌套奖励、组合键与翻译表

Tower 当前使用普通主键和外键。需要更复杂的字段时，可在各游戏的 `export.json` 中声明以下规则，具体格式见 [lin-xlsx-config 的工作簿指南](https://github.com/gmbytes/lin-xlsx-config#定义复杂类型)。

- `enums` 和 `structs` 定义枚举、嵌套结构与数组元素。工作簿的 `##type` 引用这些名称，数组类型追加 `[]`。
- `key` 可以指定多列组成主键，查询时按声明顺序传参。`indexes` 可为其他字段生成计数和按位置查询的方法。
- `string#loc=texts` 保存翻译键，按语言列名查询，缺少内容时读取 `fallback` 列。Excel 翻译表与服务层 UI 语料各自独立。
- 生成的 `Get`、`Has`、`Count`、`At`、索引和翻译查询由 `@NoGC` 检查。表的加载、建索引、重载及 `All()` 仍会分配。旧项目重新导出并重建后即可用这些接口。

## 3. P0–P2 的数据与运行时边界

| 阶段 | 行为 |
|---|---|
| P0 工作簿 | 按 Sheet 读取 `##var`、`##type`、`##group`。过滤注释后校验类型、范围、主键、引用和分端可见性 |
| P1 生成 | 客户端导出一份 `catalog.json`、每表一个 `.lcfg` 和强类型 Lin 读取器。服务器只有一份汇总 JSON。运行时与生成器均为 Lin |
| P2 构建 | [配置输入检查](../../tools/workspace/src/config.lin) 校验清单、代码和数据的摘要。[Stage](../../tools/workspace/src/pipeline.lin) 引入 `cfg`。代码纳入固定包摘要。数据映射为 `config/generated/<id>`，单独进入签名资源包 |
| P2 启动 | [会话宿主](../../framework/host/config.lin) 在挂载后读取已验签资产。每张表检查编码、结构、边界和主键，全部建好索引再验引用，最后执行 `ValidateTables`。失败不向业务发布半成品 |

`catalog.json` 是表清单，包含本端配置组合 `release`、生成包摘要 `reader_hash` 和共享数据标识 `shared_hash`。各表记录文件名、主键与类型、结构摘要、字节数、内容摘要及依赖。现有 `res://addons/godot_lin/packages/manifest.json` 和签名负责保护整个发行包。内置文件由打包流程追加 `.bin` 包装，读取器通过资源服务访问。

## 4. P3 重载与回退

1. `just export` 在写入前运行生成的 Lin 读取器和服务器读取器。失败不发布坏表。客户端最后更新 `catalog.json`。[开发预览](../../tools/editor/preview.mjs) 分开计算代码和数据摘要。只改表数据时，沿用当前规则档位和固定包。首次生成 Lin 包时自动重建预览。后续修改表结构时按 `r` 回车重建。
2. [开发会话](../../tools/editor/dev.mjs) 在隔离目录准备候选并签发。过时结果不会替换预览指针。游戏继续使用活动版本。当前实现会重新准备本地资源包，跨版本网络增量属于 P4。
3. [宿主更新](../../framework/host/session.lin) 在 `ServiceTick` 的游戏逻辑边界暂存资源目录，验证候选配置后才交给业务。配置清单未变时直接复用快照。变化时同步解码完整候选，旧快照保留到提交成功。大配置的换表帧耗时需要按实际数据测量。
4. 规则和配置经过应用、刷新及 `CommitUpdate` 后再调用 `OnConfigChanged`。失败时撤销候选，恢复旧目录、规则和表引用。若固定代码不能恢复，按原宿主策略终止本次运行。
5. 主动调用 `ReloadConfig(game)` 可同步重新读取当前挂载的已签名配置，返回成功与否。更新进行中会拒绝该请求。它不直接访问 Excel、不请求远端。相同版本不会重复发送通知。

**旧引用处理**　持有的行保留原值。实时界面保存主键，收到变更后重新查询。已发射弹丸使用发射时的伤害，新弹丸使用新值。联网项目需要与服务器协调 `shared_hash` 和对局切换时机，Tower 只演示单机帧边界切换。

## 5. 验收

| 命令 | 覆盖范围 |
|---|---|
| 工具目录 `just test` | 真实 XLSX、主外键、类型范围、Lin 命名冲突、双端隔离、读取器回读、失败保留和重复导出 |
| `just test tower` | 启动、强类型同步查表、主动重载、战斗和规则切换 |
| `just replay tower` | 从实际游戏导出地图与配置伤害值，在原生与 WASM 各回放三次 |
| `just dev tower --check` | 隔离快照验证伤害 12 → 16 → 拒绝 0 → 恢复 12，并核对物品名刷新与错误价格回退，库存、档位和二进制不变 |
| `just live tower` | 真实宿主内的配置更新、规则切换、坏资源拒绝与恢复 |
| `just check`、`just check --blank` | 工程检查、无表空项目启动、配置重载、规则切换与失败恢复 |
| `just unit` | 同仓与独立建项、清单缺失与损坏、预览识别首次导出及数据与类型变化 |

## 6. 后续计划

- **P4 正式远程热更与增量下载**　沿用 [发布与恢复机制](../updates.md)，按签名摘要和大小复用内置表、旧版表与当前缓存。目标是 R42 到 R43 仅修改 `items/1002` 时，除发布元数据外只下载新清单和 `items.lcfg`。验证离线重启、健康窗口、断点恢复、回滚及联网共享版本。
- **P5 按需加载与性能**　小项目继续默认全量加载。大型项目可声明延后加载的表，由宿主在场景进入前预取依赖、合并请求并保持就绪。以 500 张表中仅 20 张启动表为验收样例。测量冷启动、主键查询、内存峰值与激活帧耗时，再决定分帧准备、文件内分块与缓存策略。业务继续同步取行。

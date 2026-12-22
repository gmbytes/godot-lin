# Tower 地图与地图编辑器约定

Tower 的地图有两个来源。关卡设计者可以在 Godot 编辑[战场场景](../examples/tower/godot/features/battle/battlefield.tscn)，也可以由 Lin 在运行时保存整张地图。每局只用一份经过校验的 [`battle.Lane`](../examples/tower/game/features/battle/model_map.lin)。战斗、触点、回放和显示都使用战场局部坐标。

## 运行与切换

| 入口 | 结果 |
|---|---|
| `just run tower` | 优先读取有效的 Lin 地图存档。没有可用存档时使用当前场景 |
| `just run tower -- --scene-map` | 本次直接使用编辑场景，已有存档保持原样 |
| `SaveMap(lane)` | 校验后写入当前游戏的 `battlefield` 槽，不改变正在进行的对局 |
| `OpenSavedMap(g)` | 重新读档并用原有场景节点开始新局。无效数据保留当前对局 |
| `SwitchMap(g,lane)` | 直接用内存里的地图开始新局，适合编辑器预览，不写存档 |
| `Restart(g)` | 保留本局地图，清空本局单位和进度 |

`--` 后面的参数交给游戏。独立工程省略游戏名，使用 `just run -- --scene-map`。日志中的 `TOWER_MAP source=scene` 和 `TOWER_MAP source=storage` 可区分启动来源。

这些函数属于 Tower。游戏的 [bootstrap](../examples/tower/game/bootstrap/) 与 [state](../examples/tower/game/state/) 编译到同一模块。在地图编辑器的“保存并试玩”事件中，可以这样接入。

```lin
import src.gameplay.battle

fun PlayEditedMap(g: ^Game,edited: ^battle.Lane) -> Bool {
    if !SaveMap(edited) { return false }
    OpenSavedMap(g)
}
```

编辑阶段使用单独的 `box battle.Lane{}`。提交后，模拟会持续读取这份数据。需要继续编辑时，先另建副本，避免在战斗中直接修改 `g.play.b.lane`。切换地图会清理旧单位、取消拖动并重算画布变换，保留已加载的 HUD、战场节点和美术资源。

[场景适配层](../examples/tower/game/features/battle/view_map.lin)把战场坐标转换到 `Road` 的局部坐标，再由 `road.SetPoints(...)` 一次替换全部点。保留 [game.json](../examples/tower/game.json) 的 `Line2D` 声明，生成器才会提供这个切片接口。读取时通过 `GetPointCount()` 和 `GetPointPosition(i)` 取回场景中的点。用 `just bench-api --tower` 可单独复测换图和八波战斗。

## 编辑器输出 Godot 场景

在 [main.tscn](../examples/tower/godot/main.tscn) 中保留 `SceneRoot/Battlefield`。世界根 `SceneRoot`、屏幕根 `UIRoot` 和宿主 `Runtime` 为平级节点。编辑器可以直接产出兼容的 `.tscn`。建议从现有战场模板复制节点结构，替换几何和主题资源。

| 节点 | 约定 |
|---|---|
| `Battlefield` | `SceneRoot` 下的 `Node2D`。位置和缩放由 `FitWorld` 接管。HUD 位于 `UIRoot/UIMain`，守卫等级标记由 `Projected` 显示 |
| `WorldBounds` | 直接子节点 `ReferenceRect`，左上锚点、无旋转缩放、忽略鼠标，仅编辑器显示。框内为需要完整显示的区域 |
| `Road` | `Line2D`，点序从入口到终点。每段固定 10 个模拟距离单位。按近似等距采样，避免速度突变 |
| `Plots/Plot0` 至 `Plot7` | 八个 [plot.tscn](../examples/tower/godot/features/battle/plot.tscn) 实例。编号决定建造位 ID，树中顺序可变。保留守卫、等级、选择和攻击范围节点 |
| `Gate`、`Lodge` | 直接子节点，原点跟随道路首尾点。贴图偏差在 `Sprite2D.offset` 中编辑 |
| `Backdrop` | 初始变换为单位变换的 `Node2D`，包含地表、草木等装饰。换图时将原参考框映射到新边界，装饰置于道路下方 |
| `Enemies`、`Projectiles`、`Effects` | 保持单位变换的容器。运行时复用敌人、子弹和特效场景 |

[场景适配层](../examples/tower/game/features/battle/view_map.lin) 将道路和地块转换到 `Battlefield` 的局部坐标，写回时做逆转换。道路与地块父节点的变换必须可逆。场景坐标取最近整数，建议编辑器直接输出整数。绘制、动画、贴图和按钮命中由 Godot 处理。行走、建造规则和弹道由纯 Lin 计算。

## 编辑器输出 Lin 地图数据

[地图存储](../examples/tower/game/state/map.lin) 使用 `services.SaveState` 的 `battlefield` 槽，版本为 1。完整载荷为包含下列三个数组的字典。地图顺序以数组为准，不接受局部覆盖。

| 字段 | 对应 Lin 数据 | 编码 |
|---|---|---|
| `bounds` | `lane.bounds` | 四个整数，依次为左、上、宽、高 |
| `plots` | `lane.plots` | 16 个整数，依次为 `x0, y0, …, x7, y7` |
| `road` | `lane.points` 的前 `lane.count` 项 | 2 到 541 对整数，包含入口和终点。点数由数组长度推导 |

宽高为正，坐标、宽高及边界的绝对值不超过 1,000,000。路点和建造位都在左闭右开、上闭下开的参考框内。建造位不能重合，连续路点不能相同。缺少数据、坐标越界、非整数或超出容量都会拒绝整张地图。格式变动时升级存档版本并提供迁移。框架负责校验和、备份恢复与平台存储路径。

存档只包含可玩的几何。更换地表、贴图或动画时，在场景模板中编辑对应节点。存档不包含脚本、资源路径、敌人或当前波次。

## 验收

1. 运行 `just test tower`。隔离测试槽会保存一张移动边界、镜像建造位、反向采样道路的地图，重新读档并检查实际节点、触控建造、敌人移动、坏档回退和换图清理。
2. 运行 `just replay tower` 和 `just test-layout tower`。两条命令各自在 `bin/` 中用无窗口 Godot 实例化当前场景，由[测试入口](../examples/tower/tests/fixture.lin)导出临时整数快照。地图未改动时，`bin/reports/tower_replay.json` 与 `bin/reports/tower_layout.json` 的 `fixture_sha256` 应相同。`just test-sdk tower` 会在独立工程中自动比对这两个值。
3. 后续回放和布局运算只链接纯 Lin，在原生和 WASM 对照运行。八波[预期结果](../examples/tower/tests/replay.json)和[触控消歧次数](../examples/tower/tests/layout.json)独立维护。改地图后先核对体验，再决定是否更新预期。测试不会读取玩家的地图存档。

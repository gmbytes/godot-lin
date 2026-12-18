# 项目测量指南

只选与症状有关的一节。先读对应游戏的 `game.json`、测试输入和当前源码。样例位于 `examples/tower/`，其他游戏通常在 `games/<id>/`。历史文档里的跑分和通过数不能代替当前基线。

## 战斗卡顿与输入延迟

**先确定卡在哪里。** 对同一地图、波次、规则版本、倍速、视口和操作序列，分别观察正常段与卡顿段。关注同时在场的敌人、投射物、特效数量和丢弃情况。模拟 tick、物理帧、绘制帧和输入到呈现延迟分别记录。

- `just debug tower` 只生成隔离的 Windows 调试工程。按 `docs/editor.md` 在 VS Code 启动「Lin · 调试游戏帧」，F3 查看诊断页，或在停止点读 `Services.timing_us.game.p95` 等字段。让场景连续运行后再读取，避免把断点等待混进体验测量。发行配置默认关闭这些计时。
- 核对 `framework/fixed/game_services/diagnostics/timing.lin` 和 `framework/templates/game_host/session.lin`。每项独立保留最近 120 次采样，单位为微秒，除以 1000 得到毫秒。`count` 是当前窗口样本数，`p50/p95/p99` 按最近秩计算，`peak` 是启用以来的最大值。重新启用会清空历史。先看 `enabled` 和 `count`，无分位数不填零。
- `game` 包含 `OnTick` 的子调用。`layout` 计量 `RefreshScreen`，游戏在 `OnTick` 内自己的布局工作仍可落在 `game`。`network` 与 `updates` 计量服务轮询，`asset` 按资源租用次数取样。区间可能嵌套，分位数不可相加。整帧、GPU、GC 或输入到画面的判断需要对应的帧轨迹、平台分析器或实际呈现数据。
- Tower 从 `fixed/game_bootstrap/screen.lin` 的 `OnTick` 追到 `Command`、`main.lin` 的 `OnCommand`、`session.Dispatch` 和 `view/battlefield.lin` 的 `Present`。区分玩法计算、HUD 脏更新和战场节点同步。核对 `Pages.battle.peak_enemies`、`peak_shots`、`peak_effects`、`dropped_effects`、`fault`。峰值只能帮助匹配负载，不能单独定位热点。

`just replay tower` 比对原生与 WASM 的纯 Lin 回放。逐个检查点核对 tick、生命、金币、击败和漏怪。报告 `bin/reports/tower_replay.json` 的 `expected` 复制自 `examples/tower/tests/replay.json`，两者相同只说明预期一致。核对本次命令的退出结果、通过日志和报告时间。回放不启动 Godot，特效与画面另查。`just test tower --repeat 2` 执行无窗口功能回归，`just test-layout tower` 检查布局和触点。它们都不能给出玩家看到的 FPS。

## 内存增长与生命周期

按「初次进入 → 稳定运行 → 高峰 → 退出或重开 → 等待异步释放」取快照。重复同一输入，比较每轮相同恢复点与峰值，记录时间、操作次数和资源种类。进程占用、托管堆、显存、引擎节点数和项目计数器按实际可用的数据分别报告。

| 现象 | 从哪里核实 | 反例或下一步 |
|---|---|---|
| 缓存扩大 | `Services.cache_bytes`、`cache_hits`、`cache_misses`、`asset_leases`，以及 `framework/fixed/game_resources/cache.lin` | 比较命中与租约是否稳定，检查依赖固定、版本切换和失败释放。缓存字节只代表该缓存。 |
| 重开后节点变多 | `Services.entities`、`idle`、Godot 节点数，`framework/fixed/game_services/pool/pool.lin` | 区分在用与空闲。等延迟释放完成，查借还、旧令牌、重复归还、监听和场景所有者。已有池能复用时先测命中与容量。 |
| 切场景或联网后积压 | `pending`、`network_pending`、`open_channels`、`inbox_peak`、`events_dropped`、`replies_rejected` | 先排查取消、超时、订阅和回调。丢弃工作或缩短队列不能冒充性能收益。 |

字段来自 `framework/fixed/game_services/diagnostics/diagnostics.lin`。查 `godot.Mark()` 与 `ReleaseTo`、长期持有值的释放、场景租约和错误出口。`just services tower` 对照 `tests/runtime/services.lin` 的场景切换、资源、池和计时断言。核对退出日志中的 `LIN_HANDLES`、`LIN_CONTEXTS` 及实际覆盖路径。退出归零、空闲池保留和 NoGC 编译检查都不能单独证明进程无泄漏。怀疑持续增长时，用相同阶段的内存快照定位持有关系。

## Web 首次绘制、微信与体积

`just bench` 直接读取已有构建，不会重建。先核对 `bin/games/<id>/<目标>/identity.json`、产物和源码版本。缺少或过期时按目标准备，依赖见 `docs/validation.md`。下列命令只选相关行。

| 目标 | 刷新产物与功能回归 | 启动采样 |
|---|---|---|
| Web | `just test tower -p web` | `just bench tower -p web --repeat 5` |
| Web 2D | `just test tower -p web-2d` | `just bench tower -p web-2d --repeat 5` |
| 微信模拟 | 按需 `just plugin`，再 `just test tower -p wechat` | `just bench tower -p wechat --repeat 5` |
| 三者对照 | 准备以上三套产物 | `just bench tower -p compare --repeat 5` |

- 对应目标目录是 `web_wasm32`、`web_2d_wasm32`、`wechat_wasm32`。前两者读 `packages/fixed/`，微信读测试生成的 `client_probe/`。同次对照会校验 `lin_sha256` 一致。保留不同代码版本各自的构建身份，避免混用过期包。
- 看各目录的 `startup.json`。主值 `median_ms` 来自 `samples[].navigated_ms`，截至页面捕获 `LIN_GAME_DRAWN`。`godot_ms` 来自引擎日志，起点不同。结合 `marks` 查耗时阶段。WebGL 函数包装计时不等于 GPU 执行时间。少量样本适合看中位数和范围，尾延迟需更多独立样本。
- 读 `tests/platforms/web.mjs`、`browser_timing.js` 和 `wechat.mjs` 确认本地 Chrome、首次绘制标记和输入注入顺序。微信探测页不能代表手机扫码、分包网络或真实微信生命周期。
- 两种 Web 产物齐全后用 `just web-sizes tower`，分别看 `sizes.json` 的 `sum` 和 `files`。区分原始字节、`gzip_9`、`brotli_11` 与实际传输量。框架增量比较见 `tests/empty_sizes/readme.md`，不要把空包差值当作完整游戏收益。

## 编辑器与保存预览

`just bench-editor tower` 依照 `examples/tower/tests/editor.json` 测补全、诊断、配置保存和可选的规则保存。每项预热一次，测 50 次。查 `tools/editor/measure.mjs` 与 `bin/reports/tower_<指标>.json`，指标名为 `completion`、`diagnostics`、`config`、`rule`。检查 `completed`、`failures`、`times`、`p95`、`goalMs`、`reached`，单位为毫秒。

区分并行构建和空闲负载。保存计时到运行中的游戏确认激活，不能只算编译。检查 `just test-editor tower` 和 `just dev tower --check` 的功能结果。旧报告仅可描述当时的测量，尤其不要把 `diagnostics` 当作游戏帧耗时。

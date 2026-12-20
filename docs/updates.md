# 签发、灰度和异常恢复

一个固定包对应一个运行时、平台、ABI、游戏、渠道和二进制摘要。当前工具链统一使用 Lin 0.19.0。构建工具会核对编译器摘要、宿主链接工具源码和优化档位。任一项改变后，先为受影响的目标重建固定包，再按新摘要签发更新。`game.lbc` 只用于生成它的固定包基线。存档的 schema 与编译器版本分别维护。

## 本地复现

先用 Windows 开发包演练。`--version 2` 选择 `game.json` 中已声明的版本。`stage-update` 在本机组装可供上传的目录，全程不发送到外部服务。

```text
just export tower -p windows
just patch tower -p windows --version 2
just stage-update tower -p windows
just packages tower -p windows --require-feed
```

- Windows、Linux 和 Android 开发包可携带累计 `game.lbc`。`--resources-only` 复用匹配的补丁，只重新签发资源。
- Web、Web 2D、微信和 Apple 使用预置规则。新规则需要更新固定包。签发资源示例为 `just patch tower -p wechat --version 2 --resources-only`。Apple 使用 `just probe tower -p ios` 或 `-p macos` 生成链接输入。
- 将固定二进制、公钥、清单、`identity.json`、`fixed.sha256`、原生 `game.linmeta`、源码和构建工具版本一起归档。热更在原基线上生成。私钥单独保管。

## 目录与下载地址

离线输出位于 `bin/dist/updates/<游戏>/<目标>/<渠道>/<构建摘要>/`。这里的目标来自 `identity.json`，例如 `aarch64-android`。桌面系统和不同 Android 架构使用不同目录。共享同一 WASM 和清单的 Web、Web 2D、微信可以共用 `wasm32-none` 路径。

```text
<构建摘要>/
├── current.json
└── updates/<清单 SHA-256>/
    ├── manifest.json
    ├── manifest.sig
    ├── resources/
    └── hot/                  仅 LBC 版本需要
```

1. 在目标游戏的 `game.json` 配置 `"update_origin": "https://cdn.example.org/updates"`，Android 同时设置 `"internet": true`。示例地址要替换成自己的目录。浏览器需要允许游戏来源读取资源，微信需配置请求域名。修改固定配置后重新导出。
2. 将本机 `bin/dist/updates/` 的内容映射到上面的地址。先同步不可变的摘要目录，回读确认后最后替换 `current.json`。指令用短缓存或重新验证，摘要文件允许长期缓存。只公开更新所需文件。
3. [宿主](../framework/templates/game_host/session.lin)按游戏、目标、渠道、构建摘要追加路径。启动先使用随包基线，尝试恢复已验证的本地决策，再检查远端。未配置地址时不会自动连接 CDN。手动调用 `services.PullUpdate` 时传入 `current.json` 所在的完整目录。
4. 回滚时在同一基线上重新签发 `--version 0` 或上一个兼容版本，重新暂存并发布。不要直接复制旧的 `current.json`，它会被防重放检查拒绝。

## 渠道与灰度

| 构建进程环境变量 | 约定 |
|---|---|
| `LIN_RELEASE_CHANNEL` | 默认 `local`。其他渠道使用独立的 `bin/games/<游戏>/channels/<渠道>/`。导出、签发、暂存、审计要使用同一渠道。 |
| `LIN_SIGNING_KEY` | 非本地渠道需要工作区以外的 RSA 2048 私钥绝对路径。开发密钥首次在 `keys/games/<游戏>/` 生成。已绑定基线会拒绝换钥。 |
| `LIN_RELEASE_ROLLOUT` | 0 至 10000，默认全量。例如 500 为 5%。 |
| `LIN_RELEASE_COHORT` | 默认 `default`。本地随机种子与分组名决定分桶。扩大比例时保留同一分组名。 |
| `LIN_RELEASE_TTL` | 有效期秒数，默认 604800，最多 2592000。只影响新的在线决策。 |
| `LIN_RELEASE_ISSUED_MS` | 可选的签发时间下限，单位为 Unix 毫秒。发布进程也参考当前时钟及上次签发时间。 |

渠道应使用独立授权的签名环境。`stage-update` 检查签名、清单、文件大小、摘要、目录完整性和签发顺序。已暂存同一版本可以重复校验。机器之间同步发布时还要保持序号递增。`just packages tower --require-feed` 验证九种目标的本地固定包与更新输入，线上可达性需另测。

## 客户端恢复

[版本决策](../framework/fixed/game_resources/updates/selection.lin)和[下载状态机](../framework/fixed/game_resources/updates/updates.lin)分开验证。远端过期、灰度未命中、签名或内容不符时保留当前版本。客户端复用通过校验的文件，下载中断后可再次请求。激活前写入未确认标记，健康运行 120 个逻辑帧后确认。进程异常退出时隔离未确认的决策，优先恢复上一个可用版本，否则使用随包基线。

常用状态包括 `EXPIRED`（-2）、`OUTSIDE_ROLLOUT`（-4）、`STALE_UPDATE`（-5）、`BAD_SIGNATURE`（-7）、`BAD_PAYLOAD`（-8）、`NO_RECEIPT`（-11）和 `QUARANTINED`（-15）。业务存档使用独立的双副本。迁移时先检查旧版字段，再写入新结构，可参考 [Tower 的版本 1 到版本 2 迁移](../examples/tower/fixed/game_state/progress.lin)。

### 浏览器的健康标记

原生端和微信在健康检查通过后删除本次标记。浏览器的 Godot IDBFS 异步写入可能已列出目录，但仍在读取其中的文件。为避免同步中途丢失路径，浏览器将 `pending.json` 或 `fallback.json` 写成校验过的空对象 `{}`。读取时只有签名决定能触发隔离、回退和版本水位变化。

`just updates tower -p web` 和 `just updates tower -p web-2d` 各执行一次在线安装及两次离线冷启动。测试要求 IndexedDB 中已持久化本轮健康结果、清单和当前指针，每次重启都先恢复版本，再模拟 HTTP 503 和重试。测试仅使用本机服务。

## 可重复的验收

```text
just live tower
just updates tower
just updates tower -p web
just updates tower -p web-2d
just updates tower -p wechat
```

Windows 回环服务覆盖灰度、回放、过期、篡改、重试、异常退出、恢复与回退。浏览器测试运行真实 WASM，检查 IndexedDB 重启及离线恢复。微信测试在 Chrome 中模拟 `wx.request` 与文件系统，覆盖重试、篡改拒绝和断网重启。实际 HTTPS 域名、密钥轮换、商店审核以及微信真机的线上资源分发仍需要接入方验收。

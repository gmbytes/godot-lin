# 第三方库与工具链

[依赖清单](dependencies.json) 保存下载地址、提交和摘要。直接参与构建、随仓库维护的第三方源码放在 `plugins/third-party/<组件名>/`，连同许可证和来源一并提交。当前这里只有说明与清单。工具自动下载、解压或检出的 SDK、引擎和模板都在 `bin/deps/` 下，Git 会忽略整个 `bin/`。所有命令都在仓库根目录运行。

```text
just install
just lin version
just setup
just test tower
```

`just setup` 包含前两步的安装和校验。构建程序由项目内的 Lin 0.20.2 编译，通过 Windows CNG 和原生 Lin 工具签名，游戏运行时通过 Godot 校验。Windows 开发需要 just、Node.js 24 和 Windows 内置的 curl、tar 和 certutil。首次拉取子模块、构建 Linux、Android 和 Apple 链接工具时需要 Git。Android 使用 `ANDROID_NDK_HOME` 指定 NDK，链接工具查找顺序见[工具链说明](../../docs/validation.md#lin-工具链)。不会改系统 PATH。首次安装会核对 [Lin 官方仓库](https://github.com/linlang-dev/lin) 和发布包地址，校验通过后再解压。

| 相对于 `bin/deps/` 的目录 | 内容 |
|---|---|
| `godot/` | Godot 4.8 Standard、控制台程序及独立编辑器设置 |
| `toolchains/` | Lin 0.20.2 SDK，安装时校验 SDK 归档、编译器和配套 VSIX 的 SHA-256。Android 可通过 `LIN_GAME_SDK` 另指定 SDK。 |
| `sources/` | 按提交固定的 Lin 和 Godot 源码。宿主链接工具从只读快照导入 Lin 模块，精简 Web 引擎单独应用 Godot 裁剪配置 |
| `templates/` | 校验过的 Godot 导出模板 |
| `downloads/` | SDK 归档和可选字体原件 |

Tower 直接使用工作区内的示例源码。Git 工作区缺少绑定时，`just setup` 会用 Git 初始化 [godot-lin-binding](https://github.com/gmbytes/godot-lin-binding) 子模块。微信任务另用 `just plugin` 初始化 [godot-lin-for-mini-game](https://github.com/gmbytes/godot-lin-for-mini-game) 子模块。浏览器测试和编辑器使用 Node.js 24。构建器校验并调用原生 Brotli、WABT 和 HarfBuzz。Web 引擎使用上游 SCons 工具链。更多平台配置见[验证手册](../../docs/validation.md)。

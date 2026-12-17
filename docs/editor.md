# Lin 编辑与调试

在 Windows 工作区根目录运行以下命令。`just setup` 准备 SDK 和编辑工程，`just vscode` 会把锁定版本的 Lin 语言插件和本项目的游戏帧调试插件安装到当前 VS Code。

```powershell
just setup
just vscode
code godot_lin.code-workspace
```

## 改动源码

- 在 `examples/tower/` 或 `games/<id>/` 编辑原始 Lin 文件。`bin/editor/` 的内容由工具生成。改动单个源码文件时，语言服务会接收尚未保存的内容。
- 新增、删除文件或修改 `game.json` 后，运行 `just editor` 更新映射。只准备单个游戏时用 `just editor tower`。重载窗口可使 VS Code 重启语言服务。
- 需要调用其他 Godot 类时，先在 `game.json` 的 `api_classes` 中加入类名，重新生成编辑工程，再构建目标。使用 F12 查看定义、悬停看签名、Ctrl+Space 补全。
- 只有 [godot_lin.code-workspace](../godot_lin.code-workspace) 会设置仓库内的 `bin/tools/lin_editor.exe`。语言服务经[路径映射](../tools/editor/language.mjs)访问真实 SDK。不要手改生成副本。

## 调试游戏帧

1. 选择「Lin · 调试游戏帧」，在源码中找到 `OnTick` 函数声明。可设置该入口的行断点或 `OnTick` 函数断点。
2. 按 F5，输入游戏 ID。启动任务用 `just debug <id>` 生成独立的 Windows 工程。默认在入口暂停。
3. 用 F10 推进下一个逻辑帧，用 F5 继续。变量和监视窗口显示游戏快照。`debug_view` 数组的字段顺序要和游戏导出的快照一致。
4. 停止调试后重新构建即可。调试器支持帧边界暂停、读取快照和只读监视，暂不支持任意 Lin 语句断点、修改变量或执行表达式。

## 升级后复查

`just test-editor` 会启动真实 LSP 和 Godot 进程，验证版本、诊断、未保存编辑、撤销、补全、跳转、断点、单步、继续、暂停与退出。若提示编译器版本不符，先执行 `just lin version` 与 `just editor`，再检查 VS Code 是否打开了工作区文件。

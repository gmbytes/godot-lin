# Windows 只负责启动单个命令，流程控制和参数校验使用 Just。
set windows-shell := ["cmd.exe", "/d", "/c"]
set quiet
sdk := if file_name(justfile()) == 'sdk.just' { 'thirdparty/godot-lin/' } else { '' }
export LIN_ROOT := if sdk == '' { justfile_directory() } else { clean(justfile_directory() / '../..') }
dependencies := sdk + 'plugins/third-party/dependencies.json'
import 'tools/just/lin.just'

tool := 'bin\tools\workspace.exe'
binding_dir := sdk + 'plugins/godot-lin-binding'
mini_dir := sdk + 'plugins/godot-lin-for-mini-game'
godot_version := replace_regex(read(LIN_ROOT / dependencies), '(?s).*"godot"\s*:\s*\{[^}]*"version"\s*:\s*"([0-9a-z.-]+)".*', '$1')
export GODOT := LIN_ROOT / ('bin/deps/godot/Godot_v' + godot_version + '_win64_console.exe')

default:
    just --list

_binding:
    {{if path_exists(binding_dir / 'lin.toml') == 'true' { '' } else { 'git submodule update --init -- ' + binding_dir } }}

_tools: install _binding (_native-tool (sdk + 'tools/workspace') 'workspace')

_editor: _tools (_native-tool (sdk + 'tools/editor') 'lin_editor')

# 用纯 Lin 回放游戏输入并比对原生和 WASM 的每个检查点
replay *$LIN_ARGS: _tools
    {{tool}} replay

# 比对 Windows x64 和 WASM 的纯 Lin 布局计算，Godot 控件用 just test 验证
test-layout *$LIN_ARGS: _tools
    {{tool}} test-layout

# 查看版本或调用本地编译器
lin *$LIN_ARGS="version": install
    {{compiler}} {{if LIN_ARGS =~ '^[a-zA-Z0-9_. /:=+@\\-]+$' { LIN_ARGS } else { error('请检查编译器参数') } }}

# 独立检查无 GC 绑定、原生和 WASM 调用
binding: _tools
    {{tool}} binding

# 在 Windows、完整和精简 Web、微信模拟中检查绑定，保存完整 Web 的 3D 实帧
binding-scenes: binding plugin
    {{tool}} binding-compat
    {{tool}} binding-browser

# 不需要 Godot，单独验证所有生成的 Lin 入口可以脱离托管运行时
binding-nogc: _tools
    {{tool}} binding-nogc

# 为七个目标编译裸绑定和按需生成的 API，检查 ELF 对齐，不安装游戏
binding-all: _tools binding binding-nogc
    {{tool}} binding-all

# 获取并核验微信导出插件，仅微信任务需要
plugin: install
    {{if path_exists(mini_dir / 'lin.toml') == 'true' { '' } else { 'git submodule update --init -- ' + mini_dir } }}
    {{compiler}} test {{mini_dir}} --no-cache

# 初始化并校验 Godot、Lin 和接口绑定
setup *$LIN_ARGS: _tools _editor
    {{tool}} setup
    {{if LIN_ARGS =~ '(^| )--core($| )' { '' } else { 'node ' + sdk + 'tools/editor/package.mjs' } }}

# 从 ui_*.tscn 的 @lin 节点和 Lin 回调生成强类型绑定及页面清单
gen-view *$LIN_ARGS: _tools
    {{tool}} gen-view

# 刷新开发索引和 UI 绑定清单，保留已安装的 VS Code 插件
index *$LIN_ARGS: _tools
    {{tool}} editor

# 为 VS Code 单独生成开发工程，不构建游戏、不改动密钥
editor *$LIN_ARGS: _editor
    {{tool}} editor
    node {{sdk}}tools/editor/package.mjs

# 将本仓库的 Lin 语言和游戏帧调试插件安装到当前 VS Code
vscode: editor
    code --install-extension {{lin_vsix}} --install-extension bin/editor/lin_debug.vsix

# 验证插件所用的真实语言服务及调试进程
test-editor *$LIN_ARGS: _editor
    {{tool}} test-editor

_map-edit: _tools
    {{assert(sdk == '', '请从 godot-lin 工作区启动地图编辑器')}}
    {{if path_exists('plugins/godot-lin-map-edit/lin.toml') == 'true' { '' } else { 'git submodule update --init -- plugins/godot-lin-map-edit' } }}

# 打开唯一的本地 120 × 120 地图，client 只提供配置和贴图
map-edit $MAP_CLIENT='': _map-edit
    {{tool}} map-edit

# 用真实 Godot 编辑器验证地图插件，无需外部资源
test-map-edit: _map-edit
    {{tool}} test-map-edit

# 使用 client 的配置和贴图验证本地小图，测试只写入 bin
test-map-edit-data $MAP_CLIENT: _map-edit
    {{tool}} test-map-edit-data

# 通过 LLDB 观察 Windows 固定包函数与真实调用栈，--check 自动验收
native-debug *$LIN_ARGS: _tools
    node {{sdk}}tools/editor/native.mjs

# 创建仅用于本地调试的独立 Windows 工程
debug *$LIN_ARGS: _tools
    {{tool}} debug

# 单独校验游戏配置、资源路径、语言键和依赖
validate *$LIN_ARGS: _tools
    {{tool}} validate

# 生成只含框架、工具和插件的本地版本包
sdk *$LIN_ARGS: _tools
    {{tool}} sdk

# 把指定游戏与版本锁打包为独立的源码工程
standalone *$LIN_ARGS: _tools
    {{tool}} standalone

# 隔离验收版本锁、升级与回退。加 --wechat 可在独立目录生成 QA 包并验证存档恢复
test-sdk *$LIN_ARGS: _tools
    {{tool}} test-sdk

# 列出项目
list: _tools
    {{tool}} list

# 查看工作区或指定游戏的目录
paths *$LIN_ARGS: _tools
    {{tool}} paths

# 创建空工程并附带开发规范，--orientation auto 自动横竖屏，--output <目录> 独立工程
[arg('LIN_NEW_ORIENTATION', long='orientation')]
[arg('LIN_NEW_OUTPUT', long='output')]
[arg('LIN_NEW_HELP', long='help', short='h', value='1')]
new $LIN_NEW_ORIENTATION='landscape' $LIN_NEW_OUTPUT=':workspace:' $LIN_NEW_HELP='' *$LIN_ARGS: _tools
    {{tool}} new

# 用当前框架验证相对路径下的游戏或独立工程。--apply 仅用于直接指定的游戏目录
[arg('LIN_UPDATE_APPLY', long='apply', value='1')]
[arg('LIN_UPDATE_KEYS', long='key-dir')]
update-framework $LIN_GAME_DIR $LIN_UPDATE_APPLY='' $LIN_UPDATE_KEYS='': _tools
    {{tool}} update-framework

# 只预览现有工程的迁移差异，保留包名、存档和业务代码
migrate *$LIN_ARGS: _tools
    {{tool}} migrate

# 编译 Lin 并生成可用 Godot 打开的工程
build *$LIN_ARGS: _tools
    {{tool}} build

# 保存配置和规则时在本机验签并激活，--check 运行无窗口回归
dev *$LIN_ARGS: _tools
    node {{sdk}}tools/editor/dev.mjs

# 预热后测 50 次真实 LSP、配置和可热更规则的保存预览
bench-editor $LIN_ARGS: _editor
    {{tool}} bench-editor

# 启动游戏，可加 --watch、--skip-build，使用 -- 分隔游戏参数
run *$LIN_ARGS: _tools
    {{tool}} run

# 构建并执行平台测试，可加 -p 和 --repeat
test *$LIN_ARGS: _tools
    {{tool}} test

# 生成独立真机验收包。微信默认保留配置，换账号时 --fresh 会重置该工程的本机设置
device *$LIN_ARGS: _tools
    {{tool}} device

# 验收已生成的 ARM64 独立 QA 包。--rotation 只监听手动转屏，不注入触控
test-device *$LIN_ARGS:
    node {{sdk}}tests/platforms/android_device.mjs

# 签发更新，可加 --version 和 --resources-only
patch *$LIN_ARGS: _tools
    {{tool}} patch

# 离线校验并组装可同步至 CDN 的目录，不上传
stage-update *$LIN_ARGS: _tools
    {{tool}} stage-update

# 导出到 bin/dist/<游戏>_<目标>/，默认 Windows
export *$LIN_ARGS: _tools
    {{tool}} export

# 启动 Web 预览或同步 bin/dist 下可直接导入的微信小游戏工程
preview *$LIN_ARGS: _tools
    {{tool}} preview

# 验证预置规则、微信加载器或 Apple 链接
probe *$LIN_ARGS: _tools
    {{tool}} probe

# 测量浏览器启动时间
bench *$LIN_ARGS: _tools
    {{tool}} bench

# 对比 46 项 Godot API，--dotnet 加测 C#，--quick 快速校验，--verify 复核报告，--profile 拆分调用，--tower 测八波战斗
bench-api *$LIN_ARGS: _tools
    {{tool}} bench-api

# 测试同局热更新和回滚
live *$LIN_ARGS: _tools
    {{tool}} live

# 测试下载、验签与离线重启，默认 Windows，另支持 web、web-2d 和 wechat
updates *$LIN_ARGS: _tools
    {{if LIN_ARGS =~ '(^| )wechat( |$)' { 'just plugin' } else { '' } }}
    {{tool}} updates

# 运行本地服务测试，--stress 使用隔离的大容量配置
services *$LIN_ARGS: _tools
    {{tool}} services

# 检查工程，可加 --api 和 --blank
check *$LIN_ARGS: _tools
    {{tool}} check

# 生成 Godot 4.8 绑定
generate: _tools
    {{tool}} generate

# 核验导出包和更新源
packages *$LIN_ARGS: _tools
    {{tool}} packages

# 打包源码或单个平台的成品，Android 输出可安装 APK
bundle *$LIN_ARGS: _tools
    {{tool}} bundle

# 校验 Tower 八波结果。默认扫描所有现有日志，可用 -p windows,web,web-2d,wechat 指定一组平台
[arg('LIN_VERIFY_PLATFORMS', long='platform', short='p')]
verify-tower $LIN_VERIFY_PLATFORMS='all': install
    {{compiler}} run examples/tower/tools/verify.lin

# 重新生成示例字体
font: _tools
    {{tool}} font

# 测量两种 Web 导出体积
web-sizes *$LIN_ARGS: _tools
    {{tool}} web-sizes

# 运行工作区测试
unit: binding binding-nogc
    {{tool}} unit

# 构建最小 Lin 工程
build-empty *$LIN_ARGS: _tools
    {{tool}} build-empty

# 构建空 Godot 对照组
build-bare *$LIN_ARGS: _tools
    {{tool}} build-bare

# 生成空包测量用的 macOS 归档
build-mac: _tools
    {{tool}} build-mac

# 测量各平台空包
measure: _tools
    {{tool}} measure

# 输出空包报告
report: _tools
    {{tool}} report

# 编译或校验带 LinHost 的 Web 引擎，默认 compact_2d，另可选 full
web-engine $LIN_ARGS="compact_2d": _tools
    {{tool}} web-engine

# 检查微信工程。加 --simulate 可用 Chrome 在本机回放 QA 包，不连接手机
wechat-targets *$LIN_ARGS: _tools
    {{tool}} wechat-targets

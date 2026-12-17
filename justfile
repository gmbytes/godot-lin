# Windows x64. Recipe parameters travel as environment data, never as shell text.
set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]
set quiet
export LIN_ROOT := justfile_directory()
lin_version := replace_regex(read(justfile_directory() / 'plugins/third-party/dependencies.json'), '(?s).*"lin"\s*:\s*\{[^}]*"version"\s*:\s*"([0-9]+\.[0-9]+\.[0-9]+)".*', '$1')
lin := "./bin/deps/toolchains/lin-" + lin_version + "-windows-x86_64/bin/lin.exe"
lin_vsix := "./bin/deps/toolchains/lin-" + lin_version + "-windows-x86_64/editors/lin-" + lin_version + "-vscode.vsix"
tool := "./bin/tools/workspace.exe"

default:
    just --list

# 安装并验证 bin/deps 下的本地 Lin 编译器
install:
    $ErrorActionPreference = 'Stop'; \
    function Get-LinDigest($file) { $sha = [Security.Cryptography.SHA256]::Create(); $s = [IO.File]::OpenRead($file); try { [BitConverter]::ToString($sha.ComputeHash($s)).Replace('-', '') } finally { $s.Dispose(); $sha.Dispose() } }; \
    $spec = (Get-Content -LiteralPath plugins/third-party/dependencies.json -Raw -Encoding UTF8 | ConvertFrom-Json).lin; \
    $bin = '{{lin}}'; $vsix = '{{lin_vsix}}'; \
    if ($spec.version -ne '{{lin_version}}') { throw 'Check the Lin version in dependencies.json' }; \
    if (!(Test-Path -LiteralPath $bin)) { \
        $dir = New-Item -ItemType Directory -Force -Path bin/deps/downloads; \
        $zip = Join-Path $dir.FullName ([IO.Path]::GetFileName($spec.windows_url)); \
        if (!(Test-Path -LiteralPath $zip)) { \
            curl.exe -fsSL --retry 2 -o "$zip.part" $spec.windows_url; \
            if ($LASTEXITCODE -or (Get-LinDigest "$zip.part") -ne $spec.windows_sha256) { throw 'Lin download or SHA-256 verification failed' }; \
            [IO.File]::Move("$zip.part", $zip) \
        }; \
        if ((Get-LinDigest $zip) -ne $spec.windows_sha256) { throw 'Unexpected cached Lin SDK' }; \
        New-Item -ItemType Directory -Force -Path bin/deps/toolchains | Out-Null; \
        tar.exe -xf $zip -C bin/deps/toolchains; if ($LASTEXITCODE) { exit $LASTEXITCODE } \
    }; \
    if ((Get-LinDigest $bin) -ne $spec.compiler_sha256) { throw 'Unexpected Lin compiler' }; \
    if ((Get-LinDigest $vsix) -ne $spec.vscode_sha256) { throw 'Unexpected Lin VS Code package' }; \
    $version = & $bin version; if ($LASTEXITCODE -or $version -ne "lin $($spec.version) (x86_64-windows)") { throw "Unexpected compiler: $version" }

# 用纯 Lin 回放游戏输入并比对原生和 WASM 的每个检查点
replay *$LIN_ARGS: install
    node tests/gameplay/replay.mjs '{{lin}}'; exit $LASTEXITCODE

# 在本机和 WASM 验证横竖屏布局、触点与建造位
test-layout *$LIN_ARGS: install
    node tests/layout/run.mjs '{{lin}}'; exit $LASTEXITCODE

# 查看版本或调用本地编译器
lin *$LIN_ARGS="version": install
    & '{{lin}}' ($env:LIN_ARGS -split ' '); exit $LASTEXITCODE

# 只在缺少绑定源码时初始化子模块，源码压缩包可以离线使用。
_binding:
    $p = 'plugins/godot-lin-binding'; \
    if (!(Test-Path -LiteralPath "$p/lin.toml")) { git submodule update --init -- $p; if ($LASTEXITCODE) { exit $LASTEXITCODE } }

# 独立检查无 GC 绑定、原生和 WASM 调用
binding: install _binding
    $env:LIN = (Resolve-Path -LiteralPath '{{lin}}').Path; just --justfile plugins/godot-lin-binding/justfile test; exit $LASTEXITCODE

# 在真实 Windows Godot、Chrome 和微信适配层中运行同一组无 GC 场景
binding-scenes: _tools plugin
    $env:LIN = (Resolve-Path -LiteralPath '{{lin}}').Path; $version = (Get-Content -LiteralPath plugins/third-party/dependencies.json -Raw -Encoding UTF8 | ConvertFrom-Json).godot.version; $env:GODOT = (Resolve-Path -LiteralPath "bin/deps/godot/Godot_v${version}_win64_console.exe" -ErrorAction Stop).Path; just --justfile plugins/godot-lin-binding/justfile test-web compat nogc; exit $LASTEXITCODE
    & '{{tool}}' binding-browser; exit $LASTEXITCODE

# 不需要 Godot，单独验证所有生成的 Lin 入口可以脱离托管运行时
binding-nogc: install _binding
    $env:LIN = (Resolve-Path -LiteralPath '{{lin}}').Path; just --justfile plugins/godot-lin-binding/justfile nogc; exit $LASTEXITCODE

# 为所有目标架构编译无 GC 绑定验证程序，不安装或启动游戏
binding-all: _tools binding binding-nogc
    & '{{tool}}' binding-all; exit $LASTEXITCODE

_tools: install _binding
    $ErrorActionPreference = 'Stop'; \
    $path = '{{tool}}'; \
    $sources = Get-ChildItem -Path tools/workspace/src/*.lin,tools/workspace/lin.toml,plugins/third-party/dependencies.json,justfile; \
    if (!(Test-Path -LiteralPath $path) -or ($sources | Where-Object LastWriteTimeUtc -gt (Get-Item -LiteralPath $path).LastWriteTimeUtc)) { \
        New-Item -ItemType Directory -Force -Path bin/tools | Out-Null; \
        & '{{lin}}' build tools/workspace -o $path; exit $LASTEXITCODE \
    }

# 获取并核验微信导出插件，仅微信任务需要
plugin: install
    $p = 'plugins/godot-lin-for-mini-game'; \
    if (!(Test-Path -LiteralPath "$p/lin.toml")) { git submodule update --init -- $p; if ($LASTEXITCODE) { exit $LASTEXITCODE } }; \
    & '{{lin}}' test $p; exit $LASTEXITCODE

# 初始化并校验 Godot、Lin 和接口绑定
setup *$LIN_ARGS: _tools _editor
    & '{{tool}}' setup; if ($LASTEXITCODE) { exit $LASTEXITCODE }; if ($env:LIN_ARGS -ne '--core') { node tools/editor/package.mjs; exit $LASTEXITCODE }

_editor: _tools
    $exe = 'bin/tools/lin_editor.exe'; $sources = Get-Item tools/editor/launcher.lin,plugins/third-party/dependencies.json,justfile; \
    if (!(Test-Path -LiteralPath $exe) -or ($sources | Where-Object LastWriteTimeUtc -gt (Get-Item $exe).LastWriteTimeUtc)) { & '{{lin}}' build tools/editor/launcher.lin -o $exe; if ($LASTEXITCODE) { exit $LASTEXITCODE } }

# 刷新开发索引，保留已安装的 VS Code 插件
index *$LIN_ARGS: _tools
    & '{{tool}}' editor; exit $LASTEXITCODE

# 为 VS Code 单独生成开发工程，不构建游戏、不改动密钥
editor *$LIN_ARGS: _editor
    & '{{tool}}' editor; if ($LASTEXITCODE) { exit $LASTEXITCODE }; node tools/editor/package.mjs; exit $LASTEXITCODE

# 将本仓库的 Lin 语言和游戏帧调试插件安装到当前 VS Code
vscode: editor
    $vsix = '{{lin_vsix}}'; & code.cmd --install-extension $vsix --install-extension bin/editor/lin_debug.vsix; exit $LASTEXITCODE

# 验证插件所用的真实语言服务及调试进程
test-editor *$LIN_ARGS: _editor
    $id = $env:LIN_ARGS; \
    if (!$id) { & '{{tool}}' list; if ($LASTEXITCODE) { exit $LASTEXITCODE }; if ([Console]::IsInputRedirected) { throw 'Specify just test-editor <game>' }; $id = Read-Host '请选择游戏目录名' }; \
    if ($id -cnotmatch '^[a-z][a-z0-9_]{0,47}$') { throw 'Invalid game id' }; \
    just editor $id; if ($LASTEXITCODE) { exit $LASTEXITCODE }; just debug $id; if ($LASTEXITCODE) { exit $LASTEXITCODE }; \
    node tests/editor/language.mjs $id; if ($LASTEXITCODE) { exit $LASTEXITCODE }; node tests/editor/debug.mjs $id; exit $LASTEXITCODE

# 通过 LLDB 观察 Windows 固定包函数与真实调用栈，--check 自动验收
native-debug *$LIN_ARGS: _tools
    node tools/editor/native.mjs; exit $LASTEXITCODE

# 创建仅用于本地调试的独立 Windows 工程
debug *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' debug; exit $LASTEXITCODE

# 单独校验游戏配置、资源路径、语言键和依赖
validate *$LIN_ARGS: _tools
    & '{{tool}}' validate; exit $LASTEXITCODE

# 生成只含框架、工具和插件的本地版本包
sdk *$LIN_ARGS:
    node tools/sdk/export.mjs sdk; exit $LASTEXITCODE

# 把指定游戏与版本锁打包为独立的源码工程
standalone *$LIN_ARGS:
    node tools/sdk/export.mjs standalone; exit $LASTEXITCODE

# 隔离验收版本锁、升级与回退。加 --wechat 可在独立目录生成 QA 包并验证存档恢复
test-sdk *$LIN_ARGS:
    node tests/sdk/upgrade.mjs; exit $LASTEXITCODE

# 列出项目
list: _tools
    & '{{tool}}' list; exit $LASTEXITCODE

# 查看工作区或指定游戏的目录
paths *$LIN_ARGS: _tools
    & '{{tool}}' paths; exit $LASTEXITCODE

# 从模板新建独立游戏
new *$LIN_ARGS: _tools
    & '{{tool}}' new; exit $LASTEXITCODE

# 只预览现有工程的迁移差异，保留包名、存档和业务代码
migrate *$LIN_ARGS: _tools
    & '{{tool}}' migrate; exit $LASTEXITCODE

# 编译 Lin 并生成可用 Godot 打开的工程
build *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' build; exit $LASTEXITCODE

# 保存配置和规则时在本机验签并激活，--check 运行无窗口回归
dev *$LIN_ARGS: _tools
    node tools/editor/dev.mjs; exit $LASTEXITCODE

# 预热后测 50 次真实 LSP、配置和可热更规则的保存预览
bench-editor $LIN_ARGS: _editor
    $id=$env:LIN_ARGS; just editor $id; if ($LASTEXITCODE) { exit $LASTEXITCODE }; \
    node tests/editor/language.mjs $id --bench; if ($LASTEXITCODE) { exit $LASTEXITCODE }; \
    $env:LIN_ARGS="$id --bench"; node tools/editor/dev.mjs; exit $LASTEXITCODE

# 启动游戏，可加 --watch 或 --skip-build
run *$LIN_ARGS: _tools
    & '{{tool}}' run; exit $LASTEXITCODE

# 构建并执行平台测试，可加 -p 和 --repeat
test *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' test; exit $LASTEXITCODE

# 生成独立真机验收包。微信默认保留配置，换账号时 --fresh 会重置该工程的本机设置
device *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' device; exit $LASTEXITCODE

# 指定设备并验收已生成的 ARM64 独立 QA 包，不清除游戏数据
test-device *$LIN_ARGS:
    node tests/platforms/android_device.mjs; exit $LASTEXITCODE

# 签发更新，可加 --version 和 --resources-only
patch *$LIN_ARGS: _tools
    & '{{tool}}' patch; exit $LASTEXITCODE

# 离线校验并组装可同步至 CDN 的目录，不上传
stage-update *$LIN_ARGS: _tools
    & '{{tool}}' stage-update; exit $LASTEXITCODE

# 导出到 bin/dist/<游戏>_<目标>/，默认 Windows
export *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' export; exit $LASTEXITCODE

# 启动 Web 预览或同步 bin/dist 下可直接导入的微信小游戏工程
preview *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' preview; exit $LASTEXITCODE

# 验证预置规则、微信加载器或 Apple 链接
probe *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' probe; exit $LASTEXITCODE

# 测量浏览器启动时间
bench *$LIN_ARGS: _tools
    & '{{tool}}' bench; exit $LASTEXITCODE

# 测试同局热更新和回滚
live *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' live; exit $LASTEXITCODE

# 测试下载、验签与离线重启，默认 Windows，另支持 web、web-2d 和 wechat
updates *$LIN_ARGS: _tools
    if (($env:LIN_ARGS -split ' ') -contains 'wechat') { just plugin; if ($LASTEXITCODE) { exit $LASTEXITCODE } }
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; \
    $env:LIN_RELEASE_CHANNEL = 'local'; $env:LIN_RELEASE_ROLLOUT = '10000'; \
    $env:LIN_RELEASE_ISSUED_MS = '0'; $env:LIN_RELEASE_TTL = '604800'; $env:LIN_RELEASE_COHORT = 'test'; \
    & '{{tool}}' updates; exit $LASTEXITCODE

# 运行本地服务测试
services *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' services; exit $LASTEXITCODE

# 检查工程，可加 --api 和 --starter
check *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' check; exit $LASTEXITCODE

# 生成 Godot 4.8 绑定
generate: _tools
    & '{{tool}}' generate; exit $LASTEXITCODE

# 核验导出包和更新源
packages *$LIN_ARGS: _tools
    & '{{tool}}' packages; exit $LASTEXITCODE

# 打包源码或单个平台的成品，Android 输出可安装 APK
bundle *$LIN_ARGS: _tools
    & '{{tool}}' bundle; exit $LASTEXITCODE

# 校验本地 Tower 八波结果
verify-tower: install
    & '{{lin}}' run examples/tower/tools/verify.lin; exit $LASTEXITCODE

# 重新生成示例字体
font:
    node examples/tower/tools/font.mjs; exit $LASTEXITCODE

# 测量两种 Web 导出体积
web-sizes *$LIN_ARGS: _tools
    & '{{tool}}' web-sizes; exit $LASTEXITCODE

# 运行工作区测试
unit: _tools binding binding-nogc
    & '{{tool}}' unit; exit $LASTEXITCODE

# 构建最小 Lin 工程
build-empty *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' build-empty; exit $LASTEXITCODE

# 构建空 Godot 对照组
build-bare *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' build-bare; exit $LASTEXITCODE

# 生成空包测量用的 macOS 归档
build-mac: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' build-mac; exit $LASTEXITCODE

# 测量各平台空包
measure: _tools
    & '{{tool}}' measure; exit $LASTEXITCODE

# 输出空包报告
report: _tools
    & '{{tool}}' report; exit $LASTEXITCODE

# 编译或校验带 LinHost 的 Web 引擎，默认 compact_2d，另可选 full
web-engine $LIN_ARGS="compact_2d": _tools
    & '{{tool}}' web-engine; exit $LASTEXITCODE

# 检查微信工程。加 --simulate 可用 Chrome 在本机回放 QA 包，不连接手机
wechat-targets *$LIN_ARGS: _tools
    & '{{tool}}' wechat-targets; exit $LASTEXITCODE

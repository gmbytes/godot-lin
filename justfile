# Windows x64. Recipe parameters travel as environment data, never as shell text.
set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]
set quiet
export LIN_ROOT := justfile_directory()
lin := "./bin/deps/toolchains/lin-0.11.1-windows-x86_64/bin/lin.exe"
tool := "./bin/tools/workspace.exe"

default:
    just --list

# 安装并验证 bin/deps 下的本地 Lin 编译器
install:
    $ErrorActionPreference = 'Stop'; \
    function Get-LinDigest($file) { $sha = [Security.Cryptography.SHA256]::Create(); $s = [IO.File]::OpenRead($file); try { [BitConverter]::ToString($sha.ComputeHash($s)).Replace('-', '') } finally { $s.Dispose(); $sha.Dispose() } }; \
    $spec = (Get-Content -LiteralPath plugins/third-party/dependencies.json -Raw -Encoding UTF8 | ConvertFrom-Json).lin; \
    $bin = '{{lin}}'; \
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
    $version = & $bin version; if ($LASTEXITCODE -or $version -ne "lin $($spec.version) (x86_64-windows)") { throw "Unexpected compiler: $version" }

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
    $env:LIN = (Resolve-Path -LiteralPath '{{lin}}').Path; $version = (Get-Content -LiteralPath plugins/third-party/dependencies.json -Raw -Encoding UTF8 | ConvertFrom-Json).godot.version; $env:GODOT = (Resolve-Path -LiteralPath "bin/deps/godot/Godot_v${version}_win64_console.exe" -ErrorAction Stop).Path; just --justfile plugins/godot-lin-binding/justfile smoke test-web compat nogc; exit $LASTEXITCODE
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
setup *$LIN_ARGS: _tools
    & '{{tool}}' setup; exit $LASTEXITCODE

# 列出项目
list: _tools
    & '{{tool}}' list; exit $LASTEXITCODE

# 查看工作区或指定游戏的目录
paths *$LIN_ARGS: _tools
    & '{{tool}}' paths; exit $LASTEXITCODE

# 从模板新建独立游戏
new *$LIN_ARGS: _tools
    & '{{tool}}' new; exit $LASTEXITCODE

# 编译 Lin 并生成可用 Godot 打开的工程
build *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' build; exit $LASTEXITCODE

# 启动游戏，可加 --watch 或 --skip-build
run *$LIN_ARGS: _tools
    & '{{tool}}' run; exit $LASTEXITCODE

# 构建并执行平台测试，可加 -p 和 --repeat
test *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' test; exit $LASTEXITCODE

# 签发更新，可加 --version 和 --resources-only
patch *$LIN_ARGS: _tools
    & '{{tool}}' patch; exit $LASTEXITCODE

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

# 测试下载、验签、重启恢复
updates *$LIN_ARGS: _tools
    $env:APPDATA = Join-Path $env:LIN_ROOT 'bin/test_appdata'; & '{{tool}}' updates; exit $LASTEXITCODE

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

# 准备并校验微信 Web 引擎模板
web-engine: _tools
    & '{{tool}}' web-engine; exit $LASTEXITCODE

# 验证小游戏开发者工具目录的画布适配
wechat-targets *$LIN_ARGS: _tools
    & '{{tool}}' wechat-targets; exit $LASTEXITCODE

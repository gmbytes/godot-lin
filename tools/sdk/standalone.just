# 由版本包还原 SDK 后，经 sdk.just 转发命令。
set windows-shell := ["cmd.exe", "/d", "/c"]
set quiet
export LIN_ROOT := justfile_directory()
dependencies := 'thirdparty/godot-lin/bootstrap/dependencies.json'
import 'thirdparty/godot-lin/bootstrap/lin.just'
boot := 'bin\tools\bootstrap.exe'

default:
    just --list

_boot: (_native-tool 'thirdparty/godot-lin/bootstrap/workspace' 'bootstrap')

setup *$SDK_ARGS: _boot
    {{boot}} setup

upgrade-framework *$SDK_ARGS: _boot
    {{boot}} upgrade

rollback-framework *$SDK_ARGS: _boot
    {{boot}} rollback

lin *$SDK_ARGS: _boot
    {{boot}} exec lin

vscode *$SDK_ARGS: _boot
    {{boot}} exec vscode

plugin *$SDK_ARGS: _boot
    {{boot}} exec plugin

test-layout *$SDK_ARGS: _boot
    {{boot}} exec test-layout

# 检查 @lin 节点和 Lin 回调，生成强类型绑定及页面清单
gen-view *$SDK_ARGS: _boot
    {{boot}} exec gen-view @GAME@

build *$SDK_ARGS: _boot
    {{boot}} exec build @GAME@

run *$SDK_ARGS: _boot
    {{boot}} exec run @GAME@

dev *$SDK_ARGS: _boot
    {{boot}} exec dev @GAME@

test *$SDK_ARGS: _boot
    {{boot}} exec test @GAME@

test-editor *$SDK_ARGS: _boot
    {{boot}} exec test-editor @GAME@

bench-editor *$SDK_ARGS: _boot
    {{boot}} exec bench-editor @GAME@

native-debug *$SDK_ARGS: _boot
    {{boot}} exec native-debug @GAME@

# 刷新开发索引和 UI 绑定清单
index *$SDK_ARGS: _boot
    {{boot}} exec index @GAME@

editor *$SDK_ARGS: _boot
    {{boot}} exec editor @GAME@

debug *$SDK_ARGS: _boot
    {{boot}} exec debug @GAME@

check *$SDK_ARGS: _boot
    {{boot}} exec check

generate *$SDK_ARGS: _boot
    {{boot}} exec generate

probe *$SDK_ARGS: _boot
    {{boot}} exec probe @GAME@

migrate *$SDK_ARGS: _boot
    {{boot}} exec migrate @GAME@

export *$SDK_ARGS: _boot
    {{boot}} exec export @GAME@

preview *$SDK_ARGS: _boot
    {{boot}} exec preview @GAME@

bundle *$SDK_ARGS: _boot
    {{boot}} exec bundle @GAME@

patch *$SDK_ARGS: _boot
    {{boot}} exec patch @GAME@

paths *$SDK_ARGS: _boot
    {{boot}} exec paths @GAME@

# 添加 --stress 使用隔离的大容量配置
services *$SDK_ARGS: _boot
    {{boot}} exec services @GAME@

live *$SDK_ARGS: _boot
    {{boot}} exec live @GAME@

updates *$SDK_ARGS: _boot
    {{boot}} exec updates @GAME@

unit *$SDK_ARGS: _boot
    {{boot}} exec unit

validate *$SDK_ARGS: _boot
    {{boot}} exec validate @GAME@

replay *$SDK_ARGS: _boot
    {{boot}} exec replay @GAME@

list *$SDK_ARGS: _boot
    {{boot}} exec list

device *$SDK_ARGS: _boot
    {{boot}} exec device @GAME@

test-device *$SDK_ARGS: _boot
    {{boot}} exec test-device @GAME@

wechat-targets *$SDK_ARGS: _boot
    {{boot}} exec wechat-targets @GAME@

web-engine *$SDK_ARGS: _boot
    {{boot}} exec web-engine

binding *$SDK_ARGS: _boot
    {{boot}} exec binding

binding-nogc *$SDK_ARGS: _boot
    {{boot}} exec binding-nogc

binding-scenes *$SDK_ARGS: _boot
    {{boot}} exec binding-scenes

stage-update *$SDK_ARGS: _boot
    {{boot}} exec stage-update @GAME@

bench *$SDK_ARGS: _boot
    {{boot}} exec bench @GAME@

packages *$SDK_ARGS: _boot
    {{boot}} exec packages @GAME@

web-sizes *$SDK_ARGS: _boot
    {{boot}} exec web-sizes @GAME@

binding-all *$SDK_ARGS: _boot
    {{boot}} exec binding-all

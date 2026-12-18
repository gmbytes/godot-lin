# 由根目录 just web-engine 传入已校验的源码目录、工具链和并行度。
set windows-shell := ["cmd.exe", "/d", "/c"]
set quiet

root := clean(justfile_directory() / '../../..')
ems := env('LIN_WEB_EMSCRIPTEN', root / 'bin/deps/toolchains/emscripten-6.0.12-win/install')
export PATH := ems / 'emscripten' + ';' + ems / 'bin' + ';' + env('PATH')
export EM_CONFIG := ems / '.emscripten'
# Emscripten 在上游编译选项后追加此设置，避免修改引擎的构建脚本。
export EMCC_CFLAGS := '-sSUPPORT_LONGJMP=emscripten'
export UV_CACHE_DIR := root / 'bin/cache/uv'
export UV_PYTHON_INSTALL_DIR := root / 'bin/deps/toolchains/uv-runtime'
export UV_TOOL_DIR := root / 'bin/deps/toolchains/uv-tools'
uvx := '..\..\..\' + replace(env('LIN_WEB_UVX', 'bin/deps/toolchains/uv-0.10.12/uvx.exe'), '/', '\')
scons := uvx + ' --no-config --from scons==4.10.1 --with zstandard==0.25.0'
jobs := env('LIN_WEB_JOBS', '8')

compile variant:
    {{assert(variant =~ '^(compact_2d|full)$', '无效的 Web 模板类型')}}
    {{assert(jobs =~ '^[1-9][0-9]?$' , 'LIN_WEB_JOBS 必须为正整数')}}
    {{scons}} emcc --version
    {{scons}} scons -C ../../../bin/deps/web/{{variant}}/godot \
        platform=web target=template_release arch=wasm32 optimize=size \
        wasm_simd=no threads=no dlink_enabled=no javascript_eval=yes \
        disable_3d={{if variant == 'full' { 'no' } else { 'yes' } }} \
        custom_modules=../modules module_gdscript_enabled=no \
        module_webrtc_enabled=no module_webxr_enabled=no module_openxr_enabled=no \
        module_mobile_vr_enabled=no module_camera_enabled=no module_enet_enabled=no \
        module_upnp_enabled=no -j{{jobs}}

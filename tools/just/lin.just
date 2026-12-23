# 仅读取锁定的 Lin 条目。独立工程在恢复 SDK 前使用同一份安装规则。
lin_spec := replace_regex(read(LIN_ROOT / dependencies), '(?s).*"lin"\s*:\s*\{([^}]*)\}.*', '$1')
lin_version := replace_regex(lin_spec, '(?s).*"version"\s*:\s*"([0-9]+\.[0-9]+\.[0-9]+)".*', '$1')
lin_name := 'lin-' + lin_version + '-windows-x86_64'
lin_zip := 'bin/deps/downloads/' + lin_name + '.zip'
lin_origin := 'https://github.com/linlang-dev/lin'
lin_url := lin_origin + '/releases/download/' + lin_version + '/' + lin_name + '.zip'
lin_repository := replace_regex(lin_spec, '(?s).*"repository"\s*:\s*"([^"]+)".*', '$1')
lin_download := replace_regex(lin_spec, '(?s).*"windows_url"\s*:\s*"([^"]+)".*', '$1')
lin_home := 'bin/deps/toolchains/' + lin_name
lin := lin_home / 'bin/lin.exe'
lin_vsix := lin_home / 'editors/lin-' + lin_version + '-vscode.vsix'
lin_sha := replace_regex(lin_spec, '(?s).*"windows_sha256"\s*:\s*"([0-9a-f]{64})".*', '$1')
compiler_sha := replace_regex(lin_spec, '(?s).*"compiler_sha256"\s*:\s*"([0-9a-f]{64})".*', '$1')
vsix_sha := replace_regex(lin_spec, '(?s).*"vscode_sha256"\s*:\s*"([0-9a-f]{64})".*', '$1')
export LIN := LIN_ROOT / lin
# 禁止委派给机器上的全局版本，源码包与独立项目都使用已校验的编译器。
export LIN_TOOLCHAIN := 'local'
compiler := replace(lin, '/', '\')

# 从锁文件安装并校验本地 Lin 编译器与编辑器扩展
install:
    {{assert(lin_version =~ '^[0-9]+\.[0-9]+\.[0-9]+$', '请检查 Lin 版本')}}
    {{assert(lin_repository == lin_origin + '.git', '请检查 Lin 仓库地址')}}
    {{assert(lin_download == lin_url, '请检查 Lin 版本与下载地址')}}
    {{if path_exists(lin) == 'true' { '' } else if path_exists(lin_zip) == 'true' { '' } else { 'curl.exe -fsSL --retry 2 --retry-all-errors --create-dirs --remove-on-error -o ' + lin_zip + ' ' + lin_url } }}
    {{if path_exists(lin) == 'true' { '' } else { assert(sha256_file(lin_zip) == lin_sha, 'Lin 压缩包校验失败，请检查 ' + lin_zip) } }}
    {{if path_exists('bin/deps/toolchains') == 'true' { '' } else { 'mkdir bin\deps\toolchains' } }}
    {{if path_exists(lin) == 'true' { '' } else { 'tar.exe -xf ' + lin_zip + ' -C bin/deps/toolchains' } }}
    {{assert(sha256_file(lin) == compiler_sha, 'Lin 编译器校验失败')}}
    {{assert(sha256_file(lin_vsix) == vsix_sha, 'Lin VS Code 扩展校验失败')}}

# 独立工程的 tools 和 plugins 由 SDK 锁定，禁止 Lin 在其中写入 .lin/cache。
tool_cache := if path_exists('thirdparty/godot-lin/framework.lock.json') == 'true' { '--no-cache ' } else { '' }

# Windows 会锁定正在使用的 EXE。先在 bin 下编译，内容有变才更新正式工具。
_native-tool project name: install
    {{compiler}} build {{project}} {{tool_cache}}-o bin\cache\tools\{{name}}.exe
    {{if sha256_file('bin/cache/tools/' + name + '.exe') == (if path_exists('bin/tools/' + name + '.exe') == 'true' { sha256_file('bin/tools/' + name + '.exe') } else { '' }) { '' } else { compiler + ' build ' + project + ' ' + tool_cache + '-o bin\tools\' + name + '.exe' } }}

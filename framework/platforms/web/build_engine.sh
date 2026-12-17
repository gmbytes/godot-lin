#!/usr/bin/env bash
# Run with bash in WSL. All downloads and compiler changes are private to this build.
set -eo pipefail
project="$(cd "$(dirname "$0")/../../.." && pwd)"
work="$HOME/.cache/lin_game/godot_48_wasm"
variant="${1:-compact_2d}"
case "$variant" in
  full|compact_2d) ;;
  *) echo "Expected full or compact_2d" >&2; exit 1 ;;
esac
out="$project/bin/deps/templates/lin_$variant"
mkdir -p "$work" "$out"
cd "$work"

exec 9>"$work/build.lock"
flock 9
if ! test -d godot/.git; then
    git -c http.version=HTTP/1.1 clone --depth 1 --branch 4.8-stable -q https://github.com/godotengine/godot.git godot
fi
test "$(git -C godot rev-parse HEAD)" = "6b1d9928daae3867beddb1110a99468b4b09cf34"
if ! test -d emsdk/.git; then
    git clone --depth 1 --branch 6.0.12 -q https://github.com/emscripten-core/emsdk.git emsdk
fi
test "$(git -C emsdk rev-parse HEAD)" = "35ff8a6d150541276abbc6bae512ca90bcfbe220"
if ! test -f emsdk/.emscripten; then
    ./emsdk/emsdk install 6.0.12
    ./emsdk/emsdk activate 6.0.12
fi
source "$work/emsdk/emsdk_env.sh" >/dev/null 2>&1
emcc --version | grep '6\.0\.12'
export PYTHONPATH="$work/python"
if ! test -d python/SCons; then
    python3 - <<'PY'
import urllib.request,io,hashlib,zipfile
url="https://files.pythonhosted.org/packages/ce/bf/931fb9fbb87234c32b8b1b1c15fba23472a10777c12043336675633809a7/scons-4.10.1-py3-none-any.whl"
raw=urllib.request.urlopen(url,timeout=90).read()
if hashlib.sha256(raw).hexdigest()!="bd9d1c52f908d874eba92a8c0c0a8dcf2ed9f3b88ab956d0fce1da479c4e7126":
    raise RuntimeError("SCons checksum mismatch")
zipfile.ZipFile(io.BytesIO(raw)).extractall('python')
PY
fi
# Local Ubuntu tools. No sudo or changes to the distribution's package database.
local_tool() {
    local pkg="$1" file digest
    file=$(apt-cache show "$pkg" | awk '/^Filename: / && !seen++ { print $2 }')
    digest=$(apt-cache show "$pkg" | awk '/^SHA256: / && !seen++ { print $2 }')
    test -n "$file" && test -n "$digest"
    curl -fsSL --retry 2 "https://archive.ubuntu.com/ubuntu/$file" -o "$pkg.deb"
    echo "$digest  $pkg.deb" | sha256sum -c -
    dpkg-deb -x "$pkg.deb" "$work/host"
}
export PATH="$work/host/usr/bin:$PATH"
export LD_LIBRARY_PATH="$work/host/usr/lib/x86_64-linux-gnu:$LD_LIBRARY_PATH"
if ! command -v pkg-config >/dev/null; then
    local_tool libpkgconf3
    local_tool pkgconf-bin
    ln -sf pkgconf "$work/host/usr/bin/pkg-config"
fi
if ! command -v wasm-validate >/dev/null; then local_tool wabt; fi
export PYTHONPATH="$work/host/usr/lib/python3/dist-packages:$PYTHONPATH"
if ! python3 -c 'import zstandard' 2>/dev/null; then local_tool python3-zstandard; fi
pkg-config --version
mkdir -p "$work/modules/lin_host"
for src in SCsub config.py register_types.cpp register_types.h; do
    cp "$project/framework/platforms/web/lin_host/$src" "$work/modules/lin_host/"
done
cd godot
python3 - <<'PY'
import subprocess
from pathlib import Path
path=Path('platform/web/detect.py')
source=subprocess.check_output(['git','show','HEAD:'+path.as_posix()])
replacement=source.replace(b"SUPPORT_LONGJMP='wasm'", b"SUPPORT_LONGJMP='emscripten'")
if replacement==source or path.read_bytes() not in (source,replacement):
    raise RuntimeError("Unknown Godot Web toolchain settings")
path.write_bytes(replacement)
PY
# In 2D-only Web builds, avoid compiling all GLES3 default variants at boot.
# ShaderGLES3::_version_bind_shader already compiles missing specializations on demand.
python3 - "$variant" <<'PY'
from pathlib import Path
import subprocess,sys
path=Path('drivers/gles3/shader_gles3.cpp')
base=subprocess.check_output(['git','show','HEAD:'+path.as_posix()])
point=b'\tp_version->variants.reserve(variant_count);'
if base.count(point)!=1:
    raise RuntimeError('Unexpected Godot shader layout')
injected=b"""#ifdef WEB_ENABLED
	if (!use_cache) {
		p_version->variants.reserve(variant_count);
		for (int i = 0; i < variant_count; i++) {
			p_version->variants.push_back(AHashMap<uint64_t, Version::Specialization>());
		}
		return;
	}
#endif
"""
lazy=base.replace(point,injected+point)
if path.read_bytes() not in (base,lazy):
    raise RuntimeError("Unexpected changes in the isolated render source")
path.write_bytes(lazy if sys.argv[1]=='compact_2d' else base)
PY
no3d=yes
if [ "$variant" = full ]; then no3d=no; fi
nice -n 10 python3 -m SCons platform=web target=template_release arch=wasm32 optimize=size \
  wasm_simd=no threads=no dlink_enabled=no javascript_eval=yes disable_3d=$no3d \
  custom_modules="$work/modules" module_gdscript_enabled=no \
  module_webrtc_enabled=no module_webxr_enabled=no module_openxr_enabled=no \
  module_mobile_vr_enabled=no module_camera_enabled=no module_enet_enabled=no \
  module_upnp_enabled=no -j"${LIN_WEB_JOBS:-20}"
files=(bin/godot.web.template_release.wasm32*.zip)
test "${#files[@]}" = "1"
cp "${files[0]}" "$out/godot.zip.part"
cp COPYRIGHT.txt "$out/godot_copyright.txt"
# Keep the module and compiler settings paired with the exact binary we validated.
python3 - "$project" "$out" "$variant" <<'PY'
import hashlib,json,sys
from pathlib import Path
src=Path(sys.argv[1])/'framework/platforms/web'
out=Path(sys.argv[2])
files=['build_engine.sh','lin_host/SCsub','lin_host/config.py','lin_host/register_types.cpp','lin_host/register_types.h']
digest=lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
meta={key:digest(src/key) for key in files}
meta.update(variant=sys.argv[3],sha256=digest(out/'godot.zip.part'))
(out/'engine.json.part').write_text(json.dumps(meta,sort_keys=True,indent=2)+'\n')
(out/'godot.zip.part').replace(out/'godot.zip')
(out/'engine.json.part').replace(out/'engine.json')
PY
echo "Engine archive ready in $out"

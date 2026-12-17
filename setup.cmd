@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "PYTHONHOME="
set "PYTHONPATH="
set "ENV_DIR=thirdpart\.venv"
set "PY=%ENV_DIR%\Scripts\python.exe"
set "PY_CHECK=import sys; sys.exit(sys.version_info[:2] != (3, 12) or sys.maxsize <= 2**32)"
set "GAME=tower"
if not exist "examples\tower\game.json" set "GAME="
if not "%~2"=="" goto usage
if /i "%~1"=="--help" goto help
if /i "%~1"=="--core" set "GAME="
if not "%~1"=="" if /i not "%~1"=="--core" goto usage

echo [1/4] Checking Windows build tools
git --version || goto failed
curl.exe --version >nul || goto failed
if exist "%PY%" if exist "%ENV_DIR%\pyvenv.cfg" goto verify
if exist "%ENV_DIR%" (
    echo Cannot reuse %ENV_DIR%. Move this incomplete folder aside and retry. 1>&2
    goto failed
)
set "HOST=py -3.12"
py -3.12 -I -c "import sys" >nul 2>&1 || set "HOST=python"
%HOST% -I -c "%PY_CHECK%" >nul 2>&1
if errorlevel 1 (
    echo Install 64-bit Python 3.12 with venv and ensure py -3.12 or python works. 1>&2
    goto failed
)
%HOST% -I -m venv "%ENV_DIR%" || goto failed

:verify
"%PY%" -I -c "%PY_CHECK%" || goto invalid
"%PY%" -I -c "import sys, pathlib; print(sys.version); sys.exit(sys.prefix == sys.base_prefix or pathlib.Path(sys.prefix) != pathlib.Path(r'%ENV_DIR%').absolute())" || goto invalid
echo [2/4] Installing Python dependencies in %ENV_DIR%
"%PY%" -I -m pip --disable-pip-version-check install --only-binary=:all: -r requirements.txt || goto failed
"%PY%" -I -m pip --disable-pip-version-check check || goto failed
echo [3/4] Preparing Godot, Lin and project dependencies
"%PY%" game.py setup %GAME% || goto failed
echo [4/4] Checking workspace and Godot API bindings
"%PY%" game.py check --api || goto failed
echo Ready. From this folder, run:
if defined GAME (
    echo   %PY% game.py test %GAME%
    echo   %PY% game.py run %GAME%
) else (
    echo   %PY% game.py new my_game
)
popd
exit /b 0

:help
echo setup.cmd          Prepare Windows tools and the Tower example if present.
echo setup.cmd --core   Prepare Windows tools only, without Tower dependencies.
popd
exit /b 0

:usage
echo Usage: setup.cmd [--core ^| --help] 1>&2
popd
exit /b 2

:invalid
echo Expected a local 64-bit Python 3.12 environment in %ENV_DIR%. 1>&2
:failed
echo Setup failed. Check the error above and run setup.cmd again. 1>&2
popd
exit /b 1

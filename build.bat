@echo off
setlocal EnableExtensions
rem ============================================================================
rem  Willet's Order Tracker - build the Windows installer from source.
rem
rem  Needs: Windows 10/11 64-bit, Node.js 20+ and Python 3.11-3.13 (python.org
rem  installer, which includes the "py" launcher). See README.md.
rem
rem  Output: release\Willets Order Tracker Setup <version>.exe
rem
rem  Usage:  build.bat            (pauses at the end so a double-clicked window stays open)
rem          build.bat nopause    (for scripts / terminals)
rem ============================================================================

cd /d "%~dp0"
set "NOPAUSE=%~1"

echo ========================================
echo   Willet's Order Tracker - Build Script
echo ========================================
echo.

rem ---- Prerequisites ---------------------------------------------------------
echo [0/4] Checking prerequisites...

where node >nul 2>&1
if errorlevel 1 (
    echo FAILED: Node.js was not found. Install Node.js 20 LTS or newer from https://nodejs.org
    echo        then open a NEW terminal and run build.bat again.
    goto :fail
)
node -e "process.exit(+process.versions.node.split('.')[0] >= 20 ? 0 : 1)"
if errorlevel 1 (
    for /f "usebackq delims=" %%v in (`node --version`) do echo FAILED: Node.js %%v is too old. Install Node.js 20 LTS or newer from https://nodejs.org
    goto :fail
)
for /f "usebackq delims=" %%v in (`node --version`) do echo   Node.js %%v

rem The backend is bundled with PyInstaller from a dedicated venv (backend\.venv)
rem built on Python 3.13, 3.12 or 3.11 (the tested versions). Python 3.15 does NOT
rem work: cryptography's _rust.pyd needs python3t.dll, which PyInstaller doesn't
rem collect, so the bundled exe dies at startup with "DLL load failed while
rem importing _rust". Newer Pythons can stay installed - the "py" launcher picks
rem the right version.
set "VENV_PY=backend\.venv\Scripts\python.exe"
if exist "%VENV_PY%" (
    "%VENV_PY%" -c "import sys; sys.exit(0 if (3,11) <= sys.version_info[:2] <= (3,13) else 1)" >nul 2>&1
    if errorlevel 1 (
        echo   backend\.venv uses an unsupported Python - recreating it...
        rd /s /q backend\.venv
    )
)
if not exist "%VENV_PY%" (
    set "PYVER="
    for %%p in (3.13 3.12 3.11) do (
        if not defined PYVER (
            py -%%p -c "pass" >nul 2>&1 && set "PYVER=%%p"
        )
    )
    call :make_venv
    if errorlevel 1 goto :fail
)
for /f "usebackq delims=" %%v in (`backend\.venv\Scripts\python.exe --version`) do echo   %%v ^(backend\.venv^)

for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set "APP_VERSION=%%v"
echo   Building version %APP_VERSION%
echo.

rem ---- 1. Node dependencies ---------------------------------------------------
echo [1/4] Installing Node dependencies...
call npm install --no-audit --no-fund
if errorlevel 1 (
    echo FAILED: npm install. Check your internet connection and try again.
    goto :fail
)

rem ---- 2. Python dependencies -------------------------------------------------
echo.
echo [2/4] Installing Python dependencies into backend\.venv...
"%VENV_PY%" -m pip install --disable-pip-version-check -q -r backend\requirements.txt pyinstaller
if errorlevel 1 (
    echo FAILED: pip install into backend\.venv. Check your internet connection and try again.
    goto :fail
)

rem ---- 3. Bundle the backend --------------------------------------------------
echo.
echo [3/4] Bundling Python backend...
rem Stop a backend left running by the app, or the exe can't be overwritten.
taskkill /F /T /IM order-tracker-backend.exe >nul 2>&1
echo   Clearing PyInstaller cache to force a clean rebuild...
if exist backend\build rd /s /q backend\build
if exist backend\dist rd /s /q backend\dist
if exist backend-dist rd /s /q backend-dist
rem The exe name must match BACKEND_EXE in src\main\index.ts and build\installer.nsh.
pushd backend
.venv\Scripts\python.exe -m PyInstaller --noconfirm --log-level WARN --onefile --name order-tracker-backend main.py --hidden-import uvicorn.logging --hidden-import uvicorn.protocols.http --hidden-import uvicorn.protocols.http.auto --hidden-import uvicorn.protocols.websockets --hidden-import uvicorn.protocols.websockets.auto --hidden-import uvicorn.lifespan --hidden-import uvicorn.lifespan.on --hidden-import uvicorn.protocols.http.h11_impl --hidden-import uvicorn.protocols.websockets.wsproto_impl --hidden-import uvicorn.protocols.websockets.websockets_impl
popd
if not exist backend\dist\order-tracker-backend.exe (
    echo FAILED: PyInstaller did not produce order-tracker-backend.exe - see the errors above.
    goto :fail
)
mkdir backend-dist
copy /Y backend\dist\order-tracker-backend.exe backend-dist\ >nul

rem Smoke test: the bundled backend must start and answer before it gets packaged.
echo   Testing the bundled backend...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p = Start-Process 'backend-dist\order-tracker-backend.exe' -PassThru -WindowStyle Hidden; $ok = $false; for ($i = 0; $i -lt 40 -and -not $ok -and -not $p.HasExited; $i++) { Start-Sleep -Milliseconds 500; try { $ok = (Invoke-WebRequest 'http://127.0.0.1:8420/api/providers' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch {} }; if (-not $p.HasExited) { taskkill /F /T /PID $p.Id | Out-Null }; if ($ok) { exit 0 } else { exit 1 }"
if errorlevel 1 (
    echo FAILED: the bundled backend did not start. Run backend-dist\order-tracker-backend.exe
    echo        in a terminal to see the error. Also make sure nothing else is using port 8420.
    goto :fail
)
echo   Backend OK.

rem ---- 4. Installer -----------------------------------------------------------
echo.
echo [4/4] Building installer...
call npm run package
if errorlevel 1 (
    echo.
    echo FAILED: electron-builder. If the error mentions "Cannot create symbolic link",
    echo        turn on Developer Mode: Settings ^> System ^> For developers ^> Developer Mode
    echo        and run build.bat again.
    goto :fail
)

echo.
echo ========================================
echo   BUILD COMPLETE!
echo   Installer: release\Willets Order Tracker Setup %APP_VERSION%.exe
echo ========================================
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 0

:make_venv
if not defined PYVER (
    echo FAILED: Python 3.13, 3.12 or 3.11 was not found via the "py" launcher.
    echo        Install Python 3.13 from https://www.python.org/downloads/windows/
    echo        ^(or run: winget install Python.Python.3.13^) and run build.bat again.
    echo        Already have a newer Python? Keep it - 3.13 installs alongside it.
    exit /b 1
)
echo   Creating backend\.venv with Python %PYVER%...
py -%PYVER% -m venv backend\.venv
if errorlevel 1 (
    echo FAILED: could not create backend\.venv with Python %PYVER%.
    exit /b 1
)
exit /b 0

:fail
echo.
echo Build stopped. Fix the problem above, then run build.bat again.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 1

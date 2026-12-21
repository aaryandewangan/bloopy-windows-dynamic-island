@echo off
rem Builds a standalone release executable at release\Bloop.exe (no installer).
setlocal
pushd "%~dp0"
set "PATH=%USERPROFILE%\.cargo\bin;%USERPROFILE%\.bloop-tools\mingw64\bin;%PATH%"
if not defined CARGO_TARGET_DIR set "CARGO_TARGET_DIR=%USERPROFILE%\.bloop-target"
if not defined RUSTUP_TOOLCHAIN set "RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu"
if not exist "node_modules" call npm install
call npm run tauri build -- --no-bundle %*
if errorlevel 1 (
  echo.
  echo Build failed.
  popd
  exit /b 1
)
if not exist "release" mkdir "release"
copy /y "%CARGO_TARGET_DIR%\release\bloop.exe" "release\Bloop.exe" >nul
if exist "src-tauri\binaries\PresentMon-2.3.1-x64.exe" copy /y "src-tauri\binaries\PresentMon-2.3.1-x64.exe" "release\PresentMon-2.3.1-x64.exe" >nul
rem Bloop links WebView2Loader.dll dynamically on the GNU toolchain; ship it
rem next to the exe so Bloop starts on PCs without another app's copy on PATH.
if exist "src-tauri\binaries\WebView2Loader.dll" copy /y "src-tauri\binaries\WebView2Loader.dll" "release\WebView2Loader.dll" >nul
if errorlevel 1 (
  echo.
  echo Could not copy the executable from %CARGO_TARGET_DIR%\release.
  popd
  exit /b 1
)
echo.
echo Release executable: %~dp0release\Bloop.exe
popd
exit /b 0

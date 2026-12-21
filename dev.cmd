@echo off
rem Starts Bloop in development mode (hot-reload frontend, debug Rust build).
setlocal
pushd "%~dp0"
set "PATH=%USERPROFILE%\.cargo\bin;%USERPROFILE%\.bloop-tools\mingw64\bin;%PATH%"
if not defined CARGO_TARGET_DIR set "CARGO_TARGET_DIR=%USERPROFILE%\.bloop-target"
if not defined RUSTUP_TOOLCHAIN set "RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu"
if not exist "node_modules" call npm install
call npm run tauri dev %*
set "ERR=%ERRORLEVEL%"
popd
exit /b %ERR%

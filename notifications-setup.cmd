@echo off
rem Gives release\Bloop.exe its Windows app identity so notification
rem reactions can work. Usage: notifications-setup.cmd [status^|unregister]
setlocal
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0packaging\notifications-setup.ps1" %*
exit /b %ERRORLEVEL%

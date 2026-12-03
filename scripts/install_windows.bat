@echo off
setlocal

set PLUGIN_NAME=io.github.karrkwong.livedeck.ulanziPlugin
set SRC_DIR=%~dp0%PLUGIN_NAME%

if not exist "%SRC_DIR%\manifest.json" (
  set SRC_DIR=%~dp0..\plugin\%PLUGIN_NAME%
)

if not exist "%SRC_DIR%\manifest.json" (
  echo Error: Could not find %PLUGIN_NAME% next to this script.
  pause
  exit /b 1
)

set TARGET_BASE=%APPDATA%\Ulanzi\UlanziDeck\Plugins
set TARGET_DIR=%TARGET_BASE%\%PLUGIN_NAME%

echo Installing Ulanzi Live Deck...
echo Source: %SRC_DIR%
echo Target: %TARGET_DIR%

if not exist "%TARGET_BASE%" mkdir "%TARGET_BASE%"
if exist "%TARGET_DIR%" rmdir /s /q "%TARGET_DIR%"
xcopy /E /I /Y /Q "%SRC_DIR%" "%TARGET_DIR%"

echo.
echo Done! Please restart Ulanzi Studio to load Ulanzi Live Deck.
pause

@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto missingnode
if not exist "node_modules\@capacitor\ios\package.json" (
  call npm ci
  if errorlevel 1 goto failed
)
call npm run ios:sync
if errorlevel 1 goto failed
echo iOS loyihasi tayyor. Native build va imzolash uchun Mac/Xcode kerak.
echo README-IOS.md faylini oching.
pause
exit /b 0
:missingnode
echo Node.js 22 yoki yangiroq versiyani o'rnating.
:failed
pause
exit /b 1

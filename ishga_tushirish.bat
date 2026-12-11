@echo off
setlocal
cd /d "%~dp0"
title Vektor GP - Optimized LAN
where node >nul 2>nul
if errorlevel 1 goto missingnode
if not exist package.json goto missingproject
if not exist node_modules\vite (
  call npm ci
  if errorlevel 1 goto error
)
echo Production versiya yig'ilmoqda...
call npm run build
if errorlevel 1 goto error
echo Server oynasini ochiq qoldiring. Boshqa qurilmalar uchun LAN manzili pastda chiqadi.
node server\index.mjs --open
if errorlevel 1 goto error
exit /b 0
:missingnode
echo Node.js topilmadi. Node.js 22 yoki yangirog'ini o'rnating.
goto error
:missingproject
echo package.json topilmadi. ZIP faylni to'liq oching.
:error
echo Ishga tushirish yakunlanmadi. Yuqoridagi xato xabarini tekshiring.
pause
exit /b 1

@echo off
setlocal
cd /d "%~dp0" || goto missingproject
title Vektor GP - Vite 5173

where node >nul 2>nul
if errorlevel 1 goto missingnode
if not exist "package.json" goto missingproject
if not exist "server\open-browser.mjs" goto missingproject

if not exist "node_modules\vite\package.json" (
  call npm ci
  if errorlevel 1 goto failed
)

echo Vektor GP http://localhost:5173 manzilida ishga tushmoqda...
node --input-type=module -e "import { createServer } from 'vite'; import { openGameBrowser } from './server/open-browser.mjs'; const vite = await createServer({ server: { host: 'localhost', port: 5173, strictPort: true } }); try { await vite.listen(); } catch (error) { await vite.close(); console.error(error.message); process.exit(1); } openGameBrowser('http://localhost:5173');"
if errorlevel 1 goto failed
exit /b 0

:missingnode
echo Node.js topilmadi. Node.js 22 yoki yangirog'ini o'rnating.
goto failed

:missingproject
echo BAT faylni Vektor GP loyihasida package.json yoniga qo'ying.

:failed
echo Ishga tushirish yakunlanmadi. Xato xabarini tekshiring.
pause
exit /b 1

@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
title Vektor GP - Android APK yasash
cd /d "%~dp0"

echo ============================================================
echo   Vektor GP v65 - Android APK yasash
echo ============================================================
echo.

rem ---- 1. Node.js -------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo [XATO] Node.js topilmadi. https://nodejs.org dan LTS versiyani o'rnating.
  goto :fail
)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODEMAJOR=%%v
if !NODEMAJOR! LSS 22 (
  echo [XATO] Node.js 22 yoki yangisi kerak. Hozir: & node -v
  goto :fail
)

rem ---- 2. Java (Android Studio ichidagi JDK) ---------------------
if not defined JAVA_HOME (
  if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
)
if not defined JAVA_HOME (
  if exist "%LOCALAPPDATA%\Programs\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%LOCALAPPDATA%\Programs\Android Studio\jbr"
)
if not defined JAVA_HOME (
  echo [XATO] Java topilmadi. Android Studio ni o'rnating: https://developer.android.com/studio
  echo        Yoki JAVA_HOME ni JDK 21 papkasiga belgilang.
  goto :fail
)
echo Java:        %JAVA_HOME%

rem ---- 3. Android SDK --------------------------------------------
if not defined ANDROID_HOME if defined ANDROID_SDK_ROOT set "ANDROID_HOME=%ANDROID_SDK_ROOT%"
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not defined ANDROID_HOME (
  echo [XATO] Android SDK topilmadi. Android Studio ni bir marta oching: "Standard" sozlama SDK ni o'rnatadi.
  goto :fail
)
echo Android SDK: %ANDROID_HOME%
set "SDKDIR=%ANDROID_HOME:\=\\%"
> "android\local.properties" echo sdk.dir=!SDKDIR!

rem ---- 4. Kutubxonalar --------------------------------------------
if not exist "node_modules\@capacitor\cli" (
  echo.
  echo Kutubxonalar o'rnatilmoqda ^(npm ci^), bir necha daqiqa...
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto :fail
)

rem ---- 5. O'yinni yig'ish + Android loyihaga ko'chirish + APK ------
echo.
echo O'yin yig'ilmoqda va APK yasalmoqda. Birinchi marta Gradle internetdan
echo kutubxonalarni yuklaydi (5-15 daqiqa), keyingi safar tezroq.
echo.
call npm run android:apk
if errorlevel 1 goto :fail

set "APK=android\app\build\outputs\apk\debug\app-debug.apk"
if not exist "%APK%" (
  echo [XATO] APK topilmadi: %APK%
  goto :fail
)
copy /y "%APK%" "VektorGP-v65.apk" >nul
echo.
echo ============================================================
echo   TAYYOR: %CD%\VektorGP-v65.apk
echo ============================================================
echo Telefonga ko'chiring va oching ("Noma'lum manbalardan o'rnatish"ga ruxsat bering).

rem ---- 6. Telefon USB orqali ulangan bo'lsa, darhol o'rnatish ----
set "ADB=%ANDROID_HOME%\platform-tools\adb.exe"
if exist "%ADB%" (
  "%ADB%" get-state >nul 2>nul
  if not errorlevel 1 (
    echo.
    choice /c HY /m "USB orqali ulangan telefonga hozir o'rnataymi? (H=ha, Y=yo'q)"
    if !errorlevel! EQU 1 (
      "%ADB%" install -r "VektorGP-v65.apk"
    )
  )
)
explorer /select,"%CD%\VektorGP-v65.apk"
echo.
pause
exit /b 0

:fail
echo.
echo APK yasalmadi. Yuqoridagi xabarni o'qing yoki README-ANDROID.md ga qarang.
pause
exit /b 1

# Vektor GP — Android ilova

## Tayyor APK (v57): `VektorGP-v57.apk`

`android-shell/` — Gradle va Android SDK siz yig'iladigan yengil ilova: bitta to'liq ekranli WebView o'yinni ilova ichidan
(`https://localhost/`) ochadi; tebranish, ekranni yoqiq tutish, "orqaga" tugmasi va chiqish `window.VGPNative` orqali.
Yig'ish (Linux): `TOOLS=<asboblar papkasi> android-shell/build-apk.sh` (aapt2, javac → dx, zipalign, v1+v2+v3 imzo).
Imzo kaliti `android-shell/keys/` da — yangi versiyalar eski ustidan o'rnatilishi uchun shu kalitni saqlang.

## Capacitor loyihasi bilan (Android Studio): `android_apk_yasash.bat`

1. Bir marta: **Node.js 22+** va **Android Studio** ni o'rnating, Android Studio ni bir marta ochib "Standard" sozlamani tanlang (SDK o'rnatiladi).
2. Loyiha papkasida **`android_apk_yasash.bat`** ni ikki marta bosing.
3. Tayyor fayl: **`VektorGP-v57.apk`** (loyiha papkasida). Telefon USB orqali ulangan bo'lsa, skript darhol o'rnatishni taklif qiladi.

Birinchi yasash internet talab qiladi (Gradle kutubxonalari, 5–15 daqiqa). Ilova versiyasi: 3.0-v65 (versionCode 21) — eski versiya ustidan o'rnatiladi.

---

O'yin Android ilovaga **Capacitor** yordamida o'raladi. Ilova ichida o'yinning veb-versiyasi (`dist` papkasi) ishlaydi va internetsiz ham ochiladi. Faqat multiplayer uchun tarmoq kerak.

Ilova ma'lumotlari:

- **Ilova ID:** `uz.vektorgp.game`
- **Nomi:** Vektor GP
- **Ekran:** faqat gorizontal holat, to'liq ekran (status va navigatsiya panellari yashirin)
- **Talablar:** Android 7.0 (API 24) yoki undan yangi, OpenGL ES 3 (WebGL 2)

---

## 1. Kerakli dasturlarni o'rnatish (bir marta)

1. **Node.js 22 LTS yoki yangirog‘i.** https://nodejs.org saytidan "LTS" versiyasini yuklab o'rnating. Capacitor 8 Node 22 dan eski versiyada ishlamaydi.
   Tekshirish: terminalda `node -v` buyrug'i `v22.x.x` ko'rsatishi kerak.
2. **Android Studio.** https://developer.android.com/studio saytidan yuklab o'rnating.
   - Birinchi ochilishda "Standard" sozlamani tanlang. SDK Manager orqali Android SDK Platform 36 va Build-Tools 36.0.0 ni ham o‘rnating.
   - Java (JDK 21) Android Studio ichida keladi, alohida o'rnatish shart emas.
3. **Git.** Loyihani GitHub'dan olish uchun kerak: https://git-scm.com

## 2. Loyihani olish

GitHub'dan olish:

```bash
git clone https://github.com/<foydalanuvchi>/<repo>.git vektor-gp
cd vektor-gp
```

Yoki `vektor-gp-v42-lan-android-source.zip` faylini oching va terminalda shu papkaga o'ting.

## 3. Kutubxonalarni o'rnatish

```bash
npm ci
```

## 4. O'yinni yig'ib, Android loyihaga ko'chirish

```bash
npm run android:sync
```

Bu buyruq o'yinni `dist` papkasiga yig'adi (`npm run build`) va uni `android/` loyihaga ko'chiradi (`npx cap sync android`).

O'yin kodida biror narsa o'zgarsa, shu buyruqni qayta ishga tushiring.

Windows terminalida tizim Java’ni topmasa, Android Studio’ning odatiy yo‘llarini PowerShell’da shu seans uchun belgilang:

```powershell
$env:JAVA_HOME = Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
& (Join-Path $env:JAVA_HOME 'bin\javac.exe') -version
```

Android Studio yoki SDK boshqa joyda o‘rnatilgan bo‘lsa, yo‘llarni o‘sha joyga moslang. Ushbu loyiha JDK 21 bilan yig‘iladi.

## 5. Android Studio'da ochish

```bash
npm run android:open
```

Android Studio `android/` papkasini ochadi. Birinchi marta **Gradle sync** bir necha daqiqa davom etadi: kutubxonalar internetdan yuklanadi. Pastdagi holat qatori tugashini kuting.

## 6. Telefonda sinash uchun debug APK

**Telefon USB orqali ulangan bo'lsa:**

1. Telefonda: **Sozlamalar → Telefon haqida → Build raqami** ustiga 7 marta bosing. "Dasturchi rejimi" yoqiladi.
2. **Sozlamalar → Dasturchi sozlamalari → USB orqali tuzatish** ni yoqing.
3. Telefonni USB bilan ulang va telefondagi "Ruxsat berish" oynasini tasdiqlang.
4. Android Studio'da yuqoridagi qurilmalar ro'yxatidan telefoningizni tanlang va yashil ▶ **Run** tugmasini bosing. Ilova telefonga o'rnatiladi va ochiladi.

**APK faylni yig'ib, telefonga ko'chirish:**

1. **Build → Build App Bundle(s) / APK(s) → Build APK(s)** ni tanlang.
2. Tayyor fayl shu yerda bo'ladi: `android/app/build/outputs/apk/debug/app-debug.apk`.
3. Faylni telefonga ko'chiring (Telegram, USB yoki Google Drive orqali) va oching. Android "Noma'lum manbalardan o'rnatish" uchun ruxsat so'raydi: ruxsat bering.

Terminaldan yig'ish ham mumkin:

```bash
npm run android:apk
```

Bu Windows’da `gradlew.bat assembleDebug`, Linux va macOS’da `./gradlew assembleDebug` ni ishga tushiradi.

## 7. Google Play uchun imzolangan release AAB

`npm run android:aab` quyidagi joyga imzosiz bundle yig‘adi: `android/app/build/outputs/bundle/release/app-release.aab`. Tayyor imzosiz bundle’ni o‘z upload key’ingiz bilan sign qiling yoki Android Studio orqali imzolangan AAB’ni yangidan yig‘ing.

### 7.1. Kalit (keystore) yaratish — bir marta

```bash
keytool -genkeypair -v -keystore vektorgp-upload.jks -alias vektorgp -keyalg RSA -keysize 2048 -validity 10000
```

`keytool` Android Studio bilan birga keladi: Windows'da `C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe`.

Buyruq parol va ism-familiya so'raydi.

> **Kalitni ehtiyot qiling:**
> - `vektorgp-upload.jks` faylini va parolini kamida ikki joyda saqlang (masalan, shifrlangan fleshka va parol menejeri).
> - Hech qachon GitHub'ga yuklamang: `.gitignore` `*.jks` va `*.keystore` fayllarini allaqachon chiqarib tashlaydi.
> - Google Play'da **Play App Signing** yoqilgan bo'lsa, Google ilovani o'zining kaliti bilan imzolaydi. Siz faqat "upload key" ishlatasiz. Bu kalit yo'qolsa, Play Console qo'llab-quvvatlash xizmati orqali yangisini ro'yxatdan o'tkazish mumkin.
> - Play App Signing'siz kalit yo'qolsa, ilovani boshqa yangilab bo'lmaydi.

### 7.2. Versiya raqami

Har bir yangi yuklashdan oldin `android/app/build.gradle` faylida versiyani oshiring:

```gradle
versionCode 2        // har safar +1 (butun son)
versionName "1.1"    // foydalanuvchiga ko'rinadigan versiya
```

### 7.3. AAB yig'ish

1. Android Studio'da **Build → Generate Signed App Bundle / APK…** ni tanlang.
2. **Android App Bundle** ni tanlab, **Next** ni bosing.
3. Keystore yo'lini, alias va parollarni kiritib, **Next** ni bosing.
4. **release** ni tanlab, **Create** ni bosing.
5. Tayyor fayl: `android/app/release/app-release.aab`. Shu faylni Play Console'ga yuklaysiz.

## 8. Foydali buyruqlar

| Buyruq | Nima qiladi |
|---|---|
| `npm run android:sync` | o'yinni yig'adi va `android/` ga ko'chiradi |
| `npm run android:open` | Android Studio'da ochadi |
| `npm run android:apk` | debug APK yig‘adi |
| `npm run android:aab` | Play uchun imzosiz release AAB yig‘adi |
| `npm run android:assets` | ilova ikonkasi va splash ekranni qayta yaratadi (`assets/*.png` dan) |
| `npm run android:sizes` | `dist` ichidagi har bir resurs guruhining hajmini ko'rsatadi |
| `npm run test:controls` | sensorli, egilish (tilt) va geympad boshqaruvi hamda Avto gaz/tormoz testlari |

## 9. Ilova ichidagi xatti-harakatlar

- **Orqaga tugmasi:** poygada pauza menyusini ochadi yoki yopadi; menyularda bir qadam orqaga qaytaradi; bosh menyuda "Chiqishni xohlaysizmi?" deb so'raydi.
- **Fon rejimi:** ilova fonga o'tsa, o'yin pauzaga tushadi. Qaytganingizda pauza menyusi ochiq turadi.
- **Ekran:** poyga paytida ekran o'chmaydi.
- **Tebranish:** bordyurlar, devorga urilish, uzatma almashtirish va tugmalar uchun. Sozlamalar → Sensorli boshqaruv → Tebranish orqali o'chiriladi.
- **Grafika:** birinchi ishga tushishda telefon avtomatik aniqlanadi va Past yoki O'rta daraja tanlanadi. Sozlamalarda FPS hisoblagichi bor.
- **Geympad:** Bluetooth geympad ulansa, ekrandagi tugmalar yashirinadi.

| Geympad tugmasi | Vazifasi |
|---|---|
| RT / LT | gaz / tormoz (analog) |
| Chap stik | rul |
| A | AERO |
| B | PIT |
| X | OVERTAKE |
| Y | kamera |
| LB / RB | pastki / yuqori uzatma |
| Back yoki d-pad ↑ | ERS rejimi |
| Start | pauza |
| R3 | orqaga qarash |
| d-pad ↓ | poyga chizig'i |
| d-pad ← | trassaga qaytish |

## 10. Multiplayer serveri

Ilova ichida server yo'q. Multiplayer uchun serverni alohida ishga tushirish kerak.

**Bir xil Wi-Fi tarmog'ida (sinf yoki uy):**

1. Kompyuterda `npm run lan` ni ishga tushiring.
2. Ilovada Multiplayer → server manziliga kompyuterning IP manzilini kiriting, masalan `192.168.1.20:3000`.

**Internet orqali:**

1. `server/index.mjs` ni VPS'ga joylang (Node 22, 3000-port).
2. Uni HTTPS (TLS) orqasiga qo'ying, masalan Caddy yoki nginx bilan.
3. Ilovada manzilni `wss://server-domeningiz` ko'rinishida kiriting.

Ilova `ws://` (LAN) ga ham ruxsat beradi: `usesCleartextTraffic` va `allowMixedContent` yoqilgan. Faqat internet server bilan ishlasangiz, ularni o'chirib qo'yish xavfsizroq.

---

## 11. Google Play’ga chiqarish

1. Play Console’da dasturchi akkauntini tekshirib, **Vektor GP** ilovasini yarating. Birinchi versiya package ID’si `uz.vektorgp.game`, versionCode 1. Oldin Play Console’ga yuklangan bo‘lsa, yangi versionCode qo‘ying.
2. Avval telefonga debug APK o‘rnating. O‘yin ochilishi, 10–15 daqiqalik poyga seansi, sensorli boshqaruv, pauza, Chorsu V2 va LAN’ni sinang. Play buildni sinash uchun imzolangan AAB’ni **Internal testing** yo‘liga yuboring.
3. AAB’ni o‘z upload key’ingiz bilan imzolang. Android Studio yuqoridagi tartibni bajaradi. Tayyor imzosiz bundle uchun alternativa:

   ```bash
   jarsigner -keystore vektorgp-upload.jks -signedjar vektor-gp-play-signed.aab vektor-gp-play-unsigned.aab vektorgp
   jarsigner -verify vektor-gp-play-signed.aab
   ```

   JDK parolni so‘raydi. Kalit va parol loyihaga kiritilmaydi. Birinchi Play relizida Play App Signing sozlanadi.

4. `docs/google-play/STORE-UZ.md` tavsifi, 512×512 ikonka va 1024×500 feature graphic’dan foydalaning. Joriy build’dan kamida ikki haqiqiy ekran kadrini va Play Console’dagi yordam emailini qo‘shing.
5. **App content** bo‘limida Data safety, IARC reytingi, target audience va ads deklaratsiyalarini haqiqiy funksiyalar asosida to‘ldiring. Multiplayerda o‘yinchi nomlari, xona ma’lumotlari, poyga holati va tayyor xabarlar qurilmadan serverga chiqadi. Server va disk jurnali qanday yuritilishiga qarab Data safety deklaratsiyasini tasdiqlang. Custom nomlar va multiplayer aloqa borligini reyting va foydalanuvchi kontenti anketasida ko‘rsating.
6. `public/privacy.html` ilova ichidagi Credits sahifasida mavjud. Xuddi shu HTML’ni ommaviy HTTPS manzilga joylang. Aloqa bo‘limidagi havolani ishlaydigan yordam emaili bilan to‘ldiring va o‘sha ommaviy URL’ni Play Console’ga kiriting.
7. 2023-yil 13-noyabrdan keyin ochilgan shaxsiy akkaunt uchun Play odatda 12 testerning 14 kun uzluksiz opt-in holatidagi yopiq sinovini so‘raydi. Shart bajarilgach, Console’dan production access so‘raladi.

Oydin ko‘rfaz modelidagi 84-tekstura Vektor GP banneriga almashtirildi. Modelning CC BY 4.0 atribusiyasi Credits’da qoladi. Telefon va planshetda haqiqiy ekran ko‘rinishini alohida tekshiring. API 36 bilan katta ekranlarda Android orientatsiya cheklovlarini chetlab o‘tishi mumkin.

### Rasmiy manbalar

- Android 16 / API 36 — https://support.google.com/googleplay/android-developer/answer/11926878
- Play App Signing — https://support.google.com/googleplay/android-developer/answer/9842756
- Yopiq sinov — https://support.google.com/googleplay/android-developer/answer/14151465
- Data safety — https://support.google.com/googleplay/android-developer/answer/10787469
- Do‘kon rasmlari — https://support.google.com/googleplay/android-developer/answer/9866151


## v42 LAN va mobil menyu yangilanishi

Ulanish, yangi 4 raqamli xonalar, test natijalari va APK imzo holati uchun [LAN_ANDROID_V42.md](LAN_ANDROID_V42.md) ni o‘qing. Android versiyasi 1.1 (versionCode 2).

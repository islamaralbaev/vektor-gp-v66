# Vektor GP v66 — iPhone/iPad uchun iOS loyihasi

v65 manba kodiga iOS platformasi qo‘shildi. iOS ilovasi o‘yinning web build’ini o‘z ichiga oladi; oddiy o‘yin uchun tashqi saytga ulanish talab qilinmaydi. LAN multiplayer alohida serverdan foydalanadi.

**Bu paket — iOS manba loyihasi. Tayyor, imzolangan IPA emas.** Linux’da web build, Capacitor sync va quyidagi tekshiruvlar bajarildi. Native Xcode kompilyatsiyasi, Simulator, haqiqiy iPhone, GPU/FPS va iPhone–PC LAN sinovlari bajarilmadi.

## Talablar

- iOS/iPadOS **15.0+** — Capacitor 8’ning minimumi. Bu eski telefonlarda yuqori FPS kafolati emas.
- Native build uchun **Mac va Xcode 26.0+**, Xcode Command Line Tools.
- Node.js **22+**.
- Swift Package Manager ishlatiladi; ushbu loyihaga CocoaPods o‘rnatish shart emas.
- Qurilmaga o‘rnatishda Apple signing sozlamalari kerak. O‘z iPhone’ingizda Xcode orqali sinash uchun shaxsiy Apple Account’dan foydalanish mumkin. App Store/TestFlight tarqatishi Apple Developer Program talab qiladi.

Capacitor iOS runtime’i core bilan bir xil **8.6.0** versiyaga mahkamlandi. Mavjud App, Haptics, Splash Screen va Keep Awake plaginlarining iOS paketlari ulandi.

## Mac’da eng oson ishga tushirish

ZIP’ni oching. Terminalda `vektor-gp-v66` papkasiga kiring:

```bash
npm ci
npm run ios:sync
npm run ios:open
```

Yoki `ios_ishga_tushirish.command` ni oching. macOS uni ishga tushirmasa, yuqoridagi buyruqlarni Terminalda bajaring.

Xcode’da:

1. `ios/App/App.xcodeproj` loyihasini oching. SPM paketlari yechilishini kuting.
2. **App target → Signing & Capabilities → Team** ichida o‘z Team’ingizni tanlang. Automatically manage signing yoqilgan bo‘lsin.
3. Bundle Identifier `uz.vektorgp.game`. Agar bu identifikator Team’ingizda mavjud bo‘lmasa yoki band bo‘lsa, iOS target’da o‘zingizga tegishli noyob identifikator tanlang.
4. iPhone’ni ulang, qurilmada kompyuterga ishonchni tasdiqlang va Xcode’da o‘sha qurilmani tanlang. Developer Mode so‘ralsa, qurilmada uni yoqing.
5. **Run ▶** ni bosing.

Simulator ham Xcode’dagi qurilmalar ro‘yxatidan tanlanadi. Simulator FPS’i haqiqiy iPhone unumdorligini ko‘rsatmaydi.

## Windows’da nima qilish mumkin

`ios_loyihani_tayyorlash.bat` yoki quyidagilar web build va iOS aktivlarini tayyorlaydi:

```bash
npm ci
npm run ios:sync
```

Bu buyruqlar Windows’dan native IPA yaratmaydi. Keyingi bosqich Mac/Xcode’da yoki macOS build xizmatida bajariladi.

`.github/workflows/ios.yml` — ixtiyoriy, **qo‘lda** ishga tushiriladigan macOS CI namunasi. Repo va GitHub Actions’dan foydalanayotgan bo‘lsangiz, **Actions → iOS build check → Run workflow** orqali ishlatasiz. Bu chatda repo yaratilmagan, kod yuborilmagan va workflow ishga tushirilmagan.

Workflow Simulator `.app` zip’i va **imzosiz** `.xcarchive` zip’ini yaratishga sozlangan. Imzosiz arxivni iPhone’ga to‘g‘ridan-to‘g‘ri o‘rnatib bo‘lmaydi. Yakuniy imzolangan native yig‘ish va tarqatish uchun o‘z Apple signing sozlamalaringiz kerak. Mavjud Android signing PEM fayllari `.gitignore`ga kiritilgan; ularni repo’ga qo‘shmang.

## Buyruqlar orqali native build

Mac’da web fayllarni yangilash va Simulator build:

```bash
npm run ios:simulator
```

Natija: `build-ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app`. Bu Simulator uchun, haqiqiy iPhone uchun emas.

Mac’da shaxsiy Team bilan device archive:

```bash
VGP_APPLE_TEAM_ID=ABCDEFGHIJ npm run ios:archive
```

`ABCDEFGHIJ` o‘rniga haqiqiy 10 belgili Apple Team ID yoziladi. Xcode’da hisob sozlangan bo‘lishi kerak. Bu buyruq automatic signing/provisioning’dan foydalanadi. Natija: `build-ios/VektorGP.xcarchive`.

Imzosiz native kompilyatsiya tekshiruvi:

```bash
VGP_IOS_UNSIGNED=1 npm run ios:archive
```

Imzosiz arxiv o‘rnatiladigan IPA o‘rnini bosa olmaydi.

## IPA, TestFlight va App Store

Xcode’da **Product → Archive → Organizer → Distribute App** orqali mos tarqatish usulini tanlang. Apple akkaunti, Team, bundle identifikatori va provisioning mos bo‘lishi kerak.

Xcode eksportida yaratilgan `ExportOptions.plist` bo‘lsa, tayyor **imzolangan** archive’ni CLI orqali eksport qilish mumkin:

```bash
VGP_EXPORT_OPTIONS=/to/liq/yol/ExportOptions.plist npm run ios:export
```

Eksport fayllari `build-ios/export`ga tushadi. Bu loyiha foydalanuvchining Apple sertifikati, private key’i yoki provisioning profilini saqlamaydi. App Store sahifasi, skrinshotlar, maxfiylik bayonoti va ko‘rib chiqishga yuborish bu ishda bajarilmadi.

## iOS uchun qilingan o‘zgarishlar

- iPhone va iPad uchun landscape-left/right, to‘liq ekran va status/home indicator sozlamalari.
- SceneDelegate haqiqatan `GameViewController`ni ochadi; storyboard’dagi nomni almashtirish bilangina cheklanilmadi.
- Safe area’ni web CSS boshqaradi. WKWebView qo‘shimcha avtomatik inset/zoom/bounce effektini qo‘shmaydi; ichki menyular scroll’i saqlanadi.
- Mavjud Vektor GP ikonka va splash’i iOS asset catalog’iga joylandi. Ilova ikonkasi 1024×1024, alpha’siz.
- LAN uchun usage description va ATS local-network sozlamalari. iOS 17+ uchun private IPv4/IPv6 CIDR diapazonlariga mahalliy HTTP istisnolari berildi. Butun internetga arbitrary-load istisnosi qo‘shilmadi.
- Motion usage description, foydalanuvchi bosishi orqali tilt ruxsati, rad etilganda tugmalar va tushunarli xabar. Saqlangan tilt rejimi yangi WebKit sessiyasida ruxsatga muhtoj bo‘lsa, boshqaruv ustida ruxsat/tugmalar tanlovi chiqadi.
- iOS’da Android-only `App.exitApp` va hardware back API’si chaqirilmaydi.
- WebKit audio interruption’dan keyingi resume va touch orqali audio’ni qayta ochish. Mavjud fon/pauza/wake-lock mantiqi saqlandi.
- Xcode shared scheme, Simulator/archive/export buyruqlari va ixtiyoriy Mac CI workflow.

iOS marketing version **3.1.0**, build **66**. Android’dagi mavjud v65 versionCode/signing fayllari bu ishda yangilanmadi. Fizika parametrlariga, trassa geometriyasiga va AI modeliga tegilmadi.

## iPhone’da LAN ulanishi

1. PC yoki Mac’da mavjud `npm run server` serverini ishga tushiring. Production web fayllari kerak bo‘lsa avval `npm run build` bajaring.
2. iPhone va server bir xil Wi-Fi tarmog‘ida bo‘lsin.
3. Multiplayer’da serverning haqiqiy LAN **IP:port** manzilini kiriting: masalan, `192.168.1.10:3000`. iPhone’dagi localhost server kompyuteri emas. Simulator’da ham shu loyiha LAN IP’dan foydalanadi.
4. Host xona ochadi; qolganlar bir xil serverdagi 4 raqamli kod bilan kiradi. Xona kodi IP/port o‘rnini bosmaydi.
5. Local Network ruxsat oynasi chiqsa, ruxsat bering. WKWebView va OS versiyasiga qarab alohida native LAN so‘rovi chiqmasligi ham mumkin.

Internet serveri uchun TLS’li **wss://** manzil ishlating. LAN’dagi firewall yoki guest Wi-Fi/client isolation to‘siqlari koddan tashqari tekshiriladi. Android yoki iPhone’da “Xona yaratish” mavjud Node serverni telefonga ko‘chirmaydi.

## Bajarilgan tekshiruvlar

- `npm run build`: TypeScript va production Vite build o‘tdi.
- `npx cap add ios --packagemanager SPM` va `npx cap sync ios`: o‘tdi, 4 iOS plagin topildi.
- `npm run test:ios`: dependency/runtime mosligi, SPM yo‘llari, offline config, simulator/signed/unsigned build rejalari, motion grant/deny/unavailable, iOS/Android lifecycle API guard’lari, plist/scene/scheme/icon/privacy tekshiruvlari o‘tdi. Lifecycle plaginlari maketlar bilan tekshirildi.
- Web build’dagi **46 fayl** iOS `public` nusxasi bilan byte-for-byte mos.
- `npm run test:controls`: mavjud sensor/input/device-tier va avtomatik aylana sinovlari o‘tdi.
- `npm run test:lan`: mavjud mahalliy server/protokol regressionlari o‘tdi. Bu haqiqiy iPhone LAN testi emas.
- `scripts/ios/web-test.mjs`: Chromium software WebGL’da iPhone UA/ekran emulyatsiyasi, iPad o‘lchami, inset va klaviatura kabi tor viewport; ruxsat rad/grant UI holatlari tekshirildi. Bu Safari/WebKit yoki haqiqiy iPhone testi emas.
- Linux’da native build buyrug‘i Mac/Xcode kerakligini aniq bildirib to‘xtashi tekshirildi.
- Xcode `build/archive/export`, Apple signing, iOS Simulator, haqiqiy telefon, real LAN va FPS sinovlari **bajarilmadi**.

Yangi loglar `verification/v66-ios/` ichida. `npm run test:ios` dagi plist tekshiruviga Python 3 standard library kerak; oddiy web/iOS build uchun bu test vositasi majburiy emas.

## Telefonda tekshirish tartibi

1. Xcode’da Simulator kompilyatsiyasi va haqiqiy iPhone Run.
2. Landscape ikki tomonga aylantirish, notch/home indicator va menyu scroll’i.
3. Bir vaqtda rul + gaz + tormoz, tilt grant/deny va saqlangan tilt bilan qayta ochish.
4. Birinchi bosishdan keyingi ovoz, qulf/fon → qaytish, qo‘ng‘iroq/audio interruption.
5. PC → iPhone, Android → iPhone, iPhone → iPhone LAN; 0047/0000, yuklanishni kutish, umumiy start va finish.
6. Og‘irroq Chorsu/Oydin sahnalarida 10–15 daqiqa haydash: FPS, qizish, xotira va WebGL tiklanishi. Zarurat bo‘lsa mavjud grafik darajasini tanlang. O‘lchovsiz aniq FPS va’da qilinmaydi.

## Rasmiy manbalar

- Capacitor 8 muhit talablari: https://capacitorjs.com/docs/v8/getting-started/environment-setup
- iOS qo‘llab-quvvatlashi: https://capacitorjs.com/docs/v8/ios
- Swift Package Manager: https://capacitorjs.com/docs/v8/ios/spm
- Apple local networking: https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking
- ATS IP/CIDR istisnolari: https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsexceptiondomains
- Local network privacy: https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy
- Capacitor privacy manifest: https://capacitorjs.com/docs/v8/ios/privacy-manifest
- Apple test va tarqatish: https://developer.apple.com/help/account/membership/programs-overview

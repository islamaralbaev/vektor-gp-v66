# Vektor GP v42 — LAN va Android yangilanishi

2026-11-19. Android: `uz.vektorgp.game`, versionName **1.1**, versionCode **2**. LAN protokoli **2**.

## Qanday ishga tushirish va ulanish kerak

1. ZIP’ni alohida papkaga oching. PC’da Node.js 22+ kerak. `ishga_tushirish.bat` ni oching; birinchi ishga tushirishda paketlarni o‘rnatish uchun internet kerak bo‘lishi mumkin. BAT production build’ni yig‘adi va optimallashtirilgan brauzer ochish tartibidan foydalanadi.
2. Server oynasini ochiq qoldiring. U barcha mahalliy interfeyslarda (`0.0.0.0`) tinglaydi. Odatdagi port **3000**; oynada masalan `http://192.168.1.10:3000` chiqadi. IP har bir tarmoqda boshqacha.
3. PC’dagi Multiplayer’da shu serverga ulaning. Serverning HTTP manzilidan ochilgan brauzerda manzil avtomatik olinadi. Android’da server PC’sining **IP:port** manzilini kiriting; telefonning `localhost` manzilidan foydalanmang. Ilova kiritilgan manzilni saqlaydi. Bu APK avtomatik LAN skanerini qo‘shmaydi.
4. Bir odam **Xona yaratish** ni tanlab, masalan **0047** kodini, trassani, kun vaqtini, aylanalar va AI sonini belgilaydi. **0000** ham ishlaydi.
5. Ikkinchi qurilma aynan shu serverga ulanib, **Ulanish → 0047** ni kiritadi. Ochiq xonalar ro‘yxatidan ham kirish mumkin.
6. Host lobby’da sozlamalarni o‘zgartirishi mumkin. Sozlama o‘zgarsa tayyorlik qayta tasdiqlanadi. Qolgan haydovchilar **Tayyorman** ni bosadi, host start beradi. Barcha qurilmalar trassa va sahnani yuklamaguncha start chiroqlari yoqilmaydi. Yuklanishni bekor qilish tugmasi bor.

**Android’da xona yaratish** xona egasini telefonga o‘tkazadi. Mavjud Node.js server baribir PC yoki boshqa mos server qurilmasida ishlab turishi kerak. Android → Android ham o‘sha server orqali ishlaydi; APK ichiga Node server joylashtirilmadi.

Terminaldan ishlatish: `npm ci`, `npm run build`, `npm run server`. Boshqa port uchun serverga `PORT` muhit o‘zgaruvchisini bering va qurilmalarda aynan shu portni yozing.

`ishga_tushirish_5173.bat` alohida Vite ishlab chiqish rejimi bo‘lib, LAN xonalar serverini o‘zi yoqmaydi. LAN uchun asosiy BAT yoki alohida `npm run server` kerak. 5173 va 3000 portlarining o‘zi fizik parametrlarni o‘zgartirmaydi; turli papka/build ishlayotganini tekshiring.

Aloqa yo‘q bo‘lsa: bir xil Wi-Fi, to‘g‘ri PC IP/port, server oynasi va Windows’ning xususiy tarmoqdagi kirish ruxsatini tekshiring. Guest Wi-Fi yoki AP/client isolation qurilmalarni bir-biridan ajratishi mumkin. “Serverga ulanib bo‘lmadi” va “Bunday kodli xona yo‘q” xabarlari alohida.

## Aniqlangan sabablar va tuzatishlar

| Sabab | Tuzatish |
| --- | --- |
| Native WebView’dagi localhost server PC’sini ko‘rsatmaydi; portsiz oddiy IP 80-portga ketishi mumkin edi. | Android loopback manzillarini rad etadi, LAN IP so‘raydi. Sxemasiz IP uchun 3000-port, kiritilgan HTTP/WS manzilida esa uning porti ishlatiladi. |
| Xona kodi tasodifiy harflardan yaratilardi; yaratishda barcha poyga sozlamalari va kun vaqti uzatilmasdi. | Host kiritadigan satr ko‘rinishidagi 4 raqam, serverdagi yagona kodlar registri, atomic bandlik tekshiruvi, qo‘llab-quvvatlanadigan kun vaqtlari va lobby tahriri. |
| Server 25 soniyadan, mijoz 12 soniyadan keyin yuklanishni majburan o‘tkazardi; model warm-up’ida ham 900 kadrli fallback bor edi. | Multiplayerda majburiy tayyorlik olib tashlandi. Barcha ulangan a’zolarning haqiqiy tayyorligi va trassa ta’rifi hash’i tekshiriladi. Resurs/shader xatosi yuklanishni lobby’ga qaytaradi. |
| Kun vaqti mahalliy sozlamadan olinardi. | Session server tasdiqlagan kun vaqtini sahnaga uzatadi. |
| Gridga sig‘maydigan AI faqat startda qisqartirilardi. | Lobby’da ham insonlar + AI sig‘imi nazorat qilinadi. So‘ralgan va amaldagi AI farqi ko‘rsatiladi; AI 0 qo‘llanadi. |
| Custom trassa har lobby renderida qayta ro‘yxatga olinib, build keshi bekor qilinardi. | O‘zgarmagan trackData uchun WeakMap orqali bir xil qurilgan trassa ishlatiladi; yangi geometriyada kesh yangilanadi. |
| WebView fon holatida control pong yuborishi, lekin JS/AI ishlamasligi mumkin; eskirgan reconnect’da xona holati qolib ketishi mumkin edi. | JS heartbeat, uzilgan sessiya uchun 10 soniyalik qayta ulanish, server cleanup va yangidan ulanishda aniq bo‘sh xona xabari. Socket, retry va polling timerlari tegishli chiqishlarda tozalanadi. |
| Multiplayerdagi pauza menyusi faqat bitta mijozni qayta boshlashi mumkin edi. | Mahalliy restart multiplayerda ishlatilmaydi. Host umumiy poygani tugatib, natijalar orqali yangi poyga ochadi. |
| Telefon menyusi bitta katta ustunga tushardi, yashirin studiya esa renderni davom ettirardi. | Landscape’da ixcham PC uslubidagi ustunlar, portrait’da scroll, safe area/visualViewport, kamida 44px touch tugmalari. Yopilgan yoki fon holatidagi menyu/studiya Canvas renderi to‘xtaydi. |

Xona o‘chirilgach kodi bo‘shaydi. Bir xil kodni o‘z xonasini yaratgan host qayta yuborsa, yangi xona yaratilmaydi: amaldagi holat qaytariladi.

## Tarmoq vakolatlari va cheklovlar

Server xona, sozlamalar, grid, umumiy start va checkpoint/lap/natijalarni boshqaradi. Har mijoz o‘z bolidining fizik hisobini qiladi; **AI’ni faqat host mijoz hisoblaydi**. Server boshqa mijozning bolidi yoki AI uchun kelgan begona state’ni qabul qilmaydi. Harakat 20 Hz uzatiladi, masofadagi bolidlar mavjud interpolatsiya orqali chiziladi.

Doimiy host chiqishida xona egasi boshqa a’zoga o‘tadi. Boshlangan poygada eski hostning AI’lari xavfsiz chiqariladi/DNF bo‘ladi: boshqa qurilmada ikkinchi mustaqil AI simulyatsiyasi ochilmaydi. Boshqa haydovchilar davom etishi mumkin. Yuklanishda a’zo butunlay chiqsa, grid o‘zgarishi sabab yuklanish bekor qilinib lobby’ga qaytiladi.

Fon holatidagi Android’da OS WebView yoki tarmoqni to‘xtatishi mumkin. Qisqa uzilishda joy tiklanadi; server sessiyani tozalab bo‘lgan bo‘lsa, qayta serverga ulanib xonaga kirish kerak. Boshlangan poygaga yangi kirish cheklangan. Bu qurilmalar orasida hisoblashni uzluksiz ko‘chirish tizimi emas.

## O‘zgargan asosiy fayl va funksiyalar

| Fayllar | Vazifa |
| --- | --- |
| `shared/rooms.mjs`, `shared/rooms.d.mts`, `src/net/protocol.ts` | Raqamli kod validatsiyasi, sig‘im/protokol, kun vaqti/hash/loaded maydonlari. |
| `scripts/net/track-catalog.ts`, `server/tracks.json`, `package.json` | Mavjud registrdan server uchun uzunlik, hash, grid va vaqtlar katalogi; build’da yangilanadi. |
| `server/index.mjs`: `raceSettings`, `constrainAi`, `resetReady`, `cancelLoading`, `checkLoading`, `onMessage`, `leaveRoom` | Server validatsiyasi, yaratish/ulanish, AI, tayyorlik, uzilish, start va natija oqimlari. |
| `src/net/address.ts`: `socketAddress`; `src/net/client.ts`: `defaultServer`, `open`, `scheduleRetry`, `startPing`, `handle`, `disconnect` | Android IP/port, protokol mosligi, xatolar, reconnect va polling holatlari. |
| `src/net/mpSession.ts`: `roomTrackId`, `trackShare`, `mpSetup` | Custom trassa keshi, hash va server kun vaqtini session’ga uzatish. |
| `src/game/session.ts`, `src/game/DriveScene.tsx`: `Warmup`, `Scene` | Session muhiti va haqiqiy sahna tayyorligi. Fixed timestep/grip/tormoz/rul parametrlariga tegilmadi. |
| `src/game/prepare.ts`, `src/ui/LoadingScreen.tsx`, `src/App.tsx`: `prepareSession`, `Drive`, `Curtain` | Resurs xatosi/cancel, eskirgan async tayyorlashni saqlamaslik, loaded hash va yuklanish progressi. |
| `src/ui/Multiplayer.tsx`: `RoomChooser`, `RoomCode`, `RaceFields`, `Lobby`, `MpLoading` | Yaratish/ulanish, raqamli klaviatura, sozlamalar, tayyorlik va xatolar UI’si. |
| `src/ui/PauseMenu.tsx` | Host boshqaradigan umumiy tugatish, multiplayerda mahalliy restartning oldini olish. |
| `src/ui/SceneActivity.tsx`, `src/ui/MainMenu.tsx`, `src/ui/CarBuilder.tsx` | Qoplangan/yashirin/offscreen studiyani render qilmaslik. |
| `src/ui/styles.css`, `src/native/platform.ts` | Responsive menyular, klaviatura viewport’i, safe area, lobby’dan back bosganda socketni yopish. |
| `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml` | 1.1 / versionCode 2, klaviatura uchun adjustResize. Capacitor sync yaratadigan yordamchi fayllar ham yangilandi. |
| `scripts/net/*test*`, `scripts/net/ui-fixture.tsx` | Quyidagi regression va UI tekshiruvlari. |

## Bajarilgan tekshiruvlar

| Tekshiruv | Natija / doira |
| --- | --- |
| `npm run build` | TypeScript va production Vite build o‘tdi. |
| `npm run android:sync` | Android’ga yangi web aktivlar ko‘chirildi, 4 mavjud plugin sinxronlandi. |
| `npm run test:lan` | Real mahalliy HTTP/WebSocket server bilan barcha testlar o‘tdi. |
| Kodlar | 0047/0000, noto‘g‘ri/yo‘q/band/to‘la/boshlangan xona, bir vaqtda bir kodni yaratish, o‘chirilgan kodni qayta ishlatish. |
| Sozlamalar | Trassa katalogi va hash, kun vaqti, aylanalar, host vakolati, AI 0/max va yangi o‘yinchiga joy ajratish. |
| Start/reconnect | 26 soniya yuklanmagan mijoz bilan start berilmasligi, uzilgan joyni tiklash, hash mos kelmasa cancel, bir xil start va grid. |
| Harakat/natijalar | Ikki tomonlama state relay, yaw va aylana chegarasi interpolatsiyasi, host-only AI, chiqib ketgan kollayderni tozalash. Ikki inson + AI uchun checkpointlar bilan to‘liq aylana va umumiy finish/natija **sun’iy state va tezlashtirilgan server soati** yordamida tekshirildi. Bu haydash benchmarki emas. |
| Fon/sessiya cleanup | JS heartbeat eskirishi, host cleanup/migratsiya, muddati o‘tgan token bilan bo‘sh xonaga qaytish — tezlashtirilgan soatli protokol testi. |
| Mobil UI | Headless Chromium, software WebGL: 844×390 telefon, 1024×768 planshet, 390×844 portrait, 844×240 klaviatura kabi tor viewport, 1440×900 desktop. 14 ta UI/holat tekshiruvi o‘tdi; sahifa xatosi yo‘q. |
| UI ekranlari | Bosh menyu, setup/mashg‘ulot, garaj, settings, create/join, lobby, pauza, natijalar, quick-race. Haqiqiy UI orqali 0047 yaratildi, yo‘q xona xatosi va numeric input tekshirildi. |
| Render | Garaj ustiga sozlama ochilganda frameloop `never`, yopilganda `always` bo‘lishi tekshirildi. |
| `npm run test:session` | Mavjud session/pit/collision sinovlari o‘tdi. |
| `npm run test:stability-physics` | Ackermann/tormoz/spin/fixed timestep regressionlari o‘tdi. 30/60/144 render FPS uchun bir xil fixed-tick natija; bu GPU FPS o‘lchovi emas. |
| Android | `assembleDebug` va `bundleRelease` o‘tdi; APK imzosi tekshirildi, AAB imzosizligi tekshirildi. |

Qayta ishga tushirish buyruqlari yuqoridagi jadvalda va `package.json`da. Browser harness uchun alohida mavjud Playwright va Chromium kerak; ular o‘yinning dependency’lariga qo‘shilmadi. `scripts/net/mobile-ui-test.mjs` `VGP_PLAYWRIGHT_MODULE` va `VGP_CHROMIUM` yo‘llarini qabul qiladi.

Loglar va viewport natijalari `verification/` papkasida.

## Siz bajarishingiz kerak bo‘lgan sinovlar

Haqiqiy PC → PC, PC → Android va Android → Android Wi-Fi sinovlari, real telefonda o‘rnatish, sensor klaviatura/safe area, fon → qaytish, amaliy to‘liq poyga va GPU/FPS/harorat o‘lchovlari bajarilmadi.

- Bitta serverda 0047 yarating va turli ikki qurilmadan qo‘shiling. Bir xil trassa/kun vaqti/laps/AI ko‘rinishini tekshiring.
- Android yuklanayotganda boshqa qurilma startdan chiqib ketmasligini, so‘ng chiroqlar birga ishlashini ko‘ring.
- AI 0 va ko‘p AI bilan aylana tugating; natijalarni taqqoslang.
- Wi-Fi’ni qisqa uzib ulang; so‘ng ilovani uzoqroq fonga olib qayting. Qisqa tiklanish bilan eskirgan sessiyaning farqini tekshiring.
- Hostni chiqaring: lobby’da migratsiya, poygada eski AI’larning chiqarilishini tekshiring.
- Uzun Chorsu V2 nomi, garage/setup scroll’i, klaviaturada kod va tasdiqlash tugmasining ko‘rinishi, notch va planshet ekranini tekshiring.
- Grafik darajalarini telefonda tanlang; fizikani o‘zgartirmasdan haqiqiy FPS va xotirani kuzating. Oshgan FPS soni yoki avvalgi PC’dagi 130–144 FPS Android’da kafolatlanmaydi.

## APK va Google Play AAB

Test APK **Android debug sertifikati bilan imzolangan**. Oldingi v41 test APK bilan sertifikati mos emasligi tekshirildi; shu sabab uning ustiga update sifatida o‘rnatish rad etilishi mumkin. Eski ilovani olib tashlash uning mahalliy saqlangan ma’lumotlarini o‘chirishi mumkin: kerakli garaj bolidlarini mavjud eksport/share code orqali saqlab oling. Muqobil yo‘l — avvalgi debug private key saqlangan bo‘lsa, ushbu manbani o‘sha kalit bilan qayta imzolash.

Release AAB **imzosiz**. Uni Play Console’ga yuklashdan oldin o‘zingizning upload key’ingiz bilan imzolang (`README-ANDROID.md`). Foydalanuvchining kaliti yo‘qligi sababli uning nomidan imzolanmadi va Play Marketga chiqarilmadi. Play’da e’lon qilish tekshiruvlari alohida.

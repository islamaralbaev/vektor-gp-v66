# Vektor GP · Chorsu va Chorsu V2

## Windows’da ochish

1. ZIP’ni yangi papkaga to‘liq oching. Node.js 22 yoki yangirog‘i kerak.
2. Oddiy poyga yoki LAN uchun `ishga_tushirish.bat`ni bosing. O‘yin odatda `http://localhost:3000`da ochiladi.
3. Mahalliy ishlab chiqish yoki 5173 bilan taqqoslash uchun papkadagi `ishga_tushirish_5173.bat`ni bosing. Ushbu BAT Vite’ni 5173-portda ishga tushiradi va mavjud ajratilgan Chrome profilidan foydalanadi.
4. Trassa tanlash strelkalari bilan **Chorsu Grand Circuit** yoki **Chorsu V2 — Chorsu–G‘afur G‘ulom**ni tanlang. Qolgan ishga tushirish va LAN ma’lumotlari `ISHGA_TUSHIRISH.md`da.

## 1 · Chorsu Grand Circuit

Avval ham uylar va daraxtlar alohida obyektlar bo‘lgan. Binolar oddiy bo‘yalgan to‘rtburchak, chinor tojining yaqin varianti esa kesishgan shaffof tekisliklardan tuzilgan. Joylashuv tekshiruvi bino markazini nazorat qilgan. Bino burchagi yoki daraxt tojining bino fasadiga kirib qolishi shu usulda aniqlanmagan.

Uy va savdo binolariga oynalar, hoshiyalar, yon devorlar va tomlar qo‘shildi. Daraxtning tanasi, shoxlari va ko‘p bo‘lakli 3D toji fasaddan mustaqil. Yapaloq toj kartalari olib tashlandi. Bino joylashuvi devor va pit koridori bo‘yicha, daraxt esa tojning radiusi bilan bino uchastkasiga nisbatan tekshiriladi.

Eski gumbaz tepasi bilan tagidagi ochiq baraban radiuslari mos kelmagan. Tom va baraban oralig‘i uzluksiz aylanish qobig‘i bilan yopildi. Pastki halqa, baraban va tom bitta sirt, atrofiga alohida tayanchlar qo‘yilgan. Sirt odatiy old-yuz culling bilan ishlaydi. Har bir bozor kompozitsiyasida aynan uchta yirik pavilon bor. Bu o‘yin uchun tanlangan kompozitsiya. Yirik gumbazlarning o‘lchamlari, pavilonlar oralig‘i, xizmat xonalari, past bostirmalar va rastalar sahna o‘lchamlari. Odam yo‘laklari va ko‘ndalang o‘tishlar uchun bo‘shliq qoldirilgan.

Chorsu uchun eski `src/data/tracks/chorsu.ts` baytma-bayt saqlandi. `c99336` ghost hashi, `chorsu` ID, **4 657,41 m** centerline, pit va fizik konfiguratsiya saqlandi. Yangilanish faqat sahna qatlamida qo‘llanadi.

## 2 · Chorsu V2 marshruti

| Xarita centerline varianti | Taxminiy uzunlik | Chorrahasi va poyga xususiyati | Pit/start |
| --- | ---: | --- | --- |
| A · Zarqaynar, Abdulla Qodiriy, Sebzor, Zulfiyaxonim, Abay, Navoiy, Beruniy va Saqichmon | **5,73 km** | Ikkala metro tomoni, Chorsu bozori, bog‘ va Hadra. Sebzor/Zulfiyaxonim va ko‘p polosali chorrahalarda ajratilgan yo‘nalishlarni poyga uchun bitta koridorga ulash kerak. Uzun Abay va Navoiy uchastkalari bor. | Navoiyda, Hadra va Abay oralig‘ida |
| B · Abdulla Qodiriydan to‘g‘ri Abayga | **4,98 km** | Sebzor shimoli va Zulfiyaxonim tushib qoladi. Kamroq tutashuv talab qiladi. Yopiq halqa Saqichmon orqali qaytadi. Uzunlik chegarasiga yetmaydi. | Navoiyda |
| C · Navoiydan Samarqand Darvoza va Ko‘kcha Darvoza orqali Saqichmonga qaytish | **6,65 km** | Janubi-g‘arbiy sektor va qo‘shimcha keskin burilishlar bor. G‘arbiy yo‘llarda torroq qism ko‘proq. Uzunlik yuqori chegaradan oshadi. | Navoiyda |

Hisob OSM yo‘l poliliniyalari va shahar kengligiga mos mahalliy WGS84 metr proyeksiyasiga tayandi. Ikki tomonlama qatnov bo‘laklari orasidagi ayrim mahalliy burilishlar poyga yo‘li uchun tutashtirilgan. Poliliniyadagi takroriy rampalar va qaytishlar olib tashlangan. Tanlangan A varianti geometriyasi o‘yin uchun soddalashtirilgach, o‘yin centerline’i **5 521,36 m**. Yopiq aylana Navoiy → Hadra → Beruniy → Saqichmon → Zarqaynar → Abdulla Qodiriy → Sebzor → Zulfiyaxonim → Abay → Navoiy yo‘nalishida. Birinchi va ikkinchi sektor chegaralari mos ravishda Saqichmon va Sebzor tomonda.

### Haqiqiy joylashuvdan o‘yinga moslashtirish

- Qatnov bo‘laklari va chorrahalar ayrim joylarda bitta poyga tasmasiga birlashtirildi. Burilishlarni yumaloqlash va yo‘lni yaxlitlash mahalliy o‘zgarishlar. Shahar bo‘ylab bir xil sun’iy masshtablash qo‘llanmadi.
- 11,5 m, 13 m va 15 m kengliklar poyga uchun belgilangan. OSM’ning `lanes` va `surface` belgilari hamda sun’iy yo‘ldoshda ko‘rinadigan ajratuvchi orol va qatnov koridoridan foydalanildi. Har bir asfalt cheti geodezik o‘lchov bilan tasdiqlanmagani uchun kengliklar o‘yindagi qiymatlar sifatida ko‘rsatilgan. Balandlik uchun tekis profil ishlatiladi.
- Navoiy bo‘ylab chap tomondagi vaqtinchalik pit-lane, garaj, beton to‘siq, kerblar va qochish maydonlari o‘yin uchun qo‘shildi. Pit chiqishi bo‘ylab +50 m silliq ulanish bor. Kirish startdan taxminan 165 m oldin, chiqish startdan 235 m keyin.
- Asosiy Chorsu gumbazi hududga geografik bog‘langan. Ikki yirik yordamchi gumbaz, rastalar, pavilonlar va piyoda yo‘laklarining joylashuvi o‘yin dizayniga moslashtirilgan. Ko‘kaldosh, sirk, metro kirishlari va Qodiriy bog‘i tanib olish uchun modellashtirilgan. Bino balandliklari OSM qavat soni bo‘lsa shundan, qolgan joylarda o‘yin taxminidan olingan.
- V2 ID’si `chorsu_v2`, ghost hashi `1cy0slu`. Har ikki trassada rekordlar, Ghost va setup alohida saqlanadi.

## Manbalar

- [OpenStreetMap](https://www.openstreetmap.org/#map=15/41.328/69.234) va [OSM v0.6 map API](https://api.openstreetmap.org/api/0.6/map?bbox=69.225,41.323,69.235,41.333) — yo‘l tutashuvlari, nom va qatnov yo‘nalishlari, marshrut koridorlari, metro nuqtalari va bino footprint’lari. 214 ta yaqin bino joyi sahnada qoldi. Burchak va o‘lchamlar OSM poligonidagi soddalashtirilgan to‘rtburchaklardan hosil qilingan.
- [Chorsu · Yandex Maps](https://yandex.com/maps/org/chorsu/73971814447/) va [Chorsu maydoni](https://yandex.com/maps/10335/tashkent/geo/1532671900/) — bozor manzili, Saqichmon tomoni, maydon va metro konteksti. Panoramaning havolasi topildi. Interaktiv panoramada barcha asfalt qirralari tasdiqlanmadi.
- [Chorsu metro](https://yandex.com/maps/10335/tashkent/stops/1543141449/) va [G‘afur G‘ulom metro](https://yandex.uz/maps/10335/tashkent/stops/1543141380/) — hudud va metro nomlari. [Qodiriy bog‘i](https://yandex.uz/maps/org/204039675174/) — park va bekatlar orasidagi shahar muhiti.
- [Ko‘kaldosh galereyasi](https://yandex.com/maps/org/medrese_kukeldash/240171364039/gallery/), [Ko‘kaldosh manzili](https://yandex.com/maps/org/kukeldash_madrasah/157045452676/panorama/) va [Chorsu arxitektura galereyasi](https://commons.wikimedia.org/wiki/Category:Chorsu_Bazaar) — arkali fasad, gumbazning ko‘k-yashil qoplamasi, pastki halqa va savdo qatorlari uchun vizual namuna.
- [Toshkent hokimligi · Chorsu gumbazi](https://tashkent.uz/en/city/interesting-places/103) — bitta katta gumbaz va kichik yordamchi gumbazlarning tarixi. O‘yindagi uchta yirik pavilon dizayn talabi.
- [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) — yo‘llarning ko‘rinadigan koridorlari, yonma-yon qatnov qismlari, bozor qatorlari va bog‘ qoplamasini solishtirish uchun referens. [Google Maps Chorsu](https://www.google.com/maps/search/?api=1&query=Chorsu+Bazaar+Tashkent), Hadra va sirk havolalarini interaktiv ko‘rish bu sessiyada ishlamadi.

OSM’dan olingan geometriya va footprint ma’lumotlari `src/data/maps/chorsu-osm.ts`da **© OpenStreetMap contributors, ODbL 1.0** ko‘rsatilgan holda berilgan. Litsenziya matni [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) va [OSM copyright](https://www.openstreetmap.org/copyright) sahifalarida. Tashqi fotosuratlar, panorama va sun’iy yo‘ldosh teksturalari ZIP’ga qo‘shilmadi. O‘yin meshlarida mavjud protsedurali materiallar va yangi kodda yaratilgan geometriya ishlatilgan.

## Asosiy o‘zgarishlar

| Fayl | Vazifa |
| --- | --- |
| `src/data/tracks/chorsu_v2.ts`, `src/data/tracks/index.ts` | Yangi alohida trassa konfiguratsiyasi, sektorlar, start, grid, pit, kerblar va menyu tartibi. |
| `src/data/maps/chorsu-osm.ts` | OSM’dan hosil qilingan centerline nuqtalari va bino footprint’lari. |
| `src/tracks/scenery/chorsuDistrict.ts` | `districtPavilions`, `districtMarket`, `districtBuildings`, `clearDistrictPlot`. Uchastkalar, bozor va yo‘ldan masofa. |
| `src/tracks/scenery/pavilion.ts`, `ChorsuMarket.tsx` | `pavilionShell`, yopiq tom va halqa, shared qobiq, tayanchlar, savdo rastalari va piyoda yo‘laklarining instancing’i. |
| `ChorsuScenery.tsx`, `props.ts`, `helpers.ts` | Mustaqil uy va chinorlar, hajmli fasad, past poligonli uzoq LOD, daraxt va devor orasini tekshirish, bordyur, svetofor, instanced chunk’lar va materiallarni tozalash. |
| `landmarks.tsx`, `MainMenu.tsx`, `Credits.tsx`, `styles.css` | Metro va sirk materiallari, front-face render, V2 xarita atribusiyasi. |
| `scripts/track-measure/chorsu-test.ts`, `package.json` | `npm run test:chorsu` — ikkala Chorsu uchun maxsus audit. |
| `ishga_tushirish_5173.bat` | Mahalliy Vite ochish uchun avval tayyorlangan alohida ishga tushirgich. |

## Tekshiruv natijalari

| Natija | Chorsu | Chorsu V2 |
| --- | ---: | ---: |
| Centerline | 4 657,41 m | 5 521,36 m |
| Yirik bozor paviloni | 3 | 3 |
| AI aylana, Rapier 60 Hz | 80,167 s | 90,335 s |
| To‘liq aylana sektorlari | 3 | 3 |
| Racing line bo‘yicha devorga tegish | 0 | 0 |
| Main road mesh va asfalt sirti namunalari | 137 | 163 |
| Pit merge mesh va grip namunalari | 48 | 48 |
| Pitga kirish, stop va chiqish simulyatsiyasi | 2,4 s xizmat | 2,5 s xizmat |

`npm run build`, `npm run test:chorsu`, `test:track-upgrades`, `test:pit -- chorsu,chorsu_v2`, `test:physics`, `test:racing-audit`, `test:lan`, `test:stability` va `test:start -- chorsu_v2` yakunlandi. Dome meshida aylana choki va qutblar bo‘yicha topologiya yopiq, uchburchaklar izchil yo‘nalgan. Yuqoridan, yon tomondan va pastdan front-face raycast o‘tdi. Pit simulyatsiyasi kirish, xizmat va start chizig‘idan keyingi chiqishni bajardi. LAN testi bir muhitdagi ikki mijoz bilan o‘tkazildi.

`docs/chorsu-minimaps.png` o‘yin centerline’laridan chizilgan. `docs/chorsu-bozor-model.png` gumbaz qobig‘i va bozor joylashuvining oflayn renderi. Bu o‘yindagi jonli kadr emas. Brauzer mahalliy o‘yin sahifasini ushbu muhitda ocha olmadi. RTX 3050’dagi FPS, interaktiv haydash va ikki variant orasida ketma-ket almashgandagi jonli GPU xotirasi o‘lchanmadi.

Mahalliy tekshiruvda Chorsu gumbazlarini yon va past kamera burchagidan ko‘ring. V2’da Navoiy start chizig‘i, Chorsu burilishi, Sebzor/Zulfiyaxonim va pit chiqishidan to‘liq aylana qiling. Ikki variantni navbatma-navbat ochib, grafik darajasi bir xil bo‘lganda FPS va qotishlarni taqqoslang.
